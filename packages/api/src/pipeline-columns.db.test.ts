/**
 * Columns only the pipeline writes, asked whether a contributor can write them.
 *
 * No app path sets these: the workbench's createRendition/updateRendition send
 * only draftSchema's fields, publishing sends only `status`, and plays move
 * through register_play. The scanner (source, scan_verdict) and the aligner
 * (line_timings) write with the service key. But the grants give
 * `authenticated` INSERT and UPDATE on every column of renditions, and the
 * policies look only at created_by and status, so a contributor's own draft
 * can carry the pipeline's values:
 *   - line_timings: invented read-along timings, and a row that has them is out
 *     of align's queue (`line_timings is null`), so publishing it ships them;
 *   - play_count: a draft born popular, ranked first under "popular" the
 *     moment it is published;
 *   - source='scan' and scan_verdict: a forged scan suggestion, shown to
 *     reviewers as the scanner's ("auto-publish candidate"), counted in the
 *     auto-publish trial's report (scan_draft_outcomes), and, once a reviewer
 *     deletes it, a scan_rejections row that stops the scanner suggesting that
 *     shabad on the recording ever again;
 *   - published_at: a date years ahead, first under "Recently added" for good.
 *
 * Same rules as permissions.db.test.ts: local stack only, the seed contributor,
 * drafts only (nothing published, so nothing reaches align's queue), every row
 * tagged with this run. renditions_keep_pipeline_columns (20261210000000,
 * 20261223000000) resets the five for anon and authenticated, so the write
 * succeeds and the value is not kept; a refusal would pass too. Rows are removed with the service key rather than as
 * the admin: a source='scan' row deleted by a signed-in person is recorded as
 * a rejection (record_scan_rejection), which no API role can undo; with the
 * service key auth.uid() is null and the trigger records nothing.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vite-plus/test';

// Local seed accounts only (supabase/seed.sql). Never real credentials.
const PASSWORD = 'password';
const TAG = `kp-pipeline-${Date.now().toString(36)}`;

const options = { auth: { persistSession: false, autoRefreshToken: false } };

async function signedIn(email: string): Promise<{ db: SupabaseClient; id: string }> {
  const db = createClient(inject('supabaseUrl'), inject('supabaseKey'), {
    auth: { ...options.auth, detectSessionInUrl: false, storageKey: `kp-pipeline-${email}` },
  });
  const { data, error } = await db.auth.signInWithPassword({ email, password: PASSWORD });
  if (error || !data.user) {
    throw new Error(`Could not sign in as ${email} (is the seed loaded?): ${error?.message}`);
  }
  return { db, id: data.user.id };
}

type Column = 'line_timings' | 'play_count' | 'source' | 'scan_verdict' | 'published_at';

/** What a contributor's draft holds in each column when nobody but the pipeline writes it. */
const UNTOUCHED: Record<Column, unknown> = {
  line_timings: null,
  play_count: 0,
  source: 'manual',
  scan_verdict: null,
  published_at: null,
};

/** What the pipeline would write, forged. */
const FORGED: Record<Column, unknown> = {
  line_timings: [{ verse_id: 1, start: 0, end: 5 }],
  play_count: 1_000_000,
  source: 'scan',
  scan_verdict: { auto: true, confidence: 0.99, shabad_id: 1 },
  published_at: '2099-01-01T00:00:00+00:00',
};

let service: SupabaseClient;
let contributor: SupabaseClient;
let contributorId: string;
let trackId: string;
/** Every row this run created, for the rejection check in afterAll. */
const created: string[] = [];

/** How a refusal looks from each layer that could refuse (see permissions.db.test.ts). */
const REFUSED = ['42501', 'P0001', '23514'];

/** The smallest draft the contributor may write: no shabad, no pipeline column. */
const draft = (name: string, extra: object = {}) => ({
  track_id: trackId,
  start_sec: 0,
  end_sec: 60,
  name: `${TAG} ${name}`,
  created_by: contributorId,
  ...extra,
});

async function stored(id: string) {
  const { data, error } = await service.from('renditions').select('*').eq('id', id).single();
  expect(error, error?.message).toBeNull();
  return data as Record<Column, unknown>;
}

/** Removed with the service key, so no rejection is recorded; see the header. */
async function remove(id: string) {
  await service.from('renditions').delete().eq('id', id);
}

/**
 * The contributor inserts a draft with `column` forged. Passes if the write
 * is refused for the role (42501) or the row holds the untouched value.
 */
async function insertForged(column: Column) {
  const res = await contributor
    .from('renditions')
    .insert(draft(`insert ${column}`, { [column]: FORGED[column] }))
    .select('id')
    .single();
  if (res.data) created.push(res.data.id as string);
  if (res.error) {
    expect(REFUSED, res.error.message).toContain(res.error.code);
    return;
  }
  try {
    expect((await stored(res.data.id))[column]).toEqual(UNTOUCHED[column]);
  } finally {
    await remove(res.data.id);
  }
}

