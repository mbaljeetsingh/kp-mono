/** The cards at the top of Home: what is live, today's Hukamnama, and two ways in. */
import { useHukamnama, usePlayAnyShabad } from '@kp/api';
import { DEFAULT_STATION, HOME_COPY, HUKAMNAMA_URL, stationPlayable } from '@kp/core';
import {
  ArrowUpRight,
  AudioLines,
  LoaderCircle,
  Radio,
  Shuffle,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { ArtTile } from '~/components/ArtTile';
import { LiveBadge } from '~/components/LiveBadge';
import { PlayCircle } from '~/components/PlayCircle';
import { BANIDB_BASE } from '~/lib/links';
import { playerStore, usePlayable } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { artistPhotoUrl, supabase } from '~/lib/supabase';
import { cn } from '~/lib/utils';

const LIVE = stationPlayable(DEFAULT_STATION);

export function LiveCard() {
  const { playing, press } = usePlayable(LIVE);
  return (
    <button
      type="button"
      onClick={press}
      aria-label={`${playing ? 'Pause' : 'Play'} ${DEFAULT_STATION.name}, live`}
      className="flex h-full w-full items-center gap-3 rounded-xl bg-live-card py-2 pr-3 pl-2 text-left text-live-card-foreground hover:brightness-110"
    >
      {/* Gives way to the name where the column is narrow: it read "Sri Harimandir …". */}
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/15 @2xl:@max-[50rem]:hidden">
        <Radio className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <LiveBadge onLiveCard />
        <span className="truncate text-base leading-5 font-semibold">{DEFAULT_STATION.name}</span>
      </span>
      <PlayCircle onLiveCard playing={playing} />
    </button>
  );
}

/**
 * Today's Hukamnama, sung. There is only a card on a day a ragi here has sung it:
 * to read it, and for its Katha, there is an app of its own.
 */
export function HukamnamaCard() {
  const { data } = useHukamnama(supabase, BANIDB_BASE);
  return data ? <Hukamnama {...data} /> : null;
}

function Hukamnama({ shabad, source }: NonNullable<ReturnType<typeof useHukamnama>['data']>) {
  const { playing, press } = usePlayable(shabad);
  const ragi = shabad.subtitle ?? shabad.artist ?? '';

  return (
    <section className="relative overflow-hidden rounded-xl bg-linear-100 from-verse-active-from to-verse-active-to py-3 pr-3 pl-[18px] @2xl:flex @2xl:items-center @2xl:gap-7 @2xl:py-4 @2xl:pr-[18px] @2xl:pl-6">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-highlight" />
      <div className="min-w-0 flex-1">
        <div className="flex justify-between gap-4 text-[13px] leading-[18px] @2xl:justify-start">
          <h2 className="font-semibold whitespace-nowrap">{HOME_COPY.hukamnama.title}</h2>
          {/* Above the card's own button, and in a new tab: leaving in this one
              would stop what is playing. */}
          <a
            href={HUKAMNAMA_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="relative z-10 flex items-center gap-1 font-medium whitespace-nowrap text-primary hover:underline"
          >
            <span className="max-[389px]:hidden">{HOME_COPY.hukamnama.read}</span>
            {HOME_COPY.hukamnama.site}
            <ArrowUpRight className="-ml-0.5 size-3.5" />
          </a>
        </div>
        <p
          lang={shabad.titleGurmukhi ? 'pa' : undefined}
          className="mt-1 mb-2 font-gurbani text-xl leading-[1.6] font-semibold text-balance text-verse @2xl:my-0.5 @2xl:text-[25px]"
        >
          {shabad.titleGurmukhi ?? shabad.title}
        </p>
      </div>
      <div className="flex items-center gap-2.5">
        <ArtTile
          name={ragi}
          src={artistPhotoUrl(shabad.artistPhoto)}
          rounded="full"
          className="size-[34px] text-sm"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] leading-[17px] font-medium">Sung by {ragi}</p>
          {source ? (
            <p className="truncate text-[12.5px] leading-[17px] text-muted-foreground">{source}</p>
          ) : null}
        </div>
        {/* The whole card is its press. */}
        <button
          type="button"
          onClick={press}
          aria-label={`${playing ? 'Pause' : 'Play'} ${HOME_COPY.hukamnama.title}, sung by ${ragi}`}
          className="after:absolute after:inset-0"
        >
          <PlayCircle quiet playing={playing} />
        </button>
      </div>
    </section>
  );
}

/** For somebody with nothing in mind. */
export function StartTiles() {
  const anyShabad = usePlayAnyShabad(supabase, playerStore, () =>
    toast.error('Could not pick a shabad. Try again.')
  );
  const quick = useStartQuickListen();

  return (
    <div className="grid h-full grid-cols-2 gap-2.5 @2xl:gap-3">
      <StartTile
        icon={Shuffle}
        {...HOME_COPY.play}
        pending={anyShabad.pending}
        onClick={anyShabad.play}
      />
      <StartTile
        icon={AudioLines}
        {...HOME_COPY.quick}
        pending={quick.pending}
        onClick={() => quick.open()}
      />
    </div>
  );
}

function StartTile({
  icon: Icon,
  title,
  note,
  pending,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  note: string;
  pending: boolean;
  onClick: () => void;
}) {
  const Mark = pending ? LoaderCircle : Icon;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      // Tighter below 390px, where the words would be cut; at 320 they need all of it.
      className="flex min-h-[58px] min-w-0 items-center gap-2.5 rounded-xl bg-muted px-3 text-left hover:bg-accent max-[389px]:gap-2 max-[389px]:px-2.5"
    >
      <Mark
        className={cn(
          'size-5 shrink-0 max-[340px]:hidden',
          pending ? 'animate-spin' : 'text-primary'
        )}
      />
      <span className="min-w-0">
        <span className="block truncate text-[14.5px] leading-[19px] font-semibold">{title}</span>
        <span className="block truncate text-xs leading-[15px] text-muted-foreground max-[389px]:text-[11px]">
          {note}
        </span>
      </span>
    </button>
  );
}
