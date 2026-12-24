import { describe, expect, it } from 'vite-plus/test';

import { check, type Rng, rng, shrinkArray } from '@kp/core/prop';

import {
  onEnded,
  onNext,
  onPrevious,
  upNext,
  canShuffle,
  newToQueue,
  shuffleAction,
  type QueueState,
  shuffledQueue,
  unshuffledQueue,
} from './queue';
import { REPEAT_MODES, type RepeatMode } from './repeat';
import type { Playable } from './types';

const item = (id: string): Playable => ({ id, title: id, url: `https://x/${id}` });

const three = (index: number, repeat: QueueState['repeat'] = 'off'): QueueState => ({
  items: [item('a'), item('b'), item('c')],
  index,
  repeat,
});

describe('onNext', () => {
  it('advances through the queue', () => {
    expect(onNext(three(0), false)).toEqual({ kind: 'play', index: 1 });
  });

  it('stops at the end — a shabad played from search has no follower', () => {
    expect(onNext(three(2), false)).toEqual({ kind: 'stop' });
  });

  it('wraps to the top under repeat-all', () => {
    expect(onNext(three(2, 'all'), false)).toEqual({ kind: 'play', index: 0 });
  });

  it('plays the first item when the cursor is still before the queue', () => {
    expect(onNext({ ...three(0), index: -1 }, false)).toEqual({ kind: 'play', index: 0 });
  });

  it('stops rather than advancing when a live stream drops', () => {
    // Switching to a broadcast keeps the queue, so a hiccup must not start
    // playing whatever was lined up.
    expect(onNext(three(0), true)).toEqual({ kind: 'stop' });
  });

  it('stops on an empty queue', () => {
    expect(onNext({ items: [], index: -1, repeat: 'off' }, false)).toEqual({ kind: 'stop' });
  });

  it('wraps a one-item queue onto itself under repeat-all', () => {
    expect(onNext({ items: [item('a')], index: 0, repeat: 'all' }, false)).toEqual({
      kind: 'play',
      index: 0,
    });
  });
});

describe('onEnded', () => {
  it('repeats the segment under repeat-one', () => {
    expect(onEnded(three(1, 'one'), false)).toEqual({ kind: 'restart' });
  });

  it('advances under every other mode', () => {
    expect(onEnded(three(1), false)).toEqual({ kind: 'play', index: 2 });
    expect(onEnded(three(1, 'all'), false)).toEqual({ kind: 'play', index: 2 });
  });

  it('never repeats a live stream, whose end is a dropped connection', () => {
    expect(onEnded(three(1, 'one'), true)).toEqual({ kind: 'stop' });
  });
});

describe('onPrevious', () => {
  it('restarts the current item when already underway', () => {
    expect(onPrevious(three(1), 10)).toEqual({ kind: 'restart' });
  });

  it('steps back when pressed again near the start', () => {
    expect(onPrevious(three(1), 1)).toEqual({ kind: 'play', index: 0 });
  });

  it('measures elapsed within the segment, not the file', () => {
    // A segment starting twelve minutes in would always read as past the
    // window if raw file position were used, making step-back unreachable.
    expect(onPrevious(three(1), 0)).toEqual({ kind: 'play', index: 0 });
  });

  it('does nothing off the front of a non-repeating queue', () => {
    expect(onPrevious(three(0), 0)).toEqual({ kind: 'none' });
  });

  it('wraps to the last item off the front under repeat-all', () => {
    expect(onPrevious(three(0, 'all'), 0)).toEqual({ kind: 'play', index: 2 });
  });

  it('ignores repeat-one, because a skip is the listener saying move on', () => {
    expect(onPrevious(three(0, 'one'), 0)).toEqual({ kind: 'none' });
  });
});

