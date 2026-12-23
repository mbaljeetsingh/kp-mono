/** The way back from a page that more than one place opens, so it does not say where to. */
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, Text } from 'react-native';

import { useColors } from '~/lib/theme';

export function BackButton() {
  const colors = useColors();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.back()}
      accessibilityRole="button"
      hitSlop={8}
      className="flex-row items-center gap-1 self-start active:opacity-60"
    >
      <ChevronLeft size={16} color={colors.mutedForeground} />
      <Text className="text-sm text-muted-foreground">Back</Text>
    </Pressable>
  );
}
