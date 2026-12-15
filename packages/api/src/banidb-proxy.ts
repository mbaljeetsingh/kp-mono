/**
 * The production half of the `/banidb` seam: a Cloudflare Worker in front of
 * both web apps' static assets. It also carries the crawler's `/sgpc` route
 * (sgpc-proxy.ts), which is off wherever its secret is not set.
 *
 * The apps call a relative `/banidb` (`BANIDB_BASE` in each app's links.ts)
 * rather than api.banidb.com, because BaniDB caches its allow-origin header
 * across origins: a direct browser call can get a response cached for
 * somebody else's origin and be blocked. Vite's `server.proxy` covers dev.
 * Workers static assets can't proxy to another origin from `_redirects`, so
 * this covers production.
 *
 * Both apps' wrangler.jsonc point `main` here, and list `/banidb/*` in
 * `run_worker_first`. That ordering is the whole point. On the previous host
 * the SPA catch-all once answered these requests first: every lookup got index.html
 * with a 200, `res.ok` was true, `res.json()` failed on "<!doctype html>", and
 * the read-along said "Could not reach BaniDB" while BaniDB was fine.
 *
 * It lives in @kp/api, not in an app, so a change to it reaches both apps
 * through the workspace graph the deploy workflow reads. It is deliberately not
 * exported from index.ts: the Worker bundle should not carry supabase-js.
 */

import { sgpcProxy } from './sgpc-proxy';

const UPSTREAM = 'https://api.banidb.com/v2';
const PREFIX = '/banidb/';

/** The request headers BaniDB gets; everything else stays on our side. */
const FORWARDED = ['accept', 'accept-language', 'content-type'];

export interface ProxyEnv {
  /** The app's built `dist`, with its SPA fallback. */
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** A secret, set by the owner on the one Worker the crawl uses; see sgpc-proxy.ts. */
  CRAWL_PROXY_TOKEN?: string;
}

/**
 * Where a request goes upstream, or null if it isn't a BaniDB call.
 *
 * `pathname` is still percent-encoded, so a Gurmukhi search term reaches
 * BaniDB byte for byte rather than decoded and re-encoded.
 */
export function banidbUpstream(url: URL): string | null {
  if (!url.pathname.startsWith(PREFIX)) return null;
  return UPSTREAM + url.pathname.slice(PREFIX.length - 1) + url.search;
}

export default {
  async fetch(request: Request, env: ProxyEnv): Promise<Response> {
    const listing = await sgpcProxy(request, env.CRAWL_PROXY_TOKEN);
    if (listing) return listing;

    const upstream = banidbUpstream(new URL(request.url));

    // Only /banidb/* is routed here first; anything else that reaches the
    // Worker (an unmatched non-navigation request, say) gets exactly what the
    // asset layer would have answered.
    if (!upstream) return env.ASSETS.fetch(request);

    // A short list rather than the visitor's headers: host, origin, cookies
    // and the cf-* set describe our zone, not a BaniDB request, and a stray
    // one can fail upstream. Supabase keeps its session in localStorage, so no
    // cookie on this origin is ever BaniDB's.
    const headers = new Headers();
    for (const name of FORWARDED) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }

    try {
      // Followed here, not handed to the browser: a Location on
      // api.banidb.com would send the app straight to BaniDB from our origin,
      // the cross-origin call this proxy exists to avoid.
      const res = await fetch(upstream, {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'follow',
      });
      // BaniDB sits behind Cloudflare, whose bot cookie would otherwise land
      // on kirtanplayer.com.
      const out = new Response(res.body, res);
      out.headers.delete('set-cookie');
      return out;
    } catch {
      // A 502 rather than the platform's error page, so the app's `res.ok`
      // check reports BaniDB as unreachable — this time truthfully.
      return new Response('BaniDB is unreachable', { status: 502 });
    }
  },
};
