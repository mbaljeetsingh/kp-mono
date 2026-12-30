/**
 * Quick listen: one line each from ten ragis, then the ten to choose from — as the
 * web's (apps/player/src/routes/quick-listen.tsx).
 *
 * What a line is and when it ends are @kp/core's quick-listen.ts, and the run is the
 * player's, so this screen only draws it. The button that opened it has already
 * started it (useStartQuickListen).
 *
 * A modal, like the full player, and while it runs its card is the player. Once it is
 * over it is a list like any other, with the play controls back under it.
 */
import { closeQuickListen, useOpeningLine } from '@kp/api';
import {
  clock,
  dayPartById,
  elapsedIn,
  HOME_COPY,
  inFull,
  LINE_CARD_TEXT_SIZE,
  progressPct,
  segmentTotal,
  type Playable,
} from '@kp/core';
import { LOAD_FAILED } from '@kp/playback';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AudioLines, Heart, Pause, Play, SkipForward, X } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtTile, PlayableArt, ShabadBackdrop } from '~/components/ArtTile';
import { MiniPlayerCard } from '~/components/MiniPlayer';
import { PressableScale } from '~/components/PressableScale';
import { Screen } from '~/components/Screen';
import { ShabadRow, type RowView } from '~/components/ShabadRow';
import { PAGE_MARGIN } from '~/components/Shelf';
import { BANIDB_BASE } from '~/lib/links';
import { playerActions, playerStore, usePlayer } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { useSession } from '~/lib/session';
import { artistPhotoUrl } from '~/lib/supabase';
import { useColors } from '~/lib/theme';
import { useShabadActions } from '~/lib/use-shabad-actions';

export default function QuickListenScreen() {
  const { part, shabad } = useLocalSearchParams<{ part?: string; shabad?: string }>();
  const { start, pending } = useStartQuickListen();
  const insets = useSafeAreaInsets();
  const quick = usePlayer((s) => s.quick);
  const loaded = usePlayer((s) => s.current !== null);
  const again = () => start({ part: dayPartById(part), shabadId: Number(shabad) || null });

  // However it is left: the X, a swipe down, Android's back button.
  useEffect(() => () => closeQuickListen(playerStore), []);

  if (quick && !quick.done) return <Running />;

  if (quick) {
    return (
      <Heard
        shabads={[...quick.heard]}
        view={shabad ? 'recording' : 'shabad'}
        // One shabad has only the ragis it has, and they have just been heard.
        onMore={shabad ? undefined : again}
        pending={pending}
      />
    );
  }

  return (
    <Frame title={HOME_COPY.quick.title}>
      <View className="flex-1 gap-2.5 px-5" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
        <View className="flex-1 items-center justify-center gap-6 rounded-2xl bg-muted px-8">
          <Text className="max-w-xs text-center text-[16px] leading-[23px] text-muted-foreground">
            {HOME_COPY.quick.about}
          </Text>
          <PrimaryButton label="Start" icon="play" onPress={again} pending={pending} />
        </View>
        {/* What was on plays until the first line is here, or for good if none comes. */}
        {loaded ? <MiniPlayerCard /> : null}
      </View>
    </Frame>
  );
}

/** An iPhone's sheet starts under the status bar; Android's modal fills the screen. */
const EDGES = Platform.OS === 'ios' ? [] : (['top'] as const);

function Frame({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <Screen edges={[...EDGES]} className="bg-background">
      <View className="flex-row items-center px-5 pb-3.5 pt-4">
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          className="size-[36px] items-center justify-center rounded-full bg-muted active:bg-accent"
        >
          <X size={20} color={colors.foreground} />
        </Pressable>
        <View className="flex-1 items-center">
          <Text
            accessibilityRole="header"
            className="text-[16px] font-semibold leading-[20px] text-foreground"
          >
            {title}
          </Text>
          {note ? (
            <Text className="text-[12.5px] leading-[16px] text-muted-foreground">{note}</Text>
          ) : null}
        </View>
        {/* As wide as the button, so the title is in the middle of the screen. */}
        <View className="w-[36px]" />
      </View>
      {children}
    </Screen>
  );
}

function PrimaryButton({
  label,
  icon,
  onPress,
  pending,
}: {
  label: string;
  icon: 'play' | 'lines';
  onPress: () => void;
  pending: boolean;
}) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={pending}
      accessibilityRole="button"
      className="h-[54px] flex-row items-center justify-center gap-2 rounded-full bg-primary px-8"
    >
      {pending ? (
        <ActivityIndicator size="small" color={colors.primaryForeground} />
      ) : icon === 'play' ? (
        <Play size={16} color={colors.primaryForeground} fill={colors.primaryForeground} />
      ) : (
        <AudioLines size={20} color={colors.primaryForeground} />
      )}
      <Text className="text-[16px] font-semibold text-primary-foreground">{label}</Text>
    </PressableScale>
  );
}

