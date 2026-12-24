/**
 * The shelves Home and an empty Search are made of, as the web's
 * (apps/player/src/components/Shelves.tsx). Which ones, in what order and under what
 * words is @kp/core's home.ts.
 */
import {
  useArtists,
  useManyRagisShelf,
  useMoreFromRagi,
  useNewShabads,
  useRecentShabads,
  useSteadyOrder,
  useSungAtHour,
  type Visiting,
} from '@kp/api';
import { dayPartAt, HOME_COPY, HOME_HOUR, HOME_RECENT, RECENT_SHELF_FETCH } from '@kp/core';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { PlayableArt } from '~/components/ArtTile';
import { CoverShelf } from '~/components/Cover';
import { ManyRagisCard } from '~/components/ManyRagis';
import { RagiShelf } from '~/components/RagiShelf';
import { ShabadRow } from '~/components/ShabadRow';
import { ShabadRowSkeletons } from '~/components/ShabadRowSkeletons';
import { PAGE_MARGIN, ShelfHeader, useHalfPage } from '~/components/Shelf';
import type { useShabadActions } from '~/lib/use-shabad-actions';
import { usePage } from '~/lib/page';
import { playerActions, usePlayer } from '~/lib/player';
import { useSession } from '~/lib/session';
import { supabase } from '~/lib/supabase';

const RAGI_LIMIT = 12;

/** Between cards, and between two tiles side by side. */
const CARD_GAP = 12;
const TILE_GAP = 8;

type OnMore = ReturnType<typeof useShabadActions>['onMore'];

/** What is new, under the heading that fits this visit. */
export function NewShelf({ visiting }: { visiting: Visiting | null }) {
  const { data, isPending, isError, refetch } = useNewShabads(supabase, visiting);
  const title = data?.title ?? 'Recently added';

  // Not the same as nothing new, and "See all" here is the only way to the archive.
  // Home stays open for days, so nothing else would ask again either.
  if (isError && !data) {
    return (
      <View className="gap-1">
        <ShelfHeader title={title} href="/shabads" />
        <Pressable
          onPress={() => void refetch()}
          accessibilityRole="button"
          className="px-5 py-2 active:opacity-60"
        >
          <Text className="text-sm text-destructive">
            Could not load what is new. Tap to try again.
          </Text>
        </Pressable>
      </View>
    );
  }
  if (!isPending && !data?.items.length) return null;

  return (
    <CoverShelf
      title={title}
      // Its line is held while it loads: the shelf under it would move by one.
      note={data ? data.note : ' '}
      items={data?.items ?? []}
      loading={isPending}
      href="/shabads"
    />
  );
}

/** The recent list, from the same query its own page reads. */
function useRecentShelf() {
  const { userId, recentSettled } = useSession();
  const ids = usePlayer((s) => s.recentIds);
  const { data, isLoading, isPlaceholderData } = useRecentShabads(
    supabase,
    userId,
    ids.slice(0, RECENT_SHELF_FETCH)
  );
  return {
    items: data ?? [],
    // How many are on their way: this phone knows what was played before it has the titles.
    coming: isLoading ? Math.min(ids.length, HOME_RECENT) : 0,
    // Whether an account's list has reached this phone, and whether these are its rows yet.
    recentSettled,
    loaded: !isPlaceholderData,
  };
}

/**
 * The way back in. Small, and under what is new: it is the shelf a listener knows.
 * Nothing at all for somebody who has not played yet. What is playing stays on it,
 * lit and where it was: left out, replaying a shabad from here looked like playing it
 * removed it.
 */
