/**
 * Buttons that have to fetch what they play: "Play any shabad", and a card that
 * plays one shabad by every ragi who has sung it.
 */
import { SHUFFLE_SIZE, type Playable } from '@kp/core';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { KpClient } from './client';
import { keys } from './keys';
import { randomShabads, recordingsOf } from './queries';

/** The player store, as far as this needs it. @kp/api does not depend on @kp/playback. */
export interface PlayStore {
  getState(): {
    ask(): () => boolean;
    playList(items: Playable[], index: number): void;
  };
}

function usePlayFetched(
  store: PlayStore,
  mutationKey: readonly unknown[],
  fetchList: () => Promise<Playable[]>,
  onError?: () => void
) {
  const { mutate } = useMutation({
    mutationKey,
    // Offline it fails, and says so. Held until there is a connection, it began to
    // play aloud by itself whenever that came back.
    networkMode: 'always',
    // The variable says whether the press is still the one wanted: a slow answer does
    // not replace what the listener has put on since.
    mutationFn: (_wanted: () => boolean) => fetchList(),
    onSuccess: (items, wanted) => {
      if (wanted() && items.length) store.getState().playList(items, 0);
    },
    onError: (_error, wanted) => {
      if (wanted()) onError?.();
    },
  });
  const pending = useIsMutating({ mutationKey }) > 0;
  const play = useCallback(() => mutate(store.getState().ask()), [mutate, store]);
  return { play, pending };
}

/** Random shabads from the first, whatever is playing now. */
export function usePlayAnyShabad(client: KpClient, store: PlayStore, onError?: () => void) {
  return usePlayFetched(
    store,
    ['play-any-shabad'],
    () => randomShabads(client, SHUFFLE_SIZE),
    onError
  );
}

/** Every recording of one shabad. From the cache its own page reads, which then opens at once. */
export function usePlayRecordings(
  client: KpClient,
  store: PlayStore,
  shabadId: number,
  onError?: () => void
) {
  const queryClient = useQueryClient();
  const fetchList = () =>
    queryClient.fetchQuery({
      queryKey: keys.shabads.recordings(shabadId),
      queryFn: () => recordingsOf(client, shabadId),
      // As the press it is fetched for.
      networkMode: 'always',
    });
  return usePlayFetched(store, ['play-recordings', shabadId], fetchList, onError);
}
