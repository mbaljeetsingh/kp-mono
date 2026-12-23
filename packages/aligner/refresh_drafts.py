"""Refresh the scan drafts that were waiting when auto-publish was switched on.

One-off. The scan never edits a rendition, so a draft written before December
2026 keeps the edges that scan gave it, and a strong one goes on waiting:
AUTO_PUBLISH only publishes what is drafted from now on. This scans those
recordings again, gives the drafts nobody has touched the edges and lyrics the
scan finds today, and publishes the ones that were strong and still are. A
weaker draft on the same recording gets its new edges and goes on waiting.

    python refresh_drafts.py plan [--shard I/N] [--out DIR]     # what would change; writes nothing
    python refresh_drafts.py report DIR                         # every shard's plan as DIR/plan.json, summed up
    python refresh_drafts.py publish DIR/plan.json --count 50   # write it, at most 50 published
    python refresh_drafts.py listen RUN                         # what that run published, with links
    python refresh_drafts.py undo RUN                           # put a publish run back

From Actions, in that order (.github/workflows/refresh-drafts.yml). SB_URL and
SB_KEY as for the scan; without SB_URL it is the local stack.

All the listening is in `plan`, minutes a recording. So the list is read before
anything is written, and a batch takes minutes and publishes nothing the list
did not say it would.

Left alone, with the reason in the log: a draft a person moved, re-tagged or
titled; one with a suggestion waiting in Review, or whose "Looks right" was
turned down there; a shabad rejected on that recording; a recording marked done
or gone from sgpc.net; a routine bani; one that would move onto something
published, or onto a draft a person worked on; and one today's scan would not
draft again in the same place, which can mean a wrong shabad and is listed for
that.

Whoever changes a draft in between has the last word: one that is not as the
plan read it is skipped, and every write is guarded on updated_at. The old
values are saved first, in the private transcripts bucket
(refresh/<run>-<attempt>/<recording>.json) and not as an artifact: this repo is
public, its artifacts and logs with it, and they hold who asked for each scan.
"""

import argparse
import collections
import glob
import hashlib
import json
import os
import socket
import statistics
import sys
import time
from datetime import datetime, timezone
from urllib.parse import quote

import runtime
import scan_track
import timing
from runtime import SB, api, paged

# api() has no timeout of its own, and one dead connection would hold a batch
# until GitHub ends the job. With this it fails instead, and is asked again.
socket.setdefaulttimeout(60)

# Overlap over the longer of the two, for the old draft and the new to be the
# same one. On the 45 eval recordings every October draft still found had 0.64
# or more, and every strong one 0.94.
SAME_PLACE = 0.5
# This many recordings failing in a row is not the recordings' fault.
GIVE_UP = 5

# What a refresh writes, and so what undo puts back.
WRITTEN = ("start_sec", "end_sec", "status", "created_by", "line_timings",
           "scan_verdict")
# What only a person (or fill_names.py) changes. Never written here.
THEIRS = ("shabad_id", "main_verse_id", "name", "name_gurmukhi", "raag",
          "taal", "artist")
COLUMNS = ",".join(("id", "track_id", "source", "updated_at")
                   + WRITTEN + THEIRS)
# scan_verdict ->> 'refreshed', as a filter: which run wrote the row.
MARK = "scan_verdict-%3E%3Erefreshed"

REFRESHED = "refreshed already: it waits for a person"
CHANGED = "someone changed it"
TITLED = "someone may have chosen its title"
CROWDS = "it would move onto something published, or a draft a person worked on"
STRONG_NOW = "a weaker draft when it was made, strong today"

PLAYER = "https://kirtanplayer.com/r"
WORKBENCH = "https://contribute.kirtanplayer.com/tag"


def patiently(ask):
    """ask(), and twice more if it fails: api() gives up on one dropped
    connection."""
    for pause in (2, 10, None):
        try:
            return ask()
        except Exception as e:
            if pause is None:
                raise
            print(f"  {e}; trying again", flush=True)
            time.sleep(pause)


# ── what may be refreshed ────────────────────────────────────────────────────

def place(r):
    return float(r["start_sec"]), float(r["end_sec"])


def moved(r):
    """Is it anywhere but where its verdict says the scan put it?"""
    v = r["scan_verdict"]
    return (abs(place(r)[0] - float(v["start"])) >= 0.01
            or abs(place(r)[1] - float(v["end"])) >= 0.01)


def strong(r):
    """Did it clear every auto-publish gate when it was drafted?"""
    return bool((r["scan_verdict"] or {}).get("auto"))


def unfinished(r):
    """Was a run stopped halfway through writing it (write)?"""
    return bool((r["scan_verdict"] or {}).get("unfinished"))


