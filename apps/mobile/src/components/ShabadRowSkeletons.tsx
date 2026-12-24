/**
 * Rows standing in for a list that is loading.
 *
 * These are real ShabadRows in their `loading` state, so the row's layout has
 * one home. Space is held from the first frame so nothing jumps, but the rows
 * stay blank for a moment: a fast load should not flash.
 *
 * Only for `isLoading`. A request held for a connection is pending but not
 * loading, and a skeleton over it would shimmer for as long as the phone is
 * offline.
 */
import { PLACEHOLDER_PLAYABLE, SKELETON_DELAY_MS, SKELETON_ROWS } from '@kp/core';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ShabadRow, type RowView } from '~/components/ShabadRow';

function ignorePress() {}

/** Whether a load has gone on long enough to draw something for it. */
export function useSlowLoad(): boolean {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return slow;
}

export function ShabadRowSkeletons({
  view,
  rows = SKELETON_ROWS,
}: {
  view?: RowView;
  rows?: number;
}) {
  const show = useSlowLoad();

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      // Said beforehand, or the rows are made again as the pulse starts.
      className={`will-change-animation ${show ? 'animate-pulse' : 'opacity-0'}`}
    >
      {Array.from({ length: rows }, (_, i) => (
        <ShabadRow
          key={i}
          item={PLACEHOLDER_PLAYABLE}
          isCurrent={false}
          view={view}
          onPress={ignorePress}
          onMore={ignorePress}
          loading
        />
      ))}
    </View>
  );
}
