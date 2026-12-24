/**
 * A shabad as a cover: its line, on the shabad's own colour — as the web's
 * (apps/player/src/components/Cover.tsx).
 *
 * The archive has no cover art, and the line is better than any: it is what a
 * shabad is known by. The ragi comes second, under it.
 */
import { COVER_TEXT_SIZE, type Playable } from '@kp/core';
import type { Href } from 'expo-router';
import { Pause, Play } from 'lucide-react-native';
import { ScrollView, Text, View } from 'react-native';

import { ArtTile, ShabadBackdrop } from '~/components/ArtTile';
import { PressableScale } from '~/components/PressableScale';
import { useSlowLoad } from '~/components/ShabadRowSkeletons';
import { ShelfHeader } from '~/components/Shelf';
import { playerActions, usePlayer } from '~/lib/player';
import { artistPhotoUrl } from '~/lib/supabase';
import { cn } from '~/lib/utils';

const SIZE = 148;
const TEXT_SIZE = SIZE * COVER_TEXT_SIZE;

function Cover({
  item,
  isCurrent,
  playing,
  onPress,
}: {
  item: Playable;
  isCurrent: boolean;
  playing: boolean;
  onPress: () => void;
}) {
  const line = item.titleGurmukhi ?? item.title;
  const ragi = item.subtitle ?? item.artist ?? '';
  const Icon = playing ? Pause : Play;

  return (
    <PressableScale
      onPress={isCurrent ? playerActions.toggle : onPress}
      accessibilityRole="button"
      accessibilityLabel={`${isCurrent && playing ? 'Pause' : 'Play'} ${item.title}, ${ragi}`}
      style={{ width: SIZE }}
    >
      <View
        className="justify-end overflow-hidden rounded-lg p-3"
        style={{ width: SIZE, height: SIZE }}
      >
        <ShabadBackdrop item={item} />
        {/* Not scaled with the phone's text: it is drawn to fit the cover. */}
        <Text
          allowFontScaling={false}
          className="font-gurbani-semibold text-white"
          style={{ fontSize: TEXT_SIZE, lineHeight: TEXT_SIZE * 1.5 }}
        >
          {line}
        </Text>
        {isCurrent ? (
          <View className="absolute right-2.5 top-2.5 size-[32px] items-center justify-center rounded-full bg-black/40">
            <Icon size={14} color="#fff" fill="#fff" />
          </View>
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        className={cn(
          'mt-2 text-[13.5px] font-medium leading-[18px]',
          isCurrent ? 'text-primary' : 'text-foreground'
        )}
      >
        {item.title}
      </Text>
      <View className="mt-0.5 flex-row items-center gap-1.5">
        <ArtTile name={ragi} src={artistPhotoUrl(item.artistPhoto)} size={18} rounded={9} />
        <Text
          numberOfLines={1}
          className="flex-1 text-[12.5px] leading-[18px] text-muted-foreground"
        >
          {ragi}
        </Text>
      </View>
    </PressableScale>
  );
}

/** A row of them. Playing one queues the rest of the row behind it. */
export function CoverShelf({
  title,
  note,
  href,
  items,
  loading,
}: {
  title: string;
  note?: string | null;
  href: Href;
  items: readonly Playable[];
  /** Holds the row's place, so what is under it does not jump. */
  loading?: boolean;
}) {
  const currentId = usePlayer((s) => s.current?.id);
  const playing = usePlayer((s) => s.playing);

  return (
    <View className="gap-3">
      <ShelfHeader title={title} note={note} href={href} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-3 px-5"
      >
        {loading ? (
          <CoverSkeletons />
        ) : (
          items.map((item, index) => (
            <Cover
              key={item.id}
              item={item}
              isCurrent={item.id === currentId}
              playing={playing}
              onPress={() => playerActions.playList([...items], index)}
            />
          ))
        )}
      </ScrollView>
    </View>
  );
}

function CoverSkeletons() {
  const slow = useSlowLoad();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn(
        'flex-row gap-3',
        'will-change-animation',
        slow ? 'animate-pulse' : 'opacity-0'
      )}
    >
      {[0, 1, 2].map((i) => (
        // The heights are the cover's, its title's and its ragi's.
        <View key={i} style={{ width: SIZE }}>
          <View className="rounded-lg bg-muted" style={{ height: SIZE }} />
          <View className="mb-[3px] mt-[11px] h-3 w-4/5 rounded bg-muted" />
          <View className="mb-[3px] mt-[5px] h-3 w-3/5 rounded bg-muted" />
        </View>
      ))}
    </View>
  );
}