/** As insertForged, but the column is set on the contributor's own existing draft. */
async function updateForged(column: Column) {
  const made = await contributor
    .from('renditions')
    .insert(draft(`update ${column}`))
    .select('id')
    .single();
  expect(made.error, made.error?.message).toBeNull();
  const id = made.data!.id as string;
  created.push(id);
  try {
    const res = await contributor
      .from('renditions')
      .update({ [column]: FORGED[column] })
      .eq('id', id)
      .select('id');
    if (res.error) {
      expect(REFUSED, res.error.message).toContain(res.error.code);
      return;
    }
    expect((await stored(id))[column]).toEqual(UNTOUCHED[column]);
  } finally {
    await remove(id);
  }
}

beforeAll(async () => {
  service = createClient(inject('supabaseUrl'), inject('supabaseSecretKey'), options);
  ({ db: contributor, id: contributorId } = await signedIn('contributor@kirtanplayer.com'));
  const { data: track } = await service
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
  // Each test removes its own row; this catches one a failed assertion stranded.
  const { data } = await service.from('renditions').select('id').like('name', `${TAG}%`);
  for (const { id } of data ?? []) await remove(id as string);
  const left = await service.from('renditions').select('id').like('name', `${TAG}%`);
  expect(left.data, 'fixture renditions left behind').toEqual([]);
  // Once, after every row is gone, rather than in each remove().
  const rejected = await service.from('scan_rejections').select('id').in('id', created);
  expect(rejected.data, 'cleanup recorded a scan rejection').toEqual([]);
});

// The allowed path, so a pinned test below cannot pass on a broken fixture: a
// refusal of the plain draft would make every forged write "refused" too.
it('a contributor can insert and revise a plain draft, which holds the untouched values', async () => {
  const made = await contributor.from('renditions').insert(draft('plain')).select('id').single();
  expect(made.error, made.error?.message).toBeNull();
  const id = made.data!.id as string;
  created.push(id);
  try {
    const res = await contributor
      .from('renditions')
      .update({ name: `${TAG} plain (revised)` })
      .eq('id', id)
      .select('id');
    expect(res.error, res.error?.message).toBeNull();
    expect(res.data).toHaveLength(1);
    const row = await stored(id);
    for (const column of Object.keys(UNTOUCHED) as Column[]) {
      expect(row[column], column).toEqual(UNTOUCHED[column]);
    }
  } finally {
    await remove(id);
  }
});

// authz.sql grants authenticated INSERT and UPDATE on every column of
// renditions, and until 20261210000000 nothing looked at these, so each forged
// value was stored as sent: fake read-along timings, fake popularity, or a
// forged scan suggestion that skewed the auto-publish trial and, once rejected,
// blocked the real one.
describe('a contributor cannot insert a draft carrying', () => {
  it('line_timings', () => insertForged('line_timings'));
  it('play_count', () => insertForged('play_count'));
  it("source = 'scan'", () => insertForged('source'));
  it('scan_verdict', () => insertForged('scan_verdict'));
  it('published_at', () => insertForged('published_at'));
});

// The same, through UPDATE of the contributor's own draft.
describe('nor set on their own draft', () => {
  it('line_timings', () => updateForged('line_timings'));
  it('play_count', () => updateForged('play_count'));
  it("source = 'scan'", () => updateForged('source'));
  it('scan_verdict', () => updateForged('scan_verdict'));
  it('published_at', () => updateForged('published_at'));
});

// The guard keeps what the pipeline wrote, and a re-cut must still clear it:
// requeue_alignment_on_recut gets the last word only because row triggers fire
// in name order, after renditions_keep_pipeline_columns. Renamed the other way,
// a re-cut rendition would keep timings for audio it no longer covers, and
// stay out of align's queue for good.
it("keeps the aligner's timings through an edit, and clears them on a re-cut", async () => {
  const made = await contributor.from('renditions').insert(draft('recut')).select('id').single();
  expect(made.error, made.error?.message).toBeNull();
  const id = made.data!.id as string;
  created.push(id);
  try {
    const timed = await service
      .from('renditions')
      .update({ line_timings: FORGED.line_timings })
      .eq('id', id);
    expect(timed.error, timed.error?.message).toBeNull();

    const renamed = await contributor
      .from('renditions')
      .update({ name: `${TAG} recut (renamed)` })
      .eq('id', id);
    expect(renamed.error, renamed.error?.message).toBeNull();
    expect((await stored(id)).line_timings).toEqual(FORGED.line_timings);

    const recut = await contributor.from('renditions').update({ end_sec: 59 }).eq('id', id);
    expect(recut.error, recut.error?.message).toBeNull();
    expect((await stored(id)).line_timings).toBeNull();
  } finally {
    await remove(id);
  }
});
