/**
 * Home.
 *
 * Everything here comes from published shabads, never raw files — a 70-minute
 * set is not listenable until somebody has marked where each shabad begins and
 * ends. Which sections there are and in what order is @kp/core's HOME_SECTIONS,
 * the same list the app reads; this only draws them.
 */
import { useVisiting, webFavoritesStorage, type Visiting } from '@kp/api';
import { HOME_SECTIONS, type HomeSection } from '@kp/core';
import type { ReactNode } from 'react';

import { HukamnamaCard, LiveCard, StartTiles } from '~/components/HomeCards';
import {
  HourShelf,
  ManyRagisShelf,
  NewShelf,
  RagiMoreShelf,
  RagisShelf,
  RecentShelf,
} from '~/components/Shelves';
import { cn } from '~/lib/utils';

const SECTIONS: Record<HomeSection, (visiting: Visiting | null) => ReactNode> = {
  live: () => <LiveCard />,
  hukamnama: () => <HukamnamaCard />,
  start: () => <StartTiles />,
  new: (visiting) => <NewShelf visiting={visiting} />,
  recent: () => <RecentShelf />,
  hour: (visiting) => <HourShelf visiting={visiting} />,
  ragi: (visiting) => <RagiMoreShelf visiting={visiting} />,
  many: () => <ManyRagisShelf />,
  ragis: () => <RagisShelf />,
};

/**
 * Where there is room for two side by side. The grid is dense, so the second of a
 * pair fills the space beside the first though another section comes between them.
 */
const BESIDE: Partial<Record<HomeSection, string>> = {
  live: '@2xl:col-span-3',
  start: '@2xl:col-span-5',
  hour: '@2xl:col-span-4 @2xl:pr-2.5',
  many: '@2xl:col-span-4 @2xl:pl-2.5',
};

/** The cards at the top sit close together; a shelf stands off from what is above it. */
const CARDS: readonly HomeSection[] = ['live', 'hukamnama', 'start'];

export function HomeRoute() {
  const visiting = useVisiting(webFavoritesStorage);

  return (
    <div className="grid grid-flow-dense grid-cols-8 gap-x-3 gap-y-2.5 @2xl:gap-y-3.5">
      {/* Unseen, but a screen reader still needs the page to have a heading. */}
      <h1 className="sr-only">Kirtan Player</h1>
      {HOME_SECTIONS.map((section) => (
        <div
          key={section}
          // Several of these draw nothing for some listeners, on some days.
          className={cn(
            'col-span-8 min-w-0 empty:hidden',
            !CARDS.includes(section) && 'mt-3.5 @2xl:mt-4',
            BESIDE[section]
          )}
        >
          {SECTIONS[section](visiting)}
        </div>
      ))}
    </div>
  );
}
