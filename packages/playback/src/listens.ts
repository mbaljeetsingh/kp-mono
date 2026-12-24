/**
 * Reports each shabad once it has been listened to, for an app to count.
 *
 * What a listen is belongs to @kp/core (listen.ts). This is here rather than in
 * an app because it used to be in one: the web counted its plays, the phone
 * never sent any, and "Popular" was only what people played in a browser.
 */
import { heardSoFar, isListen, type Listen } from '@kp/core';

import type { PlayerStore } from './store';

/** Returns what stops it. */
export function countListens(
  store: PlayerStore,
  report: (renditionId: string) => void
): () => void {
  let listen: Listen | null = null;
  return store.subscribe((state) => {
    const before = listen;
    listen = heardSoFar(before, state);
    if (isListen(listen) && !isListen(before)) report(listen.id);
  });
}
