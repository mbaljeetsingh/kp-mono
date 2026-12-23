/**
 * A page opens at its top, and Back returns to where it was left.
 *
 * The shell scrolls one column and every page shares it, so a shabad opened from
 * the foot of Home came up already half scrolled past. The router can do this
 * itself, but only for everything on screen that scrolls: Back would also have
 * put the read-along beside the page back to a line sung minutes ago.
 */
import { useRouter, type ParsedLocation } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

const keyOf = (location: ParsedLocation) => location.state.__TSR_key ?? location.href;

export function usePageScroll() {
  const router = useRouter();
  const column = useRef<HTMLElement>(null);

  useEffect(() => {
    const left = new Map<string, number>();
    const leave = router.subscribe('onBeforeLoad', ({ fromLocation }) => {
      if (fromLocation && column.current) left.set(keyOf(fromLocation), column.current.scrollTop);
    });
    const arrive = router.subscribe('onRendered', ({ toLocation }) => {
      column.current?.scrollTo({ top: left.get(keyOf(toLocation)) ?? 0 });
    });
    return () => {
      leave();
      arrive();
    };
  }, [router]);

  return column;
}
