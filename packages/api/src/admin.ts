/**
 * The tagging workbench's data.
 *
 * Separate from the player's queries because the shapes genuinely differ: the
 * player reads published renditions through `shabads`, the workbench reads raw
 * recordings and every draft on them, published or not.
 */
import { DONE_SLACK_SECONDS } from '@kp/core';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { z } from 'zod';

import { toError, type KpClient } from './client';
// One page size for the whole app — a queue that pages differently from the
// player is a difference nobody chose.
import { PAGE_SIZE } from './queries';
import { parseRows } from './schemas';

export const recordingSchema = z.object({
  id: z.string(),
  url: z.string(),
  tree: z.string(),
  title: z.string().nullish(),
  artist_dir: z.string().nullish(),
  artist_photo: z.string().nullish(),
  date: z.string().nullish(),
  raw_filename: z.string().nullish(),
  slot_start_sec: z.number().nullish(),
  slot_end_sec: z.number().nullish(),
  est_seconds: z.number().nullish(),
  renditions: z.number(),
  published: z.number(),
  /** Null when the length is unknowable — no filename slot, which is all of puratan. */
  untagged_seconds: z.number().nullish(),
  /** A tagger's mark that the rest is not shabads. Overrides the coverage measure. */
  tagged_done_at: z.string().nullish(),
  last_activity_at: z.string().nullish(),
  /** Scan drafts not yet published: what the Suggested shelf turns on. */
  scan_drafts: z.number(),
  /**
   * Of those, the nightly ones still open to the caller: no fix waiting from
   * anyone, and nothing sent on it by the caller. A contributor's Suggested
   * shelf turns on this, or it fills with recordings they have already done.
   */
  scan_unclaimed: z.number(),
});

export const renditionSchema = z.object({
  id: z.string(),
  track_id: z.string(),
  name: z.string(),
  start_sec: z.union([z.number(), z.string()]),
  end_sec: z.union([z.number(), z.string()]),
  status: z.string(),
  shabad_id: z.number().nullish(),
  main_verse_id: z.number().nullish(),
  /** The anchor line in Gurmukhi, beside `name` in roman. Null with no shabad linked. */
  name_gurmukhi: z.string().nullish(),
  raag: z.string().nullish(),
  taal: z.string().nullish(),
  artist: z.string().nullish(),
  /** Who proposed it — the UPDATE policy lets a publisher promote only their own. */
  created_by: z.string().nullish(),
  /** 'manual' or 'scan'. A scan's cut is a machine guess worth checking by ear. */
  source: z.string().nullish(),
  /** A scan draft arrives with its lyrics timed; only whether it has them matters here. */
  line_timings: z.array(z.unknown()).nullish(),
  /**
   * What the scanner concluded about a draft it wrote. `auto` = it cleared
   * every auto-publish gate; `published` = it did publish itself. A draft still
   * waiting with `auto` is from before AUTO_PUBLISH was on, or overlaps
   * something already on the recording.
   */
  scan_verdict: z
    .object({
      confidence: z.number(),
      margin: z.number(),
      align_confidence: z.number(),
      auto: z.boolean(),
      published: z.boolean(),
    })
    .partial()
    .nullish(),
});

/** One list for every read and write, so a column added to the schema cannot reach one and not the others. */
const RENDITION_COLUMNS =
  'id,track_id,name,name_gurmukhi,start_sec,end_sec,status,shabad_id,main_verse_id,raag,taal,' +
  'artist,created_by,source,line_timings,scan_verdict';

export type Recording = z.infer<typeof recordingSchema>;
export type Rendition = z.infer<typeof renditionSchema>;

/**
 * Which shelf of the queue. Each is a different question about coverage — and
 * Suggested, which recordings the scanner has drafts waiting on.
 */
export type Shelf = 'todo' | 'started' | 'suggested' | 'done' | 'all';

/** How a shelf is ordered. */
export type Sort = 'recent' | 'newest' | 'shortest' | 'least' | 'random' | 'drafts';

/**
 * Each shelf offers only the sorts it can answer, and its default must appear
 * in its own list or the ordering has no button showing it.
 */
export const SHELF_SORTS: Record<Shelf, Sort[]> = {
  todo: ['shortest', 'newest', 'random'],
  started: ['recent', 'newest', 'least'],
  suggested: ['recent', 'drafts', 'shortest'],
  done: ['recent', 'newest'],
  all: ['recent', 'newest', 'shortest', 'random'],
};

export const SHELF_DEFAULT_SORT: Record<Shelf, Sort> = {
  todo: 'random',
  started: 'recent',
  suggested: 'recent',
  done: 'recent',
  all: 'recent',
};

const RECORDING_COLUMNS =
  'id,url,tree,title,artist_dir,artist_photo,date,raw_filename,' +
  'slot_start_sec,slot_end_sec,est_seconds,renditions,published,' +
  'untagged_seconds,tagged_done_at,last_activity_at,scan_drafts,scan_unclaimed';

/**
 * Escape a term for a PostgREST `or` list.
 *
 * Commas and parentheses delimit the list, so they have to go — and they become
 * wildcards rather than spaces, because a space is a character the filename
 * would then have to match in that exact position. Real filenames are full of
 * parentheses ("(5.35pm to 6.10pm)"), so pasting one in has to keep working.
 */
export function escapeFilterValue(term: string): string {
  return `%${term.replace(/[(),]/g, '%')}%`;
}

