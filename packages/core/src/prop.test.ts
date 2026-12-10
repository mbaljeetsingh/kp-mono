import { describe, expect, it } from 'vite-plus/test';

import { check, rng, shrinkArray } from '@kp/core/prop';

describe('check', () => {
  it('passes a property that holds', () => {
    check(
      (r) => r.int(0, 9),
      (n) => n < 10
    );
  });

  /*
   * The message is the whole bug report: CI shows nothing else, so it has to
   * carry the seed to replay and the shrunk case, not the first random one.
   */
  it('names the seed and the smallest failing case', () => {
    expect(() =>
      check(
        (r) => r.int(0, 1000),
        (n) => n < 10,
        { shrink: (n) => (n > 0 ? [n - 1] : []) }
      )
    ).toThrow(
      /seed \d+.*replay: KP_SEED=\d+ pnpm --filter <package> test\)\.\nSmallest case: 10\n/s
    );
  });

  it('reports what the property threw', () => {
    expect(() =>
      check(
        () => 1,
        () => {
          throw new Error('boom');
        }
      )
    ).toThrow(/boom/);
  });

  it('shrinks a sequence one step at a time down to what still fails', () => {
    expect(() =>
      check(
        (r) => Array.from({ length: r.int(5, 20) }, () => r.int(0, 9)),
        (steps) => !steps.includes(7),
        { shrink: shrinkArray }
      )
    ).toThrow(/Smallest case: \[7\]\n/);
  });
});

describe('rng', () => {
  // A replay is only a replay if the same seed gives the same cases.
  it('gives the same sequence for the same seed', () => {
    const draw = (seed: number) => {
      const r = rng(seed);
      return Array.from({ length: 5 }, () => r.int(0, 1000));
    };
    expect(draw(42)).toEqual(draw(42));
    expect(draw(42)).not.toEqual(draw(43));
  });

  it('keeps int within both ends', () => {
    const r = rng(7);
    const seen = new Set(Array.from({ length: 500 }, () => r.int(-1, 2)));
    expect([...seen].sort((x, y) => x - y)).toEqual([-1, 0, 1, 2]);
  });
});
