/**
 * Today's Hukamnama from Sri Darbar Sahib, as kirtan.
 *
 * BaniDB says which shabad it is; whether a ragi here has sung it is ours to
 * answer, and on most days nobody has. There is no card then, rather than one to
 * read: hukamnama.app is where it is read, with its Katha.
 */
import { isTodaysHukamnama, toPlayable, untilNextHukamnama, type Playable } from '@kp/core';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';

import { toError, type KpClient } from './client';
import { keys } from './keys';
import { parseRows, shabadRowSchema } from './schemas';
import { sourceLine } from './shabad-text';

const hukamnamaSchema = z.object({
  date: z.object({
    gregorian: z.object({ year: z.number(), month: z.number(), date: z.number() }),
  }),
  shabadIds: z.array(z.number()),
  shabads: z.array(
    z.object({
      shabadInfo: z.object({
        shabadId: z.number(),
        pageNo: z.number().nullish(),
        source: z.object({ sourceId: z.string().nullish() }).nullish(),
        writer: z.object({ english: z.string().nullish() }).nullish(),
      }),
    })
  ),
});

export interface Hukamnama {
  shabad: Playable;
  /** "Guru Amar Daas Ji · Ang 666" */
  source: string | null;
}

export async function todaysHukamnama(
  client: KpClient,
  base: string,
  now = new Date()
): Promise<Hukamnama | null> {
  const res = await fetch(`${base}/hukamnamas/today`);
  if (!res.ok) throw new Error(`BaniDB returned ${res.status}`);
  const { date, shabadIds, shabads } = hukamnamaSchema.parse(await res.json());
  const { year, month, date: day } = date.gregorian;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (!shabadIds.length || !isTodaysHukamnama(`${year}-${pad(month)}-${pad(day)}`, now)) {
    return null;
  }

  // Some days it runs on into a second shabad, and either is the Hukamnama.
  const { data, error } = await client
    .from('shabads')
    .select('*')
    .in('shabad_id', shabadIds)
    .order('play_count', { ascending: false })
    .order('id')
    .limit(1);
  if (error) throw toError(error);
  const [row] = parseRows(shabadRowSchema, data ?? []).rows;
  if (!row) return null;
  const info = shabads.find((s) => s.shabadInfo.shabadId === row.shabad_id)?.shabadInfo;
  return { shabad: toPlayable(row), source: sourceLine(info) };
}

/** As long as BaniDB says its answer keeps. */
const KEEPS_MS = 1000 * 60 * 30;

export function useHukamnama(client: KpClient, base: string) {
  return useQuery({
    queryKey: keys.hukamnama,
    queryFn: () => todaysHukamnama(client, base),
    staleTime: KEEPS_MS,
    // It changes once a day, and the app may have been open since. Dawn in Amritsar
    // is evening in Toronto, with Home on screen: so not only on coming back, but as
    // yesterday's stops being today's, and then until BaniDB has the new one.
    refetchOnWindowFocus: true,
    refetchInterval: () => Math.min(KEEPS_MS, untilNextHukamnama(new Date()) + 1000),
  });
}
