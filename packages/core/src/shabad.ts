/** One shabad in many voices. */
import type { Playable } from './types';

/**
 * The recording a shabad is named by: one titled the way most of them are, and the
 * first of those, so give it the most played first. Ragis are now and then tagged
 * from different lines of one shabad, and `many_ragis` names its cards by the same
 * rule, so the page opens on the line that was tapped.
 */
export function knownBy(recordings: readonly Playable[]): Playable | null {
  const line = (item: Playable) => item.titleGurmukhi ?? item.title;
  const times = new Map<string, number>();
  for (const item of recordings) times.set(line(item), (times.get(line(item)) ?? 0) + 1);
  return recordings.reduce<Playable | null>(
    (best, item) => (!best || times.get(line(item))! > times.get(line(best))! ? item : best),
    null
  );
}
