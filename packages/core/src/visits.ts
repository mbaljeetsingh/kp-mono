/**
 * When this listener was last here, for "More from", which is settled once a visit.
 *
 * Kept on the device, like recent plays, and never sent anywhere.
 */

export interface Visit {
  /** Where the visit before this one ended. Null on the first, when nothing is "since". */
  since: number | null;
  /** The last time the app was in front with Home open. */
  seen: number;
}

/**
 * How long away makes a new visit. Long enough that a morning of coming back to
 * Home is one, and the ragi followed at breakfast is still there after a few shabads.
 */
export const VISIT_GAP_MS = 4 * 60 * 60 * 1000;

/** The visit Home is being opened in. `since` does not move while it lasts. */
export function nextVisit(stored: Visit | null, now: number): Visit {
  if (!stored) return { since: null, seen: now };
  if (now - stored.seen >= VISIT_GAP_MS) return { since: stored.seen, seen: now };
  return { since: stored.since, seen: now };
}

/** A stored value. Anything corrupt reads as a first visit. */
export function parseVisit(raw: string | null | undefined): Visit | null {
  if (!raw) return null;
  try {
    const { since, seen } = JSON.parse(raw) as Partial<Visit>;
    if (typeof seen !== 'number') return null;
    return { since: typeof since === 'number' ? since : null, seen };
  } catch {
    return null;
  }
}
