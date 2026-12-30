/**
 * The full player.
 *
 * What you scan sits at the top; what you touch sits at the bottom. The
 * transport is pinned below the scrolling text for the reason every music app
 * puts it there: the bottom third of a phone is where a thumb already rests.
 */
import { useShabadText, useWithTimings } from '@kp/api';
import {
  artworkFor,
  clock,
  highlightVerseId,
  inFull,
  isAligned,
  joinedVerseSegments,
  jumpToLine,
  pendingJump,
  playableTile,
  REPEAT_LABELS,
  shuffleAction,
  type LineJump,
} from '@kp/core';
import { LOAD_FAILED_RETRY } from '@kp/playback';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  ChevronDown,
  X,
  Heart,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { Screen } from '~/components/Screen';
import { BANIDB_BASE } from '~/lib/links';
import { PlayableArt } from '~/components/ArtTile';
import { QueueList } from '~/components/QueueList';
import { ReadAlongLine } from '~/components/ReadAlongLine';
import { useSavedItem, useSavedShabadText } from '~/lib/downloads';
import { ReadAlongOptionsSheet } from '~/components/ReadAlongOptionsSheet';
import { useReadAlongOptions } from '~/lib/read-along-options';
import { SeekBar } from '~/components/SeekBar';
import { DOCKED_KEYS_SPACE, GurmukhiKeysPanel } from '~/components/ShabadInput';
import { ShabadSearch } from '~/components/ShabadSearch';
import { useSearchScript } from '~/lib/search-script';
import { useSession } from '~/lib/session';
import { useIsOnline } from '~/lib/network';
import { playerActions, usePlayer } from '~/lib/player';
import { usePlayerShuffle } from '~/lib/shuffle';
import { skipToNext } from '~/lib/skip';
import { supabase } from '~/lib/supabase';
import { useColors } from '~/lib/theme';
import { useOpenRagi } from '~/lib/use-open-ragi';
import { useShabadActions } from '~/lib/use-shabad-actions';

/** BaniDB, direct on native: there is no browser origin to be blocked by CORS. */

const NO_LOOKUP = { term: '', keysOpen: false };

