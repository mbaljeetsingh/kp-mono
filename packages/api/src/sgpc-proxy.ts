/**
 * The crawler's way out of GitHub's address space: `/sgpc/<path>` fetches the
 * same path on sgpc.net from Cloudflare's network and hands the listing back.
 *
 * SGPC's firewall refuses its directory listings to GitHub's runners: 403 on
 * every attempt of every crawl from 18 Oct 2026, thirteen in a row on the run
 * that waited longest. The same request gets 200 from a home connection and,
 * measured on 15 Dec 2026 from a Worker, from Cloudflare — all three roots,
 * real listings. Nothing in the request decides it, only where it leaves from,
 * so the weekly crawl (crawl.yml) asks this Worker to make each listing
 * request for it. Recordings were never affected: the scan fetches audio from
 * the same runners every night.
 *
 * It is a proxy on a public host, so it is exactly as wide as the crawl: GET,
 * a shared token, the three trees, and only a path ending in `/` — a
 * directory listing, never a recording. Audio is never proxied (README). A
 * redirect from SGPC is held to the same rule, hop by hop, rather than
 * followed blind: following it would fetch whatever it pointed at, and
 * passing it back would send the crawler to sgpc.net directly (the 403 this
 * exists to avoid) or, for a relative one, to this app's own pages.
 *
 * Without `CRAWL_PROXY_TOKEN` the route is off. That is the state of any
 * Worker nobody gave the secret to, and it has to be a refusal rather than an
 * open door.
 */

const UPSTREAM = 'https://sgpc.net';
const PREFIX = '/sgpc';
const TREES = ['/ragiwise/', '/puratanlkirtan/', '/kirtan/'];
/** More than a trailing-slash fix-up needs; fewer than a loop costs. */
const MAX_REDIRECTS = 3;

/** The crawler's user-agent goes through, so SGPC still sees who is asking. */
const FORWARDED = ['user-agent', 'accept'];

/**
 * Set on every answer that is this proxy's own rather than SGPC's. The crawler
 * retries a 403 from SGPC and must not retry a refusal from here, and a status
 * code alone cannot tell the two apart. crawl.ts reads the same name.
 */
export const REFUSAL_HEADER = 'x-crawl-proxy';

const refuse = (status: number, reason: string) =>
  new Response(reason, { status, headers: { [REFUSAL_HEADER]: reason } });

/**
 * The listing a request stands for, or null if the path is not one the crawl
 * reads. `pathname` is already normalised by the URL parser, so `..` cannot
 * climb out of a tree, and it stays percent-encoded, so an artist directory
 * with spaces reaches SGPC byte for byte.
 *
 * That normalising stops at whole segments: `..%2f..%2fwp-admin` is one
 * segment to the parser and two climbs to a server that decodes before it
 * resolves. No listing the crawl reads has an encoded slash or backslash in
 * it, so a path with one is refused.
 */
export function sgpcUpstream(url: URL): string | null {
  if (!url.pathname.startsWith(`${PREFIX}/`)) return null;
  return treePath(url.pathname.slice(PREFIX.length), url.search);
}

/** `path` + `search` on sgpc.net if `path` is a listing in one of the trees. */
function treePath(path: string, search: string): string | null {
  if (!path.endsWith('/')) return null;
  if (/%2f|%5c/i.test(path)) return null;
  if (!TREES.some((tree) => path.startsWith(tree))) return null;
  return UPSTREAM + path + search;
}

/** Where a redirect from `from` may go, or null if it leaves the listings. */
function redirectTarget(location: string | null, from: string): string | null {
  if (!location) return null;
  let next: URL;
  try {
    next = new URL(location, from);
  } catch {
    return null;
  }
  if (next.origin !== UPSTREAM) return null;
  return treePath(next.pathname, next.search);
}

/** Compared in full whatever the first difference, so timing says nothing. */
function sameSecret(given: string | null, expected: string): boolean {
  const a = new TextEncoder().encode(given ?? '');
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i]!;
  return diff === 0;
}

/** Answers a `/sgpc/*` request; null means the request is not one. */
export async function sgpcProxy(
  request: Request,
  token: string | undefined
): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(`${PREFIX}/`)) return null;

  if (!token) return refuse(404, 'the crawl proxy is off: CRAWL_PROXY_TOKEN is not set');
  if (!sameSecret(request.headers.get('authorization'), `Bearer ${token}`)) {
    return refuse(401, 'the token does not match CRAWL_PROXY_TOKEN');
  }
  if (request.method !== 'GET') return refuse(405, 'GET only');

  const upstream = sgpcUpstream(url);
  if (!upstream) return refuse(404, 'not a directory listing in one of the three trees');

  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    let target = upstream;
    let res = await fetch(target, { headers, redirect: 'manual' });
    for (let hop = 0; res.status >= 300 && res.status < 400; hop++) {
      const next = hop < MAX_REDIRECTS ? redirectTarget(res.headers.get('location'), target) : null;
      if (!next) {
        return refuse(502, `SGPC redirected ${target} outside the listings, or too often`);
      }
      target = next;
      res = await fetch(target, { headers, redirect: 'manual' });
    }
    // SGPC's own status goes back untouched, a 403 included: the crawler's
    // retry is written against SGPC's answers and should keep seeing them.
    const out = new Response(res.body, res);
    out.headers.delete('set-cookie');
    return out;
  } catch {
    // No refusal header: a 502 is "try again", which is what the crawler does
    // with any 5xx.
    return new Response('SGPC is unreachable', { status: 502 });
  }
}
