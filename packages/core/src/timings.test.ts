import { describe, expect, it } from 'vite-plus/test';

import { check, shrinkArray } from './prop';
import {
  highlightVerseId,
  isAligned,
  jumpToLine,
  lineAt,
  pendingJump,
  withTimings,
} from './timings';
import type { LineJump } from './timings';
import type { LineTiming, Playable } from './types';

/**
 * Sparse on purpose: the gap between 12 and 20 is alaap, where nothing is being
 * sung. "No line right now" is a correct answer there, not a missing one.
 */
const timings: LineTiming[] = [
  { verse_id: 101, start: 5, end: 12 },
  { verse_id: 102, start: 20, end: 28 },
];

const aligned: Playable = {
  id: 'a',
  title: 'Aligned',
  url: 'u',
  mainVerseId: 999,
  lineTimings: timings,
};

const tagged: Playable = { id: 't', title: 'Tagged only', url: 'u', mainVerseId: 999 };

describe('lineAt', () => {
  it('finds the line being sung', () => {
    expect(lineAt(timings, 6)?.verse_id).toBe(101);
    expect(lineAt(timings, 24)?.verse_id).toBe(102);
  });

  it('is inclusive of start and exclusive of end', () => {
    expect(lineAt(timings, 5)?.verse_id).toBe(101);
    expect(lineAt(timings, 12)).toBeNull();
  });

  it('returns null in a gap, before the first line, and after the last', () => {
    expect(lineAt(timings, 15)).toBeNull();
    expect(lineAt(timings, 0)).toBeNull();
    expect(lineAt(timings, 99)).toBeNull();
  });

  it('handles a rendition that was never aligned', () => {
    expect(lineAt(null, 10)).toBeNull();
    expect(lineAt(undefined, 10)).toBeNull();
  });
});

describe('highlightVerseId', () => {
  it('follows the singing when the rendition is aligned', () => {
    expect(highlightVerseId(aligned, 6)).toBe(101);
    expect(highlightVerseId(aligned, 24)).toBe(102);
  });

  it('lights nothing during alaap rather than falling back to the tagged line', () => {
    expect(highlightVerseId(aligned, 15)).toBeNull();
  });

  it('holds the tagged line for the rest of the archive', () => {
    expect(highlightVerseId(tagged, 15)).toBe(999);
    expect(highlightVerseId(tagged, 9999)).toBe(999);
  });
});

describe('withTimings', () => {
  const saved: Playable = { id: 'a', title: 'From the queue', url: 'u', shabadId: 5, startSec: 3 };
  const row: Playable = { ...saved, title: 'From the row', startSec: 4, lineTimings: timings };

  it('gives an item from the saved queue its timings, and nothing else of the row', () => {
    expect(withTimings(saved, row)).toEqual({ ...saved, lineTimings: timings });
    expect(withTimings(saved, { ...row, lineTimings: null }).lineTimings).toBeNull();
  });

  it('leaves alone what already has them, or is known to have none', () => {
    const none = { ...saved, lineTimings: null };
    expect(withTimings(none, row)).toBe(none);
    expect(withTimings(aligned, { ...aligned, lineTimings: null })).toBe(aligned);
  });

  it('takes none from a row that is another shabad now, or that did not come', () => {
    expect(withTimings(saved, { ...row, shabadId: 6 })).toBe(saved);
    expect(withTimings(saved, null)).toBe(saved);
    expect(withTimings(saved, undefined)).toBe(saved);
  });
});

describe('isAligned', () => {
  it('distinguishes aligned renditions from merely tagged ones', () => {
    expect(isAligned(aligned)).toBe(true);
    expect(isAligned(tagged)).toBe(false);
    expect(isAligned(null)).toBe(false);
  });
});

