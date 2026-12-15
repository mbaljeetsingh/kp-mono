/**
 * Full crawl of the three sgpc.net trees → JSON on disk + a coverage report.
 *
 * Deliberately does NOT touch Postgres. The schema should be designed after
 * looking at what the archive actually contains (how many undated files, how
 * many artist conflicts, how many empty months), not guessed at beforehand.
 *
 * No audio is downloaded — only directory listings are fetched. The whole
 * catalogue is a few MB of metadata; playback streams straight from sgpc.net.
 *
 *   node --experimental-strip-types src/crawl.ts [--sample]
 */
import { mkdir, writeFile, rename, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseListing } from './listings.ts';
import { parseFilename, artistsDisagree } from './parse-filename.ts';
import { stableId, sha1 } from './track-id.ts';
import type { SourceTree } from '@kp/shared/types';

const ROOT = 'https://sgpc.net';
const TREES = {
  ragiwise: `${ROOT}/ragiwise/`,
  puratan: `${ROOT}/puratanlkirtan/`,
  daywise: `${ROOT}/kirtan/`,
} as const;

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '../out');
const RATE_MS = 1000;
// A WAF cool-down is slower than a rate limit, so the wait is generous. Four
// idle minutes on the worst path is nothing against re-running an 11-minute
// crawl, and the whole point is to still be trying when the door reopens.
const RETRY_WAITS_MS = [10_000, 20_000, 40_000, 80_000];
// Do not lengthen this to outlast a block. The first request of a run used to be
// refused twice and let through at ~30s; from 18 Oct 2026 it stopped getting
// through, and a run that kept trying for 18 minutes got 403 on all 13 attempts.
const SAMPLE = process.argv.includes('--sample');
/** Seed anyway when a whole tree came back empty — see the guard in main(). */
const ALLOW_PARTIAL = process.argv.includes('--allow-partial');

/**
 * Where the listing requests leave from, when not from here.
 *
 * SGPC refuses its listings to GitHub's runners (403 on every attempt of every
 * crawl from 18 Oct 2026) and serves them to a home connection and to
 * Cloudflare. So crawl.yml sets these two and each request goes to the apps'
 * Worker instead, which fetches the same path on sgpc.net and returns it —
 * packages/api/src/sgpc-proxy.ts. Unset, as on a laptop, nothing changes.
 *
 * Only the fetch moves. Every URL parsed, logged and written to crawl.json is
 * still SGPC's own, so a track's url never names the proxy.
 */
const PROXY_URL = process.env.SGPC_PROXY_URL?.replace(/\/+$/, '') || null;
const PROXY_TOKEN = process.env.SGPC_PROXY_TOKEN || null;
/** sgpc-proxy.ts sets this on its own refusals, which are not SGPC's and not worth a retry. */
const PROXY_REFUSAL = 'x-crawl-proxy';

const UA = 'kirtan-player-crawler/0.1 (archive indexer; contact: baljeet@underlings.com)';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let requestCount = 0;
const errors: { url: string; message: string }[] = [];

/** decodeURIComponent throws on a malformed %-sequence; one bad filename must
 *  not discard an entire crawl, which writes nothing to disk until the end. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Statuses worth waiting out rather than recording as an answer.
 *
 * 403 is the important one, and it used to be missing: this file's own comment
 * has always named "Cloudflare 429/403" as the failure to survive, but only 429
 * and 5xx ever reached the retry branch — a 403 fell straight through to
 * `return null`. That is precisely how SGPC refuses a datacentre IP, and it is
 * a cool-down, not a verdict: on the run that lost ragiwise, puratan and
 * daywise fetched fine from the same runner seconds later. ragiwise's only
 * distinction was going first (see main), so it alone met the WAF cold and had
 * its one chance spent.
 */
const RETRYABLE = new Set([403, 408, 425, 429]);
const isRetryable = (status: number) => RETRYABLE.has(status) || status >= 500;