/**
 * A recording's scan request: queued while it waits or runs, failed when its
 * last attempt did (it stays queued for a retry, last in line), done once
 * scanned — and who asked, null for one the nightly scan picked itself.
 */
export interface ScanRequestState {
  state: 'queued' | 'failed' | 'done';
  done_at: string | null;
  requested_by: string | null;
}

/** Every scan request, by track. */
export type ScanStates = Record<string, ScanRequestState>;

export async function fetchScanStates(client: KpClient): Promise<ScanStates> {
  // Fetched rather than joined into the view: the table is small — one row per
  // request, ever — and a second query keeps the view SQL untouched.
  const { data, error } = await client
    .from('scan_requests')
    .select('track_id,done_at,error,requested_by');
  // RLS returning nothing is an empty map, not an error. A real error — a
  // dropped request, a renamed column — must not look identical to it, or
  // every row offers Suggest on recordings already queued.
  if (error) throw toError(error);
  type Row = {
    track_id: string;
    done_at: string | null;
    error: string | null;
    requested_by: string | null;
  };
  return Object.fromEntries(
    ((data ?? []) as Row[]).map((r) => [
      r.track_id,
      {
        state: r.done_at ? 'done' : r.error ? 'failed' : 'queued',
        done_at: r.done_at,
        requested_by: r.requested_by,
      },
    ])
  );
}

/**
 * Every request's state, for the queue's per-recording Suggest buttons — which
 * replaced the Queued shelf once a click started its scan at once (the
 * dispatch trigger): a request waits minutes now, not overnight, and says so
 * on its own row. While any is waiting, look again every minute, so "queued"
 * turns into "Suggest again" without a reload.
 */
export function useScanStates(client: KpClient, enabled: boolean) {
  return useQuery({
    queryKey: ['scan-requests'],
    queryFn: () => fetchScanStates(client),
    enabled,
    refetchInterval: (query) =>
      Object.values(query.state.data ?? {}).some((r) => r.state === 'queued') ? 60_000 : false,
  });
}

/**
 * How many recordings the Suggested shelf holds, for the count on its tab: the
 * nightly scan fills it without anyone asking, so without a number nobody
 * would know to look. Under ['recordings'], so whatever refreshes the shelves
 * after a publish or a delete refreshes this too.
 */
export function useSuggestedCount(client: KpClient, enabled: boolean, unclaimed = false) {
  return useQuery({
    queryKey: ['recordings', 'suggested-count', unclaimed],
    queryFn: async () => {
      const { count, error } = await client
        .from('recordings')
        .select('id', { count: 'exact', head: true })
        .gt(unclaimed ? 'scan_unclaimed' : 'scan_drafts', 0);
      if (error) throw toError(error);
      return count ?? 0;
    },
    enabled,
  });
}

export interface RecordingFilters {
  shelf: Shelf;
  /**
   * The Suggested shelf for someone who fixes drafts rather than reviews
   * them: only recordings with a nightly draft still open to them (scan_unclaimed).
   */
  unclaimed?: boolean;
  sort: Sort;
  tree: string | null;
  search: string;
}

export async function listRecordings(
  client: KpClient,
  filters: RecordingFilters,
  from = 0
): Promise<{ items: Recording[]; hasMore: boolean }> {
  let query = client
    .from('recordings')
    .select(RECORDING_COLUMNS)
    .range(from, from + PAGE_SIZE - 1);

  if (filters.tree) query = query.eq('tree', filters.tree);

  /*
   * The two coverage arms must stay exact complements of each other, or a
   * recording lands on both shelves or on neither.
   *
   * "Done" demands coverage, not just a published row: two shabads out of a
   * 70-minute set is a recording somebody *started*, and it has to keep showing
   * up where the next tagger looks for unfinished work. A tagger's mark that the
   * rest is not shabads (tagged_done_at) overrides the coverage measure —
   * announcements and simran are minutes no amount of tagging will ever cover.
   * NULL untagged_seconds means the length is unknowable, and unknown reads as
   * still-open. Same predicate as coverageOpen() in @kp/core.
   */
  if (filters.shelf === 'todo') {
    query = query.eq('renditions', 0);
  } else if (filters.shelf === 'started') {
    query = query
      .gt('renditions', 0)
      .or(
        `published.eq.0,and(tagged_done_at.is.null,or(untagged_seconds.gt.${DONE_SLACK_SECONDS},untagged_seconds.is.null))`
      );
  } else if (filters.shelf === 'done') {
    query = query
      .gt('published', 0)
      .or(`untagged_seconds.lte.${DONE_SLACK_SECONDS},tagged_done_at.not.is.null`);
  } else if (filters.shelf === 'suggested') {
    // Across the coverage shelves on purpose: a recording mostly tagged by
    // hand can still have a scan draft waiting at its edge.
    query = query.gt(filters.unclaimed ? 'scan_unclaimed' : 'scan_drafts', 0);
  }

  /*
   * The filename as well as the artist: `title` is null for almost every
   * recording, so the filename is the only place the date and the slot
   * ("5.35pm to 6.10pm") are written — and that is how a tagger looks for the
   * one recording somebody asked them about.
   */
  const term = filters.search.trim();
  if (term.length > 1) {
    const v = escapeFilterValue(term);
    query = query.or(`artist_dir.ilike.${v},raw_filename.ilike.${v},title.ilike.${v}`);
  }

  if (filters.sort === 'shortest') {
    // Shortest first is what lets somebody finish a recording in one sitting,
    // which is what keeps a volunteer coming back. Nulls last — an unknown
    // length is a worse bet than a known short one.
    query = query.order('est_seconds', { ascending: true, nullsFirst: false });
  } else if (filters.sort === 'least') {
    query = query.order('untagged_seconds', { ascending: true, nullsFirst: false });
  } else if (filters.sort === 'drafts') {
    query = query
      .order('scan_drafts', { ascending: false })
      .order('last_activity_at', { ascending: false, nullsFirst: false });
  } else if (filters.sort === 'newest') {
    // By when it was sung, not when it was tagged: the latest diwans are the
    // ones listeners are looking for. A day holds several slots, so the slot
    // and then the id finish the order — paging is by offset, and rows tied
    // on the date alone could repeat or vanish across a page boundary.
    query = query
      .order('date', { ascending: false, nullsFirst: false })
      .order('slot_start_sec', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true });
  } else if (filters.sort === 'random') {
    // Without this the same finished recordings sit at the top of the Todo
    // shelf forever and two taggers arriving on the same day get handed the
    // same work. `id` is a sha1 of the URL, so ordering by it is arbitrary but
    // stable — a page boundary cannot shuffle underneath a scroll.
    query = query.order('id', { ascending: true });
  } else {
    query = query.order('last_activity_at', { ascending: false, nullsFirst: false });
  }

  const { data, error } = await query;
  if (error) throw toError(error);

  const { rows } = parseRows(recordingSchema, data ?? []);
  return { items: rows, hasMore: (data?.length ?? 0) >= PAGE_SIZE };
}

