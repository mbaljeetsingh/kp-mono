import { describe, expect, it } from 'vite-plus/test';

import { highlightVerseId, isAligned, lineAt, withTimings } from './timings';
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
