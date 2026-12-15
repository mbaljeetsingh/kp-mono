/**
 * Proposals: contributors fix the scanner's drafts and suggest changes to
 * published renditions; a reviewer decides
 * (supabase/migrations/20261215000000_rendition_proposals.sql).
 *
 * Every write is a function call, never an insert or update: the table is
 * read-only to the API, so who may propose what, the lock on a scan draft and
 * the credit all live in one place in the database.
 */
import type { ProposalSide } from '@kp/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { z } from 'zod';

import type { Rendition } from './admin';
import { toError, type KpClient } from './client';

export type ProposalKind = 'scan_fix' | 'scan_ok' | 'scan_wrong' | 'change';

/** numeric(10,2) arrives as a number, or as a string from some paths. */
const seconds = z.union([z.number(), z.string()]).transform(Number);
const maybeSeconds = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v) => (v == null ? null : Number(v)));

export const proposalSchema = z.object({
  id: z.string(),
  rendition_id: z.string(),
  proposed_by: z.string(),
  kind: z.enum(['scan_fix', 'scan_ok', 'scan_wrong', 'change']),
  state: z.enum(['open', 'applied', 'rejected', 'stale', 'withdrawn']),
  base_start: seconds,
  base_end: seconds,
  base_shabad_id: z.number().nullish(),
  base_main_verse_id: z.number().nullish(),
  base_status: z.string(),
  base_name: z.string(),
  base_name_gurmukhi: z.string().nullish(),
  base_raag: z.string().nullish(),
  base_taal: z.string().nullish(),
  start_sec: maybeSeconds,
  end_sec: maybeSeconds,
  shabad_id: z.number().nullish(),
  main_verse_id: z.number().nullish(),
  name: z.string().nullish(),
  name_gurmukhi: z.string().nullish(),
  raag: z.string().nullish(),
  taal: z.string().nullish(),
  heard: z.boolean(),
  credited: z.boolean(),
  decided_at: z.string().nullish(),
  created_at: z.string(),
});

export type Proposal = z.infer<typeof proposalSchema>;

/** The row as the proposer saw it, in @kp/core's terms. */
export function proposalBase(p: Omit<Proposal, 'proposed_by'>): ProposalSide {
  return {
    start: p.base_start,
    end: p.base_end,
    shabadId: p.base_shabad_id ?? null,
    mainVerseId: p.base_main_verse_id ?? null,
    name: p.base_name,
    raag: p.base_raag ?? null,
    taal: p.base_taal ?? null,
  };
}

/** What it should become; the base again for a proposal that changes nothing. */
export function proposalNext(p: Omit<Proposal, 'proposed_by'>): ProposalSide {
  if (p.start_sec == null || p.end_sec == null) return proposalBase(p);
  return {
    start: p.start_sec,
    end: p.end_sec,
    shabadId: p.shabad_id ?? null,
    mainVerseId: p.main_verse_id ?? null,
    name: p.name ?? p.base_name,
    raag: p.raag ?? null,
    taal: p.taal ?? null,
  };
}

/** The fields a fix or change carries: the whole row as it should be. */
export interface ProposedValues {
  start_sec: number;
  end_sec: number;
  shabad_id: number | null;
  main_verse_id: number | null;
  name: string;
  name_gurmukhi: string | null;
  raag: string | null;
  taal: string | null;
}

/**
 * Send a fix, a confirmation, a "not a shabad" or a change for review.
 *
 * `live` is the rendition as this page loaded it, never one with the
 * proposer's own pending values laid over it: the database refuses the
 * proposal if the row has changed since, rather than letting it overwrite
 * someone else's edit.
 */
export async function proposeRendition(
  client: KpClient,
  input: {
    live: Rendition;
    kind: ProposalKind;
    next?: ProposedValues;
    /** Whether the proposer played near each edge they moved. */
    heard?: boolean;
  }
): Promise<Proposal> {
  const { live, kind, next } = input;
  const { data, error } = await client.rpc('propose_rendition', {
    target: live.id,
    what: kind,
    seen_start: Number(live.start_sec),
    seen_end: Number(live.end_sec),
    seen_shabad_id: live.shabad_id ?? null,
    seen_main_verse_id: live.main_verse_id ?? null,
    seen_status: live.status,
    new_start: next?.start_sec ?? null,
    new_end: next?.end_sec ?? null,
    new_shabad_id: next?.shabad_id ?? null,
    new_main_verse_id: next?.main_verse_id ?? null,
    new_name: next?.name ?? null,
    new_name_gurmukhi: next?.name_gurmukhi ?? null,
    new_raag: next?.raag ?? null,
    new_taal: next?.taal ?? null,
    heard_edges: input.heard ?? true,
  });
  if (error) throw toError(error);
  return proposalSchema.parse(data);
}

/** A reviewer's decision. 'stale' when the rendition changed since it was proposed. */
export async function decideProposal(
  client: KpClient,
  id: string,
  approve: boolean
): Promise<'applied' | 'rejected' | 'stale' | 'deleted'> {
  const { data, error } = await client.rpc('decide_proposal', { proposal: id, approve });
  if (error) throw toError(error);
  return data as 'applied' | 'rejected' | 'stale' | 'deleted';
}

export async function withdrawProposal(client: KpClient, id: string): Promise<void> {
  const { error } = await client.rpc('withdraw_proposal', { proposal: id });
  if (error) throw toError(error);
}

export interface TrackProposals {
  /** Scan drafts somebody has sent a fix for, and whether it was you: a fix holds the draft. */
  claimed: Map<string, { mine: boolean }>;
  /**
   * Someone else's "looks right" or "not a shabad" waiting on a scan draft.
   * They hold nothing, but are said, so publishing past one is not blind.
   */
  flagged: Map<string, ProposalKind[]>;
  /** Your own open proposals here, by rendition: the page shows your values over the row. */
  mine: Map<string, Proposal>;
}

