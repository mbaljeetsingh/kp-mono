import { describe, expect, it } from 'vite-plus/test';

import { canQuickListen, cardLine, excerpt, inFull, isExcerpt, quickLine } from './quick-listen';
import { hasReachedEnd, segmentTotal } from './segment';
import type { Playable } from './types';

const shabad = (start: number, end: number, over: Partial<Playable> = {}): Playable => ({
  id: 'a',
  title: 'Rog Rahit Mera Satigur Jogi',
  url: 'https://example.test/a.mp3',
  artist: 'Bhai Makhan Singh',
  startSec: 1000,
  endSec: 1600,
  lineTimings: [
    { verse_id: 48613, start, end },
    { verse_id: 48614, start: end, end: end + 200 },
  ],
  ...over,
});

describe('quickLine', () => {
  it('is the first line sung, not the one the shabad is titled by', () => {
    expect(quickLine(shabad(1002, 1032, { mainVerseId: 48614 }))?.verse_id).toBe(48613);
  });

  it('takes 15 to 60 seconds, both ends in', () => {
    expect(quickLine(shabad(1000, 1015))).not.toBeNull();
    expect(quickLine(shabad(1000, 1060))).not.toBeNull();
    expect(quickLine(shabad(1000, 1014.9))).toBeNull();
    expect(quickLine(shabad(1000, 1060.1))).toBeNull();
    // Exactly 15 in the database, 14.999999999999943 here.
    expect(quickLine(shabad(475.58, 490.58, { startSec: 470 }))).not.toBeNull();
  });

  it('has none without timings', () => {
    expect(quickLine(shabad(0, 0, { lineTimings: null }))).toBeNull();
    expect(quickLine(shabad(0, 0, { lineTimings: [] }))).toBeNull();
  });
});

describe('excerpt', () => {
  it('plays the line whole, from a breath before it', () => {
    const line = excerpt(shabad(1060, 1090))!;
    expect(line.startSec).toBe(1058.5);
    expect(line.endSec).toBe(1090);
    expect(hasReachedEnd(line, 1089.9)).toBe(false);
    expect(hasReachedEnd(line, 1090)).toBe(true);
  });

  it('never reaches outside the shabad', () => {
    // The line opens the segment, and a re-cut can leave timings past its end.
    expect(excerpt(shabad(1000, 1030))!.startSec).toBe(1000);
    expect(excerpt(shabad(1560, 1610))!.endSec).toBe(1600);
  });

  it('is nothing when there is no line, or no shabad cut out of the file', () => {
    expect(excerpt(shabad(1000, 1010))).toBeNull();
    expect(excerpt(shabad(1000, 1030, { startSec: undefined }))).toBeNull();
  });

  it('gives the whole shabad back', () => {
    const whole = shabad(1060, 1090);
    const line = excerpt(whole)!;
    expect(isExcerpt(line)).toBe(true);
    expect(isExcerpt(whole)).toBe(false);
    expect(inFull(line)).toEqual(whole);
    expect(segmentTotal(inFull(line), 0)).toBe(600);
    expect(inFull(whole)).toBe(whole);
  });
});

describe('cardLine', () => {
  it('never leaves the closing bar on a row by itself', () => {
    const at = (line: string) => cardLine(line).split(' ');
    expect(at('ਅਪਨਾ ਬਿਰਦੁ ਸਮਾਲੇ ॥')).toEqual(['ਅਪਨਾ', 'ਬਿਰਦੁ', 'ਸਮਾਲੇ\u00A0॥']);
    // Nor the refrain's number on the row after its bar: a word joiner between them.
    expect(at('ਤੇਰੈ ਸਭੁ ਕੇਹੁ ॥੧॥ ਰਹਾਉ ॥')).toEqual(['ਤੇਰੈ', 'ਸਭੁ', 'ਕੇਹੁ\u00A0॥\u2060੧॥', 'ਰਹਾਉ\u00A0॥']);
    expect(cardLine('ਅਪਨਾ ਬਿਰਦੁ')).toBe('ਅਪਨਾ ਬਿਰਦੁ');
  });
});

describe('canQuickListen', () => {
  it('needs three ragis with a line to play, not three recordings', () => {
    const by = (artist: string) => shabad(1000, 1030, { artist });
    expect(canQuickListen([by('A'), by('B'), by('C')])).toBe(true);
    expect(canQuickListen([by('A'), by('A'), by('A'), by('B')])).toBe(false);
    expect(canQuickListen([by('A'), by('B'), shabad(1000, 1005, { artist: 'C' })])).toBe(false);
  });
});
