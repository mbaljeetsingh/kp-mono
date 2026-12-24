import { useShabadsByArtist } from '@kp/api';
import { Link, useParams } from '@tanstack/react-router';
import { ChevronLeft } from 'lucide-react';

import { ShabadList } from '~/components/ShabadList';
import { supabase } from '~/lib/supabase';

export function RagiRoute() {
  const { name } = useParams({ from: '/ragis/$name' });
  const query = useShabadsByArtist(supabase, name);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section className="flex flex-col gap-4">
      <Link
        to="/ragis"
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Ragis
      </Link>

      <h1 className="font-display text-3xl font-semibold">{name}</h1>

      {query.isError && !query.data ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load these shabads.
        </p>
      ) : (
        <ShabadList
          items={items}
          // Pending, not loading: a request held for a connection is not loading.
          loading={query.isPending || query.isFetchingNextPage}
          hasMore={query.hasNextPage}
          onLoadMore={() => void query.fetchNextPage()}
          empty="Nothing tagged for this ragi yet."
        />
      )}
    </section>
  );
}
