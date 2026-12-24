/**
 * A rendition's title: the line in Gurmukhi, and in English under it.
 *
 * Both, because half of those listening read one and half the other, and a menu
 * to pick between them was one more thing to find. The Gurmukhi gets the Gurbani
 * face and `lang="pa"`, so a screen reader reads it in a Punjabi voice. A
 * rendition with no shabad linked has only its English.
 *
 * A paragraph each: that is what the loading rows grey out.
 */
import type { Playable } from '@kp/core';

import { cn } from '~/lib/utils';

export function ShabadTitle({ item, className }: { item: Playable; className?: string }) {
  if (!item.titleGurmukhi) {
    return <p className={cn('truncate text-sm', className)}>{item.title}</p>;
  }
  return (
    <>
      <p lang="pa" className={cn('truncate font-gurbani text-[16.5px] leading-[25px]', className)}>
        {item.titleGurmukhi}
      </p>
      <p className={cn('truncate text-[13.5px] leading-[18px]', className)}>{item.title}</p>
    </>
  );
}