/** Rate-limited GET with retry. Cloudflare 429/403 is the failure to survive. */
async function get(url: string, attempt = 0): Promise<string | null> {
  await sleep(RATE_MS);
  requestCount++;
  try {
    const res = await fetch(PROXY_URL ? PROXY_URL + url.slice(ROOT.length) : url, {
      headers: {
        'user-agent': UA,
        accept: 'text/html,*/*',
        ...(PROXY_URL && { authorization: `Bearer ${PROXY_TOKEN}` }),
      },
      signal: AbortSignal.timeout(45_000),
    });
    const refusal = res.headers.get(PROXY_REFUSAL);
    if (refusal) {
      errors.push({ url, message: `the crawl proxy refused it (${refusal})` });
      return null;
    }
    if (isRetryable(res.status)) throw new Error(`HTTP ${res.status}`);
    if (!res.ok) {
      errors.push({ url, message: `HTTP ${res.status}` });
      return null;
    }
    return await res.text();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Logged on every attempt: when three runs failed in a row, nothing in the
    // logs said whether SGPC had refused the request or never answered it.
    console.log(`${url} — attempt ${attempt + 1}/${RETRY_WAITS_MS.length + 1} failed: ${message}`);
    const wait = RETRY_WAITS_MS[attempt];
    if (wait !== undefined) {
      await sleep(wait);
      return get(url, attempt + 1);
    }
    errors.push({ url, message });
    return null;
  }
}

/**
 * Not `return tracks` on failure. A root listing that never arrived is the
 * difference between "this tree is empty" and "we never saw this tree", and
 * returning an empty array silently — before even the artist-count log — made
 * those indistinguishable. That is how a run once reported 7,960 tracks as a
 * complete archive with ragiwise, 84% of it, simply absent from the output.
 */
async function getRoot(tree: SourceTree, url: string): Promise<string> {
  const html = await get(url);
  if (html) return html;
  throw new Error(
    `${tree}: root listing ${url} could not be fetched (${errors.at(-1)?.message}) — ` +
      'refusing to report the tree as empty.'
  );
}

interface TrackInput {
  tree: SourceTree;
  url: string;
  artistDir: string | null;
  rawFilename: string;
  sizeBytes: number | null;
  modifiedAt: string | null;
  /** ISO timestamp the run started; the same value for every track in it. */
  now: string;
  /** Daywise only — see TrackIdParts. Absent for the artist trees. */
  dir?: string;
}

function makeTrack({
  tree,
  url,
  artistDir,
  rawFilename,
  sizeBytes,
  modifiedAt,
  now,
  dir,
}: TrackInput) {
  const p = parseFilename(rawFilename, tree);
  const flags = [...p.flags];

  // The directory is the artist of record, full stop. SGPC's filenames carry
  // enough typos ("Agaykar" for "Agyakar") that disagreement is the norm, not
  // a signal — treating it as one produced a ~22% review queue that told us
  // nothing. Still recorded as `artistInFilename` + an informational flag so a
  // genuinely misfiled track can be found later on demand, but it no longer
  // costs confidence or creates upfront work.
  if (artistDir && artistsDisagree(artistDir, p.artistInFilename)) {
    flags.push('artist-mismatch');
  }

  const confidence = p.flags.some((f) => f === 'no-date')
    ? 'low'
    : p.flags.length
      ? 'medium'
      : 'high';

  return {
    id: stableId({
      tree,
      artistDir,
      date: p.date,
      slotStartSec: p.slotStartSec,
      title: p.title,
      rawFilename,
      dir,
    }),
    /** Changes when SGPC moves a file; never used as a key. */
    urlId: sha1(url),
    tree,
    url,
    // Serialised because the seeder recomputes ids from this file and needs the
    // same inputs the id was built from. Omitting it was the whole bug: the
    // seeder fell back to `date ?? rawFilename` and undated daywise files in
    // different months collided.
    dir: dir ?? null,
    artistDir: artistDir ?? null,
    artistInFilename: p.artistInFilename,
    date: p.date,
    slotStartSec: p.slotStartSec,
    slotEndSec: p.slotEndSec,
    slotEndIsOpen: p.slotEndIsOpen,
    title: p.title,
    sizeBytes: sizeBytes ?? null,
    modifiedAt: modifiedAt ?? null,
    rawFilename,
    confidence,
    flags,
    firstSeenAt: now,
    lastSeenAt: now,
    missingSince: null,
  };
}

