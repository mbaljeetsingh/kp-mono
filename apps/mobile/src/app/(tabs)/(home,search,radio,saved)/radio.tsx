/**
 * Live broadcasts.
 *
 * Every mount except Harimandir Sahib is relayed by SikhNet, on SikhNet's
 * bandwidth — the archive hotlinks sgpc.net, which is the organisation that
 * recorded it, and this is a different arrangement that should be visible.
 */
import { CHANNELS, DEFAULT_STATION, OTHER_GURDWARAS, type Station } from '@kp/core';
import { Pause, Play, Radio } from 'lucide-react-native';
import { FlatList, Linking, Pressable, Text, View } from 'react-native';

import { AppHeader } from '~/components/AppHeader';
import { OfflineNotice } from '~/components/OfflineNotice';
import { PlayCircle } from '~/components/PlayCircle';
import { Screen } from '~/components/Screen';
import { useIsOnline } from '~/lib/network';
import { useMiniPlayerSpace } from '~/lib/mini-player-space';
import { useColors } from '~/lib/theme';
import { useStation } from '~/lib/use-station';
import { cn } from '~/lib/utils';

function StationCard({ station }: { station: Station }) {
  const colors = useColors();
  const { isCurrent, onAir, connecting, onPress } = useStation(station);
  // Pinned at the top, and the same radio card as on Home.
  const featured = station.id === DEFAULT_STATION.id;

  return (
    <Pressable
      onPress={onPress}
      className={cn(
        'mx-3 mb-2 flex-row items-center gap-3 rounded-2xl px-3 py-3',
        featured ? 'bg-live-card active:opacity-90' : 'bg-card active:bg-accent'
      )}
    >
      <View
        className={cn(
          'size-11 items-center justify-center rounded-xl',
          featured ? 'bg-white/15' : isCurrent ? 'bg-primary-soft' : 'bg-secondary'
        )}
      >
        <Radio
          size={20}
          color={
            featured
              ? colors.liveCardForeground
              : isCurrent
                ? colors.primary
                : colors.mutedForeground
          }
        />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          numberOfLines={1}
          className={cn(
            'text-base font-medium',
            featured ? 'text-live-card-foreground' : 'text-foreground'
          )}
        >
          {station.name}
        </Text>
        {station.place ? (
          <Text
            numberOfLines={1}
            className={cn(
              'text-[13px] leading-[18px]',
              featured ? 'text-live-card-foreground opacity-80' : 'text-muted-foreground'
            )}
          >
            {station.place}
          </Text>
        ) : null}
      </View>
      {connecting ? (
        <Text
          className={cn(
            'text-xs',
            featured ? 'text-live-card-foreground opacity-80' : 'text-subtle-foreground'
          )}
        >
          Connecting…
        </Text>
      ) : null}
      {/* The whole card is the target; this is the affordance that says the
          card plays, and the one place the station's state is drawn — a pause
          glyph while it is the one on air. */}
      {featured ? (
        <PlayCircle onLiveCard playing={onAir} size={40} />
      ) : (
        <View
          className={
            onAir
              ? 'size-10 items-center justify-center rounded-full bg-primary'
              : 'size-10 items-center justify-center rounded-full bg-secondary'
          }
        >
          {onAir ? (
            <Pause size={18} color={colors.primaryForeground} fill={colors.primaryForeground} />
          ) : (
            <Play size={18} color={colors.foreground} fill={colors.foreground} />
          )}
        </View>
      )}
    </Pressable>
  );
}

export default function RadioScreen() {
  const miniPlayerSpace = useMiniPlayerSpace();
  const online = useIsOnline();
  const sections: { title: string; data: Station[] }[] = [
    { title: '', data: [DEFAULT_STATION] },
    { title: 'Gurdwaras', data: OTHER_GURDWARAS },
    { title: 'Channels', data: CHANNELS },
  ];

  // Every station is a live stream: there is nothing here to play without a connection.
  if (!online) return <OfflineNotice />;

  return (
    <Screen edges={['top']} className="flex-1 bg-background">
      <FlatList
        data={sections}
        keyExtractor={(s) => s.title || 'featured'}
        contentContainerStyle={miniPlayerSpace}
        contentContainerClassName="pb-4"
        ListHeaderComponent={
          <View className="gap-3 px-5 pb-2 pt-3">
            <AppHeader />
            <View>
              <Text className="font-display text-[34px] leading-[46px] text-foreground">Radio</Text>
              <Text className="text-sm text-muted-foreground">
                Live darbars, and feeds this archive does not hold.
              </Text>
            </View>
          </View>
        }
        renderItem={({ item: section }) => (
          <View className="pt-2">
            {section.title ? (
              <Text className="px-4 pb-2 pt-2 font-display text-[22px] leading-[30px] text-foreground">
                {section.title}
              </Text>
            ) : null}
            {section.data.map((station) => (
              <StationCard key={station.id} station={station} />
            ))}
          </View>
        )}
        ListFooterComponent={
          <Text className="px-4 pt-4 text-xs text-muted-foreground">
            Sri Harimandir Sahib is served by SGPC. Every other mount is relayed by{' '}
            <Text
              onPress={() => void Linking.openURL('https://www.sikhnet.com/radio')}
              className="underline"
            >
              SikhNet
            </Text>
            , on SikhNet's bandwidth.
          </Text>
        }
      />
    </Screen>
  );
}
