/**
 * Proposals end to end, against the local stack: who may propose what, the
 * lock on a scan draft, staleness, what a reviewer's decision does to the
 * rendition, and the credit the trust ladder counts.
 *
 * Same rules as standing.db.test.ts: local stack only, the seed admin plus
 * throwaway accounts made and deleted here (never the seed contributor, whom
 * standing.db.test.ts walks up the ladder meanwhile), every row tagged with this run
 * and removed in afterAll. Scan drafts are made and removed with the secret
 * key: the API cannot write source='scan' (renditions_keep_pipeline_columns),
 * and a delete with no auth.uid() records no scan rejection. For the same
 * reason no test approves a "not a shabad here": that deletes the draft as a
 * reviewer, and the rejection it records cannot be removed afterwards.
 */
import { FIX_EDGE_SECONDS } from '@kp/core';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, inject, it } from 'vite-plus/test';

import { fetchStanding, TRUSTED_AT, type Rendition } from './admin';
import {
  decideProposal,
  fetchHeldDrafts,
  fetchOpenProposals,
  proposeRendition,
  withdrawProposal,
  type ProposedValues,
} from './proposals';

// Local seed accounts only (supabase/seed.sql). Never real credentials.
const PASSWORD = 'password';
const TAG = `kp-proposals-${Date.now().toString(36)}`;
const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

async function signedIn(email: string): Promise<{ db: SupabaseClient; id: string }> {
  const db = createClient(inject('supabaseUrl'), inject('supabaseKey'), {
    auth: { ...options.auth, storageKey: `kp-proposals-${email}` },
  });
  const { data, error } = await db.auth.signInWithPassword({ email, password: PASSWORD });
  if (error || !data.user) {
    throw new Error(`Could not sign in as ${email} (is the seed loaded?): ${error?.message}`);
  }
  return { db, id: data.user.id };
}

let service: SupabaseClient;
let admin: SupabaseClient;
let contributor: SupabaseClient;
let contributorId: string;
/** A second contributor, for the lock; later made trusted. */
let second: SupabaseClient;
let secondId: string;
/** A fresh account walked up the ladder by a fix. */
let climber: SupabaseClient;
let climberId: string;
const throwaway: string[] = [];
let trackId: string;
let span = 0;

/** Each fixture its own minute, far past any real tag on the recording. */
function nextSpan() {
  span += 1;
  return { start_sec: 90_000 + span * 600, end_sec: 90_000 + span * 600 + 300 };
}

async function scanDraft(extra: Record<string, unknown> = {}): Promise<Rendition> {
  const { data, error } = await service
    .from('renditions')
    .insert({
      track_id: trackId,
      ...nextSpan(),
      name: `${TAG} scan`,
      shabad_id: 1,
      main_verse_id: 1,
      status: 'shabad_linked',
      source: 'scan',
      created_by: null,
      ...extra,
    })
    .select('*')
    .single();
  expect(error, error?.message).toBeNull();
  return data as Rendition;
}

async function published(createdBy: string | null, n = 1): Promise<Rendition[]> {
  const { data, error } = await service
    .from('renditions')
    .insert(
      Array.from({ length: n }, () => ({
        track_id: trackId,
        ...nextSpan(),
        name: `${TAG} published`,
        shabad_id: 1,
        main_verse_id: 1,
        status: 'published',
        created_by: createdBy,
      }))
    )
    .select('*');
  expect(error, error?.message).toBeNull();
  return data as Rendition[];
}

async function row(id: string) {
  const { data } = await service.from('renditions').select('*').eq('id', id).maybeSingle();
  return data as (Rendition & { line_timings: unknown }) | null;
}

async function proposal(id: string) {
  const { data } = await service.from('rendition_proposals').select('*').eq('id', id).single();
  return data as { state: string; credited: boolean };
}