describe('jumpToLine', () => {
  /** A refrain (1) between verses, as most shabads are sung. */
  const sung: Playable = {
    id: 's',
    title: 'Sung',
    url: 'u',
    shabadId: 5,
    startSec: 100,
    endSec: 300,
    lineTimings: [
      { verse_id: 1, start: 100, end: 110 },
      { verse_id: 2, start: 110, end: 130 },
      { verse_id: 1, start: 130, end: 140 },
      { verse_id: 1, start: 143, end: 150 },
      { verse_id: 3, start: 160, end: 180 },
      { verse_id: 1, start: 200, end: 210 },
    ],
  };

  it('lands a little before the next time the line is sung', () => {
    expect(jumpToLine(sung, 3, 105)).toEqual({ itemId: 's', verseId: 3, to: 158.5, start: 160 });
    expect(jumpToLine(sung, 1, 115)?.start).toBe(130);
  });

  it('goes back to the first when the line is not sung again', () => {
    expect(jumpToLine(sung, 2, 170)?.start).toBe(110);
    expect(jumpToLine(sung, 1, 250)?.start).toBe(100);
  });

  it('never starts before the shabad does', () => {
    expect(jumpToLine(sung, 1, 250)?.to).toBe(100);
  });

  it('plays a line about to be sung, rather than skipping it for the time after', () => {
    expect(jumpToLine(sung, 1, 129.5)?.start).toBe(130);
  });

  it('counts a line that stops for a moment as sung once', () => {
    expect(jumpToLine(sung, 1, 135)?.start).toBe(200);
    expect(jumpToLine(sung, 1, 141)?.start).toBe(200);
  });

  it('moves on when pressed again before the line has started', () => {
    const first = jumpToLine(sung, 1, 115);
    expect(jumpToLine(sung, 1, first!.to, first)?.start).toBe(200);
    // Another line pressed in that moment is a fresh choice.
    expect(jumpToLine(sung, 3, first!.to, first)?.start).toBe(160);
  });

  it('stays inside the one line a Quick listen plays', () => {
    const line = { ...sung, startSec: 108.5, endSec: 130, full: { startSec: 100, endSec: 300 } };
    expect(jumpToLine(line, 2, 120)?.start).toBe(110);
    expect(jumpToLine(line, 3, 120)).toBeNull();
  });

  it('has nowhere to go without timings, for a line never sung, or with no shabad linked', () => {
    expect(jumpToLine(null, 1, 0)).toBeNull();
    expect(jumpToLine({ ...sung, lineTimings: null }, 1, 0)).toBeNull();
    expect(jumpToLine(sung, 99, 0)).toBeNull();
    expect(jumpToLine({ ...sung, shabadId: null }, 1, 0)).toBeNull();
  });

  it('lights the pressed line from the press, and only on its own shabad', () => {
    const jump = jumpToLine(sung, 1, 170)!;
    expect(highlightVerseId(sung, jump.to)).toBeNull();
    expect(highlightVerseId(sung, jump.to, jump)).toBe(1);
    expect(highlightVerseId(sung, 115, jump)).toBe(2);
    expect(highlightVerseId({ ...sung, id: 'other' }, jump.to, jump)).toBeNull();
  });

  it('forgets a press once its line has started, or playback has gone elsewhere', () => {
    const jump = jumpToLine(sung, 3, 105)!;
    expect(pendingJump(jump, sung, jump.to)).toBe(jump);
    expect(pendingJump(jump, sung, 159.9)).toBe(jump);
    expect(pendingJump(jump, sung, 161)).toBeNull();
    expect(pendingJump(jump, sung, 120)).toBeNull();
    expect(pendingJump(jump, { ...sung, id: 'other' }, jump.to)).toBeNull();
    expect(pendingJump(null, sung, 0)).toBeNull();
  });

  it('remembers a press on the first line, which has no lead-in and may land short', () => {
    const first = jumpToLine(sung, 1, 250)!;
    expect(pendingJump(first, sung, first.to)).toBe(first);
    expect(jumpToLine(sung, 1, 99.9, pendingJump(first, sung, 99.9))?.start).toBe(130);
  });

  it('visits every singing of a line, in order, when pressed over and over', () => {
    check<LineTiming[]>(
      (r) => {
        let at = 0;
        return Array.from({ length: r.int(1, 12) }, () => {
          const start = at + r.int(0, 8);
          at = start + r.int(2, 30);
          return { verse_id: r.int(1, 3), start, end: at };
        });
      },
      (lineTimings) => {
        const item: Playable = { ...sung, startSec: 0, endSec: 1000, lineTimings };
        let last: LineJump | null = null;
        const seen: number[] = [];
        let position = 0;
        for (let i = 0; i < 40; i++) {
          last = jumpToLine(item, 1, position, last);
          if (!last) return !lineTimings.some((l) => l.verse_id === 1);
          position = last.to;
          if (highlightVerseId(item, position, last) !== 1) return false;
          seen.push(last.start);
        }
        // Round and round the same singings: forwards, but for the return to the first.
        const all = [...new Set(seen)].sort((a, b) => a - b);
        return seen.every(
          (s, i) => i === 0 || s === all[(all.indexOf(seen[i - 1]!) + 1) % all.length]
        );
      },
      { shrink: shrinkArray }
    );
  });
});
