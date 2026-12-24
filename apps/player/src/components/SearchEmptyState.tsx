/**
 * Search before anything is typed: the listener's recent searches, then the
 * archive to wander through, by the time of day, by shabad and by ragi.
 */
import { History, X } from 'lucide-react';

import { Button } from '@kp/ui/button';

import { DayParts } from '~/components/DayParts';
import { ManyRagisShelf, RagisShelf } from '~/components/Shelves';
import { useRecentSearches } from '~/lib/recent-searches';
import { useSearchScript } from '~/lib/search-script';
import { cn } from '~/lib/utils';

export function SearchEmptyState({ onSearch }: { onSearch: (term: string) => void }) {
  return (
    <>
      <RecentSearches onSearch={onSearch} />
      <DayParts />
      <ManyRagisShelf across />
      <RagisShelf />
    </>
  );
}

function RecentSearches({ onSearch }: { onSearch: (term: string) => void }) {
  const { terms, remove } = useRecentSearches();
  const [script] = useSearchScript();
  if (!terms.length) return null;

  return (
    // One row that scrolls sideways, as the phone's, so the shelves stay where they
    // are. Its bar stays, thin: a mouse has no other sign there is more.
    <ul aria-label="Recent searches" className="flex gap-2 overflow-x-auto [scrollbar-width:thin]">
      {terms.map((term) => (
        <li key={term} className="flex shrink-0 items-center rounded-full bg-accent pl-3 pr-1">
          <button
            type="button"
            onClick={() => onSearch(term)}
            className="flex h-8 min-w-0 items-center gap-1.5 hover:text-primary"
          >
            <History aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            {/* The nudge: GurbaniLipi's letters sit 2px above the middle of their line. */}
            <span
              className={cn(
                'truncate text-sm',
                script === 'pa' && 'translate-y-0.5 font-gurmukhi text-base'
              )}
            >
              {term}
            </span>
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            // A Punjabi term is GurbaniLipi keys: a screen reader would spell out nonsense.
            aria-label={script === 'pa' ? 'Remove this search' : `Remove ${term}`}
            onClick={() => remove(term)}
            className="size-6 rounded-full text-muted-foreground"
          >
            <X className="size-3" />
          </Button>
        </li>
      ))}
    </ul>
  );
}