/** Themed trees: one level of `?dir=<Artist>` directories holding audio. */
async function crawlArtistTree(tree: SourceTree, baseUrl: string, now: string) {
  const tracks: ReturnType<typeof makeTrack>[] = [];
  const indexHtml = await getRoot(tree, baseUrl);

  let artists = parseListing(indexHtml, baseUrl).dirs;
  if (SAMPLE) artists = artists.slice(0, 3);
  console.log(`[${tree}] ${artists.length} artists`);

  for (const [i, artist] of artists.entries()) {
    const url = `${baseUrl}?dir=${encodeURIComponent(artist)}`;
    const html = await get(url);
    if (!html) continue;
    const { files } = parseListing(html, url);
    if (!files.length) {
      // Recorded, not ignored: an empty artist page is indistinguishable from
      // a successful one otherwise, and `errors.length === 0` would still
      // report the run as clean.
      errors.push({ url, message: 'listing parsed but contained no audio' });
    }
    for (const f of files) {
      const fileUrl = new URL(f.href, baseUrl).toString();
      tracks.push(
        makeTrack({
          tree,
          url: fileUrl,
          artistDir: artist,
          rawFilename: safeDecode(f.href.split('/').pop() ?? f.href),
          sizeBytes: f.sizeBytes,
          modifiedAt: f.modifiedAt,
          now,
        })
      );
    }
    if ((i + 1) % 25 === 0) console.log(`[${tree}] ${i + 1}/${artists.length}`);
  }
  return tracks;
}

/**
 * Day tree: /kirtan/ → year → month → files. Month names differ by era
 * ("April/" in 2008, "01/" in 2025) so directories are always ENUMERATED,
 * never constructed — constructing them is why /kirtan/2015/06/ came back empty.
 */
async function crawlDayTree(now: string) {
  const tracks: ReturnType<typeof makeTrack>[] = [];
  const rootHtml = await getRoot('daywise', TREES.daywise);

  let years = parseListing(rootHtml, TREES.daywise).dirs.filter((d) => /^\d{4}$/.test(d));
  if (SAMPLE) years = years.slice(-2);
  console.log(`[daywise] ${years.length} years`);

  for (const year of years) {
    const yearUrl = `${ROOT}/kirtan/${year}/`;
    const yearHtml = await get(yearUrl);
    if (!yearHtml) continue;

    let months = parseListing(yearHtml, yearUrl).dirs;
    if (SAMPLE) months = months.slice(0, 1);

    for (const month of months) {
      const monthUrl = `${yearUrl}${encodeURIComponent(month)}/`;
      const html = await get(monthUrl);
      if (!html) continue;
      const { files } = parseListing(html, monthUrl);
      for (const f of files) {
        tracks.push(
          makeTrack({
            tree: 'daywise',
            url: new URL(f.href, monthUrl).toString(),
            artistDir: null,
            dir: `${year}/${month}`,
            rawFilename: safeDecode(f.href),
            sizeBytes: f.sizeBytes,
            modifiedAt: f.modifiedAt,
            now,
          })
        );
      }
    }
    console.log(`[daywise] ${year}: ${tracks.length} cumulative`);
  }
  return tracks;
}

