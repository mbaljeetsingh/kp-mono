/**
 * The shelves Home and an empty Search are made of. Which ones, in what order and
 * under what words is @kp/core's home.ts, shared with the app.
 */
import {
  useArtists,
  useManyRagisShelf,
  useMoreFromRagi,
  useNewShabads,
  useRecentShabads,
  useSteadyOrder,
  useSungAtHour,
  type Visiting,
} from '@kp/api';
import { dayPartAt, HOME_COPY, HOME_HOUR, HOME_RECENT, RECENT_SHELF_FETCH } from '@kp/core';
import { Button } from '@kp/ui/button';
import { Link } from '@tanstack/react-router';
import { Pause, Play } from 'lucide-react';

import { PlayableArt } from '~/components/ArtTile';
import { CoverShelf } from '~/components/Cover';
import { ManyRagisCard } from '~/components/ManyRagis';
import { RagiShelf } from '~/components/RagiCard';
import { ShabadList } from '~/components/ShabadList';
import { SEE_ALL, SeeAll, ShelfHeader } from '~/components/Shelf';
import { playerActions, usePlayer } from '~/lib/player';
import { useSession } from '~/lib/session';
import { supabase } from '~/lib/supabase';
import { cn } from '~/lib/utils';

const RAGI_LIMIT = 12;

/** What is new, under the heading that fits this visit. */
export function NewShelf({ visiting }: { visiting: Visiting | null }) {
  const { data, isPending, isError, refetch } = useNewShabads(supabase, visiting);
  const title = data?.title ?? 'Recently added';
  const seeAll = (
    <Link to="/shabads" className={SEE_ALL}>
      <SeeAll of={title} />
    </Link>
  );

  // Not the same as nothing new, and "See all" here is the only way to the archive.
  if (isError && !data) {
    return (
      <section className="flex flex-col gap-3">
        <ShelfHeader title={title}>{seeAll}</ShelfHeader>
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">
            Could not load what is new.
          </p>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      </section>
    );
  }
  if (!isPending && !data?.items.length) return null;

  return (
    <CoverShelf
      title={title}
      // Its line is held while it loads: the shelf under it would move by one.
      note={data ? data.note : '\u00a0'}
      items={data?.items ?? []}
      loading={isPending}
      action={seeAll}
    />
  );
}

/** The recent list, from the same query its own page reads. */
function useRecentShelf() {
  const { userId, recentSettled } = useSession();
  const ids = usePlayer((s) => s.recentIds);
  const { data, isLoading, isPlaceholderData } = useRecentShabads(
    supabase,
    userId,
    ids.slice(0, RECENT_SHELF_FETCH)
  );
  return {
    items: data ?? [],
    // How many are on their way: this browser knows what was played before it has the titles.
    coming: isLoading ? Math.min(ids.length, HOME_RECENT) : 0,
    // Whether an account's list has reached this browser, and whether these are its rows yet.
    recentSettled,
    loaded: !isPlaceholderData,
  };
}

/**
 * The way back in. Small, and under what is new: it is the shelf a listener knows.
 * Nothing at all for somebody who has not played yet. What is playing stays on it,
 * lit and where it was: left out, replaying a shabad from here looked like playing it
 * removed it.
 */
