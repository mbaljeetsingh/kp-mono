/**
 * The day at Sri Harimandir Sahib, as tiles to browse by. The parts are @kp/core's,
 * shared with the web's (apps/player/src/components/DayParts.tsx).
 */
import { DAY_PARTS, HOME_COPY, type DayPart } from '@kp/core';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Moon, MoonStar, Sun, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { endpoints } from '~/components/ArtTile';
import { ShelfHeader, useHalfPage } from '~/components/Shelf';

const GAP = 10;

const SKY: Record<DayPart['sky'], LucideIcon> = {
  'moon-star': MoonStar,
  'low-sun': Sun,
  'high-sun': Sun,
  moon: Moon,
};

/** A part's colours and its sky, filling the tile or the band it is put in. */
export function DayPartBackdrop({
  part,
  iconSize,
  right,
  bottom,
  opacity,
}: {
  part: DayPart;
  iconSize: number;
  /** Where its sun or moon sits, from the corner. */
  right: number;
  bottom: number;
  opacity: number;
}) {
  const Sky = SKY[part.sky];
  return (
    <>
      <LinearGradient colors={part.colors} {...endpoints(160)} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={{ position: 'absolute', right, bottom, opacity }}>
        <Sky size={iconSize} color="#fff" />
      </View>
    </>
  );
}

export function DayParts() {
  const half = useHalfPage(GAP);
  return (
    <View className="gap-3">
      <ShelfHeader title={HOME_COPY.parts.title} />
      <View className="flex-row flex-wrap px-5" style={{ gap: GAP }}>
        {DAY_PARTS.map((part, index) => (
          <DayPartTile key={part.id} part={part} width={index === 0 ? half * 2 + GAP : half} />
        ))}
      </View>
    </View>
  );
}

/** Amrit vela comes first and is the widest: it is the hour kirtan is most kept for. */
function DayPartTile({ part, width }: { part: DayPart; width: number }) {
  const router = useRouter();
  const first = part === DAY_PARTS[0];
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/time/[part]', params: { part: part.id } })}
      accessibilityRole="link"
      accessibilityLabel={`${part.name}, ${part.hours}`}
      className="justify-between overflow-hidden rounded-lg px-3 py-2.5 active:opacity-80"
      style={{ width, minHeight: first ? 88 : 80 }}
    >
      {/* The sun follows the day: half under the edge in the morning and the evening. */}
      <DayPartBackdrop
        part={part}
        iconSize={32}
        right={14}
        bottom={part.sky === 'low-sun' ? -16 : 10}
        opacity={0.4}
      />
      <View className="flex-row items-center justify-between gap-2">
        <Text
          numberOfLines={1}
          className={
            first
              ? 'font-display text-[23px] leading-[32px] text-white'
              : 'font-display text-[19px] leading-[26px] text-white'
          }
        >
          {part.name}
        </Text>
        <Text
          accessibilityLanguage="pa"
          numberOfLines={1}
          className={
            first
              ? 'shrink font-gurbani text-[20px] leading-[30px] text-white/90'
              : 'shrink font-gurbani text-[15px] leading-[24px] text-white/90'
          }
        >
          {part.gurmukhi}
        </Text>
      </View>
      <Text className="text-[12.5px] leading-[16px] text-white/90">{part.hours}</Text>
    </Pressable>
  );
}
