/**
 * One search for everything: ragis first, then shabads — as the web's
 * (apps/player/src/routes/search.tsx).
 *
 * Ragis come first because a name that matches a ragi is almost always a
 * search for that ragi, and their shabads are one tap further on. They are
 * filtered on the device: the directory is one small cached list, and a round
 * trip per keystroke for it would be the slower way to get the same rows.
 * Their names are roman, so Punjabi keystrokes are never held against them.
 *
 * The ਅ button in the box decides what is typed: roman letters, or GurbaniLipi keys
 * drawn in the GurbaniLipi font, as the read-along's search takes them.
 *
 * Nothing typed yet is a page of its own (SearchEmptyState), which is why the
 * keyboard waits for a tap: it would cover the half of it that is for wandering.
 * That is decided on the box as it stands, not the debounced term, so the shelves
 * leave with the first keystroke and come back the moment the box is cleared.
 */
import { minSearchLength, useArtists, useSearchResults } from '@kp/api';
import type { Playable } from '@kp/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useDebounceValue } from 'usehooks-ts';

import { AppHeader } from '~/components/AppHeader';
import { MarkedLine } from '~/components/MarkedLine';
import { OfflineNotice } from '~/components/OfflineNotice';
import { RagiShelf } from '~/components/RagiShelf';
import { Screen } from '~/components/Screen';
import { SearchEmptyState } from '~/components/SearchEmptyState';
import { DOCKED_KEYS_SPACE, ShabadInput } from '~/components/ShabadInput';
import { ShabadRow } from '~/components/ShabadRow';
import { ShabadRowSkeletons } from '~/components/ShabadRowSkeletons';
import { useMiniPlayerSpace } from '~/lib/mini-player-space';
import { useRecentSearches } from '~/lib/recent-searches';
import { useSearchKeys } from '~/lib/search-keys';
import { useSearchScript } from '~/lib/search-script';
import { useShabadActions } from '~/lib/use-shabad-actions';
import { useIsOnline } from '~/lib/network';
import { playerActions, usePlayer } from '~/lib/player';
import { supabase } from '~/lib/supabase';
import { cn } from '~/lib/utils';

const RAGI_LIMIT = 8;

