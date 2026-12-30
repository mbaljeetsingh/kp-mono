/**
 * The persistent transport.
 *
 * Never unmounts — it sits outside the router outlet, so navigating does not
 * interrupt playback or reset the queue. On a phone the whole strip opens the
 * full player, which is the gesture people already expect from every other
 * music app; the controls stop that from firing so a tap on Play is a play.
 */
import { LOAD_FAILED } from '@kp/playback';
import { ChevronUp, Music } from 'lucide-react';
import { useState } from 'react';

import { PlayableArt } from '~/components/ArtTile';
import { FavoriteButton } from '~/components/FavoriteButton';
import { LiveBadge } from '~/components/LiveBadge';
import { NowPlayingSheet } from '~/components/NowPlaying';
import { PlayerControls } from '~/components/PlayerControls';
import { SeekBar } from '~/components/SeekBar';
import { ShabadMenu } from '~/components/ShabadMenu';
import { ShuffleButton } from '~/components/ShuffleButton';
import { usePlayer } from '~/lib/player';

export function PlayerBar() {
  const current = usePlayer((s) => s.current);
  const failed = usePlayer((s) => s.failed !== null && s.failed === s.current?.id);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Nothing loaded is a way in rather than a dead strip of controls.
  if (!current) {
    return (
      <footer className="border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-3 py-2 sm:px-4 sm:py-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
            <Music className="size-4 text-muted-foreground" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">Nothing playing</span>
            <span className="block truncate text-xs text-muted-foreground">
              Choose a shabad to play
            </span>
          </span>
          <ShuffleButton />
        </div>
      </footer>
    );
  }

  return (
    <>
      <footer className="border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-3 py-2 sm:gap-4 sm:px-4 sm:py-3">
          {/* Tapping opens the sheet only where there is no side panel. On a
              wide screen the full player is already on screen, so a sheet over
              the top of it would be a second copy of the same thing. */}
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              aria-label="Open the full player"
              className="flex min-w-0 flex-1 items-center gap-3 text-left lg:pointer-events-none"
            >
              <PlayableArt item={current} className="size-10 text-lg" />
              <span className="min-w-0 flex-1">
                {/* English alone: the strip has one line for a title, and the
                    tile beside it carries the Gurmukhi letters. */}
                <span className="block truncate text-sm font-medium">{current.title}</span>
                {/* Inline with the subtitle, not under it: on its own line the
                  badge wrapped below the transport and pushed the whole strip
                  out of alignment whenever a station was playing. */}
                <span className="flex min-w-0 items-center gap-2">
                  {current.isLive ? <LiveBadge /> : null}
                  {failed ? (
                    <span role="alert" className="truncate text-xs text-destructive">
                      {LOAD_FAILED}
                    </span>
                  ) : (
                    <span className="truncate text-xs text-muted-foreground">
                      {current.subtitle ?? current.artist}
                    </span>
                  )}
                </span>
              </span>
              <ChevronUp className="size-4 shrink-0 text-muted-foreground lg:hidden" />
            </button>

            {/* Beside the thing it applies to, which is the title — on a wide
                bar the far right is the transport's, and a heart there reads
                as part of playback, which it is not: it says something about
                this shabad. On a phone, where the transport is two icons at
                the end of the strip, this same slot is the one right before
                them — which is where every phone player puts it, and it is the
                only way to save what is playing without opening the sheet.
                A broadcast is not something to save — there is no rendition
                behind it. */}
            {current.isLive ? null : <FavoriteButton id={current.id} name={current.title} />}
          </div>

          {/* The height is the column's, not the seek bar's — a live feed draws
              no scrubber, and the controls centre in the space instead of
              riding at the top of an empty one. */}
          <div className="hidden min-h-16 flex-[2] flex-col items-center justify-center gap-1 sm:flex">
            <PlayerControls />
            <SeekBar />
          </div>

          {/* Matches the left column's flex-1 so the transport in the middle is
              centred on the bar rather than on whatever is left over. */}
          <div className="flex shrink-0 items-center justify-end gap-1 sm:flex-1">
            {/* The phone keeps play and next on the bar; everything else is a
                tap away in the sheet. Four icons beside a title at this width
                left the title one character wide. */}
            <div className="sm:hidden">
              <PlayerControls compact />
            </div>
            {/* The menu takes the empty end of the wide bar rather than a slot
                beside the heart: that column is the title's, and at tablet
                widths the transport has already squeezed it to a few letters —
                one more icon there took the last of them. On a phone the sheet
                carries it, up by the title. */}
            {current.isLive ? null : (
              <ShabadMenu
                item={current}
                name={current.title}
                inPlayer
                className="hidden rounded-full sm:inline-flex"
              />
            )}
          </div>
        </div>
      </footer>

      <NowPlayingSheet open={sheetOpen} onOpenChange={setSheetOpen} />
    </>
  );
}
