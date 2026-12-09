import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import proxy, { banidbUpstream, type ProxyEnv } from './banidb-proxy';

const assets = (body = '<!doctype html>'): ProxyEnv => ({
  ASSETS: { fetch: vi.fn(async () => new Response(body, { status: 200 })) },
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('banidbUpstream', () => {
  it('maps /banidb/* onto BaniDB v2, keeping the query', () => {
    expect(banidbUpstream(new URL('https://kirtanplayer.com/banidb/shabads/1'))).toBe(
      'https://api.banidb.com/v2/shabads/1'
    );
    expect(
      banidbUpstream(new URL('https://kirtanplayer.com/banidb/search/hjkk?searchtype=1&results=20'))
    ).toBe('https://api.banidb.com/v2/search/hjkk?searchtype=1&results=20');
  });

  it('keeps a Gurmukhi term percent-encoded', () => {
    const url = new URL('https://kirtanplayer.com/banidb/search/ਜਜ?searchtype=0');
    expect(banidbUpstream(url)).toBe(
      'https://api.banidb.com/v2/search/%E0%A8%9C%E0%A8%9C?searchtype=0'
    );
  });

  it('leaves everything else alone', () => {
    for (const path of ['/', '/search', '/banidb', '/banidbx/shabads/1', '/r/abc']) {
      expect(banidbUpstream(new URL(`https://kirtanplayer.com${path}`))).toBeNull();
    }
  });
});

describe('the Worker', () => {
  it('forwards a BaniDB call and returns its answer, not index.html', async () => {
    const upstream = vi.fn(async () => Response.json({ shabadInfo: { shabadId: 1 } }));
    vi.stubGlobal('fetch', upstream);
    const env = assets();

    const res = await proxy.fetch(
      new Request('https://kirtanplayer.com/banidb/shabads/1', {
        headers: { cookie: 'x=1', accept: 'application/json', 'cf-connecting-ip': '1.2.3.4' },
      }),
      env
    );

    expect(await res.json()).toEqual({ shabadInfo: { shabadId: 1 } });
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    const [target, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe('https://api.banidb.com/v2/shabads/1');
    const sent = new Headers(init.headers);
    expect(sent.has('cookie')).toBe(false);
    expect(sent.has('cf-connecting-ip')).toBe(false);
    expect(sent.get('accept')).toBe('application/json');
    expect(init.redirect).toBe('follow');
  });

  it("drops BaniDB's cookies on the way back", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({}, { headers: { 'set-cookie': '__cf_bm=x; Path=/' } }))
    );
    const res = await proxy.fetch(
      new Request('https://kirtanplayer.com/banidb/shabads/1'),
      assets()
    );
    expect(res.headers.has('set-cookie')).toBe(false);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('answers 502 when BaniDB cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );
    const res = await proxy.fetch(
      new Request('https://kirtanplayer.com/banidb/shabads/1'),
      assets()
    );
    expect(res.status).toBe(502);
  });

  it('hands anything else to the assets', async () => {
    const env = assets('<!doctype html>');
    const res = await proxy.fetch(new Request('https://kirtanplayer.com/search'), env);
    expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    expect(await res.text()).toBe('<!doctype html>');
  });
});
