/** The day at Sri Harimandir Sahib, as tiles to browse by. The parts are @kp/core's. */
import { DAY_PARTS, HOME_COPY, type DayPart } from '@kp/core';
import { Link } from '@tanstack/react-router';
import { Moon, MoonStar, Sun, type LucideIcon } from 'lucide-react';

import { ShelfHeader } from '~/components/Shelf';
import { cn } from '~/lib/utils';

export const SKY: Record<DayPart['sky'], LucideIcon> = {
  'moon-star': MoonStar,
  'low-sun': Sun,
  'high-sun': Sun,
  moon: Moon,
};

export function dayPartGradient({ colors }: DayPart): string {
  return `linear-gradient(160deg, ${colors[0]}, ${colors[1]})`;
}

export function DayParts() {
  return (
    <section className="flex flex-col gap-3">
      <ShelfHeader title={HOME_COPY.parts.title} />
      <div className="grid grid-cols-2 gap-2.5 @2xl:grid-cols-[1.3fr_1fr_1fr_1fr_1fr] @2xl:gap-3">
        {DAY_PARTS.map((part, index) => (
          <DayPartTile key={part.id} part={part} first={index === 0} />
        ))}
      </div>
    </section>
  );
}

/** Amrit vela comes first and is the widest: it is the hour kirtan is most kept for. */
function DayPartTile({ part, first }: { part: DayPart; first: boolean }) {
  const Sky = SKY[part.sky];
  return (
    <Link
      to="/time/$part"
      params={{ part: part.id }}
      style={{ backgroundImage: dayPartGradient(part) }}
      className={cn(
        'relative flex h-20 flex-col justify-between overflow-hidden rounded-lg px-3 pt-2.5 pb-2.5 text-white outline-none hover:brightness-110 focus-visible:ring-3 focus-visible:ring-ring/50 @2xl:h-[92px]',
        first && 'col-span-2 h-[88px] @2xl:col-span-1'
      )}
    >
      {/* The sun follows the day: half under the edge in the morning and the evening. */}
      <Sky
        aria-hidden
        className={cn(
          'absolute right-3.5 size-8 opacity-40',
          part.sky === 'low-sun' ? '-bottom-4' : 'bottom-2.5 @2xl:@max-[50rem]:bottom-7'
        )}
      />
      {/* One under the other where five stand across a column too narrow for both: beside
          its English the Gurmukhi was cut to a letter or two. */}
      <span className="flex items-baseline justify-between gap-2 @2xl:@max-[50rem]:flex-col @2xl:@max-[50rem]:items-start @2xl:@max-[50rem]:gap-0">
        <span
          className={cn(
            'font-display text-[19px] leading-6 font-semibold @2xl:text-xl @2xl:leading-6',
            first && 'text-[23px] leading-[30px]'
          )}
        >
          {part.name}
        </span>
        <span
          lang="pa"
          className={cn(
            'truncate font-gurbani text-[15px] leading-6 text-white/90 @2xl:text-[15px] @2xl:leading-6',
            first && 'text-xl leading-[30px]'
          )}
        >
          {part.gurmukhi}
        </span>
      </span>
      <span className="text-[12.5px] leading-4 text-white/90">{part.hours}</span>
    </Link>
  );
}
