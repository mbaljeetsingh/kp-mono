/** Every shabad that several ragis here have sung, the most sung first. */
import { useManyRagis } from '@kp/api';
import { HOME_COPY } from '@kp/core';

import { EmptyState } from '~/components/EmptyState';
import { InfiniteScroll } from '~/components/InfiniteScroll';
import { ManyRagisCard } from '~/components/ManyRagis';
import { supabase } from '~/lib/supabase';

export function ManyRagisRoute() {
  const query = useManyRagis(supabase);
  const shabads = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section className="flex flex-col gap-4">
      <header>
        <h1 className="font-display text-3xl font-semibold">{HOME_COPY.many.title}</h1>
        <p className="text-sm text-muted-foreground">{HOME_COPY.many.note}</p>
      </header>

      {query.isError && !query.data ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load these shabads.
        </p>
      ) : null}
      {query.isSuccess && !shabads.length ? (
        <EmptyState title="No shabad here has many ragis yet." />
      ) : null}

      <div className="grid gap-3 @2xl:grid-cols-2">
        {shabads.map((shabad) => (
          <ManyRagisCard key={shabad.shabad_id} shabad={shabad} className="min-w-0" />
        ))}
      </div>
      <InfiniteScroll
        onLoadMore={() => void query.fetchNextPage()}
        hasMore={query.hasNextPage}
        loading={query.isFetchingNextPage}
      />
    </section>
  );
}