def longest_line(timings):
    """The verse sung longest, which the scan titles a draft by (write_drafts)."""
    held = {}
    for t in timings:
        held[t["verse_id"]] = held.get(t["verse_id"], 0) + t["end"] - t["start"]
    return max(held, key=held.get) if held else None


def touched(r):
    """Why a waiting draft is no longer the scan's own, or None if it is.

    Not by updated_at: a migration, fill_names.py and October's re-edge have
    each updated drafts nobody had opened."""
    v = r["scan_verdict"] or {}
    if v.get("refreshed") and not unfinished(r):
        return REFRESHED
    if None in (v.get("start"), v.get("end"), v.get("shabad_id")):
        return "its verdict does not say what was drafted"
    if (r["shabad_id"] != v["shabad_id"] or moved(r)
            or r["raag"] or r["taal"] or r["artist"]):
        return CHANGED
    if unfinished(r):
        # It has no lyrics to tell by: held against what that run saved.
        saved = old_values(v["refreshed"], r["track_id"])[r["id"]]
        if any(r[c] != saved[c] for c in THEIRS):
            return CHANGED
    # About 1 in 50 of those October's re-edge moved reads so too, untouched or
    # not: it timed their lyrics again and kept their titles. They wait, as they
    # do now.
    elif longest_line(r["line_timings"] or []) != r["main_verse_id"]:
        return TITLED
    if r["shabad_id"] in scan_track.ROUTINE:
        return "a routine bani"
    return None


def contents(r):
    """A fingerprint of what the plan was made from. Not updated_at, which an
    undo moves too: a batch put back can be published again from its plan.
    Without the owner, since the plan is public."""
    kept = {c: r[c] for c in WRITTEN + THEIRS if c != "created_by"}
    return hashlib.sha256(json.dumps(kept, sort_keys=True).encode()).hexdigest()


def look(k):
    """Recording k as the database has it now: its track, every rendition on
    it, the shabads rejected there, the suggestions waiting on each rendition
    and the drafts whose "Looks right" a reviewer turned down."""
    track = api(f"{SB}/tracks?id=eq.{k}"
                f"&select=url,artist_dir,date,missing_since,tagged_done_at")[0]
    rows = api(f"{SB}/renditions?track_id=eq.{k}&select={COLUMNS}"
               f"&order=start_sec,id")
    rejected = api(f"{SB}/scan_rejections?track_id=eq.{k}&select=shabad_id")
    ids = ",".join(r["id"] for r in rows)
    said = api(f"{SB}/rendition_proposals?rendition_id=in.({ids})"
               f"&or=(state.eq.open,and(kind.eq.scan_ok,state.eq.rejected))"
               f"&select=rendition_id,state,name,start_sec,end_sec"
               f"&order=created_at,id") if rows else []
    waiting = collections.defaultdict(list)
    for x in said:
        if x["state"] == "open":
            waiting[x["rendition_id"]].append(x)
    return {"track": track, "rows": rows,
            "rejected": {x["shabad_id"] for x in rejected},
            "suggested": waiting,
            "refused": {x["rendition_id"] for x in said if x["state"] != "open"}}


def left_alone(r, now):
    """Why this waiting draft is left as it is, or None to refresh it."""
    if now["track"]["missing_since"]:
        return "the recording is gone from sgpc.net"
    # A person's word that the rest of it is not shabads.
    if now["track"]["tagged_done_at"]:
        return "the recording is marked done"
    if r["shabad_id"] in now["rejected"]:
        return "that shabad was rejected on the recording"
    # Any change to the row would mark the suggestion stale, unseen.
    if r["id"] in now["suggested"]:
        return "a suggestion on it is waiting in Review"
    # Approving one publishes the draft, and somebody chose not to.
    if r["id"] in now["refused"]:
        return "a reviewer turned down its \"Looks right\""
    return touched(r)


def crowds(r, to, rows):
    """Would r at `to` lie further over what is published, or in a person's own
    hands, than it does now? That would be a worse draft, not a better one."""
    settled = [place(x) for x in rows if x["id"] != r["id"]
               and (x["status"] == "published" or x["source"] != "scan"
                    or touched(x) in (CHANGED, TITLED))]

    def over(t0, t1):
        return scan_track.settled_share(t0, t1, settled) * (t1 - t0)
    return over(*to) - over(*place(r)) > scan_track.AUTO_MAX_OVERLAP_SEC


