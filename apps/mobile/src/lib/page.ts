/**
 * The page in the tabs that is in view, by its path.
 *
 * Not `useIsFocused`, which is false under the full player. That, Quick listen and
 * sign-in open over a page and close back to it, so the page has not been left.
 */
import { usePathname, useSegments } from 'expo-router';
import { useState } from 'react';

export function usePage(): string {
  const path = usePathname();
  const inTabs = useSegments()[0] === '(tabs)';
  const [page, setPage] = useState(path);
  if (inTabs && path !== page) setPage(path);
  return page;
}