/** The row's own values with its edges moved. */
function moved(r: Rendition, by: { start?: number; end?: number }): ProposedValues {
  return {
    start_sec: Number(r.start_sec) + (by.start ?? 0),
    end_sec: Number(r.end_sec) + (by.end ?? 0),
    shabad_id: r.shabad_id ?? null,
    main_verse_id: r.main_verse_id ?? null,
    name: r.name,
    name_gurmukhi: r.name_gurmukhi ?? null,
    raag: r.raag ?? null,
    taal: r.taal ?? null,
  };
}

async function newAccount(label: string) {
  const email = `${TAG}-${label}@example.test`;
  const made = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  expect(made.error, made.error?.message).toBeNull();
  throwaway.push(made.data.user!.id);
  return signedIn(email);
}

beforeAll(async () => {
  service = createClient(inject('supabaseUrl'), inject('supabaseSecretKey'), options);
  ({ db: admin } = await signedIn('admin@kirtanplayer.com'));
  // A throwaway, not the seed contributor: standing.db.test.ts walks that one
  // up the ladder and back while this file runs beside it.
  ({ db: contributor, id: contributorId } = await newAccount('contributor'));
  expect((await fetchStanding(contributor, contributorId)).trust).toBe('contributor');
  ({ db: second, id: secondId } = await newAccount('second'));
  ({ db: climber, id: climberId } = await newAccount('climber'));

  const { data: track } = await admin
    .from('tracks')
    .select('id')
    .is('missing_since', null)
    .order('id')
    .limit(1)
    .single();
  trackId = track!.id;
});

afterAll(async () => {
  if (!service) return;
  // Proposals go with their renditions (on delete cascade).
  await service.from('renditions').delete().like('name', `${TAG}%`);
  for (const id of throwaway) await service.auth.admin.deleteUser(id);
  const left = await service.from('renditions').select('id').like('name', `${TAG}%`);
  expect(left.data, 'fixture renditions left behind').toEqual([]);
});

it('a contributor can read a nightly scan draft, but not change, publish or delete it', async () => {
  const draft = await scanDraft();
  const read = await contributor.from('renditions').select('id').eq('id', draft.id);
  expect(read.data).toHaveLength(1);

  const edit = await contributor
    .from('renditions')
    .update({ start_sec: 1, status: 'published', created_by: contributorId })
    .eq('id', draft.id)
    .select('id');
  expect(edit.data, 'RLS let a contributor write a scan draft').toEqual([]);
  const gone = await contributor.from('renditions').delete().eq('id', draft.id).select('id');
  expect(gone.data).toEqual([]);
  expect((await row(draft.id))?.status).toBe('shabad_linked');
});

it('refuses a fix that changes nothing, and one built on a row that has moved on', async () => {
  const draft = await scanDraft();
  await expect(
    proposeRendition(contributor, { live: draft, kind: 'scan_fix', next: moved(draft, {}) })
  ).rejects.toThrow(/Nothing changed/);

  const stale = { ...draft, start_sec: Number(draft.start_sec) + 1 };
  await expect(
    proposeRendition(contributor, {
      live: stale,
      kind: 'scan_fix',
      next: moved(draft, { start: -5 }),
    })
  ).rejects.toThrow(/changed since you opened it/);
});

it('locks a scan draft to whoever sent a fix first', async () => {
  const draft = await scanDraft();
  const mine = await proposeRendition(contributor, {
    live: draft,
    kind: 'scan_fix',
    next: moved(draft, { start: -5 }),
  });
  expect(mine.state).toBe('open');

  await expect(
    proposeRendition(second, { live: draft, kind: 'scan_fix', next: moved(draft, { end: 5 }) })
  ).rejects.toThrow(/Someone else has already sent this/);
  // "Looks right" holds nothing, so it is no way to take drafts from others;
  // it waits beside the fix, and whichever is decided first ends the other.
  const ok = await proposeRendition(second, { live: draft, kind: 'scan_ok' });
  expect(ok.state).toBe('open');
  // Holding nothing, it is still said: Review and the tag page show it.
  const both = await admin.rpc('held_scan_drafts', { ids: [draft.id] });
  expect(both.data).toEqual(
    expect.arrayContaining([
      { rendition_id: draft.id, kind: 'scan_fix' },
      { rendition_id: draft.id, kind: 'scan_ok' },
    ])
  );
  await withdrawProposal(second, ok.id);
  // Who holds it is said, not shown: the other contributor's proposal stays hidden.
  const claims = await second.rpc('claimed_scan_drafts', { track: trackId });
  expect(claims.data).toContainEqual({ rendition_id: draft.id, mine: false, kind: 'scan_fix' });
  const peek = await second.from('rendition_proposals').select('id').eq('id', mine.id);
  expect(peek.data).toEqual([]);

  // A second send from the holder replaces their first.
  const again = await proposeRendition(contributor, {
    live: draft,
    kind: 'scan_fix',
    next: moved(draft, { start: -6 }),
  });
  expect((await proposal(mine.id)).state).toBe('withdrawn');
  await withdrawProposal(contributor, again.id);
  // Released: the other contributor may now take it.
  await proposeRendition(second, { live: draft, kind: 'scan_fix', next: moved(draft, { end: 5 }) });
});

