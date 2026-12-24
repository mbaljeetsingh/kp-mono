/** What every shelf on Home and on an empty Search is headed by, and laid out with. */
import { useRouter, type Href } from 'expo-router';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

/** The page's margin: `px-5`, where a rem is 14 points rather than a browser's 16. */
export const PAGE_MARGIN = 17.5;

/** How wide a tile is when two stand side by side across the page. */
export function useHalfPage(gap: number): number {
  const { width } = useWindowDimensions();
  return Math.floor((width - PAGE_MARGIN * 2 - gap) / 2);
}

export function ShelfHeader({
  title,
  note,
  href,
}: {
  title: string;
  note?: string | null;
  href?: Href;
}) {
  const router = useRouter();
  return (
    <View className="flex-row items-start gap-3 px-5">
      <View className="min-w-0 flex-1">
        <Text
          accessibilityRole="header"
          // Two for a shelf named after a ragi: the end of the name is the part to read.
          numberOfLines={2}
          className="font-display text-[22px] leading-[30px] text-foreground"
        >
          {title}
        </Text>
        {note ? (
          <Text className="text-[13px] leading-[18px] text-muted-foreground">{note}</Text>
        ) : null}
      </View>
      {href ? (
        <Pressable
          onPress={() => router.navigate(href)}
          accessibilityRole="link"
          // A page of shelves is otherwise read out as a list of "See all".
          accessibilityLabel={`See all, ${title}`}
          hitSlop={8}
          className="pt-1.5 active:opacity-60"
        >
          <Text className="text-[13px] leading-5 text-muted-foreground">See all</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
