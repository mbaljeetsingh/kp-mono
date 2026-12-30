import { useShuffle } from '@kp/api';
import { clock, elapsedIn, progressPct, segmentTotal } from '@kp/core';
import { LOAD_FAILED } from '@kp/playback';
import { useRouter } from 'expo-router';
import { Heart, Music, Pause, Play, Shuffle, SkipForward } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, Text, View } from 'react-native';

import { PlayableArt } from '~/components/ArtTile';
import { PressableScale } from '~/components/PressableScale';
import { useIsOnline } from '~/lib/network';
import { playerActions, playerStore, usePlayer } from '~/lib/player';
import { useSession } from '~/lib/session';
import { supabase } from '~/lib/supabase';
import { skipToNext } from '~/lib/skip';
import { useColors } from '~/lib/theme';

/**
 * The transport that rides above the tabs.
 *
 * It renders inside the capsule iOS draws for a tab-bar accessory, which is
 * already blurred and lifted — so this paints no background of its own, and
 * the one thing it adds to the capsule is a hairline of progress near its
 * foot, so a glance says how far in the rendition is without opening it.
 */
export function MiniPlayer() {
  const colors = useColors();
  const router = useRouter();
  const current = usePlayer((s) => s.current);
  const playing = usePlayer((s) => s.playing);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  // Audio streams from sgpc.net, so a tap can be followed by seconds of silence.
  const starting = usePlayer((s) => s.starting !== null && s.starting === s.current?.id);
  const failed = usePlayer((s) => s.failed !== null && s.failed === s.current?.id);
  const { favorites } = useSession();

  if (!current) return <IdleMiniPlayer />;

  const saved = favorites.has(current.id);

  const pct = current.isLive ? 0 : progressPct(current, position, duration);

  return (
    // The capsule iOS draws does not grow to fit. Content taller than it ran off
    // its foot, sitting the art low with a corner clipped, so this fills the capsule
    // and centres in it, and the progress line lies over the gap beneath the art.
    // MiniPlayerCard, which stands in for the capsule elsewhere, has a height to fill too.
    <View className="flex-1 justify-center">
      <View className="flex-row items-center gap-3 pl-2 pr-3">
        <Pressable
          onPress={() => router.push('/now-playing')}
          className="min-w-0 flex-1 flex-row items-center gap-3"
        >
          <PlayableArt item={current} size={36} />
          <View className="min-w-0 flex-1">
            {/* English alone: there is one line for a title here, and the tile
                beside it carries the Gurmukhi letters. */}
            <Text numberOfLines={1} className="text-sm font-semibold text-foreground">
              {current.title}
            </Text>
            <Text
              numberOfLines={1}
              // Only then: the clock changes every second, and TalkBack would read each one.
              accessibilityLiveRegion={failed ? 'polite' : 'none'}
              className={
                failed ? 'text-xs text-destructive' : 'text-xs tabular-nums text-muted-foreground'
              }
            >
              {failed
                ? LOAD_FAILED
                : current.isLive
                  ? 'LIVE'
                  : `${clock(elapsedIn(current, position))} / ${clock(
                      segmentTotal(current, duration)
                    )}`}
            </Text>
          </View>
        </Pressable>
        {/* Saving what is playing without opening the player, as the web's
            bar does. A broadcast is not a rendition, so it has none. */}
        {current.isLive ? null : (
          <PressableScale
            onPress={() => favorites.toggle(current.id)}
            accessibilityLabel={saved ? 'Remove from saved' : 'Save'}
            scaleTo={0.9}
            className="size-9 items-center justify-center"
          >
            <Heart
              size={18}
              color={saved ? colors.primary : colors.foreground}
              fill={saved ? colors.primary : 'transparent'}
            />
          </PressableScale>
        )}
        <PressableScale
          onPress={playerActions.toggle}
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          scaleTo={0.9}
          className="size-10 items-center justify-center"
        >
          {starting ? (
            <ActivityIndicator color={colors.foreground} />
          ) : playing ? (
            <Pause size={22} color={colors.foreground} fill={colors.foreground} />
          ) : (
            <Play size={22} color={colors.foreground} fill={colors.foreground} />
          )}
        </PressableScale>
        <PressableScale
          onPress={() => void skipToNext()}
          scaleTo={0.9}
          disabled={current.isLive}
          accessibilityLabel="Next"
          className="size-10 items-center justify-center"
        >
          <SkipForward
            size={20}
            color={current.isLive ? colors.subtleForeground : colors.foreground}
            fill={current.isLive ? colors.subtleForeground : colors.foreground}
          />
        </PressableScale>
      </View>
      {/*
        A broadcast has no length, so it gets no line rather than an empty one.

        Inset and lifted off the foot rather than run edge to edge. The
        accessory is a capsule iOS draws, and a line flush to its bottom has
        both ends eaten by the corner — which is why the bar this file used to
        carry was removed. Held inside the corner radius it reads as a line
        with ends, not a line that has been cut.
      */}
      {current.isLive ? null : (
        <View className="absolute bottom-0.5 left-5 right-5 h-0.5 overflow-hidden rounded-full bg-secondary">
          <View className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </View>
      )}
    </View>
  );
}

/**
 * Nothing loaded: the way in for arriving with nothing in mind, which for kirtan
 * is not the unusual case. Thirty is enough to listen through without thinking
 * about it again, few enough that the queue stays readable.
 */
function IdleMiniPlayer() {
  const colors = useColors();
  const online = useIsOnline();
  // Said in this bar, not in an alert.
  const { shuffle, pending, failed } = useShuffle(supabase, playerStore);

  return (
    <View className="flex-1 justify-center">
      <View className="flex-row items-center gap-3 pl-2 pr-3">
        <View className="size-9 items-center justify-center rounded-lg bg-muted">
          <Music size={18} color={colors.mutedForeground} />
        </View>
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-sm font-semibold text-foreground">
            Nothing playing
          </Text>
          <Text numberOfLines={1} className="text-xs text-muted-foreground">
            {!online
              ? 'You are offline'
              : failed
                ? 'Could not shuffle. Try again.'
                : 'Choose a shabad to play'}
          </Text>
        </View>
        {/* Offline it could only wait, so it is not offered. */}
        {online ? (
          <PressableScale
            onPress={shuffle}
            disabled={pending}
            accessibilityLabel="Shuffle the archive"
            scaleTo={0.9}
            className="size-10 items-center justify-center"
          >
            {pending ? (
              <ActivityIndicator color={colors.foreground} />
            ) : (
              <Shuffle size={20} color={colors.foreground} />
            )}
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

/** The mini player on a surface of its own, where there is no capsule for it to sit in. */
export function MiniPlayerCard() {
  return (
    <View className="h-[58px] overflow-hidden rounded-2xl border border-border bg-card">
      <MiniPlayer />
    </View>
  );
}

/**
 * The mini player where the tab bar has no accessory slot for it: Android, and
 * iOS before 26. A card floating `bottom` points above the foot of the window,
 * just clear of the tab bar.
 *
 * Hidden while the keyboard is up: measured from the foot of the window, it
 * would ride above the keyboard and cover what is being searched.
 */
export function FloatingMiniPlayer({ bottom }: { bottom: number }) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  if (keyboardOpen) return null;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 8, right: 8, bottom }}>
      <MiniPlayerCard />
    </View>
  );
}
