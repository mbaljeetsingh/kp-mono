/**
 * A shabad as a cover: its line, large, on the shabad's own colour.
 *
 * The archive has no cover art, and the line is better than any: it is what a
 * shabad is known by. The ragi comes second, under it.
 */
import { artworkFor, coverTextSize, playableTile, type Playable } from '@kp/core';
import { CarouselItem } from '@kp/ui/carousel';
import { Pause, Play } from 'lucide-react';
import type { ReactNode } from 'react';

import { ArtTile } from '~/components/ArtTile';
import { CarouselShelf } from '~/components/Shelf';
import { useSlowLoad } from '~/components/ShabadRowSkeletons';
import { playerActions, usePlayer } from '~/lib/player';
import { artistPhotoUrl } from '~/lib/supabase';
import { cn } from '~/lib/utils';

function Cover({
  item,
  isCurrent,
  playing,
  onPress,
}: {
  item: Playable;
  isCurrent: boolean;
  playing: boolean;
  onPress: () => void;
}) {
  const line = item.titleGurmukhi ?? item.title;
  const ragi = item.subtitle ?? item.artist ?? '';
  const Icon = isCurrent && playing ? Pause : Play;

  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={`${isCurrent && playing ? 'Pause' : 'Play'} ${item.title}, ${ragi}`}
      className="group/cover block w-full rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {/* A container of its own, so the line is sized by the cover it is on. */}
      <span className="@container relative block aspect-square overflow-hidden rounded-lg">
        <span
          className="absolute inset-0 flex flex-col justify-end p-[8.5cqw]"
          style={{ backgroundImage: artworkFor(playableTile(item).seed).backgroundImage }}
        >
          <span className="absolute inset-0 bg-linear-to-b from-black/5 to-black/25" />
          <span
            lang={item.titleGurmukhi ? 'pa' : undefined}
            className="relative font-gurbani leading-normal font-semibold text-balance text-white"
            style={{ fontSize: `${coverTextSize(line) * 100}cqw` }}
          >
            {line}
          </span>
        </span>
        <span
          className={cn(
            'absolute top-2.5 right-2.5 flex size-8 items-center justify-center rounded-full bg-black/40 text-white opacity-0 transition-opacity group-hover/cover:opacity-100',
            isCurrent && 'opacity-100'
          )}
        >
          <Icon className={cn('size-3.5 fill-current', Icon === Play && 'ml-0.5')} />
        </span>
      </span>
      <span
        className={cn(
          'mt-2 block truncate text-[13.5px] leading-[18px] font-medium',
          isCurrent && 'text-primary'
        )}
      >
        {item.title}
      </span>
      <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] leading-[18px] text-muted-foreground">
        <ArtTile
          name={ragi}
          src={artistPhotoUrl(item.artistPhoto)}
          rounded="full"
          className="size-[18px] text-[9px]"
        />
        <span className="truncate">{ragi}</span>
      </span>
    </button>
  );
}

const SLIDE = 'basis-40 pl-3 @2xl:basis-1/5 @2xl:pl-4';

/** A row of them. Playing one queues the rest of the row behind it. */
export function CoverShelf({
  title,
  note,
  action,
  items,
  loading,
  onPress = (index) => playerActions.playList([...items], index),
}: {
  title: string;
  note?: string | null;
  action?: ReactNode;
  items: readonly Playable[];
  /** Holds the row's place, so what is under it does not jump. */
  loading?: boolean;
  onPress?: (index: number) => void;
}) {
  const currentId = usePlayer((s) => s.current?.id);
  const playing = usePlayer((s) => s.playing);

  return (
    <CarouselShelf title={title} note={note} action={action} className="@2xl:-ml-4">
      {loading
        ? Array.from({ length: 5 }, (_, i) => (
            <CarouselItem key={i} className={SLIDE}>
              <CoverSkeleton />
            </CarouselItem>
          ))
        : items.map((item, index) => (
            <CarouselItem key={item.id} className={SLIDE}>
              <Cover
                item={item}
                isCurrent={item.id === currentId}
                playing={playing}
                onPress={() => (item.id === currentId ? playerActions.toggle() : onPress(index))}
              />
            </CarouselItem>
          ))}
    </CarouselShelf>
  );
}

function CoverSkeleton() {
  const slow = useSlowLoad();
  return (
    <div aria-hidden className={cn(slow ? 'animate-pulse' : 'invisible')}>
      <div className="aspect-square rounded-lg bg-muted" />
      <div className="mt-2.5 h-3 w-4/5 rounded bg-muted" />
      <div className="mt-2.5 mb-1 h-3 w-3/5 rounded bg-muted" />
    </div>
  );
}
