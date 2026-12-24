/**
 * TanStack Query hooks — thin, on purpose.
 *
 * All the behaviour is in `queries.ts`; these only bind it to the cache. Both
 * React apps import from here, which is the one thing making web and mobile
 * React was worth doing for.
 */
import {
  useInfiniteQuery,
  useQuery,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import {
  groupByLine,
  HOME_HOUR,
  moreFromRagi,
  newShelf,
  newSince,
  ragiToFollow,
  VISIT_GAP_MS,
  withTimings,
  type DayPart,
  type Playable,
  type SearchScript,
} from '@kp/core';
import { useMemo } from 'react';

import { MIN_FIRST_LETTERS } from './banidb';
import type { KpClient } from './client';
import { keys } from './keys';
import {
  listArtists,
  listShabads,
  manyRagis,
  manyRagisShelf,
  newShabads,
  otherRecordings,
  pickShabads,
  recordingsOf,
  searchPage,
  shabadById,
  shabadsByArtist,
  shabadsByIds,
  shabadsSungIn,
  shelfByArtist,
  PAGE_SIZE,
  type Page,
  type ShabadSort,
} from './queries';
import type { Artist, ManyRagis } from './schemas';
import type { Visiting } from './visit';

/** Pages are addressed by row offset, which is what `.range()` wants. */
function pageParams() {
  return {
    initialPageParam: 0,
    getNextPageParam: (last: Page<unknown>, all: Page<unknown>[]) =>
      last.hasMore ? all.length * PAGE_SIZE : undefined,
  };
}

export function useShabads(
  client: KpClient,
  sort: ShabadSort = 'newest'
): UseInfiniteQueryResult<{ pages: Page<Playable>[] }> {
  return useInfiniteQuery({
    queryKey: keys.shabads.list({ sort }),
    queryFn: ({ pageParam }) => listShabads(client, pageParam as number, sort),
    ...pageParams(),
  });
}

export function useShabadsByArtist(client: KpClient, artist: string) {
  return useInfiniteQuery({
    queryKey: keys.shabads.byArtist(artist),
    queryFn: ({ pageParam }) => shabadsByArtist(client, artist, pageParam as number),
    enabled: artist.length > 0,
    ...pageParams(),
  });
}

/**
 * How much a listener must type. Punjabi has only Gurbani to go on, through its
 * first letters or words; roman has ragis too, which two letters can already narrow.
 */
export function minSearchLength(script: SearchScript): number {
  return script === 'pa' ? MIN_FIRST_LETTERS : 2;
}

/**
 * Search, held back until the term is worth a round trip, with its recordings
 * gathered under the lines that found them.
 *
 * One character matches most of a 49k-row archive, which is a slow query for a
 * result nobody wanted.
 *
 * The last results stay until the new ones come, unless there were none or the
 * letters changed; `term` on each page says which term they answered, which is
 * the term their lines are marked against.
 */
export function useSearchResults(client: KpClient, term: string, script: SearchScript) {
  const trimmed = term.trim();
  const results = useInfiniteQuery({
    queryKey: keys.shabads.search(trimmed, script),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => ({
      ...(await searchPage(client, trimmed, script, pageParam)),
      term: trimmed,
    }),
    getNextPageParam: (last, all) => (last.hasMore ? all.length * PAGE_SIZE : undefined),
    enabled: trimmed.length >= minSearchLength(script),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[3] === script && previous?.pages[0]?.items.length
        ? previous
        : undefined,
  });
  const pages = results.data?.pages ?? [];
  const grouped = groupByLine(
    pages.flatMap((page) => page.items),
    pages.flatMap((page) => page.lines),
    pages[0]?.term ?? trimmed,
    script
  );
  return { ...grouped, results };
}

/** Other recordings of what is playing. Asks nothing until the rendition is linked. */
export function useOtherRecordings(
  client: KpClient,
  shabadId: number | null | undefined,
  exceptId: string | undefined
): UseQueryResult<Playable[]> {
  return useQuery({
    queryKey: keys.shabads.others(shabadId ?? 0, exceptId ?? ''),
    queryFn: () => otherRecordings(client, shabadId!, exceptId!),
    enabled: Boolean(shabadId && exceptId),
  });
}

/**
 * Rows for these recently played ids, in that order. The last rows stay up while
 * a play reorders the list, so it does not blink; but only for the same listener.
 * The placeholder outlives the ids: signing out left the account's list on screen,
 * and the next guest play would have brought it back. Hence `userId` in the key.
 */
export function useRecentShabads(
  client: KpClient,
  userId: string | null,
  ids: readonly string[]
): UseQueryResult<Playable[]> {
  return useQuery({
    queryKey: keys.shabads.recent(userId, ids),
    queryFn: () => shabadsByIds(client, [...ids]),
    enabled: ids.length > 0,
    placeholderData: (previous, previousQuery) =>
      ids.length > 0 && previousQuery?.queryKey[2] === userId ? previous : undefined,
  });
}

/** Home's first shelf: what is new, under the heading that fits this visit. */
export function useNewShabads(client: KpClient, visiting: Visiting | null) {
  return useQuery({
    queryKey: keys.shabads.fresh(visiting?.since ?? null, visiting?.now.toDateString() ?? ''),
    queryFn: () => newShabads(client, newSince(visiting!.since, visiting!.now)),
    enabled: visiting !== null,
    select: ({ items, counts }) => newShelf(items, counts),
  });
}

/**
 * A few of what is sung at this hour, picked at random once. Never stale, and kept
 * while Home is closed (five minutes, if nothing says otherwise): they would change
 * under somebody coming back to it.
 */
export function useSungAtHour(client: KpClient, part: DayPart | null): UseQueryResult<Playable[]> {
  return useQuery({
    queryKey: keys.shabads.atHour(part?.id ?? ''),
    queryFn: () => pickShabads(client, HOME_HOUR, { part }),
    enabled: part !== null,
    staleTime: Infinity,
    gcTime: VISIT_GAP_MS,
  });
}

/**
 * More from whoever was played last, without what Recently played already shows.
 *
 * Settled once a visit, which is why `recent` is not in the key: it changes with
 * every play, and a cover tapped here would have left the shelf under the finger.
 *
 * So the first answer has to be the right one, and `recent` is null until it is the
 * listener's own list. An account's can still be on its way when the device's rows
 * are here, and the shelf followed whoever was last played on this device.
 */
export function useMoreFromRagi(
  client: KpClient,
  visiting: Visiting | null,
  recent: readonly Playable[] | null
) {
  const ragi = recent && ragiToFollow(recent);
  return useQuery({
    queryKey: keys.shabads.moreFromRagi(
      visiting?.since ?? null,
      visiting?.now.toDateString() ?? ''
    ),
    queryFn: async () => ({
      ragi: ragi!,
      items: moreFromRagi(await shelfByArtist(client, ragi!.artist), recent!),
    }),
    enabled: visiting !== null && ragi !== null,
    staleTime: Infinity,
    gcTime: VISIT_GAP_MS,
  });
}

export function useManyRagisShelf(client: KpClient): UseQueryResult<ManyRagis[]> {
  return useQuery({
    queryKey: keys.shabads.manyRagisShelf(),
    queryFn: () => manyRagisShelf(client),
  });
}

export function useManyRagis(client: KpClient) {
  return useInfiniteQuery({
    queryKey: keys.shabads.manyRagis(),
    queryFn: ({ pageParam }) => manyRagis(client, pageParam),
    ...pageParams(),
  });
}

export function useShabadsSungIn(client: KpClient, part: DayPart | null) {
  return useInfiniteQuery({
    queryKey: keys.shabads.sungIn(part?.id ?? ''),
    queryFn: ({ pageParam }) => shabadsSungIn(client, part!, pageParam),
    enabled: part !== null,
    ...pageParams(),
  });
}

/** One shabad's recordings, for its page. */
export function useShabadRecordings(
  client: KpClient,
  shabadId: number | null
): UseQueryResult<Playable[]> {
  return useQuery({
    queryKey: keys.shabads.recordings(shabadId ?? 0),
    queryFn: () => recordingsOf(client, shabadId!),
    enabled: shabadId !== null,
  });
}

/**
 * What is on, with where its lines are sung.
 *
 * The saved queue leaves that out, so after a reload it is read again here: the words
 * stood still for every shabad a listener came back to, over a note that it has no
 * timings. `lineTimings` left undefined is not known, and null is that it has none.
 *
 * `kept` is a copy on the phone, for when there is no connection to read them over. The
 * row goes before it: a copy never refreshes, and the aligner may have been over it since.
 */
export function useWithTimings(
  client: KpClient,
  item: Playable | null,
  kept?: Playable
): Playable | null {
  const { data: row } = useQuery({
    queryKey: keys.shabads.one(item?.id ?? ''),
    queryFn: () => shabadById(client, item!.id),
    enabled: Boolean(item?.shabadId) && item?.lineTimings === undefined,
  });
  // The same object until something changes: the players render ten times a second.
  return useMemo(() => item && withTimings(withTimings(item, row), kept), [item, row, kept]);
}

export function useArtists(client: KpClient): UseQueryResult<Artist[]> {
  return useQuery({
    queryKey: keys.artists.directory(),
    queryFn: () => listArtists(client),
    // The directory changes when the crawler runs, which is weekly.
    staleTime: 1000 * 60 * 60,
  });
}
