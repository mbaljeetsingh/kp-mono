/** The round play mark a card carries. Only drawn: the button is whatever it sits in. */
import { LoaderCircle, Pause, Play } from 'lucide-react';

import { cn } from '~/lib/utils';

export function PlayCircle({
  playing,
  pending,
  quiet,
  onLiveCard,
  className,
}: {
  playing: boolean;
  /** Pressed, and still fetching what to play. */
  pending?: boolean;
  /** On a card whose words matter more than its button. */
  quiet?: boolean;
  /** On the radio card, whose fill is as strong as the button's: the card's two colours, swapped. */
  onLiveCard?: boolean;
  className?: string;
}) {
  const Icon = playing ? Pause : Play;
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-[38px] shrink-0 items-center justify-center rounded-full',
        onLiveCard
          ? 'bg-live-card-foreground text-live-card'
          : quiet
            ? 'border border-border bg-background text-primary'
            : 'bg-primary text-primary-foreground',
        className
      )}
    >
      {pending ? (
        <LoaderCircle className="size-4 animate-spin" />
      ) : (
        <Icon className={cn('size-4 fill-current', !playing && 'ml-0.5')} />
      )}
    </span>
  );
}