export async function listRenditions(client: KpClient, trackId: string): Promise<Rendition[]> {
  const { data, error } = await client
    .from('renditions')
    .select(RENDITION_COLUMNS)
    .eq('track_id', trackId)
    .order('start_sec', { ascending: true });
  if (error) throw toError(error);
  return parseRows(renditionSchema, data ?? []).rows;
}

const repeatSchema = z.object({
  id: z.string(),
  track_id: z.string(),
  shabad_id: z.number(),
  start_sec: z.coerce.number(),
  tracks: z.object({ date: z.string().nullish() }),
});

export type RenditionRepeat = z.infer<typeof repeatSchema>;

/**
 * The same ragi singing these shabads in other recordings, newest first. Not a
 * mistake to stop — ragis do sing a shabad again — so the workbench only says so.
 *
 * The directory is the artist of record (see `tracks`), so a ragi filed under
 * two spellings misses a repeat rather than raising a false one. RLS decides
 * whose drafts are in the answer, as it does everywhere else.
 */
export async function listRepeats(
  client: KpClient,
  shabadIds: number[],
  artistDir: string,
  trackId: string
): Promise<RenditionRepeat[]> {
  const { data, error } = await client
    .from('renditions')
    .select('id,track_id,shabad_id,start_sec,tracks!inner(date)')
    .in('shabad_id', shabadIds)
    .eq('tracks.artist_dir', artistDir)
    .neq('track_id', trackId);
  if (error) throw toError(error);
  return parseRows(repeatSchema, data ?? []).rows.sort((a, b) =>
    (b.tracks.date ?? '').localeCompare(a.tracks.date ?? '')
  );
}

export async function getRecording(client: KpClient, id: string): Promise<Recording | null> {
  const { data, error } = await client
    .from('recordings')
    .select(RECORDING_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw toError(error);
  if (!data) return null;
  // A row the view returns but the schema refuses is a bug to report, not an
  // absent recording: as null, the tag page told the tagger this recording was
  // one the queue leaves out.
  const parsed = recordingSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`Recording ${id} does not match its schema: ${parsed.error.message}`);
  }
  return parsed.data;
}

export function useRecordings(client: KpClient, filters: RecordingFilters) {
  return useInfiniteQuery({
    queryKey: [
      'recordings',
      filters.shelf,
      filters.sort,
      filters.tree,
      filters.search,
      filters.unclaimed ?? false,
    ],
    queryFn: ({ pageParam }) => listRecordings(client, filters, pageParam as number),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.hasMore ? all.length * PAGE_SIZE : undefined),
  });
}

export function useRecording(client: KpClient, id: string) {
  return useQuery({ queryKey: ['recording', id], queryFn: () => getRecording(client, id) });
}

export function useRenditions(client: KpClient, trackId: string) {
  return useQuery({
    queryKey: ['renditions', trackId],
    queryFn: () => listRenditions(client, trackId),
    enabled: trackId.length > 0,
  });
}

/**
 * One query for the whole recording, so the list can mark its rows and the strip
 * reads the same answer. Fresh on return: a repeat opens in its own tab, and
 * whatever was changed there should not still be listed here.
 */
