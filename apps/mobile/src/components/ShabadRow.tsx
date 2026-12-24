/**
 * One rendition in a list.
 *
 * `isCurrent` and `playing` come from the parent: fifty rows each subscribing
 * to the player is fifty subscriptions re-evaluated ten times a second.
 */
import { segmentTotal, sungOn, sungTime, type Playable } from '@kp/core';
import { Heart, MoreHorizontal } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { ArtTile, PlayableArt } from '~/components/ArtTile';
import { PressableScale } from '~/components/PressableScale';
import { ShabadTitle } from '~/components/ShabadTitle';
import { playerActions } from '~/lib/player';
import { useSession } from '~/lib/session';
import { artistPhotoUrl } from '~/lib/supabase';
import { useColors } from '~/lib/theme';

/**
 * What a row is about: the shabad and its length, the shabad and the time of day it
 * was sung, or, on a page about one shabad, the ragi and when they sang it.
 */
export type RowView = 'shabad' | 'hour' | 'recording';

/**
 * Text kept but unseen, so the row is exactly its loaded height. Lines sit flush
 * against each other, so the bars are squeezed where only the eye sees it, which
 * is what parts them without moving the layout.
 */
const LOADING_BAR = 'scale-y-75 overflow-hidden rounded bg-accent text-transparent';
const LOADING_TEXT = `${LOADING_BAR} self-start`;

const LOADING_ICON = 'size-[18px] rounded-md bg-accent';

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function ShabadRow({
  item,
  isCurrent,
  view = 'shabad',
  onPress,
  onMore,
  loading = false,
}: {
  item: Playable;
  isCurrent: boolean;
  view?: RowView;
  onPress: () => void;
  onMore?: (item: Playable) => void;
  /** Grey bars in this row's own layout; see ShabadRowSkeletons. */
  loading?: boolean;
}) {
  const colors = useColors();
  const { favorites } = useSession();
  const length = segmentTotal(item, 0);
  const saved = favorites.has(item.id);
  const ragi = item.subtitle ?? item.artist;
  const recording = view === 'recording';
  // Labels say what sets this row apart from the next.
  const name = recording && ragi ? ragi : item.title;
  const text = loading ? LOADING_TEXT : isCurrent ? 'text-primary' : 'text-foreground';
  const time = view === 'hour' && item.sungSec !== undefined ? sungTime(item.sungSec) : null;
  // Nothing for a recording the archive has no date for.
  const under = recording ? sungOn(item) : [ragi, item.raag].filter(Boolean).join(' · ');

  return (
    <PressableScale
      // The row already playing pauses and resumes, as on the web — starting
      // it again from the top is never what a tap on it means.
      onPress={isCurrent ? playerActions.toggle : onPress}
      // A whole row, so it moves less than a button would.
      scaleTo={0.985}
      className={
        isCurrent
          ? 'flex-row items-center gap-3 rounded-xl bg-card px-2 py-2 active:bg-accent'
          : 'flex-row items-center gap-3 rounded-xl px-2 py-2 active:bg-card'
      }
    >
      {loading ? (
        <View
          className={`size-[52px] bg-accent ${recording ? 'rounded-full' : 'rounded-[10px]'}`}
        />
      ) : recording ? (
        <ArtTile name={name} src={artistPhotoUrl(item.artistPhoto)} size={52} rounded={26} />
      ) : (
        <PlayableArt item={item} size={52} rounded={10} />
      )}

      <View className="min-w-0 flex-1">
        {recording ? (
          <Text numberOfLines={1} className={`text-[15px] leading-[20px] ${text}`}>
            {name}
          </Text>
        ) : (
          <ShabadTitle item={item} className={text} />
        )}
        {/* Left out rather than empty: an empty Text keeps its height, and the name
            above it sat high in the row. */}
        {under ? (
          <Text
            numberOfLines={1}
            className={`text-[12.5px] leading-[17px] ${loading ? LOADING_TEXT : 'text-muted-foreground'}`}
          >
            {under}
          </Text>
        ) : null}
      </View>

      {/* Zero means untagged — a whole file whose length nobody knows until it
          loads, so showing 0:00 would be a lie. */}
      {time || length > 0 ? (
        <Text
          className={`text-xs tabular-nums ${loading ? LOADING_BAR : 'text-subtle-foreground'}`}
        >
          {time ?? clock(length)}
        </Text>
      ) : null}

      {/* Saving without the ⋯ sheet, as the web's rows do. */}
      <Pressable
        onPress={() => favorites.toggle(item.id)}
        accessibilityLabel={saved ? `Remove ${name} from saved` : `Save ${name}`}
        hitSlop={6}
        className="size-8 items-center justify-center"
      >
        {loading ? (
          <View className={LOADING_ICON} />
        ) : (
          <Heart
            size={16}
            color={saved ? colors.primary : colors.subtleForeground}
            fill={saved ? colors.primary : 'transparent'}
          />
        )}
      </Pressable>

      {onMore ? (
        <Pressable
          onPress={() => onMore(item)}
          accessibilityLabel={`More for ${name}`}
          hitSlop={8}
          className="size-8 items-center justify-center"
        >
          {loading ? (
            <View className={LOADING_ICON} />
          ) : (
            <MoreHorizontal size={18} color={colors.subtleForeground} />
          )}
        </Pressable>
      ) : null}
    </PressableScale>
  );
}
