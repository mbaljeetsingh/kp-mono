/**
 * Every shabad that several ragis here have sung, the most sung first — as on the web
 * (apps/player/src/routes/many-ragis.tsx).
 */
import { useManyRagis } from '@kp/api';
import { HOME_COPY } from '@kp/core';
import { FlatList, Text, View } from 'react-native';

import { BackButton } from '~/components/BackButton';
import { ManyRagisCard } from '~/components/ManyRagis';
import { Screen } from '~/components/Screen';
import { useMiniPlayerSpace } from '~/lib/mini-player-space';
import { supabase } from '~/lib/supabase';

export default function ManyRagisScreen() {
  const miniPlayerSpace = useMiniPlayerSpace();
  const query = useManyRagis(supabase);
  const shabads = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Screen edges={['top']} className="flex-1 bg-background">
      <FlatList
        data={shabads}
        keyExtractor={(shabad) => String(shabad.shabad_id)}
        // Past the tab bar and the play controls riding above it.
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={miniPlayerSpace}
        contentContainerClassName="gap-3 px-5 pb-4"
        ListHeaderComponent={
          <View className="gap-3 pt-3">
            <BackButton />
            <View className="gap-1">
              <Text
                accessibilityRole="header"
                className="font-display text-[28px] leading-[38px] text-foreground"
              >
                {HOME_COPY.many.title}
              </Text>
              <Text className="text-sm text-muted-foreground">{HOME_COPY.many.note}</Text>
            </View>
          </View>
        }
        renderItem={({ item }) => <ManyRagisCard shabad={item} />}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.6}
        ListEmptyComponent={
          query.isPending ? null : (
            <Text className="py-8 text-sm text-muted-foreground">
              {query.isError
                ? 'Could not load these shabads.'
                : 'No shabad here has many ragis yet.'}
            </Text>
          )
        }
      />
    </Screen>
  );
}
