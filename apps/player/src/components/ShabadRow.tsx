/**
 * One rendition in a list.
 *
 * `isCurrent` and `playing` are passed in rather than read from the store: a
 * shelf of fifty rows each subscribing to the player is fifty subscriptions
 * re-evaluated ten times a second, when the parent already knows which row
 * matches.
 */
import { segmentTotal, sungOn, sungTime, type Playable } from '@kp/core';
import { Button } from '@kp/ui/button';
import { Pause, Play } from 'lucide-react';
import type { MouseEvent } from 'react';

import { ArtTile, PlayableArt } from '~/components/ArtTile';
import { FavoriteButton } from '~/components/FavoriteButton';
import { ShabadMenu } from '~/components/ShabadMenu';
import { ShabadTitle } from '~/components/ShabadTitle';
import { playerActions } from '~/lib/player';
import { useSession } from '~/lib/session';
import { artistPhotoUrl } from '~/lib/supabase';
import { clock, cn } from '~/lib/utils';

/**
 * What a row is about: the shabad and its length, the shabad and the time of day
 * it was sung, or, on a page about one shabad, the ragi and when they sang it.
 */
export type RowView = 'shabad' | 'hour' | 'recording';

// The play overlay covers the tile on hover; initials showing through it read as
// a mistake rather than a hover state.
const COVERED = '[&>span]:transition-opacity group-hover:[&>span]:opacity-0';

interface Props {
  item: Playable;
  isCurrent: boolean;
  playing: boolean;
  view?: RowView;
  /** Playing this row queues the rest of the list from here. */
  onPlay?: (item: Playable) => void;
}

export function ShabadRow({ item, isCurrent, playing, view = 'shabad', onPlay }: Props) {
  const { favorites } = useSession();
  const saved = favorites.has(item.id);
  const length = segmentTotal(item, 0);
  const ragi = item.subtitle ?? item.artist;
  const recording = view === 'recording';
  // Labels say what sets this row apart from the next.
  const name = recording && ragi ? ragi : item.title;
  const lit = isCurrent ? 'text-primary' : undefined;

  function toggle() {
    if (isCurrent) playerActions.toggle();
    else (onPlay ?? playerActions.play)(item);
  }

  /**
   * The whole row plays, as it does in every music app and in the mobile one:
   * the play overlay on the thumbnail was the only way in, and nobody aims for
   * a 44px square when the thing they mean to press is the title beside it.
   *
   * Controls that mean something else — the artist link, the heart, the menu,
   * the overlay button itself — are skipped by finding them in the click's
   * ancestry rather than by each one stopping propagation, so a control added
   * to this row later cannot forget to opt out and silently start playback.
   */
  function onRowClick(event: MouseEvent<HTMLDivElement>) {
    // The row's menu renders in a portal, and React routes a portal's events up
    // the component tree rather than the DOM tree — so choosing "Add to queue"
    // or a playlist arrived here as a click on the row and started playing the
    // thing you were quietly filing. Anything that did not physically land
    // inside the row is not a click on the row.
    if (!event.currentTarget.contains(event.target as Node)) return;
    if ((event.target as Element).closest('a,button')) return;
    toggle();
  }

  return (
    <div
      onClick={onRowClick}
      className={cn(
        'group flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent/50',
        isCurrent && 'bg-accent/60'
      )}
    >
      <div className="group/art relative shrink-0">
        {recording ? (
          <ArtTile
            name={name}
            src={artistPhotoUrl(item.artistPhoto)}
            rounded="full"
            className={cn('size-11 text-lg', COVERED, isCurrent && '[&>span]:opacity-0')}
          />
        ) : (
          <PlayableArt
            item={item}
            className={cn('size-11 text-lg', COVERED, isCurrent && '[&>span]:opacity-0')}
          />
        )}
        {/* Redundant for a mouse now that the row plays, and the reason this
            still works from a keyboard: it is the row's focusable control, and
            it is what a screen reader reads out as the play/pause state. */}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={isCurrent && playing ? `Pause ${name}` : `Play ${name}`}
          onClick={toggle}
          className={cn(
            // The hover pairs are spelled out because the ghost variant's own
            // hover text and dark hover fill would otherwise win over the artwork.
            'absolute inset-0 size-11 bg-black/45 text-white opacity-0 hover:bg-black/60 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-black/60',
            recording ? 'rounded-full' : 'rounded-md',
            isCurrent && 'opacity-100'
          )}
        >
          {isCurrent && playing ? <Pause /> : <Play />}
        </Button>
      </div>

      <div
        className={cn(
          'min-w-0 flex-1',
          !saved && 'group-hover:fade-under-8 group-has-focus-visible:fade-under-8'
        )}
      >
        {recording ? (
          <p className={cn('truncate text-[15px] leading-5', lit)}>{name}</p>
        ) : (
          <ShabadTitle item={item} className={lit} />
        )}
        {/* Plain text, deliberately. A link here made the ragi's name a target
            you had to miss in order to play the row — on a phone, where it sits
            under a title your thumb already covers, missing it is the hard
            part. The ragi is reachable from this row's menu, from the full
            player, and from the Ragis tab; playing what you tapped is not
            reachable any other way. */}
        <p className="truncate text-[12.5px] leading-[17px] text-muted-foreground">
          {recording ? sungOn(item) : ragi}
          {!recording && item.raag ? ` · ${item.raag}` : ''}
        </p>
      </div>

      {/* The heart comes up over the end of the text while the row is pointed at or
          reached by keyboard. In a place of its own it stood open on every row not
          saved, and cut names short beside it. The margin is its width and the gap,
          so saving gives it that place and leaves it under the pointer. Where there
          is no hover it always shows, after the time. The times hold a width so that
          saved hearts line up beside them. */}
      <div className="flex shrink-0 items-center gap-3 touch:flex-row-reverse">
        <FavoriteButton
          id={item.id}
          name={name}
          className={cn(
            'relative',
            !saved &&
              '-ml-11 opacity-0 transition-opacity group-hover:opacity-100 group-has-focus-visible:opacity-100 touch:ml-0 touch:opacity-100'
          )}
        />
        {/* Zero means untagged — a whole file whose length nobody knows until it
            loads, so showing 0:00 would be a lie. */}
        {view === 'hour' && item.sungSec !== undefined ? (
          <span className="min-w-14 text-right text-xs tabular-nums text-muted-foreground touch:min-w-0">
            {sungTime(item.sungSec)}
          </span>
        ) : length > 0 ? (
          <span className="min-w-9 text-right text-xs tabular-nums text-muted-foreground touch:min-w-0">
            {clock(length)}
          </span>
        ) : null}
      </div>
      <ShabadMenu item={item} name={name} />
    </div>
  );
}
