import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import proxy, { type ProxyEnv } from './banidb-proxy';
import { REFUSAL_HEADER, sgpcProxy, sgpcUpstream } from './sgpc-proxy';

const HOST = 'https://contribute.kirtanplayer.com';
const TOKEN = 'a-long-random-token';
const authed = (path: string, init: RequestInit = {}) =>
  new Request(HOST + path, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, ...(init.headers as Record<string, string>) },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sgpcUpstream', () => {
  it('maps the three trees onto sgpc.net, keeping the query', () => {
    expect(sgpcUpstream(new URL(`${HOST}/sgpc/ragiwise/`))).toBe('https://sgpc.net/ragiwise/');
    expect(sgpcUpstream(new URL(`${HOST}/sgpc/puratanlkirtan/?dir=Bhai%20Sahib`))).toBe(
      'https://sgpc.net/puratanlkirtan/?dir=Bhai%20Sahib'
    );
    expect(sgpcUpstream(new URL(`${HOST}/sgpc/kirtan/2008/April/`))).toBe(
      'https://sgpc.net/kirtan/2008/April/'
    );
  });

  it('refuses a recording, another part of the site, and a climb out of a tree', () => {
    for (const path of [
      '/sgpc/kirtan/2025/01/01-01-2025.mp3',
      '/sgpc/ragiwise',
      '/sgpc/',
      '/sgpc/wp-admin/',
      '/sgpc/kirtan/../wp-admin/',
      '/sgpc/kirtan/%2e%2e/wp-admin/',
      '/sgpc/kirtan/..%2f..%2fwp-admin/',
      '/sgpc/kirtan/..%2F..%2Fwp-admin/',
      '/sgpc/kirtan/..%5c..%5cwp-admin/',
      '/sgpcx/kirtan/',
    ]) {
      expect(sgpcUpstream(new URL(HOST + path)), path).toBeNull();
    }
  });
});