describe('upNext', () => {
  it('is everything after the cursor', () => {
    expect(upNext(three(0)).map((i) => i.id)).toEqual(['b', 'c']);
  });

  it('is the whole queue when nothing has played yet', () => {
    expect(upNext({ ...three(0), index: -1 }).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('is empty at the end', () => {
    expect(upNext(three(2))).toEqual([]);
  });
});

describe('shuffling', () => {
  const list = (...ids: string[]) => ids.map((id) => ({ id, title: id, url: `https://x/${id}` }));
  const ids = (items: { id: string }[]) => items.map((item) => item.id);

  it('shuffles only what follows the cursor', () => {
    const shuffled = shuffledQueue(list('a', 'b', 'c', 'd', 'e'), 1, () => 0);
    expect(ids(shuffled).slice(0, 2)).toEqual(['a', 'b']);
    expect(ids(shuffled).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(ids(shuffled)).not.toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('shuffles everything when nothing has played yet', () => {
    expect(ids(shuffledQueue(list('a', 'b'), -1, () => 0))).toEqual(['b', 'a']);
  });

  it('needs two items still to come', () => {
    const items = list('a', 'b', 'c');
    expect(canShuffle({ items, index: 0 })).toBe(true);
    expect(canShuffle({ items, index: 1 })).toBe(false);
    expect(canShuffle({ items, index: 2 })).toBe(false);
  });

  describe('shuffleAction', () => {
    const items = list('a', 'b', 'c');
    const state = (index: number, shuffleOrder: string[] | null = null) => ({
      items,
      index,
      shuffleOrder,
      current: items[index] ?? null,
    });

    it('reorders while two or more are to come', () => {
      expect(shuffleAction(state(0))).toBe('toggle');
    });

    it('fetches when too little is left to reorder', () => {
      expect(shuffleAction(state(1))).toBe('fetch');
      expect(shuffleAction(state(2))).toBe('fetch');
    });

    it('can still turn off once the list has shrunk', () => {
      expect(shuffleAction(state(2, ['a', 'b', 'c']))).toBe('toggle');
    });

    it('starts with nothing loaded', () => {
      expect(shuffleAction({ items: [], index: -1, shuffleOrder: null, current: null })).toBe(
        'start'
      );
    });

    it('does nothing on a broadcast', () => {
      expect(shuffleAction({ ...state(2), current: { ...items[2]!, isLive: true } })).toBe('none');
    });

    it('does nothing on a Quick listen, which would otherwise grow past its ten', () => {
      const line = { ...items[2]!, full: { startSec: 0, endSec: 300 } };
      expect(shuffleAction({ ...state(2), current: line })).toBe('none');
    });
  });

  it('adds only what the queue does not already hold', () => {
    expect(ids(newToQueue(list('a', 'b'), list('b', 'c')))).toEqual(['c']);
  });

  // The second a was queued after shuffling (order has one), so it is an
  // addition: it stays at the end, and the cursor stays on it.
  it('keeps the cursor on the right copy of a recording queued twice', () => {
    const [a, b] = list('a', 'b');
    const restored = unshuffledQueue([a!, b!, a!], 2, ['a', 'b']);
    expect(ids(restored.items)).toEqual(['a', 'b', 'a']);
    expect(restored.index).toBe(2);
  });

  it('restores the order, with the cursor still on what is playing', () => {
    const restored = unshuffledQueue(list('c', 'a', 'b'), 0, ['a', 'b', 'c']);
    expect(ids(restored.items)).toEqual(['a', 'b', 'c']);
    expect(restored.index).toBe(2);
  });

  it('keeps later additions at the end and does not bring back removals', () => {
    const restored = unshuffledQueue(list('c', 'y', 'a', 'x'), 2, ['a', 'b', 'c']);
    expect(ids(restored.items)).toEqual(['a', 'c', 'y', 'x']);
    expect(restored.index).toBe(0);
  });
});

/*
 * Seeded models. A recording queued twice is the same object twice (the store's
 * addToQueue appends the item it was given), so the generators below build one
 * object per id and reuse it for every copy.
 */
describe('queue, as a model', () => {
  const ids = (items: { id: string }[]) => items.map((item) => item.id);

  interface Queue {
    ids: string[];
    /** -1 (nothing played yet) to ids.length - 1. */
    index: number;
    /** Drives the shuffle, so a shrunk case replays the same order. */
    shuffleSeed: number;
  }
  const queue =
    (alphabet: (r: Rng, n: number) => string[]) =>
    (r: Rng): Queue => {
      const list = alphabet(r, r.int(0, 8));
      return { ids: list, index: r.int(-1, list.length - 1), shuffleSeed: r.int(0, 2 ** 31) };
    };
  const shrinkQueue = ({ ids: list, index, shuffleSeed }: Queue): Queue[] => [
    ...shrinkArray(list).map((smaller, at) => ({
      ids: smaller,
      index: at < index ? index - 1 : Math.min(index, smaller.length - 1),
      shuffleSeed,
    })),
    ...(index > -1 ? [{ ids: list, index: index - 1, shuffleSeed }] : []),
  ];

  // Shuffle on, then off, as the store's toggleShuffle does it.
  const roundTrip = ({ ids: list, index, shuffleSeed }: Queue) => {
    const objects = new Map(list.map((id) => [id, item(id)]));
    const items = list.map((id) => objects.get(id)!);
    const order = ids(items);
    const shuffled = shuffledQueue(items, index, rng(shuffleSeed).next);
    const restored = unshuffledQueue(shuffled, index, order);
    expect(ids(restored.items)).toEqual(order);
    expect(restored.index).toBe(index);
  };

  it('puts back the order and the cursor when every id is different', () => {
    check(
      queue((_, n) => Array.from({ length: n }, (_, i) => `q${i}`)),
      roundTrip,
      { shrink: shrinkQueue }
    );
  });

  /*
   * unshuffledQueue once ranked every copy of an id at the id's first place in
   * the order, so all copies of a recording queued twice bunched up there, and
   * one still to come landed behind the cursor: turning shuffle off skipped it.
   */
  it('puts back the order and the cursor with a recording queued twice', () => {
    check(
      queue((r, n) => Array.from({ length: n }, () => r.pick(['a', 'b', 'c']))),
      roundTrip,
      { shrink: shrinkQueue }
    );
  });

  // The smallest case the property shrank to: the shuffle need not even move
  // anything, since [a, b, a] unshuffled against its own order came back [a, a, b].
  it('keeps a second copy where it was: [a, b, a], nothing played yet', () => {
    const [a, b] = [item('a'), item('b')];
    expect(ids(unshuffledQueue([a, b, a], -1, ['a', 'b', 'a']).items)).toEqual(['a', 'b', 'a']);
  });

  // The audit's case: [a, b, c, a] with b playing came back as [a, a, b, c].
  it('keeps a second copy ahead of the cursor: [a, b, c, a] on b', () => {
    const [a, b, c] = [item('a'), item('b'), item('c')];
    const restored = unshuffledQueue([a, b, a, c], 1, ['a', 'b', 'c', 'a']);
    expect(ids(restored.items)).toEqual(['a', 'b', 'c', 'a']);
    expect(restored.index).toBe(1);
  });

  /*
   * Any run of skips and endings, in every repeat mode, live or not, only ever
   * asks to play an index the queue has. An out-of-range one would load
   * undefined into the player.
   */
  it('never asks to play past either end of the queue', () => {
    type Step = 'next' | 'previous' | 'ended';
    interface Run {
      length: number;
      index: number;
      repeat: RepeatMode;
      steps: { step: Step; isLive: boolean; elapsed: number }[];
    }
    check(
      (r): Run => {
        const length = r.int(0, 5);
        return {
          length,
          index: r.int(-1, length - 1),
          repeat: r.pick(REPEAT_MODES),
          steps: Array.from({ length: r.int(1, 20) }, () => ({
            step: r.pick<Step>(['next', 'previous', 'ended']),
            isLive: r.int(0, 4) === 0,
            elapsed: r.int(0, 6),
          })),
        };
      },
      ({ length, index: start, repeat, steps }) => {
        const items = Array.from({ length }, (_, i) => item(`q${i}`));
        let index = start;
        for (const { step, isLive, elapsed } of steps) {
          const state = { items, index, repeat };
          const advance =
            step === 'next'
              ? onNext(state, isLive)
              : step === 'ended'
                ? onEnded(state, isLive)
                : onPrevious(state, elapsed);
          if (advance.kind !== 'play') continue;
          expect(advance.index).toBeGreaterThanOrEqual(0);
          expect(advance.index).toBeLessThan(length);
          index = advance.index;
        }
      },
      { shrink: (run) => shrinkArray(run.steps).map((steps) => ({ ...run, steps })) }
    );
  });
});
