/** The round play mark a card carries. Only drawn: the press is whatever it sits in. */
import { Pause, Play } from 'lucide-react-native';
import { ActivityIndicator, View } from 'react-native';

import { useColors } from '~/lib/theme';
import { cn } from '~/lib/utils';

export function PlayCircle({
  playing,
  pending,
  quiet,
  size = 38,
}: {
  playing: boolean;
  /** Pressed, and still fetching what to play or connecting to it. */
  pending?: boolean;
  /** On a card whose words matter more than its button. */
  quiet?: boolean;
  size?: number;
}) {
  const colors = useColors();
  const color = quiet ? colors.primary : colors.primaryForeground;
  const Icon = playing ? Pause : Play;
  return (
    <View
      className={cn(
        'items-center justify-center rounded-full',
        quiet ? 'border border-border bg-background' : 'bg-primary'
      )}
      style={{ width: size, height: size }}
    >
      {pending ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        // A triangle's weight is to its left, so it sits a little to the right.
        <View className={playing ? undefined : 'ml-0.5'}>
          <Icon size={16} color={color} fill={color} />
        </View>
      )}
    </View>
  );
}
