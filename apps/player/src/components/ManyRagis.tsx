/** One shabad and the ragis who have sung it: the way to compare voices. */
import { usePlayRecordings, type ManyRagis } from '@kp/api';
import { counted } from '@kp/core';
import { Link } from '@tanstack/react-router';
import { toast } from 'sonner';

import { ArtTile } from '~/components/ArtTile';
import { PlayCircle } from '~/components/PlayCircle';
import { playerActions, playerStore, usePlayer } from '~/lib/player';
import { artistPhotoUrl, supabase } from '~/lib/supabase';
import { cn } from '~/lib/utils';

export function ManyRagisCard({ shabad, className }: { shabad: ManyRagis; className?: string }) {
  const { shabad_id: id, name, name_gurmukhi: gurmukhi, ragis, faces } = shabad;
  const { play, pending } = usePlayRecordings(supabase, playerStore, id, () =>
    toast.error('Could not play this shabad. Try again.')
  );
  const isCurrent = usePlayer((s) => s.current?.shabadId === id);
  const playing = usePlayer((s) => s.playing && s.current?.shabadId === id);

  return (
    <article
      className={cn('relative rounded-xl bg-muted py-3.5 pr-3.5 pl-4 hover:bg-accent', className)}
    >
      {/* The whole card opens the shabad. Only the play mark is a press of its own. */}
      <Link
        to="/shabad/$shabadId"
        params={{ shabadId: String(id) }}
        className="block outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
      >
        {gurmukhi ? (
          <p lang="pa" className="truncate font-gurbani text-lg leading-7 font-semibold text-verse">
            {gurmukhi}
          </p>
        ) : null}
        <p className="truncate text-[13px] leading-[18px] text-muted-foreground">{name}</p>
      </Link>
      <div className="mt-2.5 flex items-center gap-2.5">
        {/* Drawn over the link's own area, so a press on a face has to fall through to it. */}
        <span className="pointer-events-none flex">
          {faces.map((ragi) => (
            <ArtTile
              key={ragi.name}
              name={ragi.name}
              src={artistPhotoUrl(ragi.photo)}
              rounded="full"
              className="-ml-[9px] size-[34px] text-sm ring-2 ring-muted first:ml-0"
            />
          ))}
        </span>
        <span className="flex-1 text-[13.5px] font-medium">{counted(ragis, 'ragi')}</span>
        <button
          type="button"
          onClick={isCurrent ? playerActions.toggle : play}
          disabled={pending}
          aria-label={`${playing ? 'Pause' : 'Play'} ${name}, by ${counted(ragis, 'ragi')}`}
          className="relative z-10 rounded-full"
        >
          <PlayCircle quiet playing={playing} pending={pending} className="size-9" />
        </button>
      </div>
    </article>
  );
}