export function RecentShelf() {
  const recent = useRecentShelf();
  const items = useSteadyOrder(recent.items.slice(0, HOME_RECENT), {
    looking: recent.recentSettled,
    loaded: recent.loaded,
  });
  const currentId = usePlayer((s) => s.current?.id);
  const playing = usePlayer((s) => s.playing);
  if (!items.length && !recent.coming) return null;

  return (
    <section className="flex flex-col gap-3">
      <ShelfHeader title={HOME_COPY.recent.title}>
        <Link to="/recent" className={SEE_ALL}>
          <SeeAll of={HOME_COPY.recent.title} />
        </Link>
      </ShelfHeader>
      <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-3 @2xl:gap-3">
        {Array.from({ length: recent.coming }, (_, i) => (
          <span key={i} className="h-13 rounded-md bg-muted" />
        ))}
        {items.map((item, index) => {
          const isCurrent = item.id === currentId;
          const Icon = isCurrent && playing ? Pause : Play;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={`${isCurrent && playing ? 'Pause' : 'Play'} ${item.title}, ${item.subtitle ?? item.artist ?? ''}`}
              onClick={() =>
                isCurrent ? playerActions.toggle() : playerActions.playList(items, index)
              }
              className="group flex h-13 min-w-0 items-center overflow-hidden rounded-md bg-muted text-left hover:bg-accent"
            >
              <span className="relative shrink-0">
                <PlayableArt
                  item={item}
                  className="size-13 rounded-none text-lg"
                  underPlay={isCurrent ? 'always' : 'hover'}
                />
                <span
                  className={cn(
                    'absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100',
                    isCurrent && 'opacity-100'
                  )}
                >
                  <Icon className="size-4" />
                </span>
              </span>
              <span className="min-w-0 flex-1 px-2.5">
                <span
                  className={cn(
                    'block truncate text-[13px] leading-[17px] font-medium',
                    isCurrent && 'text-primary'
                  )}
                >
                  {item.title}
                </span>
                <span className="block truncate text-xs leading-4 text-muted-foreground">
                  {item.subtitle ?? item.artist}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** A few of what is sung at this hour of the listener's own day. */
export function HourShelf({ visiting }: { visiting: Visiting | null }) {
  const part = visiting && dayPartAt(visiting.now);
  const { data, isPending } = useSungAtHour(supabase, part);
  if (!part || (!isPending && !data?.length)) return null;

  return (
    <section className="flex flex-col gap-2">
      <ShelfHeader title={HOME_COPY.hour.title} note={HOME_COPY.hour.note(part)}>
        <Link to="/time/$part" params={{ part: part.id }} className={SEE_ALL}>
          <SeeAll of={HOME_COPY.hour.title} />
        </Link>
      </ShelfHeader>
      <ShabadList view="hour" items={data ?? []} loading={isPending} expected={HOME_HOUR} />
    </section>
  );
}

/** More from whoever was played last. */
export function RagiMoreShelf({ visiting }: { visiting: Visiting | null }) {
  const recent = useRecentShelf();
  const { data } = useMoreFromRagi(
    supabase,
    visiting,
    recent.recentSettled && recent.loaded ? recent.items : null
  );
  if (!data?.items.length) return null;
  const title = HOME_COPY.ragi.title(data.ragi.name);

  return (
    <CoverShelf
      title={title}
      items={data.items}
      action={
        <Link to="/ragis/$name" params={{ name: data.ragi.artist }} className={SEE_ALL}>
          <SeeAll of={title} />
        </Link>
      }
    />
  );
}

/**
 * Cards in a row on a phone. On a computer as many as fill the space: two beside
 * Sung at this hour, four in twos across the whole column.
 */
export function ManyRagisShelf({ across }: { across?: boolean }) {
  const { data } = useManyRagisShelf(supabase);
  if (!data?.length) return null;

  return (
    <section className="flex flex-col gap-3">
      <ShelfHeader title={HOME_COPY.many.title} note={HOME_COPY.many.note}>
        <Link to="/many-ragis" className={SEE_ALL}>
          <SeeAll of={HOME_COPY.many.title} />
        </Link>
      </ShelfHeader>
      {/* Its bar stays, thin: a mouse has no other sign there is more. */}
      <div
        className={cn(
          '-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 [scrollbar-width:thin] @2xl:mx-0 @2xl:grid @2xl:overflow-visible @2xl:px-0',
          across
            ? '@2xl:grid-cols-2 @2xl:[&>*:nth-child(n+5)]:hidden'
            : '@2xl:[&>*:nth-child(n+3)]:hidden'
        )}
      >
        {data.map((shabad) => (
          <ManyRagisCard
            key={shabad.shabad_id}
            shabad={shabad}
            className="w-[322px] max-w-[calc(100vw-4rem)] shrink-0 snap-start @2xl:w-auto @2xl:max-w-none"
          />
        ))}
      </div>
    </section>
  );
}

export function RagisShelf() {
  const artists = useArtists(supabase);
  if (!artists.data?.length) return null;

  return (
    <RagiShelf
      artists={artists.data.slice(0, RAGI_LIMIT)}
      action={
        <Link to="/ragis" className={SEE_ALL}>
          <SeeAll of={HOME_COPY.ragis.title} />
        </Link>
      }
    />
  );
}
