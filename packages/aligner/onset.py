"""Where a shabad's first word is sung, and whether it is still being sung where
its draft ends, read off the model's raw output.

The transcripts place a word no closer than their window grid, 2 s, and a
start judged from their text was a median 2.7 s off on the drafts people
corrected. The model itself says when it heard each piece of a word, every
0.04 s. So the audio around a draft's start goes through it once more and the
shabad's lines are matched against that output directly: a Viterbi path
through any of its lines, any line of the shabad before it, the chants sung
between shabads, and a filler for everything else (music, talk, alaap). The
first word on this shabad's lines is where it starts.

The idea is from SikhiToTheMax's Voice Autopilot, whose kirtan followers score
lines this way (KhalisFoundation/sttm-desktop#2390).

Measured on 58 published scan drafts from 14 recordings outside eval_scan's 45
(December 2026): starts within 2 s of the published one went from 32 to 48, and
starts past a word the model heard from 4 to 2. Two newer models, run the same
way, placed starts no better, so the gain is the method's and not a model's.

Ends stay in the pause place_edges found, except one that cuts the shabad off:
last_word follows its words on from there. An end placed from the last word
every time was worse than the pause (within 2 s on 22 of the same 58, against
34), and pulling in the ends that run on into the music spoiled as many as it
mended.
"""

import functools
import re

import numpy as np
import soundfile as sf

import runtime

# The clip: this much either side of the start being placed. Under the export's
# ~60 s limit, so it is one forward pass.
AROUND = 28.0
# The first word is looked for from BACK s before the draft: as far as
# refine_edges itself walks through a gap. Without a limit, a word or two of
# another shabad half a minute earlier passed for the start on 2 of the
# 51 starts this was built on.
BACK = 10.0
# Costs, in log-probability. FILLER for each piece the model heard that no line
# explains; MISS at most, for a piece of a line the model did not hear (its
# spelling is rarely the text's); ENTER to start on a line, or in the middle of
# one, so that a stray syllable does not. FILLER at 1.0 and 2.0 gave the same
# starts within 0.1 s at the median on reviewed drafts.
FILLER, MISS, ENTER = 1.5, 3.0, 3.0
# A word counts with SOLID pieces of the shabad within SOLID_SEC s of it, itself
# included: singing goes on, a chance match does not.
SOLID, SOLID_SEC = 4, 5.0
# Sung before and between shabads, and full of words the Gurus' own bani has:
# with no path of their own they matched the shabad and started it 5-18 s
# early. The Guru names and shaheeds are the list in SikhiToTheMax's
# ctc-tracker.js.
CHANTS = (
    "ਵਾਹਿਗੁਰੂ", "ਸਤਿਨਾਮੁ ਵਾਹਿਗੁਰੂ", "ਗੁਰ ਗਰੀਬ ਨਿਵਾਜ", "ਧੰਨ ਧੰਨ ਸਤਿਗੁਰੂ",
    "ਧੰਨ ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਨਾਨਕ ਦੇਵ ਸਾਹਿਬ ਜੀ", "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਅੰਗਦ ਦੇਵ ਸਾਹਿਬ ਜੀ",
    "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਅਮਰਦਾਸ ਸਾਹਿਬ ਜੀ", "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਰਾਮਦਾਸ ਸਾਹਿਬ ਜੀ",
    "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਅਰਜਨ ਦੇਵ ਸਾਹਿਬ ਜੀ", "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਹਰਿਗੋਬਿੰਦ ਸਾਹਿਬ ਜੀ",
    "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਹਰਿ ਰਾਇ ਸਾਹਿਬ ਜੀ", "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਹਰਿਕ੍ਰਿਸ਼ਨ ਸਾਹਿਬ ਜੀ",
    "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਤੇਗ ਬਹਾਦਰ ਸਾਹਿਬ ਜੀ", "ਧੰਨ ਸ੍ਰੀ ਗੁਰੂ ਗੋਬਿੰਦ ਸਿੰਘ ਸਾਹਿਬ ਜੀ",
    "ਸ੍ਰੀ ਗੁਰੂ ਗ੍ਰੰਥ ਸਾਹਿਬ ਜੀ", "ਧੰਨ ਭਾਈ ਮਤੀ ਦਾਸ ਜੀ", "ਧੰਨ ਭਾਈ ਸਤੀ ਦਾਸ ਜੀ",
    "ਧੰਨ ਭਾਈ ਦਿਆਲਾ ਜੀ", "ਧੰਨ ਭਾਈ ਤਾਰੂ ਸਿੰਘ ਜੀ", "ਧੰਨ ਬਾਬਾ ਫਤਹਿ ਸਿੰਘ ਜੀ",
    "ਧੰਨ ਬਾਬਾ ਜ਼ੋਰਾਵਰ ਸਿੰਘ ਜੀ", "ਧੰਨ ਬਾਬਾ ਅਜੀਤ ਸਿੰਘ ਜੀ",
    "ਧੰਨ ਭਾਈ ਜੁਝਾਰ ਸਿੰਘ ਜੀ", "ਧੰਨ ਧੰਨ ਮਾਤਾ ਗੁਜਰ ਕੌਰ ਜੀ",
)
# Words of a shabad this close together are one stretch of singing. Followed
# across 10 s, one end in 58 ran on past a verse the reviewer had ended on.
SAME_BREATH = 6.0
NOBODY, OURS, OTHER, CHANT = -1, 0, 1, 2
_NEVER = -1e9


