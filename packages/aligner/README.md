# kp-aligner

Maps seconds of kirtan audio to lines of Gurbani, so the player's lyrics panel
can follow the singing. Runs out-of-band — by hand or on cron, never in an app
— and writes to `renditions.line_timings`, which the `shabads` view exposes and
`LyricsPanel.vue` reads against `currentTime`.

Method, measurements, and everything that was tried and measured worse are in
[docs/line-alignment-prototype.md](../../docs/line-alignment-prototype.md) and
[issue #30](https://github.com/mbaljeetsingh/kp-mono/issues/30). Headline,
current model at the shipped settings: 96.2% frame accuracy on the benchmark,
boundary MAE 0.86s against its ground truth.

## Setup

```bash
cd packages/aligner
uv venv && uv pip install -e .
```

`ffmpeg` must be on `PATH` too — both scripts shell out to it to decode audio,
and it is not a Python dependency, so `uv` will not bring it. `brew install
ffmpeg` locally; the workflows apt-install it on the runner.

First run downloads the ASR model (184 MB, int8 ONNX) from Hugging Face
([karansea/indicconformer-stt-pa-ctc-shabad-preview](https://huggingface.co/karansea/indicconformer-stt-pa-ctc-shabad-preview),
MIT), pinned to one revision in `runtime.py`. CPU only, via onnxruntime — no
torch, no GPU. Audio is fetched from sgpc.net server-side — the browser can't
(no CORS), which is why this whole package exists outside the apps.

## Align published renditions

```bash
pnpm align                                                     # local stack, from repo root
SB_URL=https://<ref>.supabase.co/rest/v1 SB_KEY=<key> \
  uv run python write_timings.py                               # deployed
```

The queue is the data: every **published** rendition with `shabad_id` set and
`line_timings` null gets aligned — publish is the human verification the
compute waits for, and re-cutting a rendition's boundaries re-queues it
automatically (a trigger clears its timings). Renditions whose audio does not
match their tagged shabad (confidence < 0.6) are **skipped and reported**, not
written — that gate has already caught one real mistag. A refused rendition
stays queued and is reported every run; once its recording is transcribed it
costs seconds, so nothing waits behind it. Flags: `--dry-run` writes nothing to
the project — no timings, no transcript uploads — so it is safe to point at
prod (what it transcribes stays in the local `cache/`); `--limit N` caps how
many renditions a run ALIGNS (refused ones do not count against it);
`--deadline-min N` starts no transcription that would not finish within N
minutes, which is the bound a CI timeout actually enforces; `--all` re-aligns
already-timed renditions (after a matcher improvement) and says how far each
one moved from its stored timings; `--only <id-prefix>` restricts to one and
overrides `--limit` and the deadline, so a targeted run is never cut short.

Each rendition is read off its recording's transcript: the scan's two passes
over the whole recording, sliced to the rendition's span. A recording nobody
has scanned is transcribed by the first rendition that needs it, ~0.24x the
recording's length on a CI runner (measured: long pass RTF 0.075, short pass
0.164) — 8-9 minutes for a 35-minute duty. Every rendition, re-cut, re-tag and
scan of it after that costs seconds of matching. The long pass is one forward
pass over the recording with each window sliced out of it; the short pass runs
every 8s window on its own, because sliced frames hear past the window's edge
and put transitions early. The model it replaced, surt-small-v3 (Whisper), was
RTF ~9 on the same runner — every window padded to a 30s mel input — which is
why the nightly limits in `align.yml` were once 3 renditions in 330 minutes.

Transcripts cache in `cache/` and in the `transcripts` bucket, keyed by
recording, model and how the text was cut (`track/{id}_15s5s_{SLICED_TAG}`,
`track/{id}_8s2s_{WINDOWED_TAG}`), never by a rendition's edges. Another
model's text, or text cut differently, is a different confidence scale, not a
hit. Until #83 align transcribed each rendition's own cut audio, keyed by its
edges, so every re-cut paid a full ASR; those `align/` objects are still in the
bucket, unread.

## Suggest shabads for untagged recordings

```bash
pnpm scan                                        # consume the admin queue, from repo root
SB_KEY=<key> uv run python scan_track.py --from-queue --limit 3
SB_KEY=<key> uv run python scan_track.py --from-queue --track <track id>   # one queued recording
SB_KEY=<key> TRACK=<track id> uv run python scan_track.py [--write-drafts]
```

Deployed, a click is the whole step: _Suggest shabads_ (or _Scan again_) in
admin queues the recording and a database trigger starts `scan.yml` at once
(see Scheduling). Actions → scan → Run workflow with a `track_id` scans one
queued recording by hand.

Blind identification, with lyrics. The scan runs align's own two passes over
the whole recording (cached per track under `track/` in the `transcripts`
bucket) and reads everything off that one transcript:

1. **Shortlist** the 16 shabads whose lines win the most windows across the
   Guru Granth Sahib and Bhai Gurdas Ji's Vaaran and Kabit (`corpus.py`,
   fetched once from BaniDB), less the titles printed over the Vaaran's
   pauris, which nobody sings. BaniDB word search on CTC transcripts missed
   the right shabad on most recordings.
