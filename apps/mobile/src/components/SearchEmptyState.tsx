/**
 * Search before anything is typed, as the web's: the listener's recent searches, then
 * the archive to wander through, by the time of day, by shabad and by ragi.
 *
 * It scrolls in whatever the screen leaves it, so the Gurmukhi keys cover nothing
 * that cannot be reached, and it gets the room back when they close.
 */
import { History, X } from 'lucide-react-native';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { DayParts } from '~/components/DayParts';
import { ManyRagisShelf, RagisShelf } from '~/components/Shelves';
import { useMiniPlayerSpace } from '~/lib/mini-player-space';
import { useRecentSearches } from '~/lib/recent-searches';
import { useSearchKeys } from '~/lib/search-keys';
import { useSearchScript } from '~/lib/search-script';
import { useColors } from '~/lib/theme';
import { cn } from '~/lib/utils';

export function SearchEmptyState({ onSearch }: { onSearch: (term: string) => void }) {
  const miniPlayerSpace = useMiniPlayerSpace();
  const setKeysOpen = useSearchKeys((s) => s.setKeysOpen);

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      // As the results: reading takes the letters away, as it does the phone's keyboard.
      onScrollBeginDrag={() => setKeysOpen(false)}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={miniPlayerSpace}
      contentContainerClassName="gap-6 pb-6 pt-2"
    >
      <RecentSearches onSearch={onSearch} />
      <DayParts />
      <ManyRagisShelf />
      <RagisShelf />
    </ScrollView>
  );
}

function RecentSearches({ onSearch }: { onSearch: (term: string) => void }) {
  const colors = useColors();
  const { terms, remove } = useRecentSearches();
  const [script] = useSearchScript();
  if (!terms.length) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel="Recent searches"
      contentContainerClassName="gap-2 px-5"
    >
      {terms.map((term) => (
        <View key={term} className="h-9 flex-row items-center rounded-full bg-accent pl-3 pr-1">
          <Pressable
            onPress={() => onSearch(term)}
            accessibilityRole="button"
            className="h-full flex-row items-center gap-1.5 active:opacity-60"
          >
            <History size={14} color={colors.mutedForeground} />
            {/* The nudge: GurbaniLipi's letters sit 2pt above the middle of their line. */}
            <Text
              numberOfLines={1}
              className={cn(
                'text-sm text-foreground',
                script === 'pa' && 'translate-y-0.5 font-gurmukhi text-base leading-6'
              )}
            >
              {term}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => remove(term)}
            accessibilityRole="button"
            // A Punjabi term is GurbaniLipi keys: a screen reader would spell out nonsense.
            accessibilityLabel={script === 'pa' ? 'Remove this search' : `Remove ${term}`}
            hitSlop={4}
            className="size-7 items-center justify-center active:opacity-60"
          >
            <X size={12} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}
