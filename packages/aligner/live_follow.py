"""SPIKE: follow live kirtan — which shabad, which line — one decode per hop.

Question it answers: can ONE process on a server keep up with the SGPC live
stream with the model and matcher we already run, and how long after a line is
sung does it say which line it was? If yes, the result is broadcast once to every
listener; nothing runs on the listener's device.

How it works (same shape as sttm-desktop's Voice Autopilot, on our scale):
  audio -> ffmpeg -> 16 kHz mono -> rolling WIN-second window -> ASR text
  SEARCHING  score the text against every line of the corpus (the scan's folded
             partial ratio); lock a shabad when it wins LOCK_WINS decodes in a row
  FOLLOWING  score the text against that shabad's lines only; move the line after
             DWELL agreeing decodes; leave the shabad only when another one beats
             it by SWITCH_MARGIN for SWITCH_WINS decodes (kirtan quotes other
             shabads for a line and comes back, so one decode is never enough)

Nothing here writes to the database or to the apps. Prints one JSON event per
change, then a timing summary.

  uv run python live_follow.py https://live.sgpc.net:8443/stream --limit-s 180
  uv run python live_follow.py cache/f5d7e93c_12_495.wav --realtime
  uv run python live_follow.py cache/f5d7e93c_12_495.wav          # as fast as it decodes

The thresholds are STTM's starting points (switchPolicy), not ours: they have to
be re-measured on this model before anything is shown to a listener.
"""

import argparse
import json
import os
import statistics
import subprocess
import sys
import time

import numpy as np
from rapidfuzz import fuzz, process

import align
import runtime

SR = runtime.SR
WIN, HOP = 8.0, 1.0          # seconds of audio per decode, and between decodes
MIN_FOLDED = 6               # fewer characters than this is alaap or silence
MIN_LINE = 15                # the scan's MIN_CHARS: shorter lines match anything
LOCK_MIN, LOCK_MARGIN, LOCK_WINS = 0.65, 0.05, 3
LINE_MIN, DWELL = 0.55, 2
SWITCH_MARGIN, SWITCH_WINS = 0.08, 3


def build_index(data):
    """Lines in singing order, one block per shabad: the scan's corpus index
    sorts the folded text, which scrambles the order, and here the order is the
    point (the next line is the likely one)."""
    rows = [(sid, text, align.fold(text)) for sid, text in data]
    rows = [r for r in rows if len(r[2]) >= MIN_LINE]
    rows.sort(key=lambda r: r[0])        # stable: keeps each shabad's own order
    sids = np.array([r[0] for r in rows])
    starts = np.flatnonzero(np.r_[True, sids[1:] != sids[:-1]])
    return {"raw": [r[1] for r in rows], "folded": [r[2] for r in rows],
            "starts": starts, "ends": np.r_[starts[1:], len(rows)],
            "shabad": sids[starts]}


