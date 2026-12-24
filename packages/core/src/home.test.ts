import { describe, expect, it } from 'vite-plus/test';

import {
  counted,
  isTodaysHukamnama,
  moreFromRagi,
  newShelf,
  newSince,
  ragiToFollow,
  untilNextHukamnama,
  type NewCount,
} from './home';
import type { Playable } from './types';

const shabad = (id: string, artist?: string): Playable => ({
  id,
  title: id,
  url: 'https://example.test/a.mp3',
  artist,
  subtitle: artist && `Bhai ${artist}`,
});
const NONE: NewCount = { shabads: 0, ragis: 0 };
const twelve = Array.from({ length: 12 }, (_, i) => shabad(String(i)));

describe('newSince', () => {
  it('asks about the last visit, the listener’s midnight and a week', () => {
    const now = new Date(2026, 11, 23, 9, 30);
    const { visit, today, week } = newSince(5, now);
    expect(visit).toEqual(new Date(5));
    expect(today).toEqual(new Date(2026, 11, 23));
    expect(now.getTime() - week.getTime()).toBe(7 * 86_400_000);
    expect(newSince(null, now).visit).toBeNull();
  });
});

describe('newShelf', () => {
  it('shows only what is new under "New since your last visit"', () => {
    const shelf = newShelf(twelve, { visit: { shabads: 9, ragis: 5 }, today: NONE, week: NONE });
    expect(shelf.title).toBe('New since your last visit');
    expect(shelf.note).toBe('9 shabads, by 5 ragis');
    expect(shelf.items).toEqual(twelve.slice(0, 5));
  });

  it('does not say so over two covers', () => {
    const shelf = newShelf(twelve, {
      visit: { shabads: 30, ragis: 3 },
      today: { shabads: 1, ragis: 1 },
      week: { shabads: 40, ragis: 9 },
    });
    expect(shelf.title).toBe('Recently added');
    expect(shelf.note).toBe('1 shabad today, by 1 ragi');
    expect(shelf.items).toHaveLength(12);
  });

  it('counts the week when today has nothing, and nothing when neither has', () => {
    const week = { shabads: 1564, ragis: 128 };
    expect(newShelf(twelve, { visit: null, today: NONE, week }).note).toBe(
      '1,564 shabads this week, by 128 ragis'
    );
    expect(newShelf(twelve, { visit: null, today: NONE, week: NONE }).note).toBeNull();
  });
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
