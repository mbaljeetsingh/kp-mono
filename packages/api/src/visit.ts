/**
 * What time it is and when this listener was last here, for "Sung at this hour" and
 * for "More from", which is settled once a visit.
 *
 * Looked at when Home opens, whenever the app comes back to the front, and every few
 * minutes while it stays there: a phone keeps Home open for days, and a computer left
 * on it from the early morning would still say that is the hour at noon. "The front"
 * is TanStack's focusManager, which the web has for free and the app feeds
 * (apps/mobile/src/lib/focus.ts).
 */
import { nextVisit, parseVisit } from '@kp/core';
import { focusManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type { FavoritesStorage } from './favorites';

const VISIT_KEY = 'kp:visit';
const LOOK_EVERY_MS = 5 * 60 * 1000;

export interface Visiting {
  /** When the last visit ended. Null on a first one. */
  since: number | null;
  now: Date;
}

/**
 * What Home was last drawn with. Opened again it starts from this, so it is whole
 * at once, and as tall as it was when Back scrolls it to where it was left.
 */
let latest: Visiting | null = null;

/** Null until storage has answered, the first time. */
export function useVisiting(storage: FavoritesStorage): Visiting | null {
  const [visiting, setVisiting] = useState(latest);

  useEffect(() => {
    let live = true;
    async function look() {
      const now = new Date();
      const visit = nextVisit(parseVisit(await storage.getItem(VISIT_KEY)), now.getTime());
      if (!live) return;
      void storage.setItem(VISIT_KEY, JSON.stringify(visit));
      latest = { since: visit.since, now };
      setVisiting(latest);
    }
    void look();
    const unsubscribe = focusManager.subscribe((focused) => {
      if (focused) void look();
    });
    const timer = setInterval(() => {
      if (focusManager.isFocused()) void look();
    }, LOOK_EVERY_MS);
    return () => {
      live = false;
      unsubscribe();
      clearInterval(timer);
    };
  }, [storage]);

  return visiting;
}
