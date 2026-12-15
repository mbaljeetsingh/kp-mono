/**
 * The trust ladder, end to end: the numbers the sidebar card reads
 * (fetchStanding) and the promotion they lead to (maybe_promote).
 *
 * The card's TRUSTED_AT is a copy of the trigger's threshold, so this walks a
 * contributor to exactly that count: one short, still a contributor; the
 * publish that makes it, trusted. A drift between the two fails here rather
 * than as a bar that reads 20/20 under the word "contributor". Then an admin
 * demotes them, and the ladder must not hand the trust straight back until an
 * admin raises them again.
 *
 * Same rules as permissions.db.test.ts: local stack only, the seed accounts,
 * every row tagged with this run and removed in afterAll, no source='scan'
 * rows (whose deletion records a rejection), and the contributor put back to
 * `contributor`, with no demotion mark, whatever happens. Only promoting by
 * hand clears a mark through the API, which would leave them trusted, so the
 * reset clears it with the local stack's secret key.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, inject, it } from 'vite-plus/test';

import { fetchStanding, TRUSTED_AT } from './admin';

// Local seed accounts only (supabase/seed.sql). Never real credentials.
const PASSWORD = 'password';
const TAG = `kp-ladder-${Date.now().toString(36)}`;

async function signedIn(email: string): Promise<{ db: SupabaseClient; id: string }> {
  const db = createClient(inject('supabaseUrl'), inject('supabaseKey'), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `kp-ladder-${email}`,
    },
  });
  const { data, error } = await db.auth.signInWithPassword({ email, password: PASSWORD });
  if (error || !data.user) {
    throw new Error(`Could not sign in as ${email} (is the seed loaded?): ${error?.message}`);
  }
  return { db, id: data.user.id };
}

/**
 * Publishing needs a shabad and its main verse. A published fixture is in
 * align's queue: line_timings is the pipeline's, and an API write of it is
 * reset (renditions_keep_pipeline_columns), so a fixture can no longer keep
 * itself out with an empty list. The dispatch trigger sends nothing without
 * the Vault secret, which no local or CI database holds (as in permissions.db.test.ts).
 */
const LINKED = { shabad_id: 1, main_verse_id: 1 };

let admin: SupabaseClient;
let service: SupabaseClient;
let contributor: SupabaseClient;
let contributorId: string;
let trackId: string;
let ids: string[] = [];
let before: { published: number; pending: number; fixes: number };

async function publish(n: number) {
  const batch = ids.splice(0, n);
  const { error } = await admin.from('renditions').update({ status: 'published' }).in('id', batch);
  expect(error, error?.message).toBeNull();
}

/** The mark as admin_users() reports it, which is what the users page shows. */
async function markOf(id: string): Promise<string | null | undefined> {
  const { data, error } = await admin.rpc('admin_users');
  expect(error, error?.message).toBeNull();
  return (data as { id: string; demoted_at: string | null }[]).find((p) => p.id === id)?.demoted_at;
}

