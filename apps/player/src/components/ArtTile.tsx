/**
 * A square of deterministic artwork with initials on it.
 *
 * SGPC publishes bare MP3s — there is no cover art anywhere in the archive —
 * and grey placeholder squares are what makes a music app look broken. The
 * gradient comes from the name, so an artist looks the same on every page.
 */
import { artworkFor, playableTile, type Playable } from '@kp/core';
import { useState } from 'react';

import { cn } from '~/lib/utils';

interface Props {
  name: string;
  /** What picks the colour, when that should not be the name itself. */
  seed?: string;
  /** Letters to draw instead of the name's own initials. */
  initials?: string;
  /** Those letters are Gurmukhi: drawn in the Gurbani face. */
  gurmukhi?: boolean;
  /** A real photo when SGPC published one; the gradient is the fallback. */
  src?: string | null;
  className?: string;
  rounded?: 'md' | 'lg' | 'full';
  /**
   * Play is laid over the tile: while the `group` it sits in is pointed at, or always,
   * for the one playing. The letters go as it comes up; showing through it they read as a
   * mistake rather than a hover state.
   */
  underPlay?: 'hover' | 'always';
}

export function ArtTile({
  name,
  seed,
  initials: given,
  gurmukhi,
  src,
  className,
  rounded = 'md',
  underPlay,
}: Props) {
  const art = artworkFor(seed ?? name);
  const initials = given ?? (seed === undefined ? art.initials : artworkFor(name).initials);

  /**
   * Photos are seeded as paths only — the images themselves are not in git, and
   * are fetched separately — so a 404 is the normal state of a fresh clone. The
   * gradient has to take over silently; a broken-image icon in every third row
   * is worse than no photo at all.
   */
  // Which src failed, rather than a boolean plus an effect to clear it: the
  // effect reset `broken` one render *after* a new src arrived, so a row
  // recycled from a broken photo to a good one showed the gradient for a
  // frame. Deriving it compares against the current src and cannot lag.
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);

  const showPhoto = Boolean(src) && brokenSrc !== src;

  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden bg-cover bg-center',
        rounded === 'full' ? 'rounded-full' : rounded === 'lg' ? 'rounded-lg' : 'rounded-md',
        className
      )}
      style={showPhoto ? undefined : { backgroundImage: art.backgroundImage }}
    >
      {showPhoto ? (
        <img
          src={src!}
          alt=""
          loading="lazy"
          onError={() => setBrokenSrc(src ?? null)}
          className="size-full object-cover"
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            'select-none font-semibold text-white/90',
            // Letter-spacing pulls a Gurmukhi headline apart; the roman keeps it.
            // The Gurmukhi is larger because its letters hang from a line, and
            // fill less of their size than capitals do.
            gurmukhi ? 'font-gurbani text-[0.9em]' : 'text-[0.7em] tracking-wide',
            // The button over a row's tile comes up for the keyboard as well.
            underPlay &&
              'transition-opacity group-hover:opacity-0 group-has-focus-visible/art:opacity-0',
            underPlay === 'always' && 'opacity-0'
          )}
        >
          {initials}
        </span>
      )}
    </div>
  );
}

/** A shabad's tile, by @kp/core's `playableTile` — the same tile the phone draws. */
export function PlayableArt({
  item,
  className,
  underPlay,
}: {
  item: Playable;
  className?: string;
  underPlay?: Props['underPlay'];
}) {
  return (
    <ArtTile
      name={item.title}
      {...playableTile(item)}
      className={className}
      underPlay={underPlay}
    />
  );
}
