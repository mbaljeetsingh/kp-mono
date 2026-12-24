import { cn } from '~/lib/utils';

/** Says a feed is live. A dot rather than a word alone, so it reads at a glance. */
export function LiveBadge({
  onLiveCard,
}: {
  /** On the radio card, where the word in red cannot be read. */
  onLiveCard?: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-[11px] font-medium tracking-wide',
        onLiveCard ? 'text-live-card-foreground' : 'text-live'
      )}
    >
      <span
        className={cn(
          'size-1.5 animate-pulse rounded-full',
          onLiveCard ? 'bg-live-card-mark' : 'bg-live'
        )}
      />
      LIVE
    </span>
  );
}
