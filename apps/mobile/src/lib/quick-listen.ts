/** Quick listen, from any button that offers it: start it, and open its screen. */
import { useQuickListen } from '@kp/api';
import type { DayPart } from '@kp/core';
import { useRouter } from 'expo-router';
import { Alert } from 'react-native';

import { playerStore } from './player';
import { supabase } from './supabase';

export function useStartQuickListen() {
  const router = useRouter();
  const { start, pending } = useQuickListen(supabase, playerStore, () =>
    Alert.alert('Could not start Quick listen', 'Try again.')
  );

  /** Lines from anywhere, from one part of the day, or of one shabad. */
  function open({ part, shabadId }: { part?: DayPart | null; shabadId?: number | null } = {}) {
    start({ part, shabadId });
    // In the route too, for "Play more".
    router.push({
      pathname: '/quick-listen',
      params: {
        ...(part ? { part: part.id } : {}),
        ...(shabadId ? { shabad: String(shabadId) } : {}),
      },
    });
  }

  return { start, open, pending };
}
