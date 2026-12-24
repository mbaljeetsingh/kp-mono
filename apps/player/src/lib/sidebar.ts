/**
 * Whether the sidebar is shrunk to its icons, remembered on this device.
 *
 * In localStorage for the reason search-script.ts is: it belongs to the screen in front
 * of somebody, not to their account.
 */
import { useLocalStorage } from 'usehooks-ts';

export function useSmallSidebar(): [boolean, (small: boolean) => void] {
  const [small, setSmall] = useLocalStorage('kp:small-sidebar', false, {
    deserializer: (raw) => raw === 'true',
  });
  return [small, setSmall];
}