def decide(drafts, rows):
    """{draft id: why it goes on waiting, or None to publish it}, for drafts
    about to get new edges on a recording holding `rows`. The scan's own rule
    (write_drafts), against where everything on the recording will be."""
    at = {r["id"]: place(r) for r in rows}
    at.update((d["id"], tuple(d["now"])) for d in drafts)
    shabad = {r["id"]: r["shabad_id"] for r in rows}
    title = {r["id"]: r["main_verse_id"] for r in rows}
    out = {}
    for d in drafts:
        t0, t1 = d["now"]
        others = [i for i in at if i != d["id"]]
        over = (scan_track.settled_share(t0, t1, [at[i] for i in others])
                * (t1 - t0))
        beside = scan_track.already_here(
            t0, t1, [at[i] for i in others if shabad[i] == d["shabad_id"]])
        out[d["id"]] = (
            # Strong today or not, a person's to publish: only the ones strong
            # from the start were agreed on.
            (STRONG_NOW if d["verdict"]["auto"] else "a weaker draft")
            if not d["strong"] else
            "no longer strong enough" if not d["verdict"]["auto"] else
            # Published without them it would go out blank and start an align run.
            "its lyrics could not be timed" if not d["timings"] else
            # As when it was titled by a pauri's heading (matcher.is_pauri_title).
            "its title is not one of the lines sung there"
            if title[d["id"]] not in {t["verse_id"] for t in d["timings"]} else
            "it lies over something else on the recording"
            if over > scan_track.AUTO_MAX_OVERLAP_SEC else
            "the same shabad is right beside it" if beside else None)
    return out


# ── plan ─────────────────────────────────────────────────────────────────────

# find_drafts keeps a draft's old edges when listening for them fails, which is
# right for a scan and would defeat this: the failure is kept, and raised.
unheard = []


def noting(listen):
    def run(*args, **kwargs):
        try:
            return listen(*args, **kwargs)
        except Exception as e:
            unheard.append(e)
            raise
    return run


scan_track.place_starts = noting(scan_track.place_starts)
scan_track.place_ends = noting(scan_track.place_ends)


def rescan(k, url):
    """What the scan drafts on recording k today: [(region, align, timings)].

    From the stored transcript and never a new one: the scan that made these
    drafts stored it, and transcribing is a different job."""
    stored = timing.transcribe(k, url, store=False, asr=False)
    if not stored or not stored[0]:
        raise RuntimeError("its stored transcript could not be read")
    long_w, short_w = stored
    shabads = scan_track.shortlist(long_w, store=False)
    n = int(max(w["end"] for w in long_w)) + 1
    sids, ev = scan_track.evidence(long_w, short_w, shabads, n)
    # Straight from fetch_wav, not timing.recording, which shrugs off a
    # recording it cannot fetch. One left here fills a runner's disk in a night.
    kept = os.path.exists(f"{timing.CACHE}/track_{k}.wav")
    wav = timing.fetch_wav(k, url)
    try:
        loud = timing.loudness(wav)
        if loud is None:
            raise RuntimeError("its audio could not be read")
        unheard.clear()
        found = scan_track.find_drafts(sids, ev, long_w, short_w, shabads,
                                       loud=loud, wav=wav)
        if unheard:
            raise unheard[0]
    finally:
        if not kept:
            os.remove(wav)
    return [(g, conf, timings) for g, conf, timings in found if conf is not None]


def pair(drafts, found):
    """{draft id: its new self in `found`, or why it has none}. One to one: a
    draft now heard as two, or two as one, is a person's to sort out."""
    def shared(r, g):
        a, b = place(r)
        return max(0.0, min(b, g[1]) - max(a, g[0])) / max(b - a, g[1] - g[0])

    hits = {r["id"]: [i for i, (g, _, _) in enumerate(found)
                      if g[2] == r["shabad_id"] and shared(r, g) > 0]
            for r in drafts}
    claims = collections.Counter(i for h in hits.values() for i in h)
    out = {}
    for r in drafts:
        h = hits[r["id"]]
        out[r["id"]] = (
            # Not heard there, or not clearly enough: rescan has only the drafts.
            "the scan would no longer draft that shabad there" if not h else
            "the scan now hears it as more than one" if len(h) > 1 else
            "the scan now hears it and another draft as one" if claims[h[0]] > 1
            else "the scan now finds it somewhere else"
            if shared(r, found[h[0]][0]) < SAME_PLACE else found[h[0]])
    return out


