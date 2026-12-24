import { describe, expect, it } from 'vite-plus/test';

import { check, type Rng, shrinkArray } from '@kp/core/prop';

import {
  mergeRecent,
  parseRecentIds,
  playedSince,
  RECENT_LIMIT,
  steadyOrder,
  withRecent,
} from './recent';
import type { Playable } from './types';

const item = (id: string, extra: Partial<Playable> = { startSec: 10, endSec: 20 }): Playable => ({
  id,
  title: id,
  url: 'u',
  ...extra,
});

describe('withRecent', () => {
  it('puts the latest first and never lists one twice', () => {
    expect(withRecent(['a', 'b'], item('b'))).toEqual(['b', 'a']);
  });

  it('keeps only the most recent', () => {
    const full = Array.from({ length: RECENT_LIMIT }, (_, i) => String(i));
    const next = withRecent(full, item('new'));
    expect(next).toHaveLength(RECENT_LIMIT);
    expect(next[0]).toBe('new');
    expect(next).not.toContain(String(RECENT_LIMIT - 1));
  });

  it('ignores a broadcast and a raw file, which have no row to fetch back', () => {
    expect(withRecent(['a'], item('live', { isLive: true, startSec: 1 }))).toEqual(['a']);
    expect(withRecent(['a'], item('raw', {}))).toEqual(['a']);
  });

  it('ignores one line of a shabad, which is not listening to it', () => {
    const line = item('b', { startSec: 10, endSec: 20, full: { startSec: 5, endSec: 300 } });
    expect(withRecent(['a'], line)).toEqual(['a']);
  });
});

describe('mergeRecent', () => {
  it('keeps the first list in order, then adds what only the second has', () => {
    expect(mergeRecent(['a', 'b'], ['b', 'c', 'a', 'd'])).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps only the most recent', () => {
    const many = Array.from({ length: RECENT_LIMIT }, (_, i) => String(i));
    expect(mergeRecent(['new'], many)).toEqual(['new', ...many.slice(0, RECENT_LIMIT - 1)]);
  });
});

describe('playedSince', () => {
  it('is what now sits ahead of the old head', () => {
    expect(playedSince(['a', 'b'], ['c', 'a', 'b'])).toEqual(['c']);
  });

  it('counts a replay of something already on the list', () => {
    expect(playedSince(['a', 'b'], ['b', 'a'])).toEqual(['b']);
  });

  it('is nothing when nothing was played', () => {
    expect(playedSince(['a', 'b'], ['a', 'b'])).toEqual([]);
  });

  it('is everything when there was no list before', () => {
    expect(playedSince([], ['a'])).toEqual(['a']);
  });
});

