/**
 * Pressing shuffle, from wherever it is offered: reorder what is to come, or fetch
 * random shabads (@kp/core's shuffleAction says which).
 */
import { shuffleAction, SHUFFLE_SIZE, type Playable } from '@kp/core';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { KpClient } from './client';
import { randomShabads } from './queries';

/** One key, so a button and its keyboard shortcut are one pending fetch. */
const MUTATION_KEY = ['shuffle'];

/** The player store, as far as this needs it. @kp/api does not depend on @kp/playback. */
export interface ShuffleStore {
  getState(): {
    items: Playable[];
    index: number;
    current: Playable | null;
    shuffleOrder: readonly string[] | null;
    ask(): () => boolean;
    toggleShuffle(): void;
    addRandomToQueue(rows: readonly Playable[]): void;
    playList(items: Playable[], index: number): void;
  };
}

export function useShuffle(client: KpClient, store: ShuffleStore, onError?: () => void) {
  const queryClient = useQueryClient();
  const { mutate, isError } = useMutation({
    mutationKey: MUTATION_KEY,
    // Offline it fails, and says so, as every press that fetches (play.ts).
    networkMode: 'always',
    // The variable says whether the press is still the one wanted. A slow answer does
    // nothing to a list the listener has changed since.
    mutationFn: (_wanted: () => boolean) => randomShabads(client, SHUFFLE_SIZE),
    onSuccess: (rows, wanted) => {
      if (!wanted()) return;
      const state = store.getState();
      const action = shuffleAction(state);
      if (action === 'fetch') state.addRandomToQueue(rows);
      // An empty archive is a race rather than a state to explain.
      else if (action === 'start' && rows.length) state.playList(rows, 0);
    },
    onError,
  });
  const pending = useIsMutating({ mutationKey: MUTATION_KEY }) > 0;

  const shuffle = useCallback(() => {
    const state = store.getState();
    const action = shuffleAction(state);
    if (action === 'toggle') state.toggleShuffle();
    else if (action !== 'none' && !queryClient.isMutating({ mutationKey: MUTATION_KEY })) {
      mutate(state.ask());
    }
  }, [mutate, queryClient, store]);

  return { shuffle, pending, failed: isError };
}