export function useRepeats(
  client: KpClient,
  shabadIds: number[],
  artistDir: string | null | undefined,
  trackId: string
) {
  return useQuery({
    queryKey: ['rendition-repeats', shabadIds, artistDir, trackId],
    queryFn: () => listRepeats(client, shabadIds, artistDir as string, trackId),
    enabled: shabadIds.length > 0 && Boolean(artistDir),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/* ── Writing ──────────────────────────────────────────────────────────── */

/**
 * What a contributor actually fills in.
 *
 * A draft needs only boundaries and a name, and deliberately so: typing what
 * you hear needs no Gurbani literacy, which is what keeps the highest-volume
 * task open to anyone. With a shabad linked the name is not typed at all — it
 * and `name_gurmukhi` are both read off the anchor line (`titlesFor`) — and
 * publishing needs that link (`canPublishRendition`).
 */
export const draftSchema = z
  .object({
    track_id: z.string().min(1),
    name: z.string().trim().min(1, 'Give the shabad a name'),
    start_sec: z.number().min(0),
    end_sec: z.number(),
    shabad_id: z.number().nullish(),
    main_verse_id: z.number().nullish(),
    name_gurmukhi: z.string().trim().nullish(),
    raag: z.string().trim().nullish(),
    taal: z.string().trim().nullish(),
    /*
     * Optional in the form's sense too: the form no longer offers it (Vue never
     * did), and leaving it out of a draft is what keeps an update from wiping a
     * value somebody set before. The column stays — the shabads view reads it.
     */
    artist: z.string().trim().nullish(),
  })
  // Mirrors the `rendition_ordered` check constraint, so a bad range is caught
  // in the form rather than coming back as a Postgres error nobody can read.
  .refine((d) => d.end_sec > d.start_sec, {
    message: 'The end must come after the start',
    path: ['end_sec'],
  });

export type Draft = z.infer<typeof draftSchema>;

/**
 * Create a rendition.
 *
 * `created_by` is set here because RLS insists on it: the insert policy checks
 * `created_by = auth.uid()`, so omitting it is not a missing default — it is a
 * rejected row.
 *
 * `status` is never passed. A new rendition is a draft; publishing is a
 * separate act needing a separate permission, and conflating them is how a
 * contributor would accidentally push unreviewed work into the player.
 */
export async function createRendition(
  client: KpClient,
  draft: Draft,
  userId: string
): Promise<Rendition> {
  const parsed = draftSchema.parse(draft);
  const { data, error } = await client
    .from('renditions')
    .insert({ ...parsed, created_by: userId })
    .select(RENDITION_COLUMNS)
    .single();
  if (error) throw toError(error);
  return renditionSchema.parse(data);
}

export async function updateRendition(
  client: KpClient,
  id: string,
  draft: Draft
): Promise<Rendition> {
  const parsed = draftSchema.parse(draft);
  const { data, error } = await client
    .from('renditions')
    .update({ ...parsed, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(RENDITION_COLUMNS);
  if (error) throw toError(error);
  // Counted, as setRenditionStatus does: with .single() a row RLS filtered out
  // (published or deleted while the form was open) read as "Cannot coerce the
  // result to a single JSON object".
  if (!data?.length) {
    throw new Error(
      'That change was not permitted — it may have been published or deleted meanwhile.'
    );
  }
  return renditionSchema.parse(data[0]);
}

/**
 * Publish or unpublish.
 *
 * Its own function rather than a field on the update, because it is its own
 * permission and its own decision — and because unpublishing is how a bad tag
 * gets pulled out of the player without deleting the work behind it.
 */
export async function setRenditionStatus(
  client: KpClient,
  id: string,
  status: 'draft' | 'published'
): Promise<void> {
  const { data, error } = await client
    .from('renditions')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    // `select('id')` is what makes a refused write visible. RLS *filters* rows
    // out of an UPDATE rather than rejecting it, so without asking for the
    // changed row back a forbidden publish returns no error and looks exactly
    // like a successful one — the button would report success and the shabad
    // would never appear in the player.
    .select('id');
  if (error) throw toError(error);
  if (!data?.length) {
    throw new Error('That change was not permitted — your trust level may not allow it.');
  }
}

/**
 * One-click accept: publish the scan drafts a reviewer has checked, together.
 *
 * One statement, so the align dispatch trigger fires once for the batch, not
 * once per draft a re-cut sent back to align's queue. By id rather than "every
 * scan draft on the recording", so it publishes only the drafts the page
 * showed. Counted, because RLS can filter part of the batch as silently as
 * all of it.
 */
export async function acceptScanDrafts(
  client: KpClient,
  trackId: string,
  ids: string[]
): Promise<void> {
  // A draft somebody sent for review is theirs to have judged in Review:
  // published here, the scanner's version would go out over their fix unseen.
  // Through claimed_scan_drafts, not the table: a trusted account publishing
  // the scan it asked for cannot read a contributor's proposal.
  const held = await client.rpc('claimed_scan_drafts', { track: trackId });
  if (held.error) throw toError(held.error);
  const waiting = new Set(
    ((held.data ?? []) as { rendition_id: string }[])
      .map((h) => h.rendition_id)
      .filter((id) => ids.includes(id))
  );
  if (waiting.size) {
    throw new Error(
      `${waiting.size} of these have a suggestion waiting in Review. Decide those there first.`
    );
  }
  const { data, error } = await client
    .from('renditions')
    // No updated_at: the touch trigger stamps real changes, and leaving it out
    // keeps a row that is already published a no-op rather than an edit.
    .update({ status: 'published' })
    .in('id', ids)
    // For a reviewer, already published counts as done — a second tab, a press
    // repeated over stale rows. (RLS hides a published row from anyone else,
    // so for them it is reported as changed.) A draft somebody pulled back
    // since the page loaded is left alone, and reported.
    .in('status', ['shabad_linked', 'published'])
    // So is one unlinked or unanchored since then, in another tab. Matched,
    // it would make renditions_publish_needs_shabad refuse the whole
    // statement, and none of the batch would publish.
    .not('shabad_id', 'is', null)
    .not('main_verse_id', 'is', null)
    .select('id');
  if (error) throw toError(error);
  const done = data?.length ?? 0;
  if (done < ids.length) {
    throw new Error(
      `${done} of ${ids.length} published. The rest weren't permitted, or changed since this page loaded.`
    );
  }
}

export async function deleteRendition(client: KpClient, id: string): Promise<void> {
  // Same as the status change: a DELETE the policy filters out succeeds with
  // nothing deleted.
  const { data, error } = await client.from('renditions').delete().eq('id', id).select('id');
  if (error) throw toError(error);
  if (!data?.length) {
    throw new Error('That delete was not permitted.');
  }
}

/** Why a rendition cannot be published by this account right now. */
export type PublishRefusal = 'permission' | 'published' | 'needs-shabad' | 'needs-line';

/**
 * Why this row cannot be promoted to published by this account, or null if it
 * can. Every Publish button and every "why not" hint reads this one answer, so
 * none of them can drift from the rule.
 *
 * Reviewers can do it to anything. Publish-without-review can only do it to
 * their own unpublished work, and only once: the UPDATE policy stops matching
 * the row the moment it goes published, which is why those accounts get a
 * one-way button where a reviewer gets a two-state control.
 *
 * And never without the line a rendition is titled from: a linked shabad
 * (#77), and the main verse within it, both titles being read off that verse.
 * Without it the rendition would go out with a typed roman name and no
 * Gurmukhi. The database refuses it too (renditions_publish_needs_shabad).
 * Permission is asked first, so "link a shabad" is only ever said to someone
 * for whom linking it is the one thing missing.
 */
export function publishRefusal(
  row: {
    status: string;
    created_by?: string | null;
    shabad_id?: number | null;
    main_verse_id?: number | null;
  },
  perms: { review: boolean; publish: boolean },
  // Undefined as well as null: "we do not know who you are yet" must fall
  // through to the same answer as "you are nobody" — no button.
  userId: string | null | undefined
): PublishRefusal | null {
  if (!perms.publish) return 'permission';
  if (row.status === 'published') return 'published';
  // Both sides have to be a real id. `undefined === undefined` is true, and
  // that is the loading state — the comment above promised no button and the
  // comparison alone handed one out.
  if (!perms.review && !(Boolean(userId) && row.created_by === userId)) return 'permission';
  return publishMissing(row);
}

/**
 * What the row itself still lacks before anyone could publish it — the line a
 * rendition is titled from: its shabad, then the main verse within it.
 *
 * `publishRefusal` asks about permission first, which is right for a Publish
 * button and wrong for the person fixing the row: a contributor's own draft
 * named by ear needs its shabad whether or not they may publish it. The tag
 * page's strip and rows ask this, so the two questions share one rule.
 */
export function publishMissing(row: {
  shabad_id?: number | null;
  main_verse_id?: number | null;
}): 'needs-shabad' | 'needs-line' | null {
  if (row.shabad_id == null) return 'needs-shabad';
  if (row.main_verse_id == null) return 'needs-line';
  return null;
}

/**
 * Whether this account may delete this row. Every Delete and Reject button
 * reads it, mirroring the two DELETE policies on renditions.
 *
 * `renditions.delete` reaches anything. Without it, an author may still throw
 * away their own unpublished, hand-made draft: it is not live, nobody else's
 * listening goes with it, and drafts never count toward the trust ladder. A
 * scan draft stays with the permission even for the account that requested
 * the scan, because deleting one is a rejection the scanner learns from.
 */
export function canDeleteRendition(
  row: { status: string; source?: string | null; created_by?: string | null },
  perms: { propose: boolean; delete: boolean },
  // As in publishRefusal: an unknown user is nobody, never a match.
  userId: string | null | undefined
): boolean {
  if (perms.delete) return true;
  return (
    perms.propose &&
    Boolean(userId) &&
    row.created_by === userId &&
    row.status !== 'published' &&
    row.source !== 'scan'
  );
}

/** Whether this row can be promoted to published by this account: `publishRefusal` is null. */
export function canPublishRendition(
  row: Parameters<typeof publishRefusal>[0],
  perms: { review: boolean; publish: boolean },
  userId: string | null | undefined
): boolean {
  return publishRefusal(row, perms, userId) === null;
}

/** Everything a contributor has proposed and nobody has published yet. */
export interface PendingRendition extends Rendition {
  created_by: string | null;
  created_at: string;
  tracks: {
    artist_dir: string | null;
    date: string | null;
    url: string;
    raw_filename: string | null;
  } | null;
}

/**
 * Which half of the review queue: your drafts or everyone else's.
 *
 * A scan draft counts as its requester's, the account it is stamped with —
 * you asked for it, so checking it is yours to do. The nightly scan's drafts
 * belong to nobody and land in Others.
 */
export type PendingTab = 'mine' | 'others';

/** The builder methods the tabs filter with, so one function serves the list and the count. */
interface Filterable<T> {
  eq(column: string, value: string): T;
  filter(column: string, operator: string, value: string): T;
}

function inTab<T extends Filterable<T>>(query: T, tab: PendingTab, userId: string): T {
  // IS DISTINCT FROM, not neq: `created_by <> me` is null for an ownerless
  // nightly draft, and neq would have hidden every one of them.
  return tab === 'mine'
    ? query.eq('created_by', userId)
    : query.filter('created_by', 'isdistinct', userId);
}

/** Where the next page of the review queue starts: just after this row. */
export interface PendingCursor {
  created_at: string;
  id: string;
}

/**
 * One page of the review queue, oldest first.
 *
 * Paged because a fixed `.limit(100)` was exactly the list that grows fastest
 * once contributors are active — and the nightly scan adds drafts nobody asked
 * for. `id` breaks ties: drafts written in one transaction — a scan's, for one
 * recording — share a `created_at`.
 *
 * After a row, not at an offset: new drafts land at the end, so the only thing
 * that moves the list is a draft ahead of the loaded pages going (another
 * reviewer publishing or rejecting it), and that shifted every later row up
 * one — an offset's next page then started one row late and skipped a draft.
 */
export async function fetchPending(
  client: KpClient,
  tab: PendingTab,
  userId: string,
  after: PendingCursor | null = null
): Promise<{ items: PendingRendition[]; hasMore: boolean }> {
  let query = inTab(
    client
      .from('renditions')
      .select('*, tracks(artist_dir, date, url, raw_filename)')
      .neq('status', 'published'),
    tab,
    userId
  );
  if (after) {
    // Quoted: a timestamptz carries ':' and '+', and PostgREST reads an
    // unquoted value in or() up to the next delimiter.
    query = query.or(
      `created_at.gt."${after.created_at}",` +
        `and(created_at.eq."${after.created_at}",id.gt.${after.id})`
    );
  }
  const { data, error } = await query
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(PAGE_SIZE);
  if (error) throw toError(error);
  return {
    items: (data ?? []) as PendingRendition[],
    hasMore: (data?.length ?? 0) >= PAGE_SIZE,
  };
}

/**
 * How many are waiting — the header's number, or a tab's, not the length of
 * the pages loaded so far.
 */
export async function fetchPendingCount(
  client: KpClient,
  scope: { tab: PendingTab; userId: string } | null = null
): Promise<number> {
  const all = client
    .from('renditions')
    .select('id', { count: 'exact', head: true })
    .neq('status', 'published');
  const { count, error } = await (scope ? inTab(all, scope.tab, scope.userId) : all);
  if (error) throw toError(error);
  return count ?? 0;
}

export function usePending(client: KpClient, tab: PendingTab, userId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['pending', 'list', tab, userId],
    queryFn: ({ pageParam }) => fetchPending(client, tab, userId, pageParam),
    initialPageParam: null as PendingCursor | null,
    getNextPageParam: (last) => {
      const end = last.items.at(-1);
      return last.hasMore && end ? { created_at: end.created_at, id: end.id } : undefined;
    },
    enabled,
  });
}

/**
 * Each tab's count; the two add up to the whole queue, the header's number.
 * Under ['pending'] like the list, so every invalidation of the list — the
 * review page, the tag page, the segment form — refreshes the counts with it.
 */
export function usePendingTabCounts(client: KpClient, userId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['pending', 'tab-counts', userId],
    queryFn: async (): Promise<Record<PendingTab, number>> => {
      const [mine, others] = await Promise.all([
        fetchPendingCount(client, { tab: 'mine', userId }),
        fetchPendingCount(client, { tab: 'others', userId }),
      ]);
      return { mine, others };
    },
    enabled: enabled && Boolean(userId),
  });
}

/* ── The trust ladder ─────────────────────────────────────────────────── */

/**
 * Must match `threshold` in private.promote_if_due()
 * (20261215000000_rendition_proposals.sql), which maybe_promote() and an
 * approved fix both go through. Only the bar reads it — the promotion itself
 * happens in the database — so a drift shows a wrong "to go", never a wrong
 * trust level.
 */
export const TRUSTED_AT = 20;

export interface Standing {
  trust: string;
  /** All of it, scan drafts included: only trusted and up can request scans. */
  published: number;
  /** Everything not yet published, and open proposals — what sits in the review queue. */
  pending: number;
  /**
   * Fixes and changes a reviewer approved that earned credit
   * (rendition_proposals.credited). They count toward TRUSTED_AT with
   * `published`: the trigger promotes on the sum.
   */
  fixes: number;
  /**
   * An admin lowered them (profiles.demoted_at), so the ladder will not
   * promote them however many publish; promoting by hand lifts it.
   */
  held: boolean;
}

export async function fetchStanding(client: KpClient, userId: string): Promise<Standing> {
  const [profile, stats] = await Promise.all([
    // Their own row is readable; `trust` is only unwritable. The whole row,
    // not 'trust, demoted_at': a deploy that lands before its migration reads
    // no mark rather than failing the card on a column the database lacks.
    client.from('profiles').select('*').eq('id', userId).single(),
    client.rpc('contribution_stats', { person: userId }),
  ]);
  if (profile.error) throw toError(profile.error);
  if (stats.error) throw toError(stats.error);
  const row = (stats.data as { published: number; pending: number; fixes?: number }[] | null)?.[0];
  const own = profile.data as { trust: string; demoted_at?: string | null };
  return {
    trust: own.trust,
    published: Number(row?.published ?? 0),
    pending: Number(row?.pending ?? 0),
    fixes: Number(row?.fixes ?? 0),
    held: own.trust === 'contributor' && Boolean(own.demoted_at),
  };
}

/**
 * Under ['pending'] for the same reason as the count: saving a draft and
 * publishing one already invalidate it, and those are the two things that move
 * these numbers. On every focus as well, because the publish that matters — a
 * reviewer's — happens in someone else's browser: 'always', since the admin's
 * five-minute staleTime would otherwise call the numbers fresh and skip it.
 */
export function useStanding(client: KpClient, userId: string | null | undefined) {
  return useQuery({
    queryKey: ['pending', 'standing', userId ?? null],
    queryFn: () => fetchStanding(client, userId!),
    enabled: Boolean(userId),
    refetchOnWindowFocus: 'always',
  });
}

/* ── Recording-level actions ──────────────────────────────────────────── */

/**
 * Mark a recording fully tagged, or undo it.
 *
 * Its own capability, not open to every contributor although tagging itself
 * is: the mark hides a recording from the In progress shelf for everyone, so a
 * wrong or hasty one buries work other taggers would have finished. That is a
 * review judgment.
 */
export async function setTaggedDone(
  client: KpClient,
  trackId: string,
  done: boolean
): Promise<void> {
  const { data, error } = await client
    .from('tracks')
    .update({ tagged_done_at: done ? new Date().toISOString() : null })
    .eq('id', trackId)
    // Same reason as the rendition writes: RLS filters a forbidden UPDATE out
    // rather than rejecting it, so without asking for the row back a refusal
    // looks exactly like success.
    .select('id');
  if (error) throw toError(error);
  if (!data?.length) throw new Error('Marking this recording is not permitted.');
}

/**
 * Ask the scanner to suggest shabads for a recording.
 *
 * The row is the whole request: a trigger on scan_requests starts a scan run
 * at once (20260930000000_dispatch_scan_and_align.sql), and the nightly run
 * sweeps up anything a dispatch missed. Its own capability too — a scan costs
 * about a quarter of the recording's length in runner time, and this button is
 * the only thing rationing it.
 */
export async function requestScan(
  client: KpClient,
  trackId: string,
  userId: string
): Promise<void> {
  const { error } = await client
    .from('scan_requests')
    // requested_by from the session: the INSERT policy does not default it,
    // and the scanner makes it every draft's created_by. The Vue page set it;
    // the React port dropped it, so drafts arrived owned by nobody — hidden
    // from a requester without review, and unpublishable by one (a publisher
    // may promote only their own).
    .upsert(
      { track_id: trackId, requested_by: userId },
      { onConflict: 'track_id', ignoreDuplicates: true }
    )
    .select('track_id');
  if (error) throw toError(error);
  // An ignored duplicate comes back empty and is not a failure: the recording
  // is already in the queue, which is what the tagger wanted.
}

/**
 * Scan a recording again: clearing `done_at` starts a scan run at once, the
 * same trigger as a first request. Findings stay until that scan replaces
 * them. Same capability as asking the first time.
 *
 * The drafts belong to whoever asks this time — the renditions SELECT policy
 * shows a tagger their own drafts, not the ones someone else asked for months
 * ago. `requested_at` is the server's clock ('now()' is evaluated by Postgres),
 * because the queue is ordered by it and a browser's clock can be a day off.
 */
export async function rescan(client: KpClient, trackId: string, userId: string): Promise<void> {
  const { data, error } = await client
    .from('scan_requests')
    // The last attempt's error goes with it: this is a new ask, and until a
    // run takes it the page must say queued, not failed.
    .update({ done_at: null, requested_at: 'now()', requested_by: userId, error: null })
    .eq('track_id', trackId)
    .select('track_id');
  if (error) throw toError(error);
  // RLS refuses an UPDATE by matching nothing, so an empty answer is a refusal.
  if (!data?.length) throw new Error('Scanning this recording again is not permitted.');
}

/** This recording's place in the scan queue, if it has one. */
/**
 * What the scanner heard but was not sure enough to draft — below its
 * confidence gates. Pointers, not tags: times are track-clock seconds, so the
 * transport can jump straight there, and nothing is saved until a tagger who
 * listened saves it.
 */
export interface ScanFinding {
  shabad_id: number;
  name: string;
  start: number;
  end: number;
  confidence: number;
}

export interface ScanRequest {
  requested_at: string;
  /** When a run last took it; before requested_at = an earlier attempt's. */
  started_at: string | null;
  done_at: string | null;
  /** That run, on GitHub (a check constraint keeps it one). */
  run_url: string | null;
  /** Why the last attempt failed. */
  error: string | null;
  findings: ScanFinding[];
  /** The request a run is scanning right now, when it is another one: this one is next. */
  ahead: { run_url: string | null } | null;
}

/** scan.yml's timeout-minutes: a start this old and unfinished is a run that died. */
export const SCAN_RUN_MAX_MS = 180 * 60_000;
/** A dispatched run takes its request within a minute or two; this long with no start, none did. */
export const SCAN_START_WAIT_MS = 5 * 60_000;

export async function getScanRequest(
  client: KpClient,
  trackId: string
): Promise<ScanRequest | null> {
  const { data, error } = await client
    .from('scan_requests')
    .select('track_id,requested_at,started_at,done_at,run_url,error,findings')
    .eq('track_id', trackId)
    .maybeSingle();
  if (error) throw toError(error);
  if (!data) return null;
  const row = data as Omit<ScanRequest, 'findings' | 'ahead'> & { findings: ScanFinding[] | null };
  // One run scans at a time (scan.yml's concurrency group), and it takes the
  // next request when it finishes the one in hand. A request asked for during
  // a long scan waits behind it, which is not the same as no run coming.
  let ahead: ScanRequest['ahead'] = null;
  if (!row.done_at) {
    const { data: running, error: aheadError } = await client
      .from('scan_requests')
      .select('run_url')
      .neq('track_id', trackId)
      .is('done_at', null)
      .is('error', null)
      .gt('started_at', new Date(Date.now() - SCAN_RUN_MAX_MS).toISOString())
      .limit(1);
    if (aheadError) throw toError(aheadError);
    const first = (running ?? [])[0] as { run_url: string | null } | undefined;
    ahead = first ? { run_url: first.run_url } : null;
  }
  return {
    requested_at: row.requested_at,
    started_at: row.started_at,
    done_at: row.done_at,
    run_url: row.run_url,
    error: row.error,
    findings: [...(row.findings ?? [])].sort((a, b) => a.start - b.start),
    ahead,
  };
}

export type ScanStatus =
  | { kind: 'done' }
  | { kind: 'scanning'; runUrl: string | null }
  | { kind: 'failed'; error: string; runUrl: string | null }
  /** Taken, then its run ended without a word — cancelled, or past its timeout. */
  | { kind: 'stopped'; runUrl: string | null }
  /** Next after the scan a run has in hand. */
  | { kind: 'behind'; runUrl: string | null }
  | { kind: 'starting' }
  /** No run has taken it: the dispatch did not start one, and the nightly sweep will. */
  | { kind: 'waiting' };

/**
 * Where a scan request stands, from its row and the time now. Times compared
 * with each other are all the server's; only how long ago is the browser's.
 */
export function scanStatus(r: ScanRequest, now: number): ScanStatus {
  if (r.done_at) return { kind: 'done' };
  const asked = Date.parse(r.requested_at);
  const started = r.started_at ? Date.parse(r.started_at) : null;
  if (started !== null && started >= asked) {
    if (r.error) return { kind: 'failed', error: r.error, runUrl: r.run_url };
    return now - started < SCAN_RUN_MAX_MS
      ? { kind: 'scanning', runUrl: r.run_url }
      : { kind: 'stopped', runUrl: r.run_url };
  }
  if (r.ahead) return { kind: 'behind', runUrl: r.ahead.run_url };
  return now - asked < SCAN_START_WAIT_MS ? { kind: 'starting' } : { kind: 'waiting' };
}

export function useScanRequest(client: KpClient, trackId: string) {
  return useQuery({
    queryKey: ['scan-request', trackId],
    queryFn: () => getScanRequest(client, trackId),
    enabled: trackId.length > 0,
    // While queued, look again every half minute: a request starts a scan run
    // at once (the dispatch trigger), so its drafts can land while the tagger
    // is still on the page. Visible tabs only, as refetchInterval runs.
    refetchInterval: (query) => (query.state.data && !query.state.data.done_at ? 30_000 : false),
  });
}

/* ── The puratan loop ─────────────────────────────────────────────────── */

/**
 * Past this many, the oldest skips come back into rotation. The list rides in
 * the query string at ~17 bytes an id, and a proxy will usually carry about
 * 8 KB of it — a session where every lookup 414s is worse than seeing a
 * skipped file again.
 */
export const SKIP_FILTER_MAX = 200;

function untaggedPuratan(client: KpClient, exclude: string[], head = false) {
  let q = client
    .from('recordings')
    .select('id', head ? { count: 'exact', head: true } : undefined)
    .eq('tree', 'puratan')
    .eq('renditions', 0)
    .is('tagged_done_at', null);
  const ids = exclude.slice(-SKIP_FILTER_MAX);
  if (ids.length) q = q.not('id', 'in', `(${ids.join(',')})`);
  return q;
}

/**
 * The next untagged puratan recording — the same ragi first, so a session
 * walks one directory at a time the way the source tree is organised.
 *
 * Always limit 1 and let the database choose: PostgREST truncates at max_rows
 * silently, so fetching the queue to pick client-side breaks for ragis late in
 * the alphabet. Null only when the queue genuinely answered empty — an error
 * throws, so a failed lookup never reads as "all tagged".
 */
export async function nextUntaggedPuratan(
  client: KpClient,
  exclude: string[],
  ragi: string | null | undefined
): Promise<string | null> {
  if (ragi) {
    const { data, error } = await untaggedPuratan(client, exclude)
      .eq('artist_dir', ragi)
      .order('title')
      .limit(1);
    if (error) throw toError(error);
    if (data?.[0]) return (data[0] as { id: string }).id;
  }
  const { data, error } = await untaggedPuratan(client, exclude)
    .order('artist_dir')
    .order('title')
    .limit(1);
  if (error) throw toError(error);
  return (data?.[0] as { id: string } | undefined)?.id ?? null;
}

/**
 * How many untagged puratan recordings wait after this one — the number that
 * makes a thousand-file backlog feel finishable, counted with the same filter
 * `nextUntaggedPuratan` uses so the two cannot disagree.
 */
export function usePuratanLeft(client: KpClient, exclude: string[], enabled: boolean) {
  return useQuery({
    queryKey: ['puratan-left', exclude],
    queryFn: async () => {
      const { count, error } = await untaggedPuratan(client, exclude, true);
      if (error) throw toError(error);
      return count ?? 0;
    },
    enabled,
  });
}
