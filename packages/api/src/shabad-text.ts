/**
 * Shabad text from BaniDB, for read-along.
 *
 * The base URL is injected rather than read: in the browser it is a same-origin
 * proxy, because BaniDB caches its allow-origin header across ports and a
 * direct call from a dev port gets a response cached for another origin.
 *
 * Cached per shabad id for the session: the same shabad recurs constantly
 * across renditions, and re-fetching it on every play would be both slow and
 * rude to someone else's API.
 */
import { cardLine, type Playable } from '@kp/core';
import { useQuery } from '@tanstack/react-query';

import { keys } from './keys';

export interface ShabadVerse {
  verseId: number;
  verse?: { unicode?: string; gurmukhi?: string };
  larivaar?: { unicode?: string; gurmukhi?: string };
  translation?: { en?: { bdb?: string; ssk?: string } };
  transliteration?: { english?: string };
}

/** Where a shabad is from, as BaniDB says it. */
export interface ShabadInfo {
  pageNo?: number | null;
  source?: { sourceId?: string | null } | null;
  writer?: { english?: string | null } | null;
}

export interface ShabadText {
  verses: ShabadVerse[];
  shabadInfo?: ShabadInfo;
}

/** Sri Guru Granth Sahib Ji and Sri Dasam Granth: the page numbers of the rest are not Angs. */
const COUNTED_IN_ANGS = ['G', 'D'];

/** "Guru Amar Daas Ji · Ang 666", with what BaniDB knows of it. */
export function sourceLine(info: ShabadInfo | null | undefined): string | null {
  const ang =
    info?.pageNo && COUNTED_IN_ANGS.includes(info.source?.sourceId ?? '')
      ? `Ang ${info.pageNo}`
      : null;
  return [info?.writer?.english, ang].filter(Boolean).join(' · ') || null;
}

export async function fetchShabadText(base: string, shabadId: number): Promise<ShabadText> {
  const res = await fetch(`${base}/shabads/${shabadId}`);
  if (!res.ok) throw new Error(`BaniDB returned ${res.status}`);
  return (await res.json()) as ShabadText;
}

export function useShabadText(
  base: string,
  shabadId: number | null | undefined,
  /** A copy already on the device, which then answers without BaniDB. */
  saved?: ShabadText
) {
  return useQuery({
    queryKey: keys.shabadText(shabadId ?? 0),
    queryFn: () => fetchShabadText(base, shabadId!),
    initialData: saved,
    enabled: Boolean(shabadId),
    // The text of a shabad does not change. Holding it for the session is the
    // whole point. 'static', not Infinity: Infinity still yields to an
    // invalidation, and useAuth invalidates the cache after auth trouble —
    // which this request, carrying no Supabase token, never had.
    staleTime: 'static',
    gcTime: Infinity,
    retry: 1,
  });
}

/** One line of a shabad with its translation, and where it is from. All null without BaniDB. */
export function useShabadLine(
  base: string,
  shabadId: number | null | undefined,
  verseId: number | null | undefined,
  saved?: ShabadText
) {
  const { data, isLoading } = useShabadText(base, shabadId, saved);
  const verse = data?.verses.find((v) => v.verseId === verseId);
  return {
    gurmukhi: verse?.verse?.unicode ?? null,
    translation: verse?.translation?.en?.bdb ?? null,
    source: sourceLine(data?.shabadInfo),
    loading: isLoading,
  };
}

/**
 * The line a recording opens on, which is what Quick listen plays.
 *
 * Nine times in ten it is the line the shabad is titled by, and that is here
 * already. For the rest the title would be the wrong words, so `text` is null until
 * BaniDB answers, and the title only if it cannot.
 */
export function useOpeningLine(
  base: string,
  item: Playable | null | undefined,
  saved?: ShabadText
) {
  const verseId = item?.lineTimings?.[0]?.verse_id;
  const line = useShabadLine(base, item?.shabadId, verseId, saved);
  const title = item?.titleGurmukhi ?? item?.title ?? null;
  const known = verseId === item?.mainVerseId || !line.loading;
  const text = line.gurmukhi ?? (known ? title : null);
  return { ...line, text: text && cardLine(text) };
}
