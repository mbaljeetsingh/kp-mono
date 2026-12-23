/** One shabad, and every ragi here who has sung it. */
import { useShabadLine, useShabadRecordings } from '@kp/api';
import { canQuickListen, HOME_COPY, knownBy } from '@kp/core';
import { Link, useParams } from '@tanstack/react-router';

import { Back, BACK_LINK } from '~/components/BackLink';
import { PageButtons } from '~/components/PageButtons';
import { ShabadList } from '~/components/ShabadList';
import { BANIDB_BASE } from '~/lib/links';
import { playerActions } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { supabase } from '~/lib/supabase';

export function ShabadRoute() {
  // The route has already turned away anything that is not a number.
  const shabadId = Number(useParams({ from: '/shabad/$shabadId' }).shabadId);
  const query = useShabadRecordings(supabase, shabadId);
  const quick = useStartQuickListen();
  const recordings = query.data ?? [];
  const known = knownBy(recordings);
  const { translation, source } = useShabadLine(BANIDB_BASE, shabadId, known?.mainVerseId);

  return (
    <section className="flex flex-col gap-3">
      <Link to="/many-ragis" className={BACK_LINK}>
        <Back to={HOME_COPY.many.title} />
      </Link>

      {known ? (
        <header className="relative overflow-hidden rounded-xl bg-linear-100 from-verse-active-from to-verse-active-to py-4 pr-[18px] pl-[22px]">
          <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-highlight" />
          <h1
            lang={known.titleGurmukhi ? 'pa' : undefined}
            className="font-gurbani text-[26px] leading-[1.55] font-semibold text-balance text-verse"
          >
            {known.titleGurmukhi ?? known.title}
          </h1>
          {/* The translation when BaniDB has it, and the line in English letters until then. */}
          <p className="mt-1.5 text-[15px] leading-[1.42] text-pretty">
            {translation ?? known.title}
          </p>
          {source ? <p className="mt-2 text-[13px] text-muted-foreground">{source}</p> : null}
        </header>
      ) : null}

      {known ? (
        <PageButtons
          label={recordings.length > 1 ? `Play all ${recordings.length}` : 'Play'}
          onPlay={() => playerActions.playList(recordings, 0)}
          onQuickListen={canQuickListen(recordings) ? () => quick.open({ shabadId }) : undefined}
          pending={quick.pending}
        />
      ) : null}

      {query.isError && !query.data ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load this shabad.
        </p>
      ) : (
        <ShabadList
          view="recording"
          items={recordings}
          // Pending, not loading: a request held for a connection is not loading, and
          // this empty text over it would say nobody has.
          loading={query.isPending}
          empty="Nobody here has sung this shabad yet."
        />
      )}
    </section>
  );
}