def work_out(k):
    """The plan for one recording: each waiting draft with its new edges, lyrics
    and verdict, or `why` it is left alone."""
    now = patiently(lambda: look(k))
    track = now["track"]
    print(f"── {track['artist_dir']}  {track['date'] or ''}  ({k})", flush=True)
    waiting = [r for r in now["rows"]
               if r["source"] == "scan" and r["status"] == "shabad_linked"]
    alone = {r["id"]: left_alone(r, now) for r in waiting}
    free = [r for r in waiting if not alone[r["id"]]]
    # Nothing to publish here, or to finish, is nothing worth an hour's download.
    new = (pair(free, rescan(k, track["url"]))
           if any(strong(r) or unfinished(r) for r in free) else
           {r["id"]: "no strong draft beside it to refresh" for r in free})
    drafts = []
    for r in waiting:
        got = alone[r["id"]] or new[r["id"]]
        if not isinstance(got, str) and crowds(r, got[0][:2], now["rows"]):
            got = CROWDS
        d = {"id": r["id"], "shabad_id": r["shabad_id"], "name": r["name"],
             "strong": strong(r), "was": place(r),
             "why": got if isinstance(got, str) else None}
        if not d["why"]:
            g, conf, timings = got
            t0, t1 = round(g[0], 2), round(g[1], 2)
            d.update(contents=contents(r), now=[t0, t1], timings=timings,
                     # As write_drafts records it.
                     verdict={"start": t0, "end": t1, "shabad_id": g[2],
                              "confidence": round(g[3], 3),
                              "margin": round(g[4], 3),
                              "align_confidence": round(conf, 3),
                              "auto": scan_track.verdict(g, conf),
                              "published": False})
        drafts.append(d)
    # Said here for whoever reads the plan; asked again before anything is written.
    waits = decide([d for d in drafts if not d["why"]], now["rows"])
    for d in drafts:
        d["waits"] = d["why"] or waits[d["id"]]
        # str(): it is null on one somebody took the shabad off.
        print(f"  {d['id'][:8]}  shabad {str(d['shabad_id']):>6}  "
              f"{d['was'][0]:7.1f}-{d['was'][1]:7.1f}s  "
              + (f"left alone: {d['why']}" if d["why"] else
                 f"-> {d['now'][0]:7.1f}-{d['now'][1]:7.1f}s  "
                 + (f"waits: {d['waits']}" if d["waits"] else "PUBLISH")),
              flush=True)
    return {"id": k, "artist_dir": track["artist_dir"], "date": track["date"],
            "drafts": drafts}


def plan(shard, out, deadline):
    # First, or a model that cannot be had fails every recording one by one.
    runtime._load()
    began = time.monotonic()
    i, n = (int(x) for x in shard.split("/"))
    rows = patiently(lambda: paged(
        f"{SB}/renditions?source=eq.scan&status=eq.shabad_linked"
        f"&or=(scan_verdict-%3E%3Eauto.eq.true,"
        f"scan_verdict-%3E%3Eunfinished.eq.true)"
        f"&select=id,track_id&order=id"))
    # By the id itself, a hash, and not by place in the list: runners start
    # minutes apart, and a draft reviewed in between would move every recording
    # after it to another runner, or to none.
    todo = sorted({r["track_id"] for r in rows if int(r["track_id"], 16) % n == i})
    print(f"shard {shard}: {len(todo)} recording(s) to scan again\n")
    result = {"shard": i, "of": n, "recordings": [], "failed": {},
              "not_reached": todo}
    os.makedirs(out, exist_ok=True)
    timing._save(f"{out}/shard-{i}.json", result)
    in_a_row = 0
    for at, k in enumerate(todo):
        late = deadline and time.monotonic() - began > deadline * 60
        if late or in_a_row == GIVE_UP:
            print(f"\nstopping: {'out of time' if late else 'too many failures'}"
                  f", {len(todo) - at} recording(s) not looked at")
            break
        try:
            result["recordings"].append(work_out(k))
            in_a_row = 0
        except Exception as e:
            print(f"  FAILED: {e}", flush=True)
            result["failed"][k] = scan_track.reason(e)
            in_a_row += 1
        # Every time, so that a job GitHub kills still hands over what it did.
        result["not_reached"] = todo[at + 1:]
        timing._save(f"{out}/shard-{i}.json", result)
    if result["failed"] and not result["recordings"]:
        sys.exit("nothing could be worked out")


# ── what the owner reads ─────────────────────────────────────────────────────

def say(*lines):
    """To the log, and on the run's own page when there is one."""
    text = "\n".join(lines) + "\n"
    print(text, flush=True)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(text + "\n")


def clock(span):
    return "-".join(f"{int(t) // 60}:{int(t) % 60:02d}" for t in span)


def cell(text):
    """`text` on one line, for a table and a log that both go by lines."""
    return " ".join(str(text or "").replace("|", "/").split())


