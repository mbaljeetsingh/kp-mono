/**
 * A rendition's title: the line in Gurmukhi, and in English under it.
 *
 * Both, because half of those listening read one and half the other, and a menu to
 * pick between them was one more thing to find. The Gurmukhi gets the Gurbani face
 * and `accessibilityLanguage="pa"`, so VoiceOver reads it in a Punjabi voice. A
 * rendition with no shabad linked has only its English.
 *
 * `className` is for colour. Each weight of the Gurbani face is a family of its own,
 * and global.css says never to stack a weight on one.
 */
import type { Playable } from '@kp/core';
import { Text } from 'react-native';

import { cn } from '~/lib/utils';

export function ShabadTitle({ item, className }: { item: Playable; className?: string }) {
  if (!item.titleGurmukhi) {
    return (
      <Text numberOfLines={1} className={cn('text-[15px] leading-[20px]', className)}>
        {item.title}
      </Text>
    );
  }
  return (
    <>
      <Text
        accessibilityLanguage="pa"
        numberOfLines={1}
        className={cn('font-gurbani text-[16.5px] leading-[25px]', className)}
      >
        {item.titleGurmukhi}
      </Text>
      <Text numberOfLines={1} className={cn('text-[13.5px] leading-[18px]', className)}>
        {item.title}
      </Text>
    </>
  );
}
