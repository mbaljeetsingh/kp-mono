/**
 * One shabad and the ragis who have sung it: the way to compare voices. The web's is
 * apps/player/src/components/ManyRagis.tsx.
 */
import { usePlayRecordings, type ManyRagis } from '@kp/api';
import { counted } from '@kp/core';
import { useRouter } from 'expo-router';
import { Alert, Pressable, Text, View } from 'react-native';

import { ArtTile } from '~/components/ArtTile';
import { PlayCircle } from '~/components/PlayCircle';
import { playerActions, playerStore, usePlayer } from '~/lib/player';
import { artistPhotoUrl, supabase } from '~/lib/supabase';

export function ManyRagisCard({ shabad, width }: { shabad: ManyRagis; width?: number }) {
  const { shabad_id: id, name, name_gurmukhi: gurmukhi, ragis, faces } = shabad;
  const router = useRouter();
  const { play, pending } = usePlayRecordings(supabase, playerStore, id, () =>
    Alert.alert('Could not play this shabad', 'Try again.')
  );
  const isCurrent = usePlayer((s) => s.current?.shabadId === id);
  const playing = usePlayer((s) => s.playing && s.current?.shabadId === id);
  const starting = usePlayer((s) => s.starting !== null && s.current?.shabadId === id);

  return (
    <View className="overflow-hidden rounded-xl bg-muted py-3.5 pl-4 pr-3.5" style={{ width }}>
      {/* The whole card opens the shabad. Under the rest rather than around it, so that
          VoiceOver finds the play mark as well. */}
      <Pressable
        onPress={() => router.push({ pathname: '/shabad/[id]', params: { id: String(id) } })}
        accessibilityRole="link"
        accessibilityLabel={`${name}, by ${counted(ragis, 'ragi')}`}
        className="absolute inset-0 active:bg-accent"
      />
      <View pointerEvents="none">
        {gurmukhi ? (
          <Text
            accessibilityLanguage="pa"
            numberOfLines={1}
            className="font-gurbani-semibold text-[18px] leading-[28px] text-verse"
          >
            {gurmukhi}
          </Text>
        ) : null}
        <Text numberOfLines={1} className="text-[13px] leading-[18px] text-muted-foreground">
          {name}
        </Text>
      </View>
      <View pointerEvents="box-none" className="mt-2.5 flex-row items-center gap-2.5">
        <View pointerEvents="none" className="flex-row">
          {faces.map((ragi, i) => (
            // Each over the one before it, ringed in the card's own colour.
            <View
              key={ragi.name}
              className="rounded-full border-2 border-muted"
              style={{ marginLeft: i ? -13 : -2 }}
            >
              <ArtTile name={ragi.name} src={artistPhotoUrl(ragi.photo)} size={34} rounded={17} />
            </View>
          ))}
        </View>
        {/* A View around it: Android gives a Text its touches whatever it is told. */}
        <View pointerEvents="none" className="flex-1">
          <Text numberOfLines={1} className="text-[13.5px] font-medium text-foreground">
            {counted(ragis, 'ragi')}
          </Text>
        </View>
        <Pressable
          onPress={isCurrent ? playerActions.toggle : play}
          disabled={pending}
          accessibilityRole="button"
          accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${name}, by ${counted(ragis, 'ragi')}`}
          hitSlop={8}
          className="active:opacity-70"
        >
          <PlayCircle quiet playing={playing} pending={pending || starting} size={36} />
        </Pressable>
      </View>
    </View>
  );
}