def tag_page(k, track):
    # Some recordings have no date.
    title = " ".join(filter(None, (track["artist_dir"], track["date"])))
    return f"[{cell(title) or k}]({WORKBENCH}/{k})"


def folded(title, head, rows):
    return ["<details>", f"<summary>{title}</summary>", "",
            f"| {' | '.join(head)} |", "|" + " --- |" * len(head),
            *(f"| {' | '.join(row)} |" for row in rows), "", "</details>"]


def report(folder):
    shards = [json.load(open(p))
              for p in sorted(glob.glob(f"{folder}/shard-*.json"))]
    if not shards:
        sys.exit("no shard finished: there is no plan")
    recordings = sorted((r for s in shards for r in s["recordings"]),
                        key=lambda r: r["id"])
    made = datetime.now(timezone.utc).strftime("%d %B %Y, %H:%M UTC")
    pairs = [(r, d) for r in recordings for d in r["drafts"]]
    # With nothing in it to write, as when sgpc.net was down, it is not saved: it
    # would be the newest, and publish would take it for a backlog that is through.
    if any(not d["why"] for _, d in pairs):
        with open(f"{folder}/plan.json", "w") as f:
            json.dump({"made": made, "recordings": recordings}, f,
                      ensure_ascii=False)
    going = [(r, d) for r, d in pairs if not d["waits"]]
    held = [(r, d) for r, d in pairs
            if d["waits"] and (d["strong"] or d["waits"] == STRONG_NOW)]
    moves = {what: [abs(d["now"][edge] - d["was"][edge]) for _, d in going]
             for edge, what in enumerate(("start", "end"))}
    say(f"## {len(going)} of {sum(d['strong'] for _, d in pairs)} strong drafts "
        f"would publish",
        f"On {len({r['id'] for r, _ in going})} recordings. "
        f"{sum(bool(d['waits'] and not d['why']) for _, d in pairs)} other drafts "
        f"would get new edges and go on waiting. Nothing has been written.", "",
        *(f"- {sum(b > 2 for b in by)} would {what} more than 2 s from where "
          f"they do now (median move {statistics.median(by):.1f} s)"
          for what, by in moves.items() if by))
    if going:
        say(*folded(
            f"Would publish, in the order they would go ({len(going)})",
            ("Shabad", "Recording", "Now", "Would be"),
            ((cell(d["name"]), tag_page(r["id"], r), clock(d["was"]), clock(d["now"]))
             for r, d in going)))
    if held:
        why = collections.Counter(d["waits"] for _, d in held).most_common()
        say("| Strong drafts that go on waiting | |", "| --- | --- |",
            *(f"| {reason} | {n} |" for reason, n in why), "",
            *folded(f"Which ones ({len(held)})", ("Shabad", "Recording", "At", "Why"),
                    ((cell(d["name"]), tag_page(r["id"], r),
                      " → ".join(clock(d[at]) for at in ("was", "now") if at in d),
                      d["waits"]) for r, d in held)))
    # Often a wrong shabad, and nothing else will point at them.
    lost = [(r, d) for r, d in pairs
            if not d["strong"] and (d["why"] or "").startswith("the scan ")]
    if lost:
        say(*folded(f"Weaker drafts today's scan would not make again in the "
                    f"same place, left as they are ({len(lost)})",
                    ("Shabad", "Recording", "At", "Why"),
                    ((cell(d["name"]), tag_page(r["id"], r), clock(d["was"]), d["why"])
                     for r, d in lost)))

    # What is not in the plan, said: a short list must not read as a whole one.
    missing = sorted(set(range(shards[0]["of"])) - {s["shard"] for s in shards})
    failed = {k: why for s in shards for k, why in s["failed"].items()}
    unread = sum(len(s["not_reached"]) for s in shards)
    if missing or failed or unread:
        say("### Not in this plan",
            *([f"- Everything runner {', '.join(map(str, missing))} had to do"]
              if missing else []),
            *([f"- {unread} recording(s) not looked at: a runner ran out of time "
               f"or had too many failures in a row"] if unread else []),
            *(f"- [{k}]({WORKBENCH}/{k}): {cell(why)}"
              for k, why in sorted(failed.items())),
            "", "Publish what is here first, then plan again for the rest"
            + (": planning first would stop at the same place." if unread else "."))


# ── publish and undo ─────────────────────────────────────────────────────────

def run_mark():
    """What a refreshed row's verdict is marked with, and its old values filed
    under. The attempt too: "Re-run jobs" keeps the run's number, and what the
    second attempt saves must not replace what the first did."""
    return (f"{os.environ.get('GITHUB_RUN_ID') or f'local{int(time.time())}'}-"
            f"{os.environ.get('GITHUB_RUN_ATTEMPT', '1')}")