/** The end of one, or as far as it got: what was heard, to play in full. */
function Heard({
  shabads,
  view,
  onMore,
  pending,
}: {
  shabads: Playable[];
  view: RowView;
  onMore?: () => void;
  pending: boolean;
}) {
  const insets = useSafeAreaInsets();
  const actions = useShabadActions();
  const currentId = usePlayer((s) => s.current?.id);

  return (
    <Frame title={HOME_COPY.quick.heard} note="Tap one to play it in full">
      <FlatList
        data={shabads}
        keyExtractor={(item) => item.id}
        contentContainerClassName="px-2 pb-2"
        renderItem={({ item, index }) => (
          <ShabadRow
            item={item}
            view={view}
            isCurrent={item.id === currentId}
            onPress={() => playerActions.playList(shabads, index)}
            onMore={actions.onMore}
          />
        )}
      />
      <View className="gap-2.5 px-5 pt-2" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
        {onMore ? (
          <PrimaryButton
            label={HOME_COPY.quick.more}
            icon="lines"
            onPress={onMore}
            pending={pending}
          />
        ) : null}
        <MiniPlayerCard />
      </View>
      {actions.sheet}
    </Frame>
  );
}

/**
 * As wide as the column gets. The line grows with its card and the card's height
 * stops at 420, so on anything wider a line of four rows would run out of it.
 */
const COLUMN_WIDTH = 575;

function Running() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { favorites } = useSession();
  const item = usePlayer((s) => s.current);
  const items = usePlayer((s) => s.items);
  const index = usePlayer((s) => s.index);
  const line = useOpeningLine(BANIDB_BASE, item);
  if (!item) return null;

  const ragi = item.subtitle ?? item.artist ?? '';
  const next = items[index + 1];
  const saved = favorites.has(item.id);

  return (
    <Frame title={HOME_COPY.quick.title} note={`${index + 1} of ${items.length}`}>
      {/* It fits, and scrolls only where it cannot: a small phone, or large text. */}
      <ScrollView
        alwaysBounceVertical={false}
        contentContainerClassName="w-full grow self-center px-5"
        contentContainerStyle={{
          maxWidth: COLUMN_WIDTH,
          paddingBottom: next ? PAGE_MARGIN : insets.bottom + 20,
        }}
      >
        <LineCard item={item} line={line.text} index={index} total={items.length} />

        {/* Two lines are held for it, so the buttons stay where the thumb left them. */}
        <Text
          numberOfLines={3}
          className="mt-3.5 min-h-[46px] text-[16px] leading-[23px] text-muted-foreground"
        >
          {line.translation}
        </Text>

        <View className="mt-3.5 flex-row items-center gap-3">
          <ArtTile name={ragi} src={artistPhotoUrl(item.artistPhoto)} size={48} rounded={24} />
          <View className="min-w-0 flex-1">
            <Text
              numberOfLines={1}
              className="text-[16px] font-semibold leading-[21px] text-foreground"
            >
              {ragi}
            </Text>
            <Text
              numberOfLines={1}
              className="min-h-[17px] text-[13px] leading-[17px] text-muted-foreground"
            >
              {line.source}
            </Text>
          </View>
        </View>

        <View className="mt-4 flex-row items-center gap-3">
          <PressableScale
            onPress={() => favorites.toggle(item.id)}
            accessibilityRole="button"
            accessibilityLabel={saved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
            scaleTo={0.92}
            className="size-[54px] items-center justify-center rounded-full bg-muted"
          >
            <Heart
              size={24}
              color={saved ? colors.primary : colors.foreground}
              fill={saved ? colors.primary : 'transparent'}
            />
          </PressableScale>
          <PressableScale
            onPress={() => {
              playerActions.playInFull();
              // From here it is an ordinary shabad, and this is where one is listened to.
              router.replace('/now-playing');
            }}
            accessibilityRole="button"
            className="h-[54px] min-w-0 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-primary px-3"
          >
            <Play size={16} color={colors.primaryForeground} fill={colors.primaryForeground} />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              className="shrink text-[16px] font-semibold text-primary-foreground"
            >
              Play in full{' '}
              <Text className="text-[14px] font-normal tabular-nums text-primary-foreground/75">
                {clock(segmentTotal(inFull(item), 0))}
              </Text>
            </Text>
          </PressableScale>
          <PressableScale
            onPress={playerActions.next}
            accessibilityRole="button"
            accessibilityLabel={next ? 'Next' : 'Finish'}
            scaleTo={0.92}
            className="size-[54px] items-center justify-center rounded-full bg-muted"
          >
            <SkipForward size={24} color={colors.foreground} fill={colors.foreground} />
          </PressableScale>
        </View>
      </ScrollView>
      {next ? <NextUp item={next} /> : null}
    </Frame>
  );
}