export default function NowPlayingScreen() {
  const colors = useColors();
  const router = useRouter();
  const openRagi = useOpenRagi();

  const loaded = usePlayer((s) => s.current);
  const current = useWithTimings(supabase, loaded, useSavedItem(loaded?.id));
  const [script] = useSearchScript();
  const [readAlong, setReadAlong] = useReadAlongOptions();
  const playing = usePlayer((s) => s.playing);
  // Audio streams from sgpc.net, so a tap can be followed by seconds of silence.
  const starting = usePlayer((s) => s.starting !== null && s.starting === s.current?.id);
  const failed = usePlayer((s) => s.failed !== null && s.failed === s.current?.id);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const repeat = usePlayer((s) => s.repeat);
  const shuffled = usePlayer((s) => s.shuffleOrder !== null);
  const { shuffle, pending: shufflePending } = usePlayerShuffle();
  const online = useIsOnline();
  // Offline a fetch could only wait. Reordering what is queued still works.
  const shuffleDisabled = usePlayer(
    (s) => shufflePending || (!online && shuffleAction(s) === 'fetch')
  );

  /**
   * A shabad the listener looked up themselves. A broadcast is never tagged and
   * most of the archive is not either, so without this the panel is a dead end
   * exactly when somebody most wants it.
   */
  const [pick, setPick] = useState<{ trackId: string; shabadId: number } | null>(null);

  // Paired with the track it was chosen for rather than cleared by an effect,
  // which ran a render *after* the new track arrived and so showed the previous
  // track's shabad for a frame on every skip.
  const lookedUp = pick && pick.trackId === current?.id ? pick.shabadId : null;

  // The measured line tops belong to the shabad that was on screen, so a new
  // track invalidates them. Refs only — nothing here renders.
  useEffect(() => {
    lineTops.current = {};
    scrolledTo.current = null;
  }, [current?.id]);

  const shabadId = current?.shabadId ?? lookedUp;
  const query = useShabadText(BANIDB_BASE, shabadId, useSavedShabadText(shabadId));
  const lines = query.data?.verses ?? [];
  /** The last line pressed, which stays lit until it is sung. */
  const [pressed, setJump] = useState<LineJump | null>(null);
  const jump = pendingJump(pressed, current, position);
  // Forgotten for good, not only passed over: the same moment may come round again.
  if (jump !== pressed) setJump(jump);
  // Timings belong to the tagged rendition, so a looked-up shabad lights
  // nothing — there is nothing aligning it to this audio.
  const lit = current?.shabadId ? highlightVerseId(current, position, jump) : null;

  const [tab, setTab] = useState<'lyrics' | 'queue'>('lyrics');
  // Paired with the track, as `pick` is: a search is for the line playing now. The
  // keys start down, unlike Search's: they cover the transport, and most who open
  // this came to pause or skip.
  const [lookupFor, setLookupFor] = useState<{
    trackId?: string;
    term: string;
    keysOpen: boolean;
  }>(NO_LOOKUP);
  const lookup = lookupFor.trackId === current?.id ? lookupFor : NO_LOOKUP;
  // From what is there now, not what this render saw: switching letters empties the box
  // and asks for the keys in one press, and the second put the old letters back.
  const updateLookup = (next: Partial<typeof lookup>) =>
    setLookupFor((prev) => ({
      ...(prev.trackId === current?.id ? prev : NO_LOOKUP),
      ...next,
      trackId: current?.id,
    }));
  const keysUp = lookup.keysOpen && script === 'pa' && tab === 'lyrics' && !shabadId;
  const { favorites } = useSession();
  const { onMore, sheet } = useShabadActions({ inPlayer: true });

  /**
   * Follow the singing.
   *
   * React Native has no scrollIntoView, so each line reports its own offset on
   * layout and the scroll is aimed at the one being sung. Offsets are held in a
   * ref rather than state — they arrive one per line during layout, and storing
   * them in state would re-render the whole shabad once per line.
   */
  const scroller = useRef<ScrollView>(null);
  const lineTops = useRef<Record<number, number>>({});
  // Where the block of lines starts inside the scroll content. Each line
  // reports its offset within that block, not within the scroll view, and a
  // notice above the block shifts the whole shabad down by its height.
  const linesTop = useRef(0);
  const viewportHeight = useRef(0);

  /**
   * The panel is the reader's once they drag it — for a while. Somebody who
   * scrolled down to read a later translation must not be yanked back every
   * time the singing advances. On an aligned rendition the hold is a pause,
   * not a hand-over: when it lapses the reader returns to the sung line on its
   * own, so the lit line is never left off-screen while the singing carries on.
   */
  const READER_HOLD_MS = 8000;
  const draggedAt = useRef(0);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Falls back to the tagger's anchor when nothing is being sung, so opening
  // mid-alaap still lands on the refrain rather than the top of the shabad.
  const anchorId = lit ?? current?.mainVerseId ?? null;

  // Read inside the hold timer, which outlives the render that armed it.
  const anchorRef = useRef<number | null>(null);
  const following = useRef(false);
  // A property of the rendition, not of this instant. Timings are sparse on
  // purpose — a gap is alaap, instrumental or katha — so `lit` is null for
  // minutes at a stretch, and gating on it meant a hold that happened to lapse
  // during an alaap turned the pause into a hand-over.
  const aligned = Boolean(current && isAligned(current));
  useEffect(() => {
    anchorRef.current = anchorId;
    following.current = aligned;
  }, [anchorId, aligned]);

  /**
   * Scroll the sung line into the middle.
   *
   * Attempted from two places on purpose. The effect covers the anchor
   * changing while the shabad is already laid out; `rememberLine` covers the
   * opposite order, which is the common one — on open, the anchor is known
   * before a single line has reported its offset, so an effect that only ran
   * once found nothing and never tried again. `scrolledTo` keeps the two from
   * fighting over the same line.
   */
  const scrolledTo = useRef<number | null>(null);

  const scrollToAnchor = useCallback((verseId: number | null) => {
    if (verseId == null || scrolledTo.current === verseId) return;
    const top = lineTops.current[verseId];
    if (top == null) return;
    // The panel is the reader's for a while after they drag it: somebody who
    // scrolled down to read a later translation must not be yanked back every
    // time the singing advances.
    if (Date.now() - draggedAt.current < READER_HOLD_MS) return;

    // Written here rather than held in state: which line we last scrolled to is
    // not something that renders, and making it state would re-render the whole
    // reader on every scroll. The compiler rule flags it because the effect
    // above clears the same ref on a track change.
    // oxlint-disable-next-line react-hooks-js/immutability
    scrolledTo.current = verseId;
    scroller.current?.scrollTo({
      y: Math.max(0, linesTop.current + top - viewportHeight.current / 2),
      animated: true,
    });
  }, []);

  const onReaderDrag = useCallback(() => {
    draggedAt.current = Date.now();
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      if (!following.current) return;
      // The hold is over; forget both the drag and the last scroll target so
      // the sung line is centred again even if it has not changed since.
      draggedAt.current = 0;
      scrolledTo.current = null;
      scrollToAnchor(anchorRef.current);
    }, READER_HOLD_MS);
  }, [scrollToAnchor]);

  const playLine = (to: LineJump) => {
    setJump(to);
    playerActions.playFrom(to.to);
    // Whoever dragged here to find the line has found it: back to following, from
    // this line, even if it was lit already.
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    draggedAt.current = 0;
    // oxlint-disable-next-line react-hooks-js/immutability
    scrolledTo.current = null;
    scrollToAnchor(to.verseId);
  };

  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    []
  );

  useEffect(() => {
    scrollToAnchor(anchorId);
  }, [anchorId, scrollToAnchor]);

  // Every option changes how tall the lines are. Only forget the last target
  // here: the lines have not been measured yet, and aiming now would latch the
  // old offset. The sung line's own layout, in rememberLine, does the aiming.
  useEffect(() => {
    // oxlint-disable-next-line react-hooks-js/immutability
    scrolledTo.current = null;
  }, [readAlong]);

  const rememberLine = useCallback(
    (verseId: number, y: number) => {
      // Measured layout, not rendered state — same reasoning as scrolledTo.
      // oxlint-disable-next-line react-hooks-js/immutability
      lineTops.current[verseId] = y;
      // The layout that finally makes the opening scroll possible.
      if (verseId === anchorId) scrollToAnchor(verseId);
    },
    [anchorId, scrollToAnchor]
  );

  if (!current) {
    return (
      <Screen className="flex-1 items-center justify-center bg-background">
        <Text className="text-muted-foreground">Nothing playing.</Text>
      </Screen>
    );
  }

  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;
  // The tile's leading colour, so the screen and the art agree.
  const glow = artworkFor(playableTile(current).seed).colors[0];

  return (
    <Screen edges={['top', 'bottom']} className="bg-background">
      {/* The screen takes its cast from the tile: the same hue, washed across the
          top and gone by the transport. */}
      <LinearGradient
        pointerEvents="none"
        colors={[`${glow}4d`, `${glow}00`]}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 360 }}
      />

      <View className="flex-row items-center px-2 pt-1">
        {/* The two sides share the width equally, so the label stays centred
            whether the right holds two buttons or none. */}
        <View className="flex-1 flex-row">
          <Pressable
            onPress={() => router.back()}
            accessibilityLabel="Close"
            className="size-11 items-center justify-center"
          >
            <ChevronDown size={24} color={colors.foreground} />
          </Pressable>
        </View>
        <Text className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Now playing
        </Text>
        <View className="flex-1 flex-row justify-end">
          {/* A broadcast has no rendition behind it: nothing to save, keep or link to. */}
          {current.isLive ? null : (
            <>
              {/* The heart sits up here with the menu: both act on the rendition
                  as a whole, and down by the seek bar it crowded the times and
                  the play button. */}
              <Pressable
                onPress={() => favorites.toggle(current.id)}
                accessibilityLabel={
                  favorites.has(current.id)
                    ? `Remove ${current.title} from saved`
                    : `Save ${current.title}`
                }
                className="size-11 items-center justify-center"
              >
                <Heart
                  size={22}
                  color={favorites.has(current.id) ? colors.primary : colors.foreground}
                  fill={favorites.has(current.id) ? colors.primary : 'transparent'}
                />
              </Pressable>
              {/* A row's ⋯, less what `inPlayer` leaves out of it. The whole shabad,
                  for a Quick listen has only a line of it on. */}
              <Pressable
                onPress={() => onMore(inFull(current))}
                accessibilityLabel={`More for ${current.title}`}
                className="size-11 items-center justify-center"
              >
                <MoreHorizontal size={22} color={colors.foreground} />
              </Pressable>
            </>
          )}
        </View>
      </View>

      <View className="flex-row items-center gap-4 px-5 pb-4 pt-3">
        <PlayableArt item={current} size={112} rounded={16} />
        <View className="min-w-0 flex-1 gap-1.5">
          {/* The line in Gurmukhi, and in English under it, as a list's rows have it.
              With more leading than the English: a sihari and a bihari rise above
              the letters, and had their tops clipped. */}
          {current.titleGurmukhi ? (
            <View>
              <Text
                accessibilityLanguage="pa"
                numberOfLines={2}
                className="font-gurbani text-[22px] leading-[34px] text-foreground"
              >
                {current.titleGurmukhi}
              </Text>
              <Text numberOfLines={1} className="text-[15px] leading-[20px] text-foreground">
                {current.title}
              </Text>
            </View>
          ) : (
            <Text
              numberOfLines={2}
              className="font-display text-2xl leading-[30px] text-foreground"
            >
              {current.title}
            </Text>
          )}
          {/* The one name on this screen worth following. It is a link here
              and plain text in a list row, which is the same rule on both:
              where a tap means "play this", the name stays out of the way;
              where you are already listening to it, it is the way out.
              `artist` and not `subtitle`, because the route keys on the stored
              name while the display name is the one worth reading. */}
          {current.artist ? (
            <Pressable
              onPress={() => openRagi(current.artist ?? '')}
              accessibilityRole="link"
              accessibilityLabel={`Shabads by ${current.subtitle ?? current.artist}`}
              hitSlop={6}
              className="self-start active:opacity-60"
            >
              <Text numberOfLines={1} className="text-[15px] text-muted-foreground">
                {current.subtitle ?? current.artist}
              </Text>
            </Pressable>
          ) : (
            <Text numberOfLines={1} className="text-[15px] text-muted-foreground">
              {current.subtitle}
            </Text>
          )}
          {current.isLive ? (
            /* Card, not the gold tint the raag chip takes: live red on that
               tint is 3.9:1, under the floor the palette holds itself to. An
               opaque surface also blocks the gradient above, so the figure
               does not move with whichever ragi is playing. */
            <View className="self-start rounded-md bg-card px-2 py-0.5">
              <Text className="text-xs font-semibold text-live">LIVE</Text>
            </View>
          ) : current.raag ? (
            <View className="self-start rounded-md bg-primary-soft px-2 py-0.5">
              <Text className="text-xs font-semibold text-primary">{current.raag}</Text>
            </View>
          ) : null}
        </View>
      </View>

      <View className="mx-5 mb-2">
        <View className="flex-row rounded-xl bg-card p-[3px]">
          {(['lyrics', 'queue'] as const).map((value) => (
            <Pressable
              key={value}
              onPress={() => setTab(value)}
              className={
                tab === value
                  ? 'flex-1 items-center rounded-[9px] bg-secondary py-2'
                  : 'flex-1 items-center rounded-[9px] py-2'
              }
            >
              <Text
                className={
                  tab === value
                    ? 'text-sm font-semibold text-foreground'
                    : 'text-sm font-medium text-muted-foreground'
                }
              >
                {value === 'lyrics' ? 'Read along' : 'Up next'}
              </Text>
            </Pressable>
          ))}
        </View>
        {/* Over the selected tab it belongs to, not beside the tabs, where it
            read as a setting for both. */}
        {tab === 'lyrics' ? (
          <View
            pointerEvents="box-none"
            className="absolute inset-y-0 left-0 w-1/2 items-end justify-center pr-1"
          >
            <ReadAlongOptionsSheet options={readAlong} onChange={setReadAlong} />
          </View>
        ) : null}
      </View>

      <ScrollView
        ref={scroller}
        // Or the first tap on a search result, or on the ਅ in the box, only puts the
        // phone's keyboard down.
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => {
          onReaderDrag();
          // As Search: reading takes the letters away.
          if (lookup.keysOpen) updateLookup({ keysOpen: false });
        }}
        onLayout={(e) => {
          viewportHeight.current = e.nativeEvent.layout.height;
        }}
        className="flex-1 px-5"
      >
        {tab === 'queue' ? (
          <QueueList />
        ) : (
          <>
            {!shabadId ? (
              <View className="gap-3 py-4">
                <Text className="text-sm text-muted-foreground">
                  {current.isLive
                    ? 'Nothing is tagged on a live broadcast — search for the line you are hearing.'
                    : 'No shabad linked to this rendition yet — search for the line you are hearing.'}
                </Text>
                <ShabadSearch
                  term={lookup.term}
                  onChangeTerm={(term) => updateLookup({ term })}
                  onPressField={() => updateLookup({ keysOpen: true })}
                  onSelect={(chosen) => {
                    setPick({ trackId: current.id, shabadId: chosen });
                    updateLookup(NO_LOOKUP);
                  }}
                />
                {/* So the last results can scroll clear of the keys. */}
                {keysUp ? <View style={{ height: DOCKED_KEYS_SPACE }} /> : null}
              </View>
            ) : null}

            {/* A looked-up shabad is the listener's guess, not a tag. */}
            {!current.shabadId && lookedUp ? (
              <View className="mb-2 flex-row items-center gap-2 rounded-lg bg-accent/50 py-1 pl-3">
                <Text className="flex-1 text-xs text-muted-foreground">
                  You looked this up — it is not tagged to this recording.
                </Text>
                <Pressable
                  onPress={() => setPick(null)}
                  accessibilityLabel="Clear the looked-up shabad"
                  className="size-9 items-center justify-center"
                >
                  <X size={16} color={colors.mutedForeground} />
                </Pressable>
              </View>
            ) : null}

            {query.isLoading ? (
              <Text className="py-6 text-center text-sm text-muted-foreground">
                Loading the shabad…
              </Text>
            ) : null}

            {/* Held for a connection, so neither loading nor failed, and without
                this a shabad with no download showed a blank panel. */}
            {!online && shabadId && !lines.length ? (
              <Text className="py-6 text-center text-sm text-muted-foreground">
                The words will be here when you’re back online.
              </Text>
            ) : null}

            {query.isError ? (
              <Text className="py-6 text-center text-sm text-muted-foreground">
                Could not reach BaniDB for this shabad.
              </Text>
            ) : null}

            <View
              className="gap-3 pb-4"
              onLayout={(e) => {
                const y = e.nativeEvent.layout.y;
                if (y === linesTop.current) return;
                /*
                 * Aim again whenever the block moves.
                 *
                 * The notices above it unmount in the same commit the lines
                 * mount — "Loading the shabad…" is the usual one — and a line
                 * reports its own offset before its parent reports theirs. So
                 * the opening scroll is computed against the previous offset
                 * and then latched by `scrolledTo`, leaving the shabad short by
                 * the height of a notice that is no longer there. On an
                 * unaligned rendition the anchor never changes again, so
                 * nothing would correct it.
                 */
                linesTop.current = y;
                // oxlint-disable-next-line react-hooks-js/immutability
                scrolledTo.current = null;
                scrollToAnchor(anchorId);
              }}
            >
              {lines.map((line) => {
                const to = jumpToLine(current, line.verseId, position, jump);
                return (
                  <ReadAlongLine
                    key={line.verseId}
                    segments={joinedVerseSegments(line, readAlong)}
                    transliteration={
                      readAlong.transliteration ? line.transliteration?.english : undefined
                    }
                    translation={line.translation?.en?.bdb}
                    textSize={readAlong.textSize}
                    lit={line.verseId === lit}
                    onPress={to ? () => playLine(to) : undefined}
                    onLayout={(e) => rememberLine(line.verseId, e.nativeEvent.layout.y)}
                  />
                );
              })}
            </View>

            {/* Said once, at the foot, so nobody reads a static highlight as a bug.
                Undefined is not known yet, which is not the same as having none. */}
            {lines.length && current.lineTimings !== undefined && !isAligned(current) ? (
              <Text className="pb-6 text-center text-xs text-muted-foreground">
                This rendition has no line timings yet — the highlight is the tagged line.
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>

      <View className="gap-4 px-5 pb-4 pt-3">
        {failed ? (
          <Text accessibilityRole="alert" className="text-center text-sm text-destructive">
            {LOAD_FAILED_RETRY}
          </Text>
        ) : null}
        {/* A broadcast has no timeline to scrub, and it already says LIVE beside
            the title. Nothing is drawn rather than an inert track: a greyed-out
            bar still claims there is a length to be part-way through. */}
        {current.isLive ? null : (
          <SeekBar current={current} position={position} duration={duration} />
        )}

        <View className="flex-row items-center justify-center gap-5">
          {/* An empty space on a broadcast, which has no order: play stays centred. */}
          {current.isLive ? (
            <View className="size-12" />
          ) : (
            <Pressable
              onPress={shuffle}
              disabled={shuffleDisabled}
              accessibilityLabel="Shuffle"
              accessibilityState={{ selected: shuffled, disabled: shuffleDisabled }}
              className="size-12 items-center justify-center"
            >
              {shufflePending ? (
                <ActivityIndicator color={colors.subtleForeground} />
              ) : (
                <Shuffle size={22} color={shuffled ? colors.primary : colors.subtleForeground} />
              )}
            </Pressable>
          )}

          <Pressable
            onPress={playerActions.previous}
            disabled={current.isLive}
            accessibilityLabel="Previous"
            className="size-14 items-center justify-center"
          >
            <SkipBack
              size={30}
              color={current.isLive ? colors.subtleForeground : colors.foreground}
              fill={current.isLive ? colors.subtleForeground : colors.foreground}
            />
          </Pressable>

          <Pressable
            onPress={playerActions.toggle}
            accessibilityLabel={playing ? 'Pause' : 'Play'}
            className="size-[72px] items-center justify-center rounded-full bg-primary active:opacity-90"
          >
            {starting ? (
              <ActivityIndicator size="large" color={colors.primaryForeground} />
            ) : playing ? (
              <Pause size={30} color={colors.primaryForeground} fill={colors.primaryForeground} />
            ) : (
              <Play size={30} color={colors.primaryForeground} fill={colors.primaryForeground} />
            )}
          </Pressable>

          <Pressable
            onPress={() => void skipToNext()}
            disabled={current.isLive}
            accessibilityLabel="Next"
            className="size-14 items-center justify-center"
          >
            <SkipForward
              size={30}
              color={current.isLive ? colors.subtleForeground : colors.foreground}
              fill={current.isLive ? colors.subtleForeground : colors.foreground}
            />
          </Pressable>

          <Pressable
            onPress={playerActions.cycleRepeat}
            // The name states what is on, not what a press would do — a cycle
            // of three has no single "would do".
            accessibilityLabel={REPEAT_LABELS[repeat]}
            className="size-12 items-center justify-center"
          >
            <RepeatIcon
              size={22}
              color={repeat === 'off' ? colors.subtleForeground : colors.primary}
            />
          </Pressable>
        </View>
      </View>

      {keysUp ? (
        <GurmukhiKeysPanel
          value={lookup.term}
          onChangeText={(term) => updateLookup({ term })}
          onHide={() => updateLookup({ keysOpen: false })}
        />
      ) : null}

      {sheet}
    </Screen>
  );
}