def guarded(rid, stamp, body):
    """PATCH a rendition unless it has changed since `stamp`. The row, or None."""
    rows = api(f"{SB}/renditions?id=eq.{rid}&updated_at=eq.{quote(stamp)}",
               method="PATCH", body=body,
               extra={"Prefer": "return=representation"})
    return rows[0] if rows else None


def write(r, mark, edges, rest):
    """Both updates of one row. False if someone else changed it first.

    Two, because the re-cut trigger clears line_timings on any update that moves
    an edge, even one that sets them. And in this order: published by the first,
    it would be live without lyrics and start an align run. Stopped in between,
    it is a waiting draft marked unfinished, which the next run takes up."""
    row = guarded(r["id"], r["updated_at"], {
        **edges, "scan_verdict": {**edges["scan_verdict"], "refreshed": mark,
                                  "unfinished": True}})
    if not row:
        return False
    if patiently(lambda: guarded(r["id"], row["updated_at"], rest)):
        return True
    # Nothing matched: somebody else's change, or this very update, whose answer
    # was lost on its way back and which was then asked for again.
    now = patiently(lambda: api(
        f"{SB}/renditions?id=eq.{r['id']}&select=scan_verdict"))
    return bool(now) and now[0]["scan_verdict"] == rest["scan_verdict"]


def old_values(mark, k):
    """{rendition id: what it held before run `mark`} on recording k."""
    saved = runtime.fetch_transcript(f"refresh/{mark}/{k}.json")
    if saved is None:
        raise RuntimeError(f"what run {mark} saved of it could not be read")
    return saved


def back_up(mark, k, rows):
    """What the rows hold now, in the private bucket, before any is written."""
    saved = {}
    for r in rows:
        # What a run that stopped halfway through it saved, not the half.
        before = r["scan_verdict"].get("refreshed")
        saved[r["id"]] = (old_values(before, k)[r["id"]] if before else
                          {c: r[c] for c in WRITTEN + THEIRS})
    key = f"refresh/{mark}/{k}.json"
    runtime.store_transcript(key, saved)
    # Read back, because store_transcript only prints when an upload fails.
    if runtime.fetch_transcript(key) != saved:
        raise RuntimeError("its old values could not be saved, so nothing on it "
                           "was written")


def not_now(d, r, now):
    """Why a planned draft is not written after all, or None."""
    if not r:
        return "deleted since the plan"
    # Said before "changed", which it also is: by the batch before this one.
    if touched(r) == REFRESHED:
        return REFRESHED
    if r["status"] != "shabad_linked" or (
            contents(r) != d["contents"] and not unfinished(r)):
        return "changed since the plan"
    return left_alone(r, now) or (
        CROWDS if crowds(r, d["now"], now["rows"]) else None)


def write_recording(k, ready, waits, rows, mark):
    """Write the `ready` drafts of recording k, publishing the ones that do not
    have to wait."""
    back_up(mark, k, [rows[d["id"]] for d in ready])
    for d in ready:
        r, why = rows[d["id"]], waits[d["id"]]
        t0, t1 = d["now"]
        rest = {"line_timings": d["timings"] or None,
                "scan_verdict": {**d["verdict"], "published": not why,
                                 "refreshed": mark}}
        if not why:
            # Nobody's, as when the scan publishes one itself: the trust ladder
            # counts published renditions by owner (write_drafts).
            rest.update(status="published", created_by=None)
        # The verdict's copy of the edges moves with them, or the draft would
        # read as moved by a person; the rest of it is still the old one, so
        # that a draft stopped here is as strong as it was.
        if not write(r, mark, {"start_sec": t0, "end_sec": t1,
                               "scan_verdict": {**r["scan_verdict"],
                                                "start": t0, "end": t1}}, rest):
            # The rest was settled with this one where it no longer is.
            raise RuntimeError("somebody changed a draft on it while it was "
                               "being written")
        print(f"  {d['id'][:8]}  {t0:7.1f}-{t1:7.1f}s  shabad "
              f"{d['shabad_id']}  {f'waits: {why}' if why else 'PUBLISHED'}",
              flush=True)


def written(run, columns="name"):
    """The rows publish run `run` wrote, all its attempts together, or every
    run's for "*". With the ones it stopped halfway through, marked unfinished."""
    return patiently(lambda: paged(
        f"{SB}/renditions?{MARK}=like.{run}-*"
        f"&select=id,track_id,scan_verdict,{columns}&order=track_id,start_sec,id"))


