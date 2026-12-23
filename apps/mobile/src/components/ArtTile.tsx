/**
 * A square of deterministic artwork with initials on it.
 *
 * SGPC publishes bare MP3s — there is no cover art anywhere in the archive —
 * and grey placeholder squares are what makes a music app look broken. The
 * gradient comes from the name, so an artist looks the same on every screen and
 * the same as on the web: `artworkFor` hands both surfaces the same three sRGB
 * stops, and only the way they are painted differs.
 */
import { artworkFor, playableTile, type Playable } from '@kp/core';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

interface Props {
  name: string;
  /** What picks the colour, when that should not be the name itself. */
  seed?: string;
  /** Letters to draw instead of the name's own initials. */
  initials?: string;
  /** Those letters are Gurmukhi: drawn in the Gurbani face. */
  gurmukhi?: boolean;
  src?: string | null;
  size?: number;
  rounded?: number;
}

/**
 * The CSS gradient's angle is measured clockwise from "up"; expo-linear-gradient
 * takes start and end points in a 0–1 box. This converts one to the other so the
 * tiles lean the same way on both surfaces.
 */
export function endpoints(angleDeg: number) {
  const radians = ((angleDeg - 90) * Math.PI) / 180;
  const dx = Math.cos(radians) / 2;
  const dy = Math.sin(radians) / 2;
  return {
    start: { x: 0.5 - dx, y: 0.5 - dy },
    end: { x: 0.5 + dx, y: 0.5 + dy },
  };
}

/** Gurmukhi is set larger: its letters hang from a line, and fill less of their size than capitals do. */
export function initialsSize(tile: number, gurmukhi: boolean | undefined): number {
  return tile * (gurmukhi ? 0.37 : 0.3);
}

export function ArtTile({
  name,
  seed,
  initials: given,
  gurmukhi,
  src,
  size = 48,
  rounded = 8,
}: Props) {
  const art = artworkFor(seed ?? name);
  const initials = given ?? (seed === undefined ? art.initials : artworkFor(name).initials);

  // Photos are seeded as paths only, so a miss is the normal state of a fresh
  // clone and the gradient has to take over silently.
  // Which src failed, rather than a boolean plus an effect to clear it: the
  // effect reset `broken` one render *after* a new src arrived, so a row
  // recycled from a broken photo to a good one showed the gradient for a
  // frame. Deriving it compares against the current src and cannot lag.
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);

  const showPhoto = Boolean(src) && brokenSrc !== src;
  const { start, end } = endpoints(art.angle);

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: rounded,
        overflow: 'hidden',
      }}
    >
      {showPhoto ? (
        <Image
          source={{ uri: src! }}
          onError={() => setBrokenSrc(src ?? null)}
          style={{ width: '100%', height: '100%' }}
          contentFit="cover"
        />
      ) : (
        <LinearGradient
          colors={art.colors}
          locations={[0, 0.55, 1]}
          start={start}
          end={end}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text
            style={{
              color: 'rgba(255,255,255,0.9)',
              fontSize: initialsSize(size, gurmukhi),
              // Each Gurbani weight is registered as its own family:
              // asking it for 600 would fall back to the system font.
              ...(gurmukhi
                ? { fontFamily: 'NotoSerifGurmukhi-Regular' }
                : { fontWeight: '600' as const }),
            }}
          >
            {initials}
          </Text>
        </LinearGradient>
      )}
    </View>
  );
}

/** A shabad's tile, by @kp/core's `playableTile` — the same tile the web draws. */
export function PlayableArt({
  item,
  size,
  rounded,
}: {
  item: Playable;
  size?: number;
  rounded?: number;
}) {
  return <ArtTile name={item.title} {...playableTile(item)} size={size} rounded={rounded} />;
}

/**
 * A shabad's colour, filling whatever it is put in: a cover, or Quick listen's card.
 * Darker toward the foot, for the white line on it.
 */
export function ShabadBackdrop({ item }: { item: Playable }) {
  const art = artworkFor(playableTile(item).seed);
  return (
    <>
      <LinearGradient
        colors={art.colors}
        locations={[0, 0.55, 1]}
        {...endpoints(art.angle)}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(0,0,0,0.05)', 'rgba(0,0,0,0.28)']}
        style={StyleSheet.absoluteFill}
      />
    </>
  );
}