type Waiting = { rendition_id: string; mine?: boolean; kind: ProposalKind };

/** A fix holds the draft; judgments are only listed (see claimed_scan_drafts). */
function sortWaiting(rows: Waiting[], others: (w: Waiting) => boolean) {
  const held = new Map<string, { mine: boolean }>();
  const flagged = new Map<string, ProposalKind[]>();
  for (const w of rows) {
    if (w.kind === 'scan_fix') held.set(w.rendition_id, { mine: w.mine === true });
    else if (others(w))
      flagged.set(w.rendition_id, [...(flagged.get(w.rendition_id) ?? []), w.kind]);
  }
  return { held, flagged };
}

export async function fetchTrackProposals(
  client: KpClient,
  trackId: string,
  userId: string
): Promise<TrackProposals> {
  const [claims, own] = await Promise.all([
    client.rpc('claimed_scan_drafts', { track: trackId }),
    client
      .from('rendition_proposals')
      .select('*, renditions!inner(track_id)')
      .eq('state', 'open')
      .eq('proposed_by', userId)
      .eq('renditions.track_id', trackId),
  ]);
  if (claims.error) throw toError(claims.error);
  if (own.error) throw toError(own.error);
  const { held, flagged } = sortWaiting((claims.data ?? []) as Waiting[], (w) => !w.mine);
  return {
    claimed: held,
    flagged,
    mine: new Map(
      (own.data ?? []).map((row) => {
        const p = proposalSchema.parse(row);
        return [p.rendition_id, p];
      })
    ),
  };
}

export function useTrackProposals(client: KpClient, trackId: string, userId: string) {
  return useQuery({
    queryKey: ['renditions', trackId, 'proposals', userId],
    queryFn: () => fetchTrackProposals(client, trackId, userId),
    enabled: trackId.length > 0 && userId.length > 0,
  });
}

/** A waiting proposal as Review shows it: without who sent it, with the rendition it is about. */
export type ReviewProposal = Omit<Proposal, 'proposed_by'> & {
  /** Yours: the one row here with Withdraw for someone who is not a reviewer. */
  mine: boolean;
  /** The sender made the tag (no credit). Null unless the caller reviews. */
  ownTag: boolean | null;
  /** The sender already earned their one credit on it. Null unless the caller reviews. */
  creditedBefore: boolean | null;
  renditions: {
    id: string;
    track_id: string;
    name: string;
    source: string | null;
    created_by: string | null;
    tracks: { artist_dir: string | null; date: string | null; url: string } | null;
  } | null;
};

const reviewRowSchema = proposalSchema.omit({ proposed_by: true }).extend({
  mine: z.boolean(),
  own_tag: z.boolean().nullish(),
  credited_before: z.boolean().nullish(),
});

/**
 * Every open proposal, oldest first, for anyone who tags (open_proposals,
 * capped at 100): a reviewer decides them, everyone else sees what is
 * already in review, without who sent it, and withdraws their own.
 */
export async function fetchOpenProposals(client: KpClient): Promise<ReviewProposal[]> {
  const { data, error } = await client.rpc('open_proposals');
  if (error) throw toError(error);
  const open = ((data ?? []) as unknown[]).map((row) => reviewRowSchema.parse(row));
  // The rendition and recording each is about, through the renditions policy:
  // a published one, or a scan draft, which anyone who tags may read.
  const ids = [...new Set(open.map((p) => p.rendition_id))];
  const about = ids.length
    ? await client
        .from('renditions')
        .select('id, track_id, name, source, created_by, tracks(artist_dir, date, url)')
        .in('id', ids)
    : { data: [], error: null };
  if (about.error) throw toError(about.error);
  const byId = new Map(
    ((about.data ?? []) as unknown as NonNullable<ReviewProposal['renditions']>[]).map((r) => [
      r.id,
      r,
    ])
  );
  return open.map(({ own_tag, credited_before, ...p }) => ({
    ...p,
    ownTag: own_tag ?? null,
    creditedBefore: credited_before ?? null,
    renditions: byId.get(p.rendition_id) ?? null,
  }));
}

/**
 * Which of these renditions are scan drafts with a fix waiting. Review hides
 * Publish and Reject on them: either would throw the fix away unseen.
 */
export async function fetchHeldDrafts(
  client: KpClient,
  ids: string[]
): Promise<{ asked: Set<string>; held: Set<string>; flagged: Map<string, ProposalKind[]> }> {
  if (!ids.length) return { asked: new Set(), held: new Set(), flagged: new Map() };
  const { data, error } = await client.rpc('held_scan_drafts', { ids });
  if (error) throw toError(error);
  const { held, flagged } = sortWaiting((data ?? []) as Waiting[], () => true);
  return { asked: new Set(ids), held: new Set(held.keys()), flagged };
}

/**
 * The answer for the rows on screen. The last one stays while a new set of
 * rows (a publish, Show more) is asked about, so the buttons of rows it
 * already covered don't blink out; `asked` says which rows it covers.
 */
export function useHeldDrafts(client: KpClient, ids: string[]) {
  return useQuery({
    queryKey: ['pending', 'held', ids],
    queryFn: () => fetchHeldDrafts(client, ids),
    placeholderData: keepPreviousData,
  });
}

export function useOpenProposals(client: KpClient, enabled: boolean) {
  return useQuery({
    queryKey: ['pending', 'proposals'],
    queryFn: () => fetchOpenProposals(client),
    enabled,
  });
}