def audio_chunks(src, realtime, start):
    """16 kHz mono float32 in HOP-second chunks. -re paces a file like a live
    feed; a URL is already paced by the broadcaster."""
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error"]
    if start:
        cmd += ["-ss", str(start)]
    if realtime:
        cmd += ["-re"]
    cmd += ["-i", src, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    n = int(HOP * SR) * 4
    try:
        while True:
            buf = proc.stdout.read(n)
            while buf and len(buf) < n:          # a pipe read can come up short
                more = proc.stdout.read(n - len(buf))
                if not more:
                    break
                buf += more
            if len(buf) < n:
                return
            yield time.time(), np.frombuffer(buf, dtype=np.float32)
    finally:
        proc.kill()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("--realtime", action="store_true",
                    help="pace a file like a live feed (-re); measures real lag")
    ap.add_argument("--limit-s", type=float, default=0, help="stop after N s of audio")
    ap.add_argument("--start", type=float, default=0, help="skip N s of a file")
    ap.add_argument("--corpus", default="cache/corpus_G.json")
    ap.add_argument("--verbose", action="store_true", help="print every decode")
    a = ap.parse_args()

    if not os.path.exists(a.corpus):
        sys.exit(f"{a.corpus} not found. It is the scan's corpus, [[shabad_id, "
                 "line], ...] in singing order: SB_KEY=... uv run python -c "
                 "\"import corpus; corpus.source_lines('G', 'cache', store=False)\"")
    ix = build_index(json.load(open(a.corpus)))
    runtime._load()                       # model load is not part of the lag

    buf = np.zeros(0, dtype=np.float32)
    t_audio = 0.0
    pass_ms, lag_s = [], []
    events = []
    # state
    locked = None                         # index into ix["shabad"]
    cand, wins = None, 0
    line, chall, dwell = None, None, 0
    sw_cand, sw_wins = None, 0

    def emit(kind, **kw):
        ev = {"audio_s": round(t_audio, 1), "event": kind, **kw}
        events.append(ev)
        print(json.dumps(ev, ensure_ascii=False), flush=True)

    for arrived, chunk in audio_chunks(a.src, a.realtime, a.start):
        buf = np.concatenate([buf, chunk])[-int(WIN * SR):]
        t_audio += HOP
        if len(buf) < SR * 2:
            continue

        t0 = time.time()
        lp = runtime._emissions(buf)
        text = runtime._decode(lp)
        conf = float(np.exp(lp.max(-1)).mean())
        folded = align.fold(text)
        if len(folded) < MIN_FOLDED:
            sc = None
        else:
            row = process.cdist([folded], ix["folded"], scorer=fuzz.partial_ratio,
                                dtype=np.uint8)[0] / 100.0
            per = np.maximum.reduceat(row, ix["starts"])
            sc = (row, per)
        ms = (time.time() - t0) * 1000
        pass_ms.append(ms)
        # How long after the newest audio arrived the answer exists (decode,
        # matching, and any queue). Broadcast delay and the time a line needs
        # to be sung are not in it. Meaningful only when audio is paced.
        lag_s.append(time.time() - arrived)
        if a.limit_s and t_audio >= a.limit_s:
            break
        if sc is None:
            if a.verbose:
                print(f"  [{t_audio:5.0f}s {ms:4.0f}ms c={conf:.2f}] -", flush=True)
            continue
        row, per = sc
        if a.verbose:
            k = int(per.argmax())
            print(f"  [{t_audio:5.0f}s {ms:4.0f}ms c={conf:.2f} top={int(ix['shabad'][k])}"
                  f"@{per[k]:.2f}] {text}", flush=True)

        top = int(per.argmax())
        order = np.argsort(per)[::-1]
        second = float(per[order[1]]) if len(order) > 1 else 0.0

        if locked is None:
            ok = per[top] >= LOCK_MIN and per[top] - second >= LOCK_MARGIN
            if ok and top == cand:
                wins += 1
            else:
                cand, wins = (top, 1) if ok else (None, 0)
            if wins >= LOCK_WINS:
                locked, line, chall, dwell = cand, None, None, 0
                emit("lock", shabad=int(ix["shabad"][locked]),
                     score=round(float(per[locked]), 2), heard=text)
            continue

        # following: leave only on sustained evidence for another shabad
        if top != locked and per[top] - per[locked] >= SWITCH_MARGIN \
                and per[top] >= LOCK_MIN:
            sw_wins = sw_wins + 1 if top == sw_cand else 1
            sw_cand = top
            if sw_wins >= SWITCH_WINS:
                emit("switch", shabad=int(ix["shabad"][top]),
                     was=int(ix["shabad"][locked]), score=round(float(per[top]), 2))
                locked, line, chall, dwell, sw_cand, sw_wins = top, None, None, 0, None, 0
                continue
        else:
            sw_cand, sw_wins = None, 0

        lo, hi = ix["starts"][locked], ix["ends"][locked]
        best = int(row[lo:hi].argmax())
        if row[lo + best] < LINE_MIN:
            continue
        if line is None:
            line = best
            emit("line", shabad=int(ix["shabad"][locked]), line=line,
                 text=ix["raw"][lo + line], heard=text)
        elif best != line:
            dwell = dwell + 1 if best == chall else 1
            chall = best
            if dwell >= DWELL:
                line, chall, dwell = best, None, 0
                emit("line", shabad=int(ix["shabad"][locked]), line=line,
                     text=ix["raw"][lo + line], heard=text,
                     score=round(float(row[lo + line]), 2))
        else:
            chall, dwell = None, 0

    n = len(pass_ms)
    if not n:
        sys.exit("no audio decoded")
    srt = sorted(pass_ms)
    print(json.dumps({
        "summary": {
            "audio_s": round(t_audio, 1), "decodes": n, "window_s": WIN, "hop_s": HOP,
            "pass_ms_median": round(statistics.median(pass_ms)),
            "pass_ms_p95": round(srt[int(n * 0.95) - 1]),
            "pass_ms_max": round(srt[-1]),
            # decode time per second of audio: below 1.0 it keeps up
            "load": round(sum(pass_ms) / 1000 / (n * HOP), 2),
            "lag_s_median": round(statistics.median(lag_s), 2) if lag_s else None,
            "lag_s_max": round(max(lag_s), 2) if lag_s else None,
            "locks": sum(e["event"] == "lock" for e in events),
            "switches": sum(e["event"] == "switch" for e in events),
            "line_moves": sum(e["event"] == "line" for e in events),
        }}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
