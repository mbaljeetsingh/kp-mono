/**
 * Open a ragi's page, from a list or from a screen laid over one.
 *
 * Off any modal first, and pushed a frame later: while one is focused the route
 * resolves to the first tab, not the one the listener came from. All of them,
 * because the full player can be open over a finished Quick listen.
 */
import { useRouter, useSegments } from 'expo-router';

export function useOpenRagi(): (name: string) => void {
  const router = useRouter();
  const inTabs = useSegments()[0] === '(tabs)';

  return (name) => {
    const open = () => router.push({ pathname: '/ragi/[name]', params: { name } });
    if (inTabs) {
      open();
      return;
    }
    router.dismissAll();
    requestAnimationFrame(open);
  };
}
