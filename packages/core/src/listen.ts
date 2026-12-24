/**
 * When a play counts, which is what "Popular" sorts by.
 *
 * A listen is thirty seconds actually heard, not a tap: skipping through a
 * queue would otherwise make whatever sits at the top of it "popular".
 *
 * Counted as time heard rather than read off the position, so a seek forward
 * does not count and a seek back does not count twice. Radio is not a
 * rendition, so it is never counted, and a line heard in Quick listen is not a
 * listen to the shabad.
 */
import { isExcerpt } from './quick-listen';
import type { Playable } from './types';

const LISTEN_SEC = 30;

/** The player reports ten times a second, so a longer step than this is a seek. */
const LONGEST_STEP_SEC = 2;

/** One shabad being listened to. */
export interface Listen {
  readonly id: string;
  /** Seconds of it that have sounded. */
  readonly heard: number;
  /** Where the player was when it last reported. */
  readonly at: number;
}

/** The listen after one more report from the player. Another shabad starts a new one. */
export function heardSoFar(
  listen: Listen | null,
  { current, playing, position }: { current: Playable | null; playing: boolean; position: number }
): Listen | null {
  if (!current || current.isLive || isExcerpt(current)) return listen;
  if (current.id !== listen?.id) return { id: current.id, heard: 0, at: position };
  const step = position - listen.at;
  const sounded = playing && step > 0 && step <= LONGEST_STEP_SEC ? step : 0;
  return { id: listen.id, heard: listen.heard + sounded, at: position };
}

export function isListen(listen: Listen | null): listen is Listen {
  return listen !== null && listen.heard >= LISTEN_SEC;
}
