/**
 * The queries themselves — plain async functions over a client.
 *
 * Deliberately not hooks. A hook cannot be called from a route loader, a
 * prefetch, or a test, and every one of those wants the same query. The hooks
 * in `hooks.ts` are thin wrappers around these.
 */
import {
  chunk,
  QUICK_LINE,
  QUICK_LISTEN_SIZE,
  searchLetters,
  toPlayable,
  type DayPart,
  type LineHit,
  type NewCount,
  type NewSince,
  type Playable,
  type SearchScript,
} from '@kp/core';

import { MIN_FIRST_LETTERS } from './banidb';
import { toError, type KpClient } from './client';
import {
  artistSchema,
  manyRagisSchema,
  newRowSchema,
  parseRows,
  searchRowSchema,
  shabadRowSchema,
  type Artist,
  type ManyRagis,
} from './schemas';

/** Rows per page. The archive is far too large to fetch whole. */
export const PAGE_SIZE = 50;

export interface Page<T> {
  items: T[];
  /**
   * False once a short page comes back. The server has already told us the
   * list ended, so asking again would be a round trip to learn nothing.
   */
  hasMore: boolean;
}

const SHABAD_COLUMNS =
  'id,name,name_gurmukhi,url,track_id,tree,artist,artist_display,artist_photo,raag,taal,' +
  'shabad_id,main_verse_id,line_timings,start_sec,end_sec,duration_sec,play_count,date,created_at';

/** For the lists that say when each was sung. */
const TIMED_COLUMNS = `${SHABAD_COLUMNS},sung_sec`;

/** Every shabad query lands here, so parsing and paging are defined once. */
function toPage(data: unknown[] | null): Page<Playable> {
  const { rows } = parseRows(shabadRowSchema, data ?? []);
  return {
    items: rows.map(toPlayable),
    hasMore: (data?.length ?? 0) >= PAGE_SIZE,
  };
}

function shabads(client: KpClient, from: number) {
  return client
    .from('shabads')
    .select(SHABAD_COLUMNS)
    .range(from, from + PAGE_SIZE - 1);
}

/**
 * Saved shabads, by id, in the order they were saved.
 *
 * Batched: the ids travel in the query string, and past about 250 the URL
 * crosses the gateway's limit, so a long saved list failed to load at all.
 * Ordered here, because an `in.()` filter returns rows in its own order. An id
 * that is no longer published simply drops out.
 */
