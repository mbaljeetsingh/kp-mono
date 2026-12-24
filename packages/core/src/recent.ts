/**
 * What this listener played lately, for the way back in on Home. Kept on the
 * device, and in their account when they have one (@kp/api's useRecentSync).
 *
 * Ids rather than whole items: a stored copy never refreshes, so it would pin
 * old timings and go on offering a rendition that has since been unpublished.
 * The shelf asks for the rows fresh, and anything gone simply drops out.
 *
 * This is not `kp:resume`, which skips every segment on purpose: a published
 * shabad restarts from its own beginning, so there is no position to return to.
 */
import type { Playable } from './types';

export const RECENT_LIMIT = 50;

/**
 * How many of those Home asks for. A row carries its line timings and the list
 * changes with every play, so the whole list is for the screen that shows it.
 * A few more than the shelf holds, since anything unpublished drops out.
 */
export const RECENT_SHELF_FETCH = 12;

/**
 * The list with this item at the front. Only a published rendition counts: a
 * broadcast has no row to fetch back, and neither does a whole raw file. Nor
 * does one line of a shabad: ten of those would push out what was listened to.
 */
export function withRecent(ids: readonly string[], item: Playable): readonly string[] {
  if (item.isLive || item.full || item.startSec === undefined) return ids;
  return [item.id, ...ids.filter((id) => id !== item.id)].slice(0, RECENT_LIMIT);
}

/**
 * Two lists as one: everything in `first`, in order, then what only `second` has.
 * Which goes first is the caller's call on whose list is newer.
 */
export function mergeRecent(
  first: readonly string[],
  second: readonly string[]
): readonly string[] {
  return [...first, ...second.filter((id) => !first.includes(id))].slice(0, RECENT_LIMIT);
}

/**
 * The list in the order somebody is looking at it: `rows` as they are now, `shown`
 * the ids on their screen.
 *
 * Playing from Recently played put that shabad first, so the rows moved under the
 * finger, and moved again with each one the queue went on to. A row already on
 * screen stays where it is. One that is not goes ahead of them if it was played
 * since, and after them if it only moved up when another dropped out. Its place
 * among them tells which: a play goes to the front of `rows`.
 */
export function steadyOrder<T extends { id: string }>(
  rows: readonly T[],
  shown: readonly string[]
): T[] {
  const at = new Map(shown.map((id, index) => [id, index]));
  const isNew = (row: T) => !at.has(row.id);
  const kept = rows.filter((row) => !isNew(row));
  const end = rows.indexOf(kept.at(-1)!) + 1;
  return [
    ...rows.slice(0, end).filter(isNew),
    ...kept.sort((a, b) => at.get(a.id)! - at.get(b.id)!),
    ...rows.slice(end).filter(isNew),
  ];
}

/**
 * What was played on top of `earlier`. Each play moves to the front, so these are
 * the shortest run at the front of `now` that rebuilds it over `earlier`, a
 * replay of an old entry included. Not "what sits ahead of the old head": a
 * replay of that head after anything else put it back in front, and hid every
 * play before it. A replay of the head alone changes nothing, so no function of
 * the two lists can see it. A `now` that is no such rebuild (a list replaced
 * underneath) counts whole.
 */
export function playedSince(earlier: readonly string[], now: readonly string[]): readonly string[] {
  for (let k = 0; k < now.length; k++) {
    const since = now.slice(0, k);
    const rebuilt = mergeRecent(since, earlier);
    if (rebuilt.length === now.length && rebuilt.every((id, at) => id === now[at])) return since;
  }
  return now;
}

/** A stored value. Anything corrupt or stale reads as nothing played. */
export function parseRecentIds(raw: string | null | undefined): readonly string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string').slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}
