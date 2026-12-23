/**
 * Everything sung in one part of the day at Sri Harimandir Sahib — as on the web
 * (apps/player/src/routes/time.tsx).
 */
import { useShabadsSungIn } from '@kp/api';
import { canQuickListen, counted, dayPartById } from '@kp/core';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { FlatList, Text, View } from 'react-native';

import { BackButton } from '~/components/BackButton';
import { DayPartBackdrop } from '~/components/DayParts';
import { PageButtons } from '~/components/PageButtons';
import { Screen } from '~/components/Screen';
import { ShabadRow } from '~/components/ShabadRow';
import { ShabadRowSkeletons } from '~/components/ShabadRowSkeletons';
import { useMiniPlayerSpace } from '~/lib/mini-player-space';
import { playerActions, usePlayer } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { supabase } from '~/lib/supabase';
import { useShabadActions } from '~/lib/use-shabad-actions';

export default function TimeScreen() {
  const miniPlayerSpace = useMiniPlayerSpace();
  const { onMore, sheet } = useShabadActions();
  const part = dayPartById(useLocalSearchParams<{ part: string }>().part);
  const query = useShabadsSungIn(supabase, part);
  const quick = useStartQuickListen();
  const currentId = usePlayer((s) => s.current?.id);

  // Only a link can say something that is not a part of the day.
  if (!part) return <Redirect href="/" />;

  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const total = query.data?.pages[0]?.total;

  return (
    <Screen edges={['top']} className="flex-1 bg-background">
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        // Past the tab bar and the play controls riding above it.
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={miniPlayerSpace}
        contentContainerClassName="px-2 pb-4"
        ListHeaderComponent={
          <View className="gap-3 px-3 pb-2 pt-3">
            <BackButton />
            <View className="overflow-hidden rounded-2xl px-5 py-4">
              <DayPartBackdrop part={part} iconSize={160} right={-20} bottom={-36} opacity={0.15} />
              <Text
                accessibilityLanguage="pa"
                className="font-gurbani-semibold text-[34px] leading-[52px] text-white"
              >
                {part.gurmukhi}
              </Text>
              <Text
                accessibilityRole="header"
                className="font-display text-[26px] leading-[30px] text-white"
              >
                {part.name}
              </Text>
              <Text className="mt-1 text-[14px] leading-[18px] text-white/90">
                {part.hours}
                {total === undefined ? '' : ` · ${counted(total, 'shabad')}`}
              </Text>
            </View>
            {items.length ? (
              <PageButtons
                label="Play"
                onPlay={() => playerActions.playList(items, 0)}
                // Until all of it is here, what is here cannot say there are too few ragis.
                onQuickListen={
                  query.hasNextPage || canQuickListen(items)
                    ? () => quick.open({ part })
                    : undefined
                }
                pending={quick.pending}
              />
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <ShabadRow
            item={item}
            view="hour"
            isCurrent={item.id === currentId}
            onPress={() => playerActions.playList(items, index)}
            onMore={onMore}
          />
        )}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.6}
        ListEmptyComponent={
          // Pending, not loading: a request held for a connection is not loading, and
          // this empty text over it would say the list has nothing in it.
          query.isLoading ? (
            <ShabadRowSkeletons view="hour" />
          ) : query.isPending ? null : (
            <Text className="px-3 py-8 text-sm text-muted-foreground">
              {query.isError
                ? 'Could not load these shabads.'
                : 'Nothing sung at this hour is here yet.'}
            </Text>
          )
        }
      />
      {sheet}
    </Screen>
  );
}
