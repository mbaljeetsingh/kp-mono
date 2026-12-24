/**
 * One search for everything: ragis first, then shabads.
 *
 * Ragis come first because a name that matches a ragi is almost always a
 * search for that ragi, and their shabads are one tap further on. They are
 * filtered on the device — the directory is one small cached list, and a
 * round trip per keystroke for it would be the slower way to get the same rows.
 * Their names are roman, so Punjabi keystrokes are never held against them.
 *
 * Nothing typed yet is a page of its own (SearchEmptyState). That is decided on
 * the box as it stands, not the debounced term, so the shelves leave with the
 * first keystroke and come back the moment the box is cleared.
 */
import { minSearchLength, useArtists, useSearchResults } from '@kp/api';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useDebounceValue } from 'usehooks-ts';

import { RagiShelf } from '~/components/RagiCard';
import { SearchEmptyState } from '~/components/SearchEmptyState';
import { SearchField } from '~/components/SearchField';
import { ShabadList } from '~/components/ShabadList';
import { ShelfHeader } from '~/components/Shelf';
import { useRecentSearches } from '~/lib/recent-searches';
import { useSearchScript } from '~/lib/search-script';
import { supabase } from '~/lib/supabase';

const RAGI_LIMIT = 8;

export function SearchRoute() {
  const { q = '' } = useSearch({ from: '/search' });
  const typed = q.trim();
  const [term] = useDebounceValue(typed, 120);
  const navigate = useNavigate();
  const { save } = useRecentSearches();
  const [script] = useSearchScript();
  const min = minSearchLength(script);
  const ready = term.length >= min;

  const { results, items, headings } = useSearchResults(supabase, term, script);
  const artists = useArtists(supabase);

  const needle = term.toLowerCase();
  const ragis =
    ready && script === 'en'
      ? (artists.data ?? [])
          .filter((a) => (a.display_name ?? a.name).toLowerCase().includes(needle))
          .slice(0, RAGI_LIMIT)
      : [];

  return (
    <section className="flex flex-col gap-6">
      {/* A desktop searches from the header; a phone has no room there. Not focused
          for them: the keyboard would cover what there is to browse. */}
      <SearchField className="sm:hidden [&_input]:h-11" />

      {/* Said rather than left blank: a search box that does nothing for one
          character reads as broken. */}
      {!typed ? (
        <SearchEmptyState
          onSearch={(next) => void navigate({ to: '/search', search: { q: next }, replace: true })}
        />
      ) : typed.length < min ? (
        <p className="px-1 text-sm text-muted-foreground">Type at least {min} characters.</p>
      ) : !ready ? null : (
        <>
          {ragis.length ? <RagiShelf artists={ragis} onPick={() => save(term)} /> : null}

          <section className="flex flex-col gap-2">
            <ShelfHeader title="Shabads" />
            {results.isRefetchError ? (
              <p className="px-1 text-sm text-muted-foreground">Could not refresh these results.</p>
            ) : null}
            {results.isError && !results.data ? (
              <p className="px-1 text-sm text-muted-foreground">Could not search just now.</p>
            ) : (
              <ShabadList
                items={items}
                onPlay={() => save(term)}
                loading={results.isLoading || results.isFetchingNextPage}
                // Not while the last term's rows stand in: their pages are not this query's.
                hasMore={results.hasNextPage && !results.isPlaceholderData}
                onLoadMore={() => void results.fetchNextPage()}
                // Punjabi's term is GurbaniLipi keystrokes, which read as nonsense here.
                empty={script === 'pa' ? 'Nothing matches.' : `Nothing matches “${term}”.`}
                headings={headings}
                emptyHint="Most of the archive is still untagged — it may simply not be findable yet."
              />
            )}
            {results.isFetchNextPageError ? (
              <p className="px-1 text-sm text-muted-foreground">Could not load more. Try again.</p>
            ) : null}
          </section>
        </>
      )}
    </section>
  );
}