beforeAll(async () => {
  service = createClient(inject('supabaseUrl'), inject('supabaseSecretKey'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  ({ db: admin } = await signedIn('admin@kirtanplayer.com'));
  ({ db: contributor, id: contributorId } = await signedIn('contributor@kirtanplayer.com'));

  const start = await fetchStanding(contributor, contributorId);
  expect(start.trust, 'the seed contributor must be a contributor').toBe('contributor');
  // Earlier work counts too, approved fixes included; the walk needs room to
  // stop one short.
  expect(
    start.published + start.fixes,
    'the seed contributor is already near the threshold'
  ).toBeLessThan(TRUSTED_AT - 1);
  before = start;
  const { data: own } = await contributor
    .from('profiles')
    .select('demoted_at')
    .eq('id', contributorId)
    .single();
  expect(own?.demoted_at, 'the seed contributor carries a demotion mark').toBeNull();

  const { data: track } = await admin
    .from('tracks')
    .select('id')
    .is('missing_since', null)
    .order('id')
    .limit(1)
    .single();
  trackId = track!.id;
  const need = TRUSTED_AT - start.published - start.fixes;
  const { data, error } = await contributor
    .from('renditions')
    .insert(
      Array.from({ length: need }, (_, i) => ({
        track_id: track!.id,
        start_sec: i * 60,
        end_sec: i * 60 + 60,
        name: `${TAG} ${i}`,
        ...LINKED,
        created_by: contributorId,
      }))
    )
    .select('id');
  expect(error, error?.message).toBeNull();
  ids = data!.map((r) => r.id);
});

afterAll(async () => {
  if (!admin || !contributor) return;
  await admin.from('renditions').delete().like('name', `${TAG}%`);
  const reset = await admin.rpc('set_trust', { target: contributorId, level: 'contributor' });
  expect(reset.error, reset.error?.message).toBeNull();
  // A marked seed contributor fails the next run's promotion.
  const cleared = await service
    .from('profiles')
    .update({ demoted_at: null })
    .eq('id', contributorId);
  expect(cleared.error, cleared.error?.message).toBeNull();
  const left = await admin.from('renditions').select('id').like('name', `${TAG}%`);
  expect(left.data, 'fixture renditions left behind').toEqual([]);
});

it('counts a draft as pending, and a publish moves it across', async () => {
  const drafts = ids.length;
  const s = await fetchStanding(contributor, contributorId);
  expect(s).toEqual({
    trust: 'contributor',
    published: before.published,
    pending: before.pending + drafts,
    fixes: before.fixes,
    held: false,
  });

  await publish(1);
  const after = await fetchStanding(contributor, contributorId);
  expect(after.published).toBe(before.published + 1);
  expect(after.pending).toBe(before.pending + drafts - 1);
});

it('one short of the threshold is still a contributor', async () => {
  await publish(ids.length - 1);
  const s = await fetchStanding(contributor, contributorId);
  expect(s.published + s.fixes).toBe(TRUSTED_AT - 1);
  expect(s.trust).toBe('contributor');
});

it('the publish that makes the threshold promotes to trusted', async () => {
  await publish(1);
  const s = await fetchStanding(contributor, contributorId);
  expect(s.published + s.fixes).toBe(TRUSTED_AT);
  expect(s.trust).toBe('trusted');
  // And the matrix agrees: trusted publishes its own work.
  const { data } = await contributor.rpc('authorize', { requested: 'renditions.publish' });
  expect(data).toBe(true);
});

// An admin's demotion is a judgment about the person, and the ladder must not
// overrule it on the next publish.
it('an admin can demote a promoted contributor, whose next work still publishes', async () => {
  const { error } = await admin.rpc('set_trust', { target: contributorId, level: 'contributor' });
  expect(error, error?.message).toBeNull();
  expect((await fetchStanding(contributor, contributorId)).trust).toBe('contributor');

  // One more draft, past the walk's spans, published by the admin as review would.
  const { data, error: insertError } = await contributor
    .from('renditions')
    .insert({
      track_id: trackId,
      start_sec: TRUSTED_AT * 60,
      end_sec: TRUSTED_AT * 60 + 60,
      name: `${TAG} after demotion`,
      ...LINKED,
      created_by: contributorId,
    })
    .select('id');
  expect(insertError, insertError?.message).toBeNull();
  ids = data!.map((r) => r.id);
  await publish(1);
  expect((await fetchStanding(contributor, contributorId)).published).toBe(TRUSTED_AT + 1);
});

// maybe_promote once promoted anyone at or past the threshold whose trust was
// 'contributor', so the publish above made the demoted contributor trusted
// again: an admin could not take publishing rights from anyone with 20+
// published. set_trust now marks the demotion and the ladder skips the mark.
it('and a publish after the demotion leaves them a contributor', async () => {
  const s = await fetchStanding(contributor, contributorId);
  expect(s.trust).toBe('contributor');
  // Their card stops promising the promotion, and the users page shows why.
  expect(s.held).toBe(true);
  expect(await markOf(contributorId), 'admin_users() shows no demotion mark').not.toBeNull();
});

// A block and its lifting say nothing about their work: lifting the mark there
// would let the next publish hand back what the block took away.
it('unblocking keeps the mark, and the next publish leaves them a contributor', async () => {
  for (const level of ['blocked', 'contributor'] as const) {
    const { error } = await admin.rpc('set_trust', { target: contributorId, level });
    expect(error, error?.message).toBeNull();
  }

  const { data, error } = await contributor
    .from('renditions')
    .insert({
      track_id: trackId,
      start_sec: TRUSTED_AT * 60 + 60,
      end_sec: TRUSTED_AT * 60 + 120,
      name: `${TAG} after unblocking`,
      ...LINKED,
      created_by: contributorId,
    })
    .select('id');
  expect(error, error?.message).toBeNull();
  ids = data!.map((r) => r.id);
  await publish(1);
  expect((await fetchStanding(contributor, contributorId)).trust).toBe('contributor');
  expect(await markOf(contributorId)).not.toBeNull();
});

// The mark is the admin's to lift, by promoting them by hand.
it('promoting by hand lifts the mark', async () => {
  const { error } = await admin.rpc('set_trust', { target: contributorId, level: 'trusted' });
  expect(error, error?.message).toBeNull();
  expect(await markOf(contributorId)).toBeNull();
  expect((await fetchStanding(contributor, contributorId)).held).toBe(false);
});

// contribution_stats answered anyone for any account, anon included through
// the PUBLIC grant (20261210000100): created_by on published renditions names
// the accounts, so every contributor's counts were public. The card asks only
// about its reader; users.manage may ask about anyone, as admin_users() shows.
it('contribution_stats answers its caller, and an admin, but nobody else', async () => {
  const adminId = (await admin.auth.getUser()).data.user!.id;
  const theirs = await contributor.rpc('contribution_stats', { person: adminId });
  expect(theirs.error, theirs.error?.message).toBeNull();
  expect(theirs.data, "a contributor reads another account's counts").toEqual([]);

  const asAdmin = await admin.rpc('contribution_stats', { person: contributorId });
  expect(asAdmin.error, asAdmin.error?.message).toBeNull();
  expect(asAdmin.data).toHaveLength(1);

  const anon = createClient(inject('supabaseUrl'), inject('supabaseKey'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const signedOut = await anon.rpc('contribution_stats', { person: contributorId });
  expect(signedOut.error?.code, 'anon can call contribution_stats').toBe('42501');
});