it('only a reviewer decides', async () => {
  const draft = await scanDraft();
  const p = await proposeRendition(contributor, { live: draft, kind: 'scan_ok' });
  await expect(decideProposal(contributor, p.id, true)).rejects.toThrow(/Only reviewers/);
  const anon = createClient(inject('supabaseUrl'), inject('supabaseKey'), options);
  const signedOut = await anon.rpc('decide_proposal', { proposal: p.id, approve: true });
  expect(signedOut.error?.code).toBe('42501');
});

it(`credits a fix of ${FIX_EDGE_SECONDS} s, and not one a cent under, once approved`, async () => {
  const before = await fetchStanding(contributor, contributorId);

  const small = await scanDraft();
  const nudge = await proposeRendition(contributor, {
    live: small,
    kind: 'scan_fix',
    next: moved(small, { start: -(FIX_EDGE_SECONDS - 0.01) }),
  });
  expect(await decideProposal(admin, nudge.id, true)).toBe('applied');
  expect((await proposal(nudge.id)).credited).toBe(false);

  const real = await scanDraft();
  const fix = await proposeRendition(contributor, {
    live: real,
    kind: 'scan_fix',
    next: moved(real, { start: -FIX_EDGE_SECONDS }),
  });
  expect((await fetchStanding(contributor, contributorId)).pending).toBe(before.pending + 1);
  expect(await decideProposal(admin, fix.id, true)).toBe('applied');
  expect((await proposal(fix.id)).credited).toBe(true);

  // Applied and published, with the proposer's edges; align will re-time it.
  const now = await row(real.id);
  expect(now?.status).toBe('published');
  expect(Number(now?.start_sec)).toBe(Number(real.start_sec) - FIX_EDGE_SECONDS);
  expect(now?.line_timings).toBeNull();
  // The scanner's work stays the scanner's: no created_by handed over.
  expect(now?.created_by).toBeNull();

  const after = await fetchStanding(contributor, contributorId);
  expect(after.fixes).toBe(before.fixes + 1);
  expect(after.published).toBe(before.published);
  expect(after.pending).toBe(before.pending);
});

it('a rejected fix earns nothing and frees the draft', async () => {
  const draft = await scanDraft();
  const p = await proposeRendition(contributor, {
    live: draft,
    kind: 'scan_fix',
    next: moved(draft, { end: 10 }),
  });
  expect(await decideProposal(admin, p.id, false)).toBe('rejected');
  expect(await proposal(p.id)).toMatchObject({ state: 'rejected', credited: false });
  expect((await row(draft.id))?.status).toBe('shabad_linked');
  const claims = await contributor.rpc('claimed_scan_drafts', { track: trackId });
  expect((claims.data as { rendition_id: string }[]).map((c) => c.rendition_id)).not.toContain(
    draft.id
  );
});

it('"looks right" publishes the draft as it is, with no credit', async () => {
  const draft = await scanDraft();
  const p = await proposeRendition(contributor, { live: draft, kind: 'scan_ok' });
  expect(await decideProposal(admin, p.id, true)).toBe('applied');
  expect((await row(draft.id))?.status).toBe('published');
  expect((await proposal(p.id)).credited).toBe(false);
});

