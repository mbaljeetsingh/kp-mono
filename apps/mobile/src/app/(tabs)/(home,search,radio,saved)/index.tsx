/**
 * Home, as on the web (apps/player/src/routes/index.tsx).
 *
 * Everything here comes from published shabads, never raw files — a 70-minute
 * set is not listenable until somebody has marked where each shabad begins.
 * Which sections there are and in what order is @kp/core's HOME_SECTIONS, the
 * same list the web reads; this only draws them.
 */
import { useVisiting, type Visiting } from '@kp/api';
import { HOME_SECTIONS, type HomeSection } from '@kp/core';
import { Fragment, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { AppHeader } from '~/components/AppHeader';
import { HukamnamaCard, LiveCard, StartTiles } from '~/components/HomeCards';
import { OfflineNotice } from '~/components/OfflineNotice';
import { Screen } from '~/components/Screen';
import {
  HourShelf,
  ManyRagisShelf,
  NewShelf,
  RagiMoreShelf,
  RagisShelf,
  RecentShelf,
} from '~/components/Shelves';
import { useShabadActions } from '~/lib/use-shabad-actions';
import { useIsOnline } from '~/lib/network';
import { useMiniPlayerSpace } from '~/lib/mini-player-space';
import { storage } from '~/lib/storage';

interface SectionProps {
  visiting: Visiting | null;
  onMore: ReturnType<typeof useShabadActions>['onMore'];
}

const SECTIONS: Record<HomeSection, (props: SectionProps) => ReactNode> = {
  live: () => <LiveCard />,
  hukamnama: () => <HukamnamaCard />,
  start: () => <StartTiles />,
  new: ({ visiting }) => <NewShelf visiting={visiting} />,
  recent: () => <RecentShelf />,
  hour: ({ visiting, onMore }) => <HourShelf visiting={visiting} onMore={onMore} />,
  ragi: ({ visiting }) => <RagiMoreShelf visiting={visiting} />,
  many: () => <ManyRagisShelf />,
  ragis: () => <RagisShelf />,
};

/** The cards at the top sit close together; a shelf stands off from what is above it. */
const CARDS: readonly HomeSection[] = ['live', 'hukamnama', 'start'];

export default function HomeScreen() {
  const online = useIsOnline();
  const visiting = useVisiting(storage);
  const { onMore, sheet } = useShabadActions();
  const miniPlayerSpace = useMiniPlayerSpace();

  if (!online) return <OfflineNotice />;

  const draw = (section: HomeSection) => (
    <Fragment key={section}>{SECTIONS[section]({ visiting, onMore })}</Fragment>
  );

  return (
    <Screen edges={['top']} className="flex-1 bg-background">
      {/* Automatic insets: iOS pads the bottom by the tab bar and the player
          riding above it, so the ragi shelf can scroll clear of both. */}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={miniPlayerSpace}
        contentContainerClassName="gap-6 pb-6"
      >
        <View className="gap-4 px-5 pt-3">
          <AppHeader />
          <View className="gap-2.5">
            {HOME_SECTIONS.filter((section) => CARDS.includes(section)).map(draw)}
          </View>
        </View>
        {HOME_SECTIONS.filter((section) => !CARDS.includes(section)).map(draw)}
      </ScrollView>
      {sheet}
    </Screen>
  );
}