def publish(path, count):
    got = json.load(open(path))
    recordings = got["recordings"]
    mark = run_mark()
    print(f"run {mark}: at most {count} published, from the plan made "
          f"{got['made']}\n")
    # "Re-run jobs" finishes a batch and does not start another: what the
    # attempts before this one published is part of its count, taken down since
    # or not.
    room = count - sum(bool(r["scan_verdict"].get("published"))
                       for r in written(mark.rsplit("-", 1)[0]))
    failed, skipped, held = {}, collections.Counter(), []
    in_a_row, left = 0, []
    for at, rec in enumerate(recordings):
        k, planned = rec["id"], [d for d in rec["drafts"] if not d["why"]]
        if in_a_row == GIVE_UP:
            left += recordings[at:]
            break
        if not planned:
            continue
        try:
            now = patiently(lambda: look(k))
            rows = {r["id"]: r for r in now["rows"]}
            ready = []
            for d in planned:
                why = not_now(d, rows.get(d["id"]), now)
                if why:
                    skipped[why] += 1
                else:
                    ready.append(d)
            # One the list said would wait does, even if what held it is gone:
            # that is what the owner read.
            again = decide(ready, now["rows"])
            waits = {d["id"]: d["waits"] or again[d["id"]] for d in ready}
            going = sum(not why for why in waits.values())
            # Whole recordings only, so a batch ends at its count or just under.
            if going > room:
                left += recordings[at:]
                break
            if ready:
                print(f"── {rec['artist_dir']}  {rec['date'] or ''}  ({k})", flush=True)
                room -= going
                write_recording(k, ready, waits, rows, mark)
                held += [f"- [{cell(d['name'])}]({WORKBENCH}/{k}): "
                         f"{waits[d['id']]}"
                         for d in ready if waits[d["id"]] and not d["waits"]]
            in_a_row = 0
        except Exception as e:
            print(f"  FAILED on {k}: {e}", flush=True)
            failed[k] = scan_track.reason(e)
            left.append(rec)
            in_a_row += 1

    # A batch can end at a recording that failed before, with others after it
    # published by then.
    done = {r["id"] for r in written("*") if not unfinished(r)}
    more = sum(not d["waits"] and d["id"] not in done
               for rec in left for d in rec["drafts"])
    say(f"## From the plan made {got['made']}",
        (f"The next recording alone has more than {count} to publish: run "
         f"publish with a higher count." if more and room == count
         and not failed else
         f"About {more} more to publish: run publish again." if more else
         "Nothing more to publish in this plan."), "")
    skipped.pop(REFRESHED, None)
    if skipped:
        say("Left alone after all:",
            *(f"- {why}: {n}" for why, n in skipped.most_common()), "")
    if held:
        say("Listed to publish, but left for you after all, with new edges:",
            *held, "")
    if failed:
        say("Failed; the next publish takes them up again:",
            *(f"- [{k}]({WORKBENCH}/{k}): {cell(why)}"
              for k, why in failed.items()), "")
        sys.exit("some recordings failed")


def listen(run):
    """What publish run `run` has put live, for the owner to listen to. Asked of
    the database and in a step of its own, so that a run cancelled or cut off
    halfway still says what it published."""
    # First, for when the database cannot be asked either.
    say(f"To put this batch back, run **undo** with run `{run}`.", "")
    done = [r for r in written(run, "name,status,start_sec,end_sec,"
                                    "tracks(artist_dir,date)")
            if not unfinished(r)]
    # By the verdict too: one it left waiting may have been published by a person.
    out = [r for r in done if r["status"] == "published"
           and r["scan_verdict"].get("published")]
    say(f"## Published {len(out)} shabads",
        f"{len(done) - len(out)} other drafts got new edges and go on waiting.",
        "")
    if out:
        say("A link opens the player there, ready to play; **End** is 15 s "
            "before the end. Reload a tag page you already had open: saving "
            "there would put the old edges back.", "",
            "| | Shabad | Listen | Fix |", "| --- | --- | --- | --- |",
            *(f"| {i} | {cell(r['name'])} | [Start]({PLAYER}/{r['id']}) · "
              f"[End]({PLAYER}/{r['id']}?t={int(place(r)[1] - place(r)[0]) - 15})"
              f" | {tag_page(r['track_id'], r['tracks'])} |"
              for i, r in enumerate(out, 1)), "")


MISSED = "changed as it was being put back: run undo again"


