/** Everything sung in one part of the day at Sri Harimandir Sahib. */
import { useShabadsSungIn } from '@kp/api';
import { canQuickListen, counted, dayPartById } from '@kp/core';
import { Link, useParams } from '@tanstack/react-router';

import { Back, BACK_LINK } from '~/components/BackLink';
import { dayPartGradient, SKY } from '~/components/DayParts';
import { PageButtons } from '~/components/PageButtons';
import { ShabadList } from '~/components/ShabadList';
import { playerActions } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { supabase } from '~/lib/supabase';

export function TimeRoute() {
  // The route has already turned away anything that is not a part of the day.
  const part = dayPartById(useParams({ from: '/time/$part' }).part)!;
  const query = useShabadsSungIn(supabase, part);
  const quick = useStartQuickListen();
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const total = query.data?.pages[0]?.total;
  const Sky = SKY[part.sky];

  return (
    <section className="flex flex-col gap-3">
      <Link to="/search" className={BACK_LINK}>
        <Back to="Search" />
      </Link>

      <header
        style={{ backgroundImage: dayPartGradient(part) }}
        className="relative overflow-hidden rounded-2xl px-5 py-4 text-white"
      >
        <Sky aria-hidden className="absolute -right-5 -bottom-9 size-40 opacity-15" />
        <p lang="pa" className="relative font-gurbani text-[34px] leading-normal font-semibold">
          {part.gurmukhi}
        </p>
        <h1 className="relative font-display text-[26px] leading-[30px] font-semibold">
          {part.name}
        </h1>
        <p className="relative mt-1 text-sm text-white/90">
          {part.hours}
          {total === undefined ? null : ` · ${counted(total, 'shabad')}`}
        </p>
      </header>

      {items.length ? (
        <PageButtons
          label="Play"
          onPlay={() => playerActions.playList(items, 0)}
          // Until all of it is here, what is here cannot say there are too few ragis.
          onQuickListen={
            query.hasNextPage || canQuickListen(items) ? () => quick.open({ part }) : undefined
          }
          pending={quick.pending}
        />
      ) : null}

      {query.isError && !query.data ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load these shabads.
        </p>
      ) : (
        <ShabadList
          view="hour"
          items={items}
          // Pending, not loading: a request held for a connection is not loading.
          loading={query.isPending || query.isFetchingNextPage}
          hasMore={query.hasNextPage}
          onLoadMore={() => void query.fetchNextPage()}
          empty="Nothing sung at this hour is here yet."
        />
      )}
    </section>
  );
}