it('a reviewer editing the draft first makes the open proposal stale', async () => {
  const draft = await scanDraft();
  const p = await proposeRendition(contributor, {
    live: draft,
    kind: 'scan_fix',
    next: moved(draft, { start: -8 }),
  });
  const edit = await admin
    .from('renditions')
    .update({ end_sec: Number(draft.end_sec) + 1 })
    .eq('id', draft.id)
    .select('id');
  expect(edit.data).toHaveLength(1);
  expect((await proposal(p.id)).state).toBe('stale');
  await expect(decideProposal(admin, p.id, true)).rejects.toThrow(/already dealt with/);
});

it('a change to a published shabad waits for review, then applies', async () => {
  const [live] = await published(null);
  const p = await proposeRendition(contributor, {
    live,
    kind: 'change',
    next: moved(live, { end: -12 }),
  });
  // Listeners keep the old edges until a reviewer says otherwise.
  expect(Number((await row(live.id))?.end_sec)).toBe(Number(live.end_sec));
  expect(await decideProposal(admin, p.id, true)).toBe('applied');
  expect(Number((await row(live.id))?.end_sec)).toBe(Number(live.end_sec) - 12);
  expect((await proposal(p.id)).credited).toBe(true);
});

it('a raag alone is a welcome change, but earns nothing', async () => {
  const [live] = await published(null);
  const p = await proposeRendition(contributor, {
    live,
    kind: 'change',
    next: { ...moved(live, {}), raag: 'Asa' },
  });
  expect(await decideProposal(admin, p.id, true)).toBe('applied');
  expect((await row(live.id))?.raag).toBe('Asa');
  expect((await proposal(p.id)).credited).toBe(false);
});

it('fixing your own tag, or the same shabad twice, earns once at most', async () => {
  const [own] = await published(contributorId);
  const p = await proposeRendition(contributor, {
    live: own,
    kind: 'change',
    next: moved(own, { start: 10 }),
  });
  expect(await decideProposal(admin, p.id, true)).toBe('applied');
  expect((await proposal(p.id)).credited, 'credit for fixing your own tag').toBe(false);

  const [theirs] = await published(null);
  const there = await proposeRendition(contributor, {
    live: theirs,
    kind: 'change',
    next: moved(theirs, { start: 10 }),
  });
  await decideProposal(admin, there.id, true);
  const current = (await row(theirs.id))!;
  const back = await proposeRendition(contributor, {
    live: current,
    kind: 'change',
    next: moved(current, { start: -10 }),
  });
  await decideProposal(admin, back.id, true);
  expect((await proposal(there.id)).credited).toBe(true);
  expect((await proposal(back.id)).credited, 'credit for moving it back again').toBe(false);
});

it('a reviewer edits directly rather than proposing', async () => {
  const draft = await scanDraft();
  await expect(proposeRendition(admin, { live: draft, kind: 'scan_ok' })).rejects.toThrow(
    /edit this one directly/
  );
});

it('trusted publishes a nightly draft it fixed, but its "looks right" still waits', async () => {
  const { error } = await admin.rpc('set_trust', { target: secondId, level: 'trusted' });
  expect(error, error?.message).toBeNull();

  const fixed = await scanDraft();
  const p = await proposeRendition(second, {
    live: fixed,
    kind: 'scan_fix',
    next: moved(fixed, { start: -4 }),
  });
  expect(p).toMatchObject({ state: 'applied', credited: false });
  expect((await row(fixed.id))?.status).toBe('published');

  const fine = await scanDraft();
  const ok = await proposeRendition(second, { live: fine, kind: 'scan_ok' });
  expect(ok.state).toBe('open');
  expect((await row(fine.id))?.status).toBe('shabad_linked');

  // A nudge is not a fix: it waits too, or "looks right" would be one
  // half-second away from publishing the scanner's cut unreviewed.
  const nudged = await scanDraft();
  const small = await proposeRendition(second, {
    live: nudged,
    kind: 'scan_fix',
    next: moved(nudged, { start: -0.5 }),
  });
  expect(small.state).toBe('open');
  expect((await row(nudged.id))?.status).toBe('shabad_linked');
});