async function main() {
  const startedAt = new Date().toISOString();
  await mkdir(OUT_DIR, { recursive: true });

  // Half a configuration is a mistake, not a preference: with the URL alone
  // every request would be refused, and with the token alone the crawl would
  // go direct and meet the 403 the proxy exists for.
  if (Boolean(PROXY_URL) !== Boolean(PROXY_TOKEN)) {
    throw new Error('SGPC_PROXY_URL and SGPC_PROXY_TOKEN go together: set both or neither.');
  }
  // Said once, so a red run shows which door the requests used.
  console.log(PROXY_URL ? `fetching listings through ${PROXY_URL}` : 'fetching listings directly');

  const tracks = [
    ...(await crawlArtistTree('ragiwise', TREES.ragiwise, startedAt)),
    ...(await crawlArtistTree('puratan', TREES.puratan, startedAt)),
    ...(await crawlDayTree(startedAt)),
  ];

  // A tree that contributed nothing is a failed crawl, not a small one.
  //
  // `crawlArtistTree` returns an empty array when the root listing fetch fails
  // — silently, before it logs its artist count — so a blocked or timed-out
  // tree looks exactly like a successful one from the outside. That happened:
  // a run on a GitHub runner lost ragiwise, which is 84% of the archive, wrote
  // a 7,960-track crawl as if it were complete, and the seeder applied it.
  //
  // The seeder's own MAX_DROP guard could not catch it either, because the
  // database was empty on first seed: there was no previous count to drop
  // from. So the refusal belongs here, before crawl.json is written — which
  // also leaves the last good crawl un-rotated and still on disk.
  const perTree = Object.fromEntries(
    Object.keys(TREES).map((t) => [t, tracks.filter((x) => x.tree === t).length])
  );
  console.log(
    `\ntracks by tree: ${Object.entries(perTree)
      .map(([t, n]) => `${t} ${n}`)
      .join(', ')}`
  );
  if (errors.length) {
    console.log(`${errors.length} error(s) during the crawl:`);
    for (const e of errors.slice(0, 10)) console.log(`  ${e.url} — ${e.message}`);
    if (errors.length > 10) console.log(`  …and ${errors.length - 10} more`);
  }

  const emptyTrees = Object.entries(perTree)
    .filter(([, n]) => n === 0)
    .map(([t]) => t);
  // Never on a sample: SAMPLE slices each tree to a couple of directories, so
  // an empty one means "the two I sampled had nothing", not "the tree is gone"
  // — and a sample writes crawl.sample.json, which the seeder refuses to load
  // anyway. Failing there would be a guard against a file that cannot reach
  // the database.
  if (emptyTrees.length && !ALLOW_PARTIAL && !SAMPLE) {
    console.error(
      `\nrefusing to write the crawl: ${emptyTrees.join(', ')} returned no ` +
        'tracks at all. SGPC blocks datacentre IPs intermittently, so a rerun ' +
        'is usually enough. Pass --allow-partial if a tree is genuinely gone ' +
        'and you mean to seed without it.'
    );
    process.exit(1);
  }

  const report = {
    startedAt,
    finishedAt: new Date().toISOString(),
    requestCount,
    // Recorded in the file, not just implied by its name. A sample crawl is a
    // *successful* crawl, so nothing downstream can tell one apart by looking
    // at whether it parsed — the seeder refuses to load a file carrying this.
    sample: SAMPLE,
    tracks,
    errors,
  };

  // A sample never writes over the real crawl. A quick parser sanity-check
  // silently replaced a full 49,057-track crawl with 1,025 sample rows once
  // already, and the seeder then replaced the catalogue with 2% of it.
  const target = join(OUT_DIR, SAMPLE ? 'crawl.sample.json' : 'crawl.json');

  // Full runs keep the last good crawl one move from recoverable. Rotation
  // happens after the crawl succeeds, so a run that dies mid-flight leaves
  // both files untouched rather than shifting a good crawl into the backup
  // slot and writing nothing in its place.
  if (!SAMPLE) {
    const previous = join(OUT_DIR, 'crawl.previous.json');
    try {
      await access(target);
      await rename(target, previous);
      console.log(`→ previous crawl kept at ${previous}`);
    } catch {
      // First run, nothing to rotate.
    }
  }

  await writeFile(target, JSON.stringify(report, null, 2));
  console.log(
    `\ndone — ${tracks.length} tracks, ${requestCount} requests, ${errors.length} errors`
  );
  console.log(`→ ${target}`);
  if (SAMPLE) {
    console.log('sample crawl — the seeder will refuse this file. Run without --sample to seed.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