2. **Regions** from per-second evidence per shortlisted shabad, less what that
   shabad scores on unrelated Gurbani above a typical one (`corpus.chance`: a
   399-line Oankar matches almost anything somewhere), smoothed over a
   minute; a short run of one shabad between two runs of another is a quote
   from vichar and is dropped; the same shabad either side of only weak runs
   is one region.
3. **Gate**: confidence ≥ 0.6, margin ≥ 0.05 over the runner-up, at least 60 s.
4. **Edges** placed again from 5 s evidence, grown outward from inside, then
   where a reviewer puts them: the start 1-2 s before the first sung word
   (past the one- and two-letter text the model writes over harmonium), the
   end in the quiet gap after the last word rather than cut mid-sound. The
   start is then heard again: the 56 s of audio around it goes through the model
   once more and the shabad's lines are matched against its raw output, a frame
   every 0.04 s, beside the previous shabad's lines and the chants sung between
   shabads (`onset.py`). The draft before is trimmed if it ran past that start;
   a shabad not heard there keeps the start it had. The end is listened to the
   same way, and moved only if the shabad is still being sung there: on to the
   pause after its last word. All of it needs the audio, so a re-scan fetches it
   again.
5. **Align** on the draft's span: its confidence is a second gate (below 0.6
   the region is a pointer), its timings are the draft's `line_timings`.

Drafts are renditions with `status = 'shabad_linked'`, `source = 'scan'`,
lyrics timed, titled in roman and Gurmukhi from the line sung longest
(`names.py`, as the workbench titles one), owned by whoever requested
the scan, and a `scan_verdict` saying whether it cleared every auto-publish gate
(`AUTO_*` in `scan_track.py`). Invisible to the player until a human reviews the
edges and publishes — no night's wait for lyrics after.

With `AUTO_PUBLISH=1`, which `scan.yml` sets and `pnpm pipeline` does not, a draft
that cleared them publishes itself, unless it lies over more than 5 s of anything
already on the recording. It is then owned by nobody: the trust ladder counts
published renditions by owner. Unpublish or delete a wrong one in the workbench;
to see the latest:

```sql
select r.created_at, t.url, r.name, r.start_sec, r.end_sec
from renditions r join tracks t on t.id = r.track_id
where r.status = 'published' and (r.scan_verdict ->> 'published')::boolean
order by r.created_at desc limit 50;
```

Deleting a scan draft is a rejection: a trigger writes it to
`scan_rejections` (the drafted shabad, span, status, verdict, who), and the scan
never suggests that shabad on the recording again. To restore one, delete its
row there in the SQL editor. The auto-publish report reads rejections beside the
drafts still standing, in `scan_draft_outcomes`:

```sql
select auto, outcome, count(*) as drafts,
       round(avg(start_moved_sec + end_moved_sec)
             filter (where outcome = 'edges moved'), 1) as avg_moved_sec
from scan_draft_outcomes group by auto, outcome order by auto desc, outcome;
```

`auto` = the draft cleared every auto-publish gate; the question is how often
those end anywhere but `published as drafted` or, untouched since the scan
published it, `published by the scanner`. A draft from before the scanner
recorded its drafted shabad, edited before this was added, reads `published,
shabad unknown`: whether it was re-tagged is lost.