def _pieces(text):
    """A line as the model's own pieces, without dandas and verse numbers."""
    sp = runtime._load()[1]
    return sp.encode(re.sub(r"[॥।੦-੯]+", " ", text).strip())


def _lines(shabad):
    _, lines, cand = shabad
    return [p for p in (_pieces(lines[i]["text"]) for i in cand) if len(p) >= 3]


# The eval places the same start once per threshold it tries; the model need
# hear it only once.
@functools.lru_cache(maxsize=64)
def _hear(wav, t):
    """(log-probabilities per frame, start, seconds per frame) around `t`."""
    dur = sf.info(wav).duration
    a, b = max(0.0, t - AROUND), min(dur, t + AROUND)
    clip, _ = sf.read(wav, start=int(a * runtime.SR), stop=int(b * runtime.SR),
                      dtype="float32")
    lp = runtime._emissions(clip)
    return lp, a, (b - a) / len(lp)


def _path(lp, groups):
    """Per frame, whose word begins or goes on there: the group's number where
    one of its pieces is heard, NOBODY for music, silence and the filler."""
    sp = runtime._load()[1]
    # One chain of states per line, CTC's: blank, piece, blank, piece, … blank.
    piece, whose, word, skip, head = [], [], [], [], []
    for group, seqs in groups:
        for seq in seqs:
            for k, p in enumerate(seq):
                starts = k == 0 or sp.id_to_piece(int(p)).startswith("▁")
                piece += [runtime.BLANK, p]
                whose += [group, group]
                word += [starts, starts]
                # Straight from the piece before, no blank between, unless the
                # two are the same: CTC reads those as one.
                skip += [False, k > 0 and seq[k - 1] != p]
                head += [k == 0, False]
            piece.append(runtime.BLANK)
            whose.append(group)
            word.append(False)
            skip.append(False)
            head.append(False)
    piece, word = np.array(piece), np.array(word)
    skip, head = np.array(skip), np.array(head)
    n, s = len(lp), len(piece)
    said = lp.argmax(1) != runtime.BLANK
    cost = np.maximum(lp[:, piece] - lp.max(1)[:, None], -MISS)
    here = np.arange(s)
    score, filler = np.full(s, _NEVER), 0.0
    # came[t][i]: the state before i at t, or s for the filler. Row s of the
    # column is the filler's own.
    came = np.zeros((n, s + 1), np.int32)
    for t in range(n):
        top = int(score.argmax())
        best = max(filler, score[top])
        source = s if filler >= score[top] else top
        one = np.r_[_NEVER, score[:-1]]
        one[head] = _NEVER
        two = np.r_[_NEVER, _NEVER, score[:-2]]
        two[~skip] = _NEVER
        ways = np.stack([score, one, two, np.where(word, best - ENTER, _NEVER)])
        way = ways.argmax(0)
        came[t, :s] = np.where(way == 3, source, here - way)
        came[t, s] = source
        score = ways[way, here] + cost[t]
        filler = best - (FILLER if said[t] else 0.0)
    state = int(score.argmax()) if score.max() > filler else s
    out = np.full(n, NOBODY)
    for t in range(n - 1, -1, -1):
        if state < s and piece[state] != runtime.BLANK and said[t]:
            out[t] = whose[state]
        state = int(came[t, state])
    return out


def _solid(times):
    return [t for t in times
            if sum(abs(u - t) <= SOLID_SEC for u in times) >= SOLID]


def _words(wav, t, shabad, other):
    """When `shabad`'s words are heard around t, when those of the `other`
    beside it are, and where the clip ends."""
    lp, a, step = _hear(wav, round(float(t), 2))
    groups = [(OURS, _lines(shabad)), (CHANT, [_pieces(c) for c in CHANTS])]
    if other is not None:
        groups.append((OTHER, _lines(other)))
    heard = _path(lp, groups)
    ours, others = (_solid(list(a + step * np.flatnonzero(heard == who)))
                    for who in (OURS, OTHER))
    return ours, others, a + step * len(lp)


def first_word(wav, t0, shabad, before=None):
    """(first, last): when `shabad`'s first word is sung near t0, and when the
    last word of the one `before` it was, if that was heard first. None when
    the shabad is not heard there: a recording the model hears badly keeps the
    start it had."""
    if not _lines(shabad):
        return None
    sung, others, _ = _words(wav, t0, shabad, before)
    sung = [t for t in sung if t >= t0 - BACK]
    if not sung:
        return None
    last = [t for t in others if t < sung[0]]
    return float(sung[0]), float(last[-1]) if last else None


def last_word(wav, t1, shabad, after=None, until=float("inf")):
    """(last, next): when the last word is sung of the singing under way at t1,
    and when the shabad `after` it starts, if that was heard. None when `shabad`
    is not heard before t1. Never past `until`, the next draft's start; a clip
    the singing outlasts is followed by another."""
    if not _lines(shabad):
        return None
    last, t = None, t1
    while True:
        sung, others, end = _words(wav, t, shabad, after)
        if last is None:
            sofar = [u for u in sung if u <= t1 + 1]
            if not sofar:
                return None
            last = sofar[-1]
        following = next((u for u in others if u > last), None)
        for u in sung:
            if (last < u <= last + SAME_BREATH and u < until
                    and (following is None or u < following)):
                last = u
        # Still singing where the clip ran out: on from there, unless that is
        # where this one was centred.
        if following is not None or end - last > SAME_BREATH or last <= t + 1:
            return float(last), None if following is None else float(following)
        t = last
