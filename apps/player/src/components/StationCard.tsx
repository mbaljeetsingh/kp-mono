/**
 * One station.
 *
 * A station that fails to start says so on its own card. A dark mount is the
 * normal state for half these gurdwaras at any hour, and leaving a tap that
 * appears to do nothing is worse than saying "off air".
 */
import { stationPlayable, type Station } from '@kp/core';
import { LOAD_FAILED } from '@kp/playback';
import { Radio } from 'lucide-react';

import { LiveBadge } from '~/components/LiveBadge';
import { playerActions, usePlayer } from '~/lib/player';
import { cn } from '~/lib/utils';

export function StationCard({ station, featured }: { station: Station; featured?: boolean }) {
  const playable = stationPlayable(station);
  const currentId = usePlayer((s) => s.current?.id);
  const playing = usePlayer((s) => s.playing);
  const starting = usePlayer((s) => s.starting);
  const failed = usePlayer((s) => s.failed === playable.id);

  const isCurrent = currentId === playable.id;
  const isStarting = starting === playable.id;

  return (
    <button
      type="button"
      onClick={() => (isCurrent ? playerActions.toggle() : playerActions.play(playable))}
      className={cn(
        'flex items-center gap-3 rounded-xl border px-3 py-3 text-left',
        // The radio card, as on Home. Selected, it says so with its badge.
        featured
          ? 'border-transparent bg-live-card text-live-card-foreground hover:brightness-110'
          : 'border-border hover:bg-accent/50',
        isCurrent && !featured && 'border-primary/50 bg-accent/60'
      )}
    >
      <Radio className={cn('size-4 shrink-0', isCurrent && !featured && 'text-primary')} />

      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{station.name}</span>
        {station.place ? (
          <span
            className={cn(
              'block truncate text-xs',
              featured ? 'text-live-card-foreground/80' : 'text-muted-foreground'
            )}
          >
            {station.place}
          </span>
        ) : null}
      </span>

      {/* "Connecting…" is set only by an explicit attempt. Inferring it from
          "selected but not playing" is equally true of a station the listener
          deliberately stopped, which left cards reading Connecting for as long
          as they stayed selected. */}
      {isStarting || failed ? (
        <span
          className={cn(
            'shrink-0 text-xs',
            featured ? 'text-live-card-foreground/80' : 'text-muted-foreground'
          )}
        >
          {failed ? LOAD_FAILED : 'Connecting…'}
        </span>
      ) : isCurrent && playing ? (
        <LiveBadge onLiveCard={featured} />
      ) : null}
    </button>
  );
}