Published parts are left alone: the scan never edits a rendition, skips a part
of a shabad already tagged there, and drafts nothing — nor points at
anything — lying mostly inside a published one (`SETTLED`, in `write_drafts`
rather than the matching, since `eval_scan.py` scores against those renditions).
A shabad that comes round again at least a minute away from where it is tagged
gets a second draft (`already_here`); until December 2026 the later part was
dropped, so _Scan again_ on an older recording adds the parts it missed —
unless that shabad was rejected there, which rules it out for the whole recording.
A person's unpublished draft is claimed short of settled: a region lying mostly
inside one becomes a pointer, never a second draft over the same minutes.
Routine banis — So Dar, the Pavan Guru salok, Anand Sahib, Basant ki Vaar,
and the short saloks and pauris sung around a shabad that reviewers kept
deleting — are pointed at, never drafted (`ROUTINE`, in `write_drafts` too):
sung in nearly every program, they are rarely made renditions of, and a draft
deleted would count as a rejection in the auto-publish report.
Queue mode consumes `scan_requests` oldest first, re-reading it after each
track so one run drains it, and stamps `done_at` even when nothing cleared the
gate. Each request it takes gets `started_at` and its run's `run_url`, and a
failing one an `error` the tag page shows beside Scan again; it stays queued
for a retry, after every request that has not failed.

