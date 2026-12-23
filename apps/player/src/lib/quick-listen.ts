/** Quick listen, from any button that offers it: start it in the press, then open its page. */
import { useQuickListen } from '@kp/api';
import type { DayPart } from '@kp/core';
import { useNavigate } from '@tanstack/react-router';
import { toast } from 'sonner';

import { playerStore } from '~/lib/player';
import { supabase } from '~/lib/supabase';

export function useStartQuickListen() {
  const navigate = useNavigate();
  const { start, pending } = useQuickListen(supabase, playerStore, () =>
    toast.error('Could not start Quick listen. Try again.')
  );

  /** Lines from anywhere, from one part of the day, or of one shabad. */
  function open({ part, shabadId }: { part?: DayPart | null; shabadId?: number | null } = {}) {
    start({ part, shabadId });
    // In the address too, for "Play more" and for a reload.
    void navigate({
      to: '/quick-listen',
      search: {
        ...(part ? { part: part.id } : {}),
        ...(shabadId ? { shabad: shabadId } : {}),
      },
    });
  }

  return { start, open, pending };
}
