/** The two ways to play a page of shabads: all of it, or a line from each. */
import { HOME_COPY } from '@kp/core';
import { AudioLines, Play } from 'lucide-react-native';
import { ActivityIndicator, Text, View } from 'react-native';

import { PressableScale } from '~/components/PressableScale';
import { useColors } from '~/lib/theme';

const PILL = 'h-[46px] flex-1 flex-row items-center justify-center gap-2 rounded-full';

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
  const colors = useColors();
  return (
    <View className="flex-row gap-2.5">
      <PressableScale onPress={onPlay} accessibilityRole="button" className={`${PILL} bg-primary`}>
        <Play size={16} color={colors.primaryForeground} fill={colors.primaryForeground} />
        <Text className="text-[14.5px] font-semibold text-primary-foreground">{label}</Text>
      </PressableScale>
      {onQuickListen ? (
        <PressableScale
          onPress={onQuickListen}
          disabled={pending}
          accessibilityRole="button"
          className={`${PILL} bg-muted`}
        >
          {pending ? (
            <ActivityIndicator size="small" color={colors.foreground} />
          ) : (
            <AudioLines size={16} color={colors.foreground} />
          )}
          <Text className="text-[14.5px] font-semibold text-foreground">
            {HOME_COPY.quick.title}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}