export function RecentShelf() {
  const recent = useRecentShelf();
  const atHome = usePage() === '/';
  const items = useSteadyOrder(recent.items.slice(0, HOME_RECENT), {
    looking: atHome && recent.recentSettled,
    loaded: recent.loaded,
  });
  const currentId = usePlayer((s) => s.current?.id);
  const width = useHalfPage(TILE_GAP);
  if (!items.length && !recent.coming) return null;

  return (
    <View className="gap-3">
      <ShelfHeader title={HOME_COPY.recent.title} href="/recent" />
      <View className="flex-row flex-wrap px-5" style={{ gap: TILE_GAP }}>
        {Array.from({ length: recent.coming }, (_, i) => (
          <View key={i} className="h-[52px] rounded-md bg-muted" style={{ width }} />
        ))}
        {items.map((item, index) => {
          const isCurrent = item.id === currentId;
          return (
            <Pressable
              key={item.id}
              onPress={() =>
                isCurrent ? playerActions.toggle() : playerActions.playList(items, index)
              }
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${item.subtitle ?? item.artist ?? ''}`}
              className="h-[52px] flex-row items-center overflow-hidden rounded-md bg-muted active:bg-accent"
              style={{ width }}
            >
              <PlayableArt item={item} size={52} rounded={0} />
              <View className="min-w-0 flex-1 px-2.5">
                <Text
                  numberOfLines={1}
                  className={
                    isCurrent
                      ? 'text-[13px] font-medium leading-[17px] text-primary'
                      : 'text-[13px] font-medium leading-[17px] text-foreground'
                  }
                >
                  {item.title}
                </Text>
                <Text
                  numberOfLines={1}
                  className="text-[12px] leading-[16px] text-muted-foreground"
                >
                  {item.subtitle ?? item.artist}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A few of what is sung at this hour of the listener's own day. */
export function HourShelf({ visiting, onMore }: { visiting: Visiting | null; onMore: OnMore }) {
  const part = visiting && dayPartAt(visiting.now);
  const currentId = usePlayer((s) => s.current?.id);
  const { data, isPending } = useSungAtHour(supabase, part);
  if (!part || (!isPending && !data?.length)) return null;

  return (
    <View className="gap-1.5">
      <ShelfHeader
        title={HOME_COPY.hour.title}
        note={HOME_COPY.hour.note(part)}
        href={{ pathname: '/time/[part]', params: { part: part.id } }}
      />
      <View className="px-3">
        {data?.map((item, index) => (
          <ShabadRow
            key={item.id}
            item={item}
            view="hour"
            isCurrent={item.id === currentId}
            onPress={() => playerActions.playList(data, index)}
            onMore={onMore}
          />
        )) ?? <ShabadRowSkeletons view="hour" rows={HOME_HOUR} />}
      </View>
    </View>
  );
}

/** More from whoever was played last. */
export function RagiMoreShelf({ visiting }: { visiting: Visiting | null }) {
  const recent = useRecentShelf();
  const { data } = useMoreFromRagi(
    supabase,
    visiting,
    recent.recentSettled && recent.loaded ? recent.items : null
  );
  if (!data?.items.length) return null;

  return (
    <CoverShelf
      title={HOME_COPY.ragi.title(data.ragi.name)}
      items={data.items}
      href={{ pathname: '/ragi/[name]', params: { name: data.ragi.artist } }}
    />
  );
}

export function ManyRagisShelf() {
  const { data } = useManyRagisShelf(supabase);
  // The next card shows past the edge, which is what says there is one.
  const width = Math.min(322, useWindowDimensions().width - PAGE_MARGIN - 44);
  if (!data?.length) return null;

  return (
    <View className="gap-3">
      <ShelfHeader title={HOME_COPY.many.title} note={HOME_COPY.many.note} href="/many-ragis" />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        // On Search the first tap would only put the phone's keyboard down.
        keyboardShouldPersistTaps="handled"
        decelerationRate="fast"
        snapToInterval={width + CARD_GAP}
        contentContainerClassName="px-5"
        contentContainerStyle={{ gap: CARD_GAP }}
      >
        {data.map((shabad) => (
          <ManyRagisCard key={shabad.shabad_id} shabad={shabad} width={width} />
        ))}
      </ScrollView>
    </View>
  );
}

export function RagisShelf() {
  const artists = useArtists(supabase);
  if (!artists.data?.length) return null;

  return (
    <View className="gap-3">
      <ShelfHeader title={HOME_COPY.ragis.title} href="/ragis" />
      <RagiShelf artists={artists.data.slice(0, RAGI_LIMIT)} />
    </View>
  );
}
