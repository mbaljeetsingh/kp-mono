/** What every shelf on Home and on an empty Search is made of. */
import { Carousel, CarouselContent, CarouselNext, CarouselPrevious } from '@kp/ui/carousel';
import type { ReactNode } from 'react';

import { cn } from '~/lib/utils';

/** For the `Link` to all of it. A class, because each goes to a route of its own. */
export const SEE_ALL =
  'shrink-0 pt-1.5 text-[13px] leading-5 text-muted-foreground hover:text-foreground';

/** Read out as "See all, Ragis": a page of shelves is otherwise a list of "See all". */
export function SeeAll({ of }: { of: string }) {
  return (
    <>
      See all<span className="sr-only">, {of}</span>
    </>
  );
}

export function ShelfHeader({
  title,
  note,
  children,
}: {
  title: string;
  note?: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        {/* Two lines for a shelf named after a ragi: the end of the name is the part to read. */}
        <h2 className="line-clamp-2 font-display text-[22px] leading-7 font-semibold">{title}</h2>
        {note ? <p className="text-[13px] leading-[18px] text-muted-foreground">{note}</p> : null}
      </div>
      {children}
    </div>
  );
}

/**
 * A shelf that runs sideways: swiped on a phone, stepped through with a mouse.
 *
 * A carousel rather than a clipped row, so nothing is hidden and keyboard focus
 * never lands on something nobody can see. The arrows sit in the heading, since
 * at the row's edges the page's gutter would cut them off. On a phone the row runs
 * to the edge of the screen, which is what says there is more of it.
 */
export function CarouselShelf({
  title,
  note,
  action,
  className,
  children,
}: {
  title: string;
  note?: string | null;
  action?: ReactNode;
  /** On the row: its gap, against its slides' own. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <Carousel
      opts={{ align: 'start', slidesToScroll: 'auto' }}
      className="max-sm:[&_[data-slot=carousel-content]]:-mx-4 max-sm:[&_[data-slot=carousel-content]]:px-4"
    >
      <section className="flex flex-col gap-3">
        <ShelfHeader title={title} note={note}>
          {action}
          <CarouselPrevious className="static my-0 hidden sm:inline-flex" />
          <CarouselNext className="static my-0 hidden sm:inline-flex" />
        </ShelfHeader>
        <CarouselContent className={cn('-ml-3', className)}>{children}</CarouselContent>
      </section>
    </Carousel>
  );
}