/** The line itself, on its shabad's colour. A tap anywhere on it pauses. */
function LineCard({
  item,
  line,
  index,
  total,
}: {
  item: Playable;
  /** Null while BaniDB is being asked for it. */
  line: string | null;
  index: number;
  total: number;
}) {
  const playing = usePlayer((s) => s.playing);
  const starting = usePlayer((s) => s.starting !== null);
  // Its own width once it is laid out: on a tablet a modal is narrower than the window.
  const [width, setWidth] = useState(
    Math.min(useWindowDimensions().width, COLUMN_WIDTH) - PAGE_MARGIN * 2
  );
  const fontSize = width * LINE_CARD_TEXT_SIZE;
  const Icon = playing ? Pause : Play;

  return (
    <Pressable
      // The mark in its corner is the button VoiceOver finds.
      accessible={false}
      onPress={playerActions.toggle}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      // Grows from what is in it, so a long line gets its room before the page scrolls.
      className="max-h-[420px] min-h-[240px] grow overflow-hidden rounded-2xl p-5 pb-4"
    >
      <ShabadBackdrop item={item} />
      <Marks index={index} total={total} />
      <View className="grow justify-center py-2">
        {/* Not scaled with the phone's text: it is drawn to fill the card. */}
        <Text
          allowFontScaling={false}
          accessibilityLanguage={item.titleGurmukhi ? 'pa' : undefined}
          className="font-gurbani-semibold text-white"
          style={{ fontSize, lineHeight: fontSize * 1.55 }}
        >
          {line}
        </Text>
      </View>
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={playerActions.toggle}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          hitSlop={10}
        >
          {starting ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Icon size={24} color="#fff" fill="#fff" />
          )}
        </Pressable>
        <LineClock />
      </View>
    </Pressable>
  );
}

/** One mark for each line: those heard, the one playing filling up, those to come. */
function Marks({ index, total }: { index: number; total: number }) {
  const pct = usePlayer((s) => progressPct(s.current, s.position, s.duration));
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="flex-row gap-1"
    >
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          className={
            i < index
              ? 'h-[3.5px] flex-1 overflow-hidden rounded-full bg-white'
              : 'h-[3.5px] flex-1 overflow-hidden rounded-full bg-white/25'
          }
        >
          {i === index ? (
            <View className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
          ) : null}
        </View>
      ))}
    </View>
  );
}

function LineClock() {
  const text = usePlayer((s) =>
    s.failed !== null
      ? LOAD_FAILED
      : `${clock(elapsedIn(s.current, s.position))} / ${clock(segmentTotal(s.current, s.duration))}`
  );
  return <Text className="text-[13px] tabular-nums text-white/90">{text}</Text>;
}

/** Who is next. Asking for their line here also has it ready in time. */
function NextUp({ item }: { item: Playable }) {
  const insets = useSafeAreaInsets();
  const { text } = useOpeningLine(BANIDB_BASE, item);
  return (
    <Pressable
      onPress={playerActions.next}
      accessibilityRole="button"
      accessibilityLabel={`Next, ${item.title}, ${item.subtitle ?? item.artist ?? ''}`}
      className="rounded-t-2xl border-t border-border bg-card px-5 pt-3 active:bg-accent"
      style={{ paddingBottom: Math.max(insets.bottom, 16) }}
    >
      <Text className="text-[12.5px] leading-[16px] text-muted-foreground">Next</Text>
      <View className="mt-1.5 flex-row items-center gap-3">
        <PlayableArt item={item} size={44} />
        <View className="min-w-0 flex-1">
          <Text
            accessibilityLanguage={item.titleGurmukhi ? 'pa' : undefined}
            numberOfLines={1}
            className="font-gurbani text-[16px] leading-[24px] text-foreground"
          >
            {text}
          </Text>
          <Text numberOfLines={1} className="text-[12.5px] leading-[17px] text-muted-foreground">
            {item.subtitle ?? item.artist}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}