export default function SearchScreen() {
  const miniPlayerSpace = useMiniPlayerSpace();
  const { onMore, sheet } = useShabadActions();
  const term = useSearchKeys((s) => s.term);
  const setTerm = useSearchKeys((s) => s.setTerm);
  const keysOpen = useSearchKeys((s) => s.keysOpen);
  const setKeysOpen = useSearchKeys((s) => s.setKeysOpen);
  const setKeysAvailable = useSearchKeys((s) => s.setKeysAvailable);
  const [focused, setFocused] = useState(false);
  const [debounced] = useDebounceValue(term, 120);
  const [script, setScript] = useSearchScript();
  const { results: query, items, headings } = useSearchResults(supabase, debounced, script);
  const artists = useArtists(supabase);
  const currentId = usePlayer((s) => s.current?.id);
  const online = useIsOnline();
  const { save } = useRecentSearches();
  const keysAvailable = focused && online && script === 'pa';

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );
  useEffect(() => {
    setKeysAvailable(keysAvailable);
    // They are drawn outside this screen, so nothing else takes them down with it.
    return () => setKeysAvailable(false);
  }, [keysAvailable, setKeysAvailable]);

  if (!online) return <OfflineNotice />;

  const typed = term.trim();
  const trimmed = debounced.trim();
  const min = minSearchLength(script);
  const ready = trimmed.length >= min;
  const firstGrouped = items.findIndex((item) => headings.has(item.id));
  const needle = trimmed.toLowerCase();
  const ragis =
    ready && script === 'en'
      ? (artists.data ?? [])
          .filter((a) => (a.display_name ?? a.name).toLowerCase().includes(needle))
          .slice(0, RAGI_LIMIT)
      : [];

  return (
    <Screen edges={['top']} className="flex-1 bg-background">
      <View className="gap-3 px-5 pb-2 pt-3">
        {/* The keys sit above any sheet on iOS, so a touch here, as in the results,
            puts them down before one opens. */}
        <View onTouchStart={() => setKeysOpen(false)}>
          <AppHeader />
        </View>
        <ShabadInput
          value={term}
          onChangeText={setTerm}
          script={script}
          onScriptChange={setScript}
          placeholder={script === 'pa' ? 'ਪਹਿਲੇ ਅੱਖਰ ਲਿਖੋ…' : 'Shabad first letters or ragi…'}
          onPress={() => setKeysOpen(true)}
          onSubmit={() => save(term)}
        />
      </View>

      {/* Takes what is left, so the results end where the keys begin. A touch
          here puts the keys down, as one outside the phone's keyboard would. */}
      <View className="flex-1" onTouchStart={() => setKeysOpen(false)}>
        {/* Said rather than left blank: a search box that does nothing for one
          character reads as broken. */}
        {!typed ? (
          <SearchEmptyState onSearch={setTerm} />
        ) : typed.length < min ? (
          <Text className="px-5 py-2 text-sm text-muted-foreground">
            Type at least {min} characters.
          </Text>
        ) : !ready ? null : (
          <FlatList
            data={items}
            keyExtractor={(item: Playable) => item.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            // Reading the results takes the letters away, as it does the phone's keyboard.
            onScrollBeginDrag={() => setKeysOpen(false)}
            // Past the tab bar and the play controls riding above it.
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={miniPlayerSpace}
            contentContainerClassName="pb-4"
            ListHeaderComponent={
              <View className="gap-2 pb-1 pt-2">
                {ragis.length ? (
                  <>
                    <Text className="px-5 text-sm font-medium text-foreground">Ragis</Text>
                    <RagiShelf artists={ragis} onPick={() => save(trimmed)} />
                  </>
                ) : null}
                <Text className="px-5 pt-2 text-sm font-medium text-foreground">Shabads</Text>
                {query.isRefetchError ? (
                  <Text className="px-5 text-sm text-muted-foreground">
                    Could not refresh these results.
                  </Text>
                ) : null}
              </View>
            }
            renderItem={({ item, index }) => {
              const next = items[index + 1];
              const heading = headings.get(item.id);
              const row = (
                <ShabadRow
                  item={item}
                  isCurrent={item.id === currentId}
                  onPress={() => {
                    playerActions.playList(items, index);
                    save(trimmed);
                  }}
                  onMore={onMore}
                />
              );
              return (
                <View className="px-2">
                  {heading ? (
                    <Text className="px-2 pb-0.5 pt-3 text-sm text-muted-foreground">
                      <MarkedLine parts={heading} />
                    </Text>
                  ) : null}
                  {firstGrouped >= 0 && index >= firstGrouped ? (
                    // Lines from the heading to each row, not a card around them: rows
                    // have their own pressed and playing backgrounds, which a card fights.
                    <View className="relative pl-4">
                      <View
                        className={cn(
                          'absolute -top-0.5 left-2 w-px bg-input',
                          !next || headings.has(next.id) ? 'bottom-1/2' : 'bottom-0'
                        )}
                      />
                      <View className="absolute left-2 top-1/2 h-px w-2 bg-input" />
                      {row}
                    </View>
                  ) : (
                    row
                  )}
                </View>
              );
            }}
            onEndReached={() => {
              if (query.hasNextPage && !query.isPlaceholderData && !query.isFetchingNextPage)
                void query.fetchNextPage();
            }}
            onEndReachedThreshold={0.6}
            ListFooterComponent={
              query.isFetchNextPageError ? (
                <Pressable
                  onPress={() => void query.fetchNextPage()}
                  accessibilityRole="button"
                  className="px-5 py-3 active:opacity-60"
                >
                  <Text className="text-sm text-muted-foreground">
                    Could not load more. Tap to try again.
                  </Text>
                </Pressable>
              ) : null
            }
            ListEmptyComponent={
              // Pending, not loading: a request held for a connection is not loading, and
              // this empty text over it would say the list has nothing in it.
              query.isLoading ? (
                <View className="px-2">
                  <ShabadRowSkeletons />
                </View>
              ) : query.isPending ? null : (
                <View className="gap-1 px-5 py-6">
                  <Text className="text-sm text-foreground">
                    {query.isError
                      ? 'Could not search just now.'
                      : // Punjabi's term is GurbaniLipi keystrokes, which read as nonsense here.
                        script === 'pa'
                        ? 'Nothing matches.'
                        : `Nothing matches “${trimmed}”.`}
                  </Text>
                  <Text className="text-sm text-muted-foreground">
                    Most of the archive is still untagged — it may simply not be findable yet.
                  </Text>
                </View>
              )
            }
          />
        )}
      </View>

      {keysAvailable && keysOpen ? <View style={{ height: DOCKED_KEYS_SPACE }} /> : null}
      {sheet}
    </Screen>
  );
}