export async function shabadsByIds(client: KpClient, ids: string[]): Promise<Playable[]> {
  if (!ids.length) return [];
  const batches = await Promise.all(
    chunk(ids).map((batch) => client.from('shabads').select(SHABAD_COLUMNS).in('id', batch))
  );
  const failed = batches.find((b) => b.error);
  if (failed?.error) throw toError(failed.error);
  const { rows } = parseRows(
    shabadRowSchema,
    batches.flatMap((b) => b.data ?? [])
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toPlayable(row)] : [];
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One published shabad, by rendition id — what a shared link opens.
 *
 * Null for anything the view does not hold: never published, unpublished
 * since, or its recording gone missing. The id comes from a URL anyone can
 * edit, so a malformed one is answered here without a round trip — sent on,
 * Postgres refuses it as an invalid uuid, and "not found" would surface as a
 * failure.
 */
export async function shabadById(client: KpClient, id: string): Promise<Playable | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await client
    .from('shabads')
    .select(SHABAD_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw toError(error);
  const [row] = parseRows(shabadRowSchema, data ? [data] : []).rows;
  return row ? toPlayable(row) : null;
}

/** More than this and it is a list to browse, not a choice beside the words. */
const OTHER_RECORDINGS_LIMIT = 20;

/**
 * The same shabad in other voices, the most listened to first.
 *
 * `id` breaks ties for the reason `listShabads` gives: most play counts are equal.
 */
export async function otherRecordings(
  client: KpClient,
  shabadId: number,
  exceptId: string
): Promise<Playable[]> {
  const { data, error } = await client
    .from('shabads')
    .select(SHABAD_COLUMNS)
    .eq('shabad_id', shabadId)
    .neq('id', exceptId)
    .order('play_count', { ascending: false })
    .order('id')
    .limit(OTHER_RECORDINGS_LIMIT);
  if (error) throw toError(error);
  return parseRows(shabadRowSchema, data ?? []).rows.map(toPlayable);
}

/** The most recordings of one shabad listed. The most sung one has 34. */
const RECORDINGS_LIMIT = 200;

/** One shabad in every voice here, the most listened to first, with when each was sung. */
export async function recordingsOf(client: KpClient, shabadId: number): Promise<Playable[]> {
  const { data, error } = await client
    .from('shabads')
    .select(TIMED_COLUMNS)
    .eq('shabad_id', shabadId)
    .order('play_count', { ascending: false })
    .order('id')
    .limit(RECORDINGS_LIMIT);
  if (error) throw toError(error);
  return parseRows(shabadRowSchema, data ?? []).rows.map(toPlayable);
}

/** The orders a listener can put the archive in. */
export type ShabadSort = 'newest' | 'popular';

/** When it went live, not when it was drafted: drafts wait weeks for a reviewer. */
const NEWEST = 'published_at';

/** As `renditions_published_at_idx` is ordered, or Postgres sorts the archive for each page. */
const DESCENDING = { ascending: false, nullsFirst: false };

export async function listShabads(
  client: KpClient,
  from = 0,
  sort: ShabadSort = 'newest'
): Promise<Page<Playable>> {
  // `id` breaks ties. Offset paging over a column with repeats — most play
  // counts are equal — lets Postgres order the tied rows differently for each
  // page, so the same shabad shows up twice and another never does.
  const page = shabads(client, from);
  const sorted =
    sort === 'popular'
      ? // Never null, and its index is not ordered as if it could be.
        page.order('play_count', { ascending: false })
      : page.order(NEWEST, DESCENDING);
  const { data, error } = await sorted.order('id');
  if (error) throw toError(error);
  return toPage(data);
}

export async function shabadsByArtist(
  client: KpClient,
  artist: string,
  from = 0
): Promise<Page<Playable>> {
  // A publish run gives a ragi's whole set one date, so `id` here as well.
  const { data, error } = await shabads(client, from)
    .eq('artist', artist)
    .order(NEWEST, DESCENDING)
    .order('id');
  if (error) throw toError(error);
  return toPage(data);
}

/** What was sung in one part of the day, in the order the day goes. */
export async function shabadsSungIn(
  client: KpClient,
  part: Pick<DayPart, 'from' | 'to'>,
  from = 0
): Promise<Page<Playable> & { total: number }> {
  const { data, error, count } = await client
    .from('shabads')
    .select(TIMED_COLUMNS, { count: 'exact' })
    .gte('sung_sec', part.from)
    .lt('sung_sec', part.to)
    .order('sung_sec')
    .order('id')
    .range(from, from + PAGE_SIZE - 1);
  if (error) throw toError(error);
  const total = count ?? 0;
  // By the count, not by a full page: PostgREST refuses a range that starts at
  // the end of a list it was asked to count, where it would send [] otherwise.
  return { ...toPage(data), hasMore: from + (data?.length ?? 0) < total, total };
}

export type SearchPage = Page<Playable> & {
  /** The line that found each shabad with one, to show over its recordings. */
  lines: { hit: LineHit }[];
};

/** A page of search results: the lines of the shabads held here, their titles and their ragis. */
export async function searchPage(
  client: KpClient,
  term: string,
  script: SearchScript,
  from = 0
): Promise<SearchPage> {
  // Counted as letters, not as typed: ਜਗਿ is three characters but two initials.
  const letters = searchLetters(term, script);
  const { data, error } = await client.rpc('search_shabads', {
    letters: [...letters].length >= MIN_FIRST_LETTERS ? letters : '',
    words: term,
    // English is also compared by its sound, which has to be asked for: an app that does
    // not know a line was only heard lists it above the one that was typed.
    script: script === 'en' ? 'sound' : script,
    page_from: from,
    page_size: PAGE_SIZE,
  });
  if (error) throw toError(error);
  const { rows } = parseRows(searchRowSchema, data ?? []);
  return {
    items: rows.map((row) => toPlayable(row.shabad)),
    hasMore: (data?.length ?? 0) >= PAGE_SIZE,
    lines: rows.flatMap((row) =>
      row.verse_id == null || row.shabad.shabad_id == null
        ? []
        : [
            {
              hit: {
                verseId: row.verse_id,
                shabadId: row.shabad.shabad_id,
                verse: {
                  unicode: row.gurmukhi ?? undefined,
                  gurmukhi: row.gurmukhi_keys ?? undefined,
                },
                transliteration: { english: row.roman ?? undefined },
                heard:
                  row.nearness == null || row.first_word == null || row.last_word == null
                    ? undefined
                    : { first: row.first_word, last: row.last_word, nearness: row.nearness },
              },
            },
          ]
    ),
  };
}

export async function listArtists(client: KpClient): Promise<Artist[]> {
  const { data, error } = await client.rpc('artist_directory');
  if (error) throw toError(error);
  return parseRows(artistSchema, (data as unknown[]) ?? []).rows;
}

/**
 * A random handful of the archive.
 *
 * The randomness is the database's: PostgREST has no `order=random()` to send,
 * and the client-side substitutes are either N round trips or a contiguous
 * window, which is not a sample.
 */
export async function randomShabads(client: KpClient, n: number): Promise<Playable[]> {
  const { data, error } = await client.rpc('random_shabads', { n });
  if (error) throw toError(error);
  return parseRows(shabadRowSchema, (data as unknown[]) ?? []).rows.map(toPlayable);
}

/** What a handful is picked from: everything, one part of the day, or one shabad. */
export interface PickFrom {
  part?: DayPart | null;
  shabadId?: number | null;
}

/** One shabad each from ragis picked at random. Fewer when there are not that many. */
export async function pickShabads(
  client: KpClient,
  size: number,
  { part, shabadId }: PickFrom = {},
  line?: { min: number; max: number }
): Promise<Playable[]> {
  const { data, error } = await client.rpc('pick_shabads', {
    how_many: size,
    sung_from: part?.from,
    sung_to: part?.to,
    of_shabad: shabadId ?? undefined,
    line_min: line?.min,
    line_max: line?.max,
  });
  if (error) throw toError(error);
  return parseRows(shabadRowSchema, (data as unknown[]) ?? []).rows.map(toPlayable);
}

/** The same, each opening on a line worth hearing alone. */
export function pickLines(client: KpClient, from?: PickFrom): Promise<Playable[]> {
  return pickShabads(client, QUICK_LISTEN_SIZE, from, QUICK_LINE);
}

/** Covers on a shelf. More than that is a list, and there is one behind "See all". */
const SHELF_SIZE = 12;

export interface NewShabads {
  /** One per ragi, newest first. */
  items: Playable[];
  counts: NewSince<NewCount>;
}

/**
 * What went live lately, and how much of it since each date Home could name.
 * @kp/core's `newShelf` picks the heading.
 */
export async function newShabads(client: KpClient, since: NewSince<Date>): Promise<NewShabads> {
  const dates = [since.today, since.week, ...(since.visit ? [since.visit] : [])];
  const { data, error } = await client.rpc('new_shabads', {
    since: dates.map((date) => date.toISOString()),
    max_rows: SHELF_SIZE,
  });
  if (error) throw toError(error);
  const { rows } = parseRows(newRowSchema, (data as unknown[]) ?? []);
  const count = (at: number): NewCount => ({
    shabads: rows[0]?.new_counts[at] ?? 0,
    ragis: rows[0]?.new_ragis[at] ?? 0,
  });
  return {
    items: rows.map((row) => toPlayable(row.shabad)),
    counts: { today: count(0), week: count(1), visit: since.visit ? count(2) : null },
  };
}

/** The newest of one ragi's, for a shelf. */
export async function shelfByArtist(client: KpClient, artist: string): Promise<Playable[]> {
  const { data, error } = await client
    .from('shabads')
    .select(SHABAD_COLUMNS)
    .eq('artist', artist)
    .order(NEWEST, DESCENDING)
    .order('id')
    .limit(SHELF_SIZE);
  if (error) throw toError(error);
  return parseRows(shabadRowSchema, data ?? []).rows.map(toPlayable);
}

/** Shabads three ragis or more have sung, the most sung first. */
export async function manyRagis(
  client: KpClient,
  from = 0,
  size = PAGE_SIZE
): Promise<Page<ManyRagis>> {
  const { data, error } = await client.rpc('many_ragis', { max_rows: size, page_from: from });
  if (error) throw toError(error);
  const rows = (data as unknown[]) ?? [];
  return { items: parseRows(manyRagisSchema, rows).rows, hasMore: rows.length >= size };
}

export async function manyRagisShelf(client: KpClient): Promise<ManyRagis[]> {
  return (await manyRagis(client, 0, SHELF_SIZE)).items;
}

/**
 * One listen, counted server-side.
 *
 * Through a definer function because anonymous listeners may bump the count
 * but must not be able to UPDATE renditions.
 */
export async function registerPlay(client: KpClient, renditionId: string): Promise<void> {
  const { error } = await client.rpc('register_play', { rendition: renditionId });
  if (error) throw toError(error);
}