With `--backfill N` (scan.yml's nightly run), once the requests are done it
queues and scans up to N recordings nobody asked for: ragi-wise, nothing
tagged, at most two hours, the crawl's new ones newest first, then the backlog
in id order (ids are hashes, so that is a stable shuffle). A pick starts only
if its scan would end before `--deadline-min`. Its `scan_requests` row has no
requester: it starts no run of its own, keeps that recording from being picked
again, and its drafts belong to nobody, so reviewers see them in Review. A
click always goes before them; a background request that fails is retried only
when someone asks again.

Cost: align's RTF, ~0.24 on a runner — ~9 minutes for a 35-minute duty. On
prod's published tags (25 renditions, 17 recordings) against the old sparse
scan: found 0.88 → 0.96, median edge error 19.5 s → 7.2 s.

## Publish the drafts that were waiting before auto-publish

One-off. The scan never edits a rendition, so the drafts written before
`AUTO_PUBLISH` was on kept their old edges and went on waiting, however strong.
`refresh_drafts.py` scans those recordings again from their stored transcripts,
moves each draft nobody has touched to where the scan puts it today, lyrics
included, and publishes the ones that cleared every gate then and still do. A
weaker draft on the same recording gets its new edges and goes on waiting.

Actions → refresh-drafts → Run workflow, one step at a time:

1. **plan** listens to every recording with a strong draft waiting, a few hours
   on 12 runners, and writes nothing. Its summary lists what would publish, and
   which strong ones would not and why.
2. **publish**, `count` 50, writes from the newest plan in minutes. Its summary
   links to the start and the end of each. Listen to them all, and go on, 300 at
   a time, only if no more than 2 are the wrong shabad. Reload a tag page that
   was open before it ran: saving there would put the old edges back.
3. **undo**, with a publish run's number, puts that batch back, except what
   somebody has changed since, or suggested a change to while it waits. Running
   publish again would start with the same ones.

Left alone: a draft a person moved, re-tagged or titled, or has a suggestion
waiting on, or whose "Looks right" a reviewer turned down; a shabad rejected on
that recording; a recording marked done or gone from sgpc.net; a routine bani;
one that would move onto something published, or onto a draft a person worked on;
and one today's scan would not draft again in the same place. The summary lists
those last ones: some are the wrong shabad, others only heard less clearly, so
listen before rejecting one. A draft changed between plan and publish is skipped.

A refreshed draft keeps its `created_at`, so the query above does not list it
among the latest. Its verdict names the run instead:

```sql
select t.url, r.name, r.start_sec, r.end_sec, r.status
from renditions r join tracks t on t.id = r.track_id
where r.scan_verdict ->> 'refreshed' like '<run>-%';
```

What each run replaced is in the `transcripts` bucket, under `refresh/<run>-…`,
which is what undo reads. Once the backlog is through, delete the script, its
workflow and this section, and `refresh/` when no batch will be put back.

## Title renditions from their anchor line

```bash
SB_URL=<project>/rest/v1 SB_KEY=<service key> python fill_names.py           # list what would change
SB_URL=<project>/rest/v1 SB_KEY=<service key> python fill_names.py --apply   # and change it
```

`shabad_lines` holds the lines of linked shabads, which is what the player's search
reads. `align.yml` fills in new shabads ahead of each run; nothing refreshes the rest
on its own, so run it with `--refresh` to bring BaniDB's corrections into search. A
database restored from the sample seed has none until this runs.

```bash
SB_URL=<project>/rest/v1 SB_KEY=<service key> python fill_lines.py             # shabads with no lines yet
SB_URL=<project>/rest/v1 SB_KEY=<service key> python fill_lines.py --refresh   # all of them
```

A rendition with a shabad linked is titled from its anchor line
(`main_verse_id`): `name` in roman, `name_gurmukhi` in Unicode Gurmukhi, both
without verse bars, numbers or the rahao marker. Nobody types either — the
workbench, the scanner and this script all derive them (#77). This brings rows
saved before that into line: typed names become BaniDB's, `…Rahau` loses the
marker, and every empty `name_gurmukhi` is filled, including one the database
cleared because the anchor moved without it.

Dry unless `--apply`, since it rewrites names people typed: read the list
first. Every status, not only published — a scan draft accepted in bulk from
the tag page goes out under whatever it holds. Rows with no main verse, or one
the shabad no longer has, are listed and left for someone to open in the
workbench and click the line. Standard library only, so it runs without the
ASR environment (`uv`), and safe to run again.

The naming itself lives in `names.py`, a copy of
`packages/core/src/shabad-name.ts`; `python names.py` checks the two against
the cases they share (`shabad-name.cases.json`), and CI runs it.

## Measure the scan against published tags

```bash
SB_URL=https://<ref>.supabase.co/rest/v1 SB_KEY=<key> \
  uv run python eval_scan.py [--limit N] [--exclude-shabad ID ...]
uv run python eval_scan.py --shard 3/8 --out results    # one of N slices
uv run python eval_scan.py --report results             # tables over every slice
```

On prod: Actions → scan → Run workflow with `eval` ticked — 12 runners, the
report in the run summary.

Runs the scan over every track with a published rendition and replays a grid
of `FLOOR` x `MIN_MARGIN` over the saved evidence: how many drafts name the
published shabad, name a different one, or land where nothing is tagged, how
far their edges sit from the human's, and how the auto-publish bands do. Read-only by
construction — GETs only, transcripts and the corpus kept on local disk — so it
is safe to point at prod, which has far more published tags than a local
stack. `--exclude-shabad 3590` drops the known mistag from the truth. A rendition
the scan published itself and nobody has changed is no truth to score it against,
and is left out.

With no key at all, export the truth from the SQL editor and pass `--truth
truth.json` (`SB_KEY=x` still has to be set; the transcript store just misses):

```sql
select json_agg(t) from (
  select tr.id as track_id, tr.url, tr.tagged_done_at is not null as done,
         json_agg(json_build_object('shabad_id', r.shabad_id, 'start', r.start_sec,
                                    'end', r.end_sec) order by r.start_sec) as spans
  from renditions r join tracks tr on tr.id = r.track_id
  where r.status = 'published' and r.shabad_id is not null
    and tr.missing_since is null
    -- Published by the scan and untouched since: its own answer, not a person's.
    and not (coalesce((r.scan_verdict ->> 'published')::boolean, false)
             and r.shabad_id = (r.scan_verdict ->> 'shabad_id')::int
             and r.start_sec = (r.scan_verdict ->> 'start')::numeric
             and r.end_sec = (r.scan_verdict ->> 'end')::numeric)
  group by tr.id
) t;
```

## Scheduling

Deployed: `.github/workflows/scan.yml` and `align.yml` run against the project
in the repo secrets as soon as there is work for them. A database trigger
(`supabase/migrations/20260930000000_dispatch_scan_and_align.sql`) dispatches
`scan.yml` when a scan request is queued or re-queued, and `align.yml` when a
rendition enters align's queue — published, shabad linked, no timings. Both
also run nightly, as the sweep for anything a dispatch missed.

The trigger needs one secret, created once in the SQL editor:

```sql
select vault.create_secret('<token>', 'github_dispatch_token');
```

a fine-grained GitHub token for this repository only, with Actions: read and
write. Without it nothing is dispatched and the nightly runs do the work, as
before — which is every local database. A refused dispatch (an expired token
answers 401) shows in `net._http_response`; replace the secret with
`vault.update_secret`.

Locally there is no scheduler on purpose — run `pnpm pipeline` (scan, then
align) after a tagging session.
