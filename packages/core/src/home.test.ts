import { describe, expect, it } from 'vite-plus/test';

import { counted, isTodaysHukamnama, moreFromRagi, ragiToFollow, untilNextHukamnama } from './home';
import type { Playable } from './types';

const shabad = (id: string, artist?: string): Playable => ({
  id,
  title: id,
  url: 'https://example.test/a.mp3',
  artist,
  subtitle: artist && `Bhai ${artist}`,
});

describe('counted', () => {
  it('is one of a thing, and many of them', () => {
    expect([counted(1, 'ragi'), counted(0, 'ragi'), counted(1200, 'shabad')]).toEqual([
      '1 ragi',
      '0 ragis',
      '1,200 shabads',
    ]);
  });
});

describe('more from a ragi', () => {
  it('follows whoever was played last, by the stored name and the one to read', () => {
    expect(ragiToFollow([shabad('radio'), shabad('b', 'Makhan'), shabad('c', 'Jora')])).toEqual({
      artist: 'Makhan',
      name: 'Bhai Makhan',
    });
    expect(ragiToFollow([])).toBeNull();
  });

  it('leaves out what was just played, and the shelf when too little is left', () => {
    const all = ['a', 'b', 'c', 'd'].map((id) => shabad(id, 'Makhan'));
    expect(moreFromRagi(all, [all[1]!]).map(({ id }) => id)).toEqual(['a', 'c', 'd']);
    expect(moreFromRagi(all, all.slice(0, 2))).toEqual([]);
  });
});

describe('isTodaysHukamnama', () => {
  // Amritsar is 5:30 ahead of these.
  const utc = (iso: string) => new Date(iso);

  it('is the date in Amritsar, wherever the listener is', () => {
    expect(isTodaysHukamnama('2026-12-23', utc('2026-12-23T03:00:00Z'))).toBe(true); // 8:30 am
    expect(isTodaysHukamnama('2026-12-23', utc('2026-12-22T23:30:00Z'))).toBe(true); // 5 am, the 23rd
    expect(isTodaysHukamnama('2026-12-24', utc('2026-12-23T03:00:00Z'))).toBe(false);
  });

  it('is still yesterday’s before dawn, and not after', () => {
    expect(isTodaysHukamnama('2026-12-22', utc('2026-12-22T21:30:00Z'))).toBe(true); // 3 am
    expect(isTodaysHukamnama('2026-12-22', utc('2026-12-23T00:30:00Z'))).toBe(false); // 6 am
    expect(isTodaysHukamnama('2026-12-21', utc('2026-12-22T21:30:00Z'))).toBe(false);
  });

  it('stops being yesterday’s exactly when the wait says', () => {
    for (const from of ['2026-12-22T14:00:00Z', '2026-12-22T21:30:00Z', '2026-12-23T00:29:59Z']) {
      const turns = utc(from).getTime() + untilNextHukamnama(utc(from));
      expect(new Date(turns).toISOString()).toBe('2026-12-23T00:30:00.000Z'); // 6 am
      expect(isTodaysHukamnama('2026-12-22', new Date(turns - 1))).toBe(true);
      expect(isTodaysHukamnama('2026-12-22', new Date(turns))).toBe(false);
    }
    expect(untilNextHukamnama(utc('2026-12-23T00:30:00Z'))).toBe(86_400_000);
  });
});
