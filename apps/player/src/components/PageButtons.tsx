/** The two ways to play a page of shabads: all of it, or a line from each. */
import { HOME_COPY } from '@kp/core';
import { AudioLines, LoaderCircle, Play } from 'lucide-react';

const PILL =
  'flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full text-[14.5px] font-semibold disabled:opacity-60 @2xl:flex-none @2xl:px-10';

export function PageButtons({
  label,
  onPlay,
  onQuickListen,
  pending,
}: {
  label: string;
  onPlay: () => void;
  /** Absent where there are too few ragis for one. */
  onQuickListen?: () => void;
  pending: boolean;
}) {
  return (
    <div className="flex gap-2.5">
      <button
        type="button"
        onClick={onPlay}
        className={`${PILL} bg-primary text-primary-foreground hover:bg-primary-hover`}
      >
        <Play className="size-4 fill-current" />
        {label}
      </button>
      {onQuickListen ? (
        <button
          type="button"
          onClick={onQuickListen}
          disabled={pending}
          className={`${PILL} bg-muted hover:bg-accent`}
        >
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <AudioLines className="size-4" />
          )}
          {HOME_COPY.quick.title}
        </button>
      ) : null}
    </div>
  );
}