describe('sgpcProxy', () => {
  it('is not an answer to anything outside /sgpc/', async () => {
    expect(await sgpcProxy(new Request(`${HOST}/banidb/shabads/1`), TOKEN)).toBeNull();
    expect(await sgpcProxy(new Request(`${HOST}/queue`), undefined)).toBeNull();
  });

  it('is off, and fetches nothing, on a Worker without the secret', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    for (const token of [undefined, '']) {
      const res = await sgpcProxy(authed('/sgpc/ragiwise/'), token);
      expect(res?.status).toBe(404);
      expect(res?.headers.get(REFUSAL_HEADER)).toContain('CRAWL_PROXY_TOKEN');
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it('refuses a missing or wrong token, a prefix of the right one included', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    for (const authorization of [undefined, 'Bearer nope', `Bearer ${TOKEN.slice(0, -1)}`, TOKEN]) {
      const res = await sgpcProxy(
        new Request(`${HOST}/sgpc/ragiwise/`, { headers: authorization ? { authorization } : {} }),
        TOKEN
      );
      expect(res?.status, String(authorization)).toBe(401);
      expect(res?.headers.has(REFUSAL_HEADER)).toBe(true);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it('refuses a write and a path the crawl never reads', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await sgpcProxy(authed('/sgpc/ragiwise/', { method: 'POST' }), TOKEN))?.status).toBe(
      405
    );
    const file = await sgpcProxy(authed('/sgpc/kirtan/2025/01/x.mp3'), TOKEN);
    expect(file?.status).toBe(404);
    expect(file?.headers.has(REFUSAL_HEADER)).toBe(true);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("fetches the listing as the crawler, without the token or SGPC's cookies", async () => {
    const upstream = vi.fn(
      async () =>
        new Response('<html>Directory listing</html>', {
          headers: { 'content-type': 'text/html', 'set-cookie': '__cf_bm=x; Path=/' },
        })
    );
    vi.stubGlobal('fetch', upstream);

    const res = await sgpcProxy(
      authed('/sgpc/ragiwise/?dir=Bhai%20Sahib', {
        headers: { 'user-agent': 'kirtan-player-crawler/0.1', cookie: 'x=1' },
      }),
      TOKEN
    );

    expect(await res?.text()).toBe('<html>Directory listing</html>');
    expect(res?.headers.has('set-cookie')).toBe(false);
    expect(res?.headers.has(REFUSAL_HEADER)).toBe(false);
    const [target, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe('https://sgpc.net/ragiwise/?dir=Bhai%20Sahib');
    // The stub cannot follow anything, so this is the only check that a
    // redirect would come back to the proxy rather than be followed blind.
    expect(init.redirect).toBe('manual');
    const sent = new Headers(init.headers);
    expect(sent.get('user-agent')).toBe('kirtan-player-crawler/0.1');
    expect(sent.has('authorization')).toBe(false);
    expect(sent.has('cookie')).toBe(false);
  });

  it("passes SGPC's 403 back as SGPC's, so the crawler still retries it", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Forbidden', { status: 403 }))
    );
    const res = await sgpcProxy(authed('/sgpc/kirtan/'), TOKEN);
    expect(res?.status).toBe(403);
    expect(res?.headers.has(REFUSAL_HEADER)).toBe(false);
  });

  it('follows a redirect to another listing in the trees', async () => {
    const upstream = vi.fn(async (target: string) =>
      target === 'https://sgpc.net/kirtan/2008/april/'
        ? new Response(null, { status: 301, headers: { location: '/kirtan/2008/April/' } })
        : new Response('listing')
    );
    vi.stubGlobal('fetch', upstream);
    const res = await sgpcProxy(authed('/sgpc/kirtan/2008/april/'), TOKEN);
    expect(await res?.text()).toBe('listing');
    expect(upstream.mock.calls.map(([target]) => target)).toEqual([
      'https://sgpc.net/kirtan/2008/april/',
      'https://sgpc.net/kirtan/2008/April/',
    ]);
  });

  it('refuses a redirect out of the listings, or one too many, and fetches no further', async () => {
    for (const location of [
      'https://evil.example/kirtan/',
      'https://sgpc.net/kirtan/2025/01/01-01-2025.mp3',
      '/wp-admin/',
      '//evil.example/kirtan/',
      null,
    ]) {
      const upstream = vi.fn(
        async () => new Response(null, { status: 302, headers: location ? { location } : {} })
      );
      vi.stubGlobal('fetch', upstream);
      const res = await sgpcProxy(authed('/sgpc/kirtan/'), TOKEN);
      expect(res?.status, String(location)).toBe(502);
      expect(res?.headers.has(REFUSAL_HEADER), String(location)).toBe(true);
      expect(upstream).toHaveBeenCalledTimes(1);
    }

    const loop = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: '/kirtan/' } })
    );
    vi.stubGlobal('fetch', loop);
    const res = await sgpcProxy(authed('/sgpc/kirtan/'), TOKEN);
    expect(res?.status).toBe(502);
    expect(res?.headers.has(REFUSAL_HEADER)).toBe(true);
    expect(loop).toHaveBeenCalledTimes(4);
  });

  it('answers a retryable 502 when SGPC cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );
    const res = await sgpcProxy(authed('/sgpc/kirtan/'), TOKEN);
    expect(res?.status).toBe(502);
    expect(res?.headers.has(REFUSAL_HEADER)).toBe(false);
  });
});

describe('the Worker', () => {
  it('answers /sgpc/* itself, ahead of the assets, and only with the secret', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('listing'))
    );
    const assets = { fetch: vi.fn(async () => new Response('<!doctype html>')) };

    const on: ProxyEnv = { ASSETS: assets, CRAWL_PROXY_TOKEN: TOKEN };
    expect(await (await proxy.fetch(authed('/sgpc/ragiwise/'), on)).text()).toBe('listing');

    const off: ProxyEnv = { ASSETS: assets };
    expect((await proxy.fetch(authed('/sgpc/ragiwise/'), off)).status).toBe(404);

    expect(assets.fetch).not.toHaveBeenCalled();
  });
});
