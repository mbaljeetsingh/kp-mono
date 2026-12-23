/**
 * One shabad, and every ragi here who has sung it — as on the web
 * (apps/player/src/routes/shabad.tsx).
 */
import { useShabadLine, useShabadRecordings } from '@kp/api';
import { canQuickListen, knownBy } from '@kp/core';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { BackButton } from '~/components/BackButton';
import { PageButtons } from '~/components/PageButtons';
import { Screen } from '~/components/Screen';
import { ShabadRow } from '~/components/ShabadRow';
import { ShabadRowSkeletons } from '~/components/ShabadRowSkeletons';
import { BANIDB_BASE } from '~/lib/links';
import { useMiniPlayerSpace } from '~/lib/mini-player-space';
import { playerActions, usePlayer } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { supabase } from '~/lib/supabase';
import { useColors } from '~/lib/theme';
import { useShabadActions } from '~/lib/use-shabad-actions';

export default function ShabadScreen() {
  const colors = useColors();
  const miniPlayerSpace = useMiniPlayerSpace();
  const { onMore, sheet } = useShabadActions();
  const shabadId = Number(useLocalSearchParams<{ id: string }>().id) || null;
  const query = useShabadRecordings(supabase, shabadId);
  const quick = useStartQuickListen();
  const currentId = usePlayer((s) => s.current?.id);
  const recordings = query.data ?? [];
  const known = knownBy(recordings);
  const { translation, source } = useShabadLine(BANIDB_BASE, shabadId, known?.mainVerseId);

  return (
    <Screen edges={['top']} className="flex-1 bg-background">
      <FlatList
        data={recordings}
        keyExtractor={(item) => item.id}
        // Past the tab bar and the play controls riding above it.
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={miniPlayerSpace}
        contentContainerClassName="px-2 pb-4"
        ListHeaderComponent={
          <View className="gap-3 px-3 pb-2 pt-3">
            <BackButton />
            {known ? (
              <>
                <View className="overflow-hidden rounded-xl py-4 pl-[22px] pr-[18px]">
                  <LinearGradient
                    colors={[colors.verseActiveFrom, colors.verseActiveTo]}
                    start={{ x: 0, y: 0.4 }}
                    end={{ x: 1, y: 0.6 }}
                    style={StyleSheet.absoluteFill}
                  />
                  <View className="absolute inset-y-0 left-0 w-1 bg-highlight" />
                  <Text
                    accessibilityRole="header"
                    accessibilityLanguage={known.titleGurmukhi ? 'pa' : undefined}
                    className="font-gurbani-semibold text-[26px] leading-[40px] text-verse"
                  >
                    {known.titleGurmukhi ?? known.title}
                  </Text>
                  {/* The translation when BaniDB has it, and the line in English letters
                      until then. */}
                  <Text className="mt-1.5 text-[15px] leading-[21px] text-foreground">
                    {translation ?? known.title}
                  </Text>
                  {source ? (
                    <Text className="mt-2 text-[13px] text-muted-foreground">{source}</Text>
                  ) : null}
                </View>
                <PageButtons
                  label={recordings.length > 1 ? `Play all ${recordings.length}` : 'Play'}
                  onPlay={() => playerActions.playList(recordings, 0)}
                  onQuickListen={
                    canQuickListen(recordings) ? () => quick.open({ shabadId }) : undefined
                  }
                  pending={quick.pending}
                />
              </>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <ShabadRow
            item={item}
            view="recording"
            isCurrent={item.id === currentId}
            onPress={() => playerActions.playList(recordings, index)}
            onMore={onMore}
          />
        )}
        ListEmptyComponent={
          // Pending, not loading: a request held for a connection is not loading, and
          // this empty text over it would say the list has nothing in it.
          query.isLoading ? (
            <ShabadRowSkeletons view="recording" />
          ) : query.isPending ? null : (
            <Text className="px-3 py-8 text-sm text-muted-foreground">
              {query.isError
                ? 'Could not load this shabad.'
                : 'Nobody here has sung this shabad yet.'}
            </Text>
          )
        }
      />
      {sheet}
    </Screen>
  );
}