it('the approval that makes the threshold promotes, through a fix', async () => {
  // One short in hand tags, then a fix is the twentieth.
  await published(climberId, TRUSTED_AT - 1);
  const start = await fetchStanding(climber, climberId);
  expect(start).toMatchObject({ trust: 'contributor', published: TRUSTED_AT - 1, fixes: 0 });

  const draft = await scanDraft();
  const p = await proposeRendition(climber, {
    live: draft,
    kind: 'scan_fix',
    next: moved(draft, { end: FIX_EDGE_SECONDS }),
  });
  expect((await fetchStanding(climber, climberId)).trust).toBe('contributor');
  await decideProposal(admin, p.id, true);
  const end = await fetchStanding(climber, climberId);
  expect(end).toMatchObject({ trust: 'trusted', published: TRUSTED_AT - 1, fixes: 1 });
});

it('the Suggested shelf counts only nightly drafts with nothing waiting for you', async () => {
  const shelf = async (who: SupabaseClient) =>
    (await who.from('recordings').select('scan_drafts, scan_unclaimed').eq('id', trackId).single())
      .data!;
  const mine0 = await shelf(contributor);
  const other0 = await shelf(climber);
  const draft = await scanDraft();
  // A scan somebody asked for is theirs: a draft, but nobody else's to fix.
  await scanDraft({ created_by: secondId });
  expect(await shelf(contributor)).toEqual({
    scan_drafts: mine0.scan_drafts + 2,
    scan_unclaimed: mine0.scan_unclaimed + 1,
  });

  // A "looks right" holds nothing: still on everyone else's shelf, but not
  // on the sender's, who has nothing left to do there.
  const ok = await proposeRendition(contributor, { live: draft, kind: 'scan_ok' });
  expect((await shelf(contributor)).scan_unclaimed).toBe(mine0.scan_unclaimed);
  expect((await shelf(climber)).scan_unclaimed).toBe(other0.scan_unclaimed + 1);
  await withdrawProposal(contributor, ok.id);

  // A fix holds it: off every shelf.
  const fix = await proposeRendition(contributor, {
    live: draft,
    kind: 'scan_fix',
    next: moved(draft, { start: -5 }),
  });
  expect((await shelf(contributor)).scan_unclaimed).toBe(mine0.scan_unclaimed);
  expect((await shelf(climber)).scan_unclaimed).toBe(other0.scan_unclaimed);
  await withdrawProposal(contributor, fix.id);
});
it('applies only what each proposal changed, and goes stale rather than overwrite a later change', async () => {
  const [pub] = await published(null);
  // One sets the raag, the other moves an edge: both apply, neither undoes the other.
  const raag = await proposeRendition(contributor, {
    live: pub,
    kind: 'change',
    next: { ...moved(pub, {}), raag: 'Asa' },
  });
  const edge = await proposeRendition(second, {
    live: pub,
    kind: 'change',
    next: moved(pub, { start: -5 }),
  });
  expect(await decideProposal(admin, raag.id, true)).toBe('applied');
  expect(await decideProposal(admin, edge.id, true)).toBe('applied');
  const live = (await row(pub.id))!;
  expect(live.raag).toBe('Asa');
  expect(Number(live.start_sec)).toBe(Number(pub.start_sec) - 5);

  // Both set the raag: the second would overwrite the first unseen.
  const one = await proposeRendition(contributor, {
    live,
    kind: 'change',
    next: { ...moved(live, {}), raag: 'Sorath' },
  });
  const two = await proposeRendition(second, {
    live,
    kind: 'change',
    next: { ...moved(live, {}), raag: 'Bilaval' },
  });
  expect(await decideProposal(admin, one.id, true)).toBe('applied');
  expect(await decideProposal(admin, two.id, true)).toBe('stale');
  expect((await row(pub.id))?.raag).toBe('Sorath');
});

