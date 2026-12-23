/**
 * Starting a Quick listen, from wherever it is offered: fetch ten lines, play them.
 *
 * Fetched in the press and not when the page opens. Safari lets a page start
 * sound only on the back of a tap, and an effect on a page that has just mounted
 * is too far from one.
 */
import type { Playable } from '@kp/core';
import { useIsMutating, useMutation } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { KpClient } from './client';
import { pickLines, type PickFrom } from './queries';

const MUTATION_KEY = ['quick-listen'];

/** The player store, as far as this needs it. @kp/api does not depend on @kp/playback. */
export interface QuickListenStore {
  getState(): {
    ask(): () => boolean;
    quickListen(shabads: readonly Playable[]): void;
    leaveQuickListen(): void;
  };
}

interface Press extends PickFrom {
  /** False once the listener has put something else on. */
  wanted: () => boolean;
}

/**
 * The press the open page is waiting on. It can be left while its lines are on the
 * way, and they must not begin to play over whatever came next.
 */
let latest: Press | null = null;

export function useQuickListen(client: KpClient, store: QuickListenStore, onError?: () => void) {
  const { mutate } = useMutation({
    mutationKey: MUTATION_KEY,
    // Offline it fails, and says so, as every press that fetches (play.ts).
    networkMode: 'always',
    mutationFn: async ({ part, shabadId }: Press) => {
      const shabads = await pickLines(client, { part, shabadId });
      // Nothing to play is a press that did nothing unless somebody says so.
      if (!shabads.length) throw new Error('No lines to play');
      return shabads;
    },
    onSuccess: (shabads, press) => {
      if (press === latest && press.wanted()) store.getState().quickListen(shabads);
    },
    onError: (_error, press) => {
      if (press === latest && press.wanted()) onError?.();
    },
  });
  const pending = useIsMutating({ mutationKey: MUTATION_KEY }) > 0;

  const start = useCallback(
    ({ part, shabadId }: PickFrom = {}) => {
      latest = { part, shabadId, wanted: store.getState().ask() };
      mutate(latest);
    },
    [mutate, store]
  );

  return { start, pending };
}

/** The page closed: nothing on its way may start, and what is playing stops. */
export function closeQuickListen(store: QuickListenStore) {
  latest = null;
  store.getState().leaveQuickListen();
}
