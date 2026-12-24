/**
 * Rows standing in for a list that is loading.
 *
 * These are real ShabadRows greyed out from here, so a change to the row needs
 * no change to this file. Space is held from the first frame so nothing jumps,
 * but the rows stay blank for a moment: a fast load should not flash.
 */
import { PLACEHOLDER_PLAYABLE, SKELETON_DELAY_MS, SKELETON_ROWS } from '@kp/core';
import { useEffect, useState } from 'react';

import { ShabadRow, type RowView } from '~/components/ShabadRow';
import { cn } from '~/lib/utils';

// The artwork's gradient is an inline style, which only !important can override.
// Lines sit flush against each other, so the bars are squeezed where only the eye
// sees it, which is what parts them without moving the layout.
const GREYED_OUT =
  '[&_[style]]:!bg-none [&_[style]]:bg-muted [&_button]:invisible [&_span]:invisible ' +
  '[&_p]:w-fit [&_p]:max-w-full [&_p]:scale-y-75 [&_p]:rounded [&_p]:bg-muted [&_p]:text-transparent ' +
  // The row's time, and its menu: the one button directly in the row.
  '[&_.tabular-nums]:visible [&_.tabular-nums]:scale-y-75 [&_.tabular-nums]:rounded [&_.tabular-nums]:bg-muted [&_.tabular-nums]:text-transparent ' +
  '[&>div>button]:visible [&>div>button]:scale-[0.6] [&>div>button]:rounded-md [&>div>button]:!bg-muted [&>div>button_svg]:invisible ' +
  // Its heart, the button that is pressed or not, only where that shows without a hover.
  'touch:[&_[aria-pressed]]:visible touch:[&_[aria-pressed]]:scale-[0.6] touch:[&_[aria-pressed]]:rounded-md touch:[&_[aria-pressed]]:!bg-muted touch:[&_[aria-pressed]_svg]:invisible';

/** Whether a load has gone on long enough to draw something for it. */
export function useSlowLoad(): boolean {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return slow;
}

export function ShabadRowSkeletons({
  view,
  rows = SKELETON_ROWS,
}: {
  view?: RowView;
  rows?: number;
}) {
  const show = useSlowLoad();

  return (
    <>
      <p className="sr-only">Loading…</p>
      <div
        inert
        aria-hidden
        className={cn('flex flex-col gap-0.5', GREYED_OUT, show ? 'animate-pulse' : 'invisible')}
      >
        {Array.from({ length: rows }, (_, i) => (
          <ShabadRow
            key={i}
            item={PLACEHOLDER_PLAYABLE}
            isCurrent={false}
            playing={false}
            view={view}
          />
        ))}
      </div>
    </>
  );
}
