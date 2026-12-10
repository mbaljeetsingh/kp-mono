/**
 * Seeded property checks for tests, without a dependency.
 *
 * A property runs over generated cases from a fixed seed, so CI sees the same
 * cases every time and a failure reproduces from its message alone. A deeper
 * search is opt-in: KP_DEEP=1 runs fifty times as many cases from a random
 * seed, and KP_SEED=<n> replays one. A failure is shrunk (greedily, through
 * the `shrink` the caller gives) and reported with its seed and the smallest
 * case found.
 *
 * Set them on a package's own run (`KP_DEEP=1 pnpm --filter @kp/core test`),
 * not on `pnpm test`: that goes through `vp run`, whose cache key does not
 * include them, so it replays the last fixed-seed result and reports a pass.
 *
 * Test-only: nothing outside a *.test.ts imports this.
 */

export interface Rng {
  /** [0, 1). */
  next(): number;
  /** An integer in [lo, hi], both ends included. */
  int(lo: number, hi: number): number;
  pick<T>(items: readonly T[]): T;
}

/** mulberry32: small, fast, and the same sequence on every engine. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (items) => items[Math.floor(next() * items.length)]!,
  };
}

/** Every array one element shorter: the usual way to shrink a sequence of steps. */
export function shrinkArray<T>(items: readonly T[]): T[][] {
  return items.map((_, at) => [...items.slice(0, at), ...items.slice(at + 1)]);
}

interface Options<T> {
  /** Cases in an ordinary run (default 300). */
  runs?: number;
  /** Smaller candidates for a failing case; the first that still fails is kept. */
  shrink?: (value: T) => T[];
}

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;

/**
 * Throws, naming the seed and the smallest failing case, if `property` throws
 * or returns false for any generated case.
 */
export function check<T>(
  generate: (r: Rng) => T,
  property: (value: T) => boolean | void,
  { runs = 300, shrink }: Options<T> = {}
): void {
  const deep = env?.KP_DEEP === '1';
  const seed = env?.KP_SEED ? Number(env.KP_SEED) : deep ? Date.now() % 2 ** 31 : 1;
  const total = deep ? runs * 50 : runs;
  const fails = (value: T): string | null => {
    try {
      return property(value) === false ? 'returned false' : null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  const r = rng(seed);
  for (let run = 0; run < total; run++) {
    let value = generate(r);
    let why = fails(value);
    if (why === null) continue;
    // Shrink: keep taking the first smaller candidate that still fails.
    for (let steps = 0; shrink && steps < 1000; steps++) {
      const smaller = shrink(value).find((candidate) => fails(candidate) !== null);
      if (smaller === undefined) break;
      value = smaller;
      why = fails(value)!;
    }
    throw new Error(
      `Property failed (seed ${seed}, case ${run + 1} of ${total}; replay: ${deep ? 'KP_DEEP=1 ' : ''}KP_SEED=${seed} pnpm --filter <package> test).\n` +
        `Smallest case: ${JSON.stringify(value)}\n${why}`
    );
  }
}