it('tells Review which scan drafts have a fix waiting, for any rows asked about', async () => {
  const held = await scanDraft();
  const free = await scanDraft();
  await proposeRendition(contributor, {
    live: held,
    kind: 'scan_fix',
    next: moved(held, { start: -5 }),
  });
  const seen = await fetchHeldDrafts(admin, [held.id, free.id]);
  expect([...seen.held]).toEqual([held.id]);
  const anon = createClient(inject('supabaseUrl'), inject('supabaseKey'), options);
  const refused = await anon.rpc('held_scan_drafts', { ids: [held.id] });
  expect(refused.error?.code).toBe('42501');
});

it('takes no suggestion on a scan somebody asked for, nor shows it', async () => {
  const theirs = await scanDraft({ created_by: secondId });
  const seen = await contributor.from('renditions').select('id').eq('id', theirs.id);
  expect(seen.data, 'a requested scan is its owner’s, as their drafts are').toEqual([]);
  await expect(
    proposeRendition(contributor, {
      live: theirs,
      kind: 'scan_fix',
      next: moved(theirs, { start: -5 }),
    })
  ).rejects.toThrow(/Someone asked for this scan/);
  await expect(proposeRendition(contributor, { live: theirs, kind: 'scan_ok' })).rejects.toThrow(
    /Someone asked for this scan/
  );
});

it('lets one person have twenty suggestions waiting, not more', async () => {
  const { db: busy } = await newAccount('busy');
  const drafts = await Promise.all(Array.from({ length: 21 }, () => scanDraft()));
  for (const d of drafts.slice(0, 20)) {
    await proposeRendition(busy, { live: d, kind: 'scan_fix', next: moved(d, { start: -5 }) });
  }
  await expect(
    proposeRendition(busy, {
      live: drafts[20],
      kind: 'scan_fix',
      next: moved(drafts[20], { start: -5 }),
    })
  ).rejects.toThrow(/20 suggestions waiting/);
  // Replacing one already sent is not one more.
  const again = await proposeRendition(busy, {
    live: drafts[0],
    kind: 'scan_fix',
    next: moved(drafts[0], { start: -6 }),
  });
  expect(again.state).toBe('open');
});

it('takes a change to the Gurmukhi title alone', async () => {
  const [pub] = await published(null);
  const p = await proposeRendition(contributor, {
    live: pub,
    kind: 'change',
    next: { ...moved(pub, {}), name_gurmukhi: 'ਤੁਮ ਮਾਤ ਪਿਤਾ' },
  });
  expect(p.state).toBe('open');
  await withdrawProposal(contributor, p.id);
});

it('shows everyone who tags what is waiting, never who sent it', async () => {
  const draft = await scanDraft();
  const sent = await proposeRendition(contributor, {
    live: draft,
    kind: 'scan_fix',
    next: moved(draft, { start: -5 }),
  });
  // Another contributor sees it, read-only and nameless; the table still says no.
  const theirs = (await fetchOpenProposals(second)).find((p) => p.id === sent.id);
  expect(theirs).toMatchObject({ mine: false, ownTag: null, creditedBefore: null });
  expect(theirs).not.toHaveProperty('proposed_by');
  expect(theirs?.renditions?.id).toBe(draft.id);
  const direct = await second.from('rendition_proposals').select('id').eq('id', sent.id);
  expect(direct.data).toEqual([]);
  // The sender sees it as theirs; a reviewer gets what an approval earns.
  expect((await fetchOpenProposals(contributor)).find((p) => p.id === sent.id)?.mine).toBe(true);
  expect((await fetchOpenProposals(admin)).find((p) => p.id === sent.id)).toMatchObject({
    mine: false,
    ownTag: false,
    creditedBefore: false,
  });
  const anon = createClient(inject('supabaseUrl'), inject('supabaseKey'), options);
  expect((await anon.rpc('open_proposals')).error?.code).toBe('42501');
  await withdrawProposal(contributor, sent.id);
});