describe('steadyOrder', () => {
  const drawn = (now: string[], shown: string[]) =>
    steadyOrder(
      now.map((id) => item(id)),
      shown
    ).map(({ id }) => id);

  it('leaves a replayed shabad where it was', () => {
    expect(drawn(['c', 'a', 'b'], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('puts one that was not on screen first', () => {
    expect(drawn(['x', 'a', 'b'], ['a', 'b', 'c'])).toEqual(['x', 'a', 'b']);
    expect(drawn(['b', 'x', 'a'], ['a', 'b', 'c'])).toEqual(['x', 'a', 'b']);
  });

  it('puts one that only moved up last', () => {
    expect(drawn(['a', 'c', 'd'], ['a', 'b', 'c'])).toEqual(['a', 'c', 'd']);
    expect(drawn(['c', 'a', 'd'], ['a', 'b', 'c'])).toEqual(['a', 'c', 'd']);
  });

  it('is the list itself when nothing was on screen', () => {
    expect(drawn(['b', 'a'], [])).toEqual(['b', 'a']);
  });

  /*
   * A listener playing from anywhere, with a shabad unpublished now and then, over
   * a window shorter than what they have played, as Home's is.
   */
  it('never moves what stays on screen, whatever is played or unpublished', () => {
    const ALPHABET = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const WINDOW = 4;
    check(
      (r) =>
        Array.from({ length: r.int(0, 30) }, () => ({
          id: r.pick(ALPHABET),
          unpublished: r.int(0, 5) === 0,
        })),
      (events) => {
        const gone = new Set<string>();
        let list: readonly string[] = [];
        let shown: string[] = [];
        for (const { id, unpublished } of events) {
          if (gone.has(id)) continue;
          if (unpublished) gone.add(id);
          else list = withRecent(list, item(id));

          const now = list.filter((i) => !gone.has(i)).slice(0, WINDOW);
          const next = drawn(now, shown);
          const stayed = shown.filter((i) => now.includes(i));
          expect([...next].sort()).toEqual([...now].sort());
          expect(next.filter((i) => shown.includes(i))).toEqual(stayed);
          if (unpublished) expect(next.slice(0, stayed.length)).toEqual(stayed);
          else if (!shown.includes(id)) expect(next[0]).toBe(id);
          expect(drawn(now, next), 'drawn again').toEqual(next);
          shown = next;
        }
      },
      { shrink: shrinkArray }
    );
  });
});

describe('parseRecentIds', () => {
  it('reads a stored list', () => {
    expect(parseRecentIds('["a","b"]')).toEqual(['a', 'b']);
  });

  it('reads nothing, bad JSON or the wrong shape as empty', () => {
    expect(parseRecentIds(null)).toEqual([]);
    expect(parseRecentIds('{nope')).toEqual([]);
    expect(parseRecentIds('{"a":1}')).toEqual([]);
  });

  it('drops entries that are not ids', () => {
    expect(parseRecentIds('["a",1,null]')).toEqual(['a']);
  });
});

/*
 * Seeded models over random plays. The alphabet is small so replays are common,
 * and the sequences are short enough that RECENT_LIMIT never cuts (the cap has
 * its own property below).
 */
describe('recent list, as a model', () => {
  const ALPHABET = ['a', 'b', 'c', 'd', 'e'];
  const play = (ids: readonly string[], plays: readonly string[]) =>
    plays.reduce((list, id) => withRecent(list, item(id)), ids);

  interface Session {
    /** Plays that built the list the sync read before going on the wire. */
    before: string[];
    /** Plays made while it was out. */
    during: string[];
  }
  const session = (r: Rng): Session => {
    const plays = (max: number) => Array.from({ length: r.int(0, max) }, () => r.pick(ALPHABET));
    return { before: plays(8), during: plays(6) };
  };
  const shrinkSession = ({ before, during }: Session): Session[] => [
    ...shrinkArray(before).map((b) => ({ before: b, during })),
    ...shrinkArray(during).map((d) => ({ before, during: d })),
  ];

  /*
   * What playedSince has to get right. Not "every play since": a replay of the
   * old head alone leaves the list exactly as it was, so no function of the two
   * lists can see it. What it can always see is (1) an id the old list never
   * had, and (2) enough to rebuild the new list from the old one, which is the
   * same as saying no play it could have seen went missing.
   */
  const explainsNow = ({ before, during }: Session) => {
    const earlier = play([], before);
    const now = play(earlier, during);
    const since = playedSince(earlier, now);
    for (const id of during) {
      if (!earlier.includes(id)) expect(since, `${id} was new`).toContain(id);
    }
    expect(mergeRecent(since, earlier)).toEqual(now);
  };

  /*
   * playedSince once cut `now` at the old head, so a replay of the old head
   * after anything else hid everything played before it. In the sign-in sync
   * (@kp/api useRecentSync) that is what was played while the first read was on
   * the wire: `fresh` came back empty and setRecent(merged) overwrote it, so a
   * shabad played during sign-in, followed by the one played just before,
   * dropped off Recent and never reached the account.
   */
  it('sees every play it could see, whatever was replayed', () => {
    check(session, explainsNow, { shrink: shrinkSession });
  });

  // The smallest case the property shrinks to: list [x], then y and x again.
  it('keeps a play made before a replay of the old head', () => {
    expect(playedSince(['x'], ['x', 'y'])).toEqual(['x', 'y']);
  });

  it('keeps the audit case: [x, a], then y and x again', () => {
    expect(playedSince(['x', 'a'], ['x', 'y', 'a'])).toContain('y');
  });

  /*
   * What holds today, over a wide alphabet and long runs so the cap does apply:
   * the list never lists one twice, never outgrows RECENT_LIMIT, and the latest
   * play is first.
   */
  it('stays deduped, capped, and latest first, play after play', () => {
    const ids = Array.from({ length: RECENT_LIMIT + 20 }, (_, i) => `r${i}`);
    check(
      (r) => Array.from({ length: r.int(0, 120) }, () => r.pick(ids)),
      (plays) => {
        let list: readonly string[] = [];
        for (const id of plays) {
          list = withRecent(list, item(id));
          expect(list[0]).toBe(id);
          expect(new Set(list).size).toBe(list.length);
          expect(list.length).toBeLessThanOrEqual(RECENT_LIMIT);
        }
        expect(list.length).toBe(Math.min(new Set(plays).size, RECENT_LIMIT));
      },
      { runs: 200, shrink: shrinkArray }
    );
  });
});