def put_back(run, k, closed):
    """Undo run `run` on recording k: {rendition id: why it stays as it is}.
    What was suggested about a shabad it takes down goes in `closed`, by its id."""
    now, stays = look(k), {}
    for r in now["rows"]:
        v = r["scan_verdict"] or {}
        if not (v.get("refreshed") or "").startswith(f"{run}-"):
            continue
        old = old_values(v["refreshed"], k)[r["id"]]
        suggested = now["suggested"].get(r["id"], [])
        # Moved, re-titled, unpublished or accepted since: a person's now, and
        # theirs to keep.
        if (moved(r) or any(r[c] != old[c] for c in THEIRS)
                or r["status"] != ("published" if v.get("published")
                                   else "shabad_linked")):
            stays[r["id"]] = "changed since"
        elif suggested and r["status"] != "published":
            stays[r["id"]] = ("a suggestion on it is waiting: decide it in "
                              "Review, then run undo again")
        else:
            # Live is worse than closing it, as for the workbench's Unpublish.
            # But then it is in nobody's Review any more. Noted first: the first
            # of the two updates closes it, and a second look finds none.
            if suggested:
                closed[r["id"]] = [
                    f"- [{cell(r['name'])}]({WORKBENCH}/{k}): "
                    f"{cell(x['name'])}, {clock(place(x))}" for x in suggested]
                # In the log at once: a run that is cancelled has no summary.
                print("  waiting in Review:", *closed[r["id"]], flush=True)
            if write(r, v["refreshed"],
                     {**{c: old[c] for c in ("start_sec", "end_sec", "status",
                                             "scan_verdict")},
                      "created_by": still_here(old["created_by"])},
                     {c: old[c] for c in ("line_timings", "scan_verdict")}):
                print(f"  put back {r['id'][:8]}", flush=True)
            else:
                stays[r["id"]] = MISSED
    return stays


def still_here(uid):
    """uid, or None once that account is deleted: the foreign key would refuse
    it on every try."""
    return uid if uid and api(f"{SB}/profiles?id=eq.{uid}&select=id") else None


def undo(run):
    """Put back every row still as publish run `run` left it."""
    if not run.isalnum():
        sys.exit("undo needs the publish run's number, which is in its summary")
    before = written(run, "name")
    if not before:
        sys.exit(f"no draft is marked as written by run {run}")
    stays, failed, closed = {}, {}, {}
    for k in sorted({r["track_id"] for r in before}):
        try:
            # A play moves a published row's updated_at too, so a row can be
            # missed with nobody having changed it: looked at again.
            for _ in range(3):
                why = put_back(run, k, closed)
                if MISSED not in why.values():
                    break
            stays.update(why)
        except Exception as e:
            print(f"  FAILED on {k}: {e}", flush=True)
            failed[k] = scan_track.reason(e)
    after = written(run, "name")
    kept = [r for r in after if r["track_id"] not in failed]
    # One stopped halfway is down already.
    live = {r["id"] for r in after if not unfinished(r)}
    lost = [line for i, lines in closed.items() if i not in live for line in lines]
    back = len(before) - len(after)
    say(f"## Put back {back} of {len(before)} drafts",
        "Running publish again would start with the same ones." if back else "",
        "")
    if kept:
        say("Left as they are:",
            *(f"- [{cell(r['name'])}]({WORKBENCH}/{r['track_id']}): "
              f"{stays.get(r['id'], MISSED)}" for r in kept), "")
    if lost:
        say("Taken down with a change to them waiting in Review, which that "
            "closed. What had been suggested:", *lost, "")
    if failed:
        say("Failed, and safe to run again:",
            *(f"- [{k}]({WORKBENCH}/{k}): {cell(why)}"
              for k, why in failed.items()))
        sys.exit("some recordings failed")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    steps = ap.add_subparsers(dest="step", required=True)
    p = steps.add_parser("plan")
    p.add_argument("--shard", default="0/1",
                   help="I/N: the Ith of N even shares of the recordings")
    p.add_argument("--out", default=f"{timing.CACHE}/refresh")
    p.add_argument("--deadline-min", type=int, default=None,
                   help="start no recording after this many minutes")
    p = steps.add_parser("report")
    p.add_argument("folder")
    p = steps.add_parser("publish")
    p.add_argument("plan")
    p.add_argument("--count", type=int, required=True,
                   help="publish at most this many")
    p = steps.add_parser("listen")
    p.add_argument("run", help="the publish run's number")
    p = steps.add_parser("undo")
    p.add_argument("run", help="the publish run's number")
    args = ap.parse_args()
    if args.step == "plan":
        plan(args.shard, args.out, args.deadline_min)
    elif args.step == "report":
        report(args.folder)
    elif args.step == "publish":
        publish(args.plan, args.count)
    elif args.step == "listen":
        listen(args.run)
    else:
        undo(args.run)
