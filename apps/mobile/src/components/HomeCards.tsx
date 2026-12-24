/**
 * The cards at the top of Home: what is live, today's Hukamnama, and two ways in —
 * as the web's (apps/player/src/components/HomeCards.tsx).
 */
import { useHukamnama, usePlayAnyShabad } from '@kp/api';
import { DEFAULT_STATION, HOME_COPY, HUKAMNAMA_URL } from '@kp/core';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowUpRight, AudioLines, Radio, Shuffle, type LucideIcon } from 'lucide-react-native';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { ArtTile } from '~/components/ArtTile';
import { PlayCircle } from '~/components/PlayCircle';
import { PressableScale } from '~/components/PressableScale';
import { BANIDB_BASE } from '~/lib/links';
import { playerStore, usePlayable } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { artistPhotoUrl, supabase } from '~/lib/supabase';
import { useColors } from '~/lib/theme';
import { useStation } from '~/lib/use-station';

/** Narrower phones than this have no room for "Read on" beside the card's title. */
const READ_ON_WIDTH = 390;

export function LiveCard() {
  const colors = useColors();
  const live = useStation(DEFAULT_STATION);
  return (
    <Pressable
      onPress={live.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${live.onAir ? 'Pause' : 'Play'} ${DEFAULT_STATION.name}, live`}
      className="flex-row items-center gap-3 rounded-xl bg-live-card py-2 pl-2 pr-3 active:opacity-90"
    >
      <View className="size-[40px] items-center justify-center rounded-lg bg-white/15">
        <Radio size={20} color={colors.liveCardForeground} />
      </View>
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-1.5">
          <View className="size-1.5 rounded-full bg-live-card-mark" />
          <Text className="text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-live-card-foreground">
            Live
          </Text>
        </View>
        <Text
          numberOfLines={1}
          className="text-[16px] font-semibold leading-[20px] text-live-card-foreground"
        >
          {DEFAULT_STATION.name}
        </Text>
      </View>
      <PlayCircle onLiveCard playing={live.onAir} pending={live.connecting} />
    </Pressable>
  );
}

/**
 * Today's Hukamnama, sung. There is only a card on a day a ragi here has sung it:
 * to read it, and for its Katha, there is an app of its own.
 */
export function HukamnamaCard() {
  const { data } = useHukamnama(supabase, BANIDB_BASE);
  return data ? <Hukamnama {...data} /> : null;
}

function Hukamnama({ shabad, source }: NonNullable<ReturnType<typeof useHukamnama>['data']>) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const { playing, starting, press } = usePlayable(shabad);
  const ragi = shabad.subtitle ?? shabad.artist ?? '';

  return (
    <View className="overflow-hidden rounded-xl py-3 pl-[18px] pr-3">
      <LinearGradient
        colors={[colors.verseActiveFrom, colors.verseActiveTo]}
        start={{ x: 0, y: 0.4 }}
        end={{ x: 1, y: 0.6 }}
        style={StyleSheet.absoluteFill}
      />
      <View className="absolute inset-y-0 left-0 w-1 bg-highlight" />
      {/* The whole card is its press. Under the rest rather than around it, so that
          VoiceOver finds the link as well. */}
      <Pressable
        onPress={press}
        accessibilityRole="button"
        accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${HOME_COPY.hukamnama.title}, sung by ${ragi}`}
        className="absolute inset-0 active:bg-black/5"
      />
      <View pointerEvents="box-none" className="flex-row items-center justify-between gap-3">
        {/* A View around it: Android gives a Text its touches whatever it is told. */}
        <View pointerEvents="none" className="shrink">
          <Text
            numberOfLines={1}
            className="text-[13px] font-semibold leading-[18px] text-foreground"
          >
            {HOME_COPY.hukamnama.title}
          </Text>
        </View>
        <Pressable
          onPress={() => void Linking.openURL(HUKAMNAMA_URL)}
          accessibilityRole="link"
          accessibilityLabel={`${HOME_COPY.hukamnama.read} ${HOME_COPY.hukamnama.site}`}
          hitSlop={10}
          className="flex-row items-center gap-0.5 active:opacity-60"
        >
          <Text className="text-[13px] font-medium leading-[18px] text-primary">
            {width >= READ_ON_WIDTH ? `${HOME_COPY.hukamnama.read} ` : ''}
            {HOME_COPY.hukamnama.site}
          </Text>
          <ArrowUpRight size={14} color={colors.primary} />
        </Pressable>
      </View>
      <View pointerEvents="none">
        <Text
          accessibilityLanguage={shabad.titleGurmukhi ? 'pa' : undefined}
          className="mb-2 mt-1 font-gurbani-semibold text-[20px] leading-[31px] text-verse"
        >
          {shabad.titleGurmukhi ?? shabad.title}
        </Text>
        <View className="flex-row items-center gap-2.5">
          <ArtTile name={ragi} src={artistPhotoUrl(shabad.artistPhoto)} size={34} rounded={17} />
          <View className="min-w-0 flex-1">
            <Text
              numberOfLines={1}
              className="text-[13.5px] font-medium leading-[17px] text-foreground"
            >
              Sung by {ragi}
            </Text>
            {source ? (
              <Text
                numberOfLines={1}
                className="text-[12.5px] leading-[17px] text-muted-foreground"
              >
                {source}
              </Text>
            ) : null}
          </View>
          <PlayCircle quiet playing={playing} pending={starting} />
        </View>
      </View>
    </View>
  );
}

/** For somebody with nothing in mind. */
export function StartTiles() {
  const anyShabad = usePlayAnyShabad(supabase, playerStore, () =>
    Alert.alert('Could not pick a shabad', 'Try again.')
  );
  const quick = useStartQuickListen();

  return (
    <View className="flex-row gap-2.5">
      <StartTile
        icon={Shuffle}
        {...HOME_COPY.play}
        pending={anyShabad.pending}
        onPress={anyShabad.play}
      />
      <StartTile
        icon={AudioLines}
        title={HOME_COPY.quick.title}
        note={HOME_COPY.quick.note}
        pending={quick.pending}
        onPress={() => quick.open()}
      />
    </View>
  );
}

function StartTile({
  icon: Icon,
  title,
  note,
  pending,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  note: string;
  pending: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={pending}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${note}`}
      className="min-h-[58px] flex-1 flex-row items-center gap-2.5 rounded-xl bg-muted px-3 py-2 active:bg-accent"
    >
      {pending ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        <Icon size={20} color={colors.primary} />
      )}
      {/* Shrunk to fit rather than cut: a narrow phone, or large text, has not the
          room for the longest of these. */}
      <View className="min-w-0 flex-1">
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          className="text-[14.5px] font-semibold leading-[19px] text-foreground"
        >
          {title}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          className="text-[12px] leading-[15px] text-muted-foreground"
        >
          {note}
        </Text>
      </View>
    </PressableScale>
  );
}
