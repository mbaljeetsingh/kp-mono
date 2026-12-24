import { describe, expect, it, vi } from 'vite-plus/test';

import { dayPartById, newSince } from '@kp/core';

import type { KpClient } from './client';
import {
  newShabads,
  otherRecordings,
  PAGE_SIZE,
  pickLines,
  pickShabads,
  searchPage,
  shabadById,
  shabadsByIds,
  shabadsSungIn,
} from './queries';

describe('otherRecordings', () => {
  function fakeClient(result: { data: unknown[] | null; error: unknown }) {
    const calls: unknown[][] = [];
    const chain = {
      select: () => chain,
      eq: (...args: unknown[]) => (calls.push(['eq', ...args]), chain),
      neq: (...args: unknown[]) => (calls.push(['neq', ...args]), chain),
      order: () => chain,
      limit: () => Promise.resolve(result),
    };
    return { client: { from: () => chain } as unknown as KpClient, calls };
  }

  it('asks for the shabad, leaving out the recording already playing', async () => {
    const { client, calls } = fakeClient({
      data: [{ id: 'b', name: 'Other', url: 'https://example.test/b.mp3' }],
      error: null,
    });
    const rows = await otherRecordings(client, 7, 'a');
    expect(rows.map((r) => r.id)).toEqual(['b']);
    expect(calls).toEqual([
      ['eq', 'shabad_id', 7],
      ['neq', 'id', 'a'],
    ]);
  });

  it('throws what the server refused', async () => {
    const { client } = fakeClient({ data: null, error: { code: '42501', message: 'nope' } });
    await expect(otherRecordings(client, 7, 'a')).rejects.toThrow();
  });
});

describe('shabadsByIds', () => {
  const row = (id: string) => ({ id, name: `Shabad ${id}`, url: `https://example.test/${id}.mp3` });

  /** Answers each `in('id', …)` with the rows it holds, recording the batches. */
  function fakeClient(held: Set<string>, failOn?: number) {
    const batches: string[][] = [];
    const client = {
      from: () => ({
        select: () => ({
          in: (_col: string, ids: string[]) => {
            batches.push(ids);
            if (batches.length === failOn) {
              return Promise.resolve({ data: null, error: { code: '42501', message: 'nope' } });
            }
            return Promise.resolve({
              data: ids.filter((id) => held.has(id)).map(row),
              error: null,
            });
          },
        }),
      }),
    };
    return { client: client as unknown as KpClient, batches };
  }

  it('asks in batches a URL can carry, and keeps the saved order', async () => {
    // 260 ids in one in.() filter crossed the gateway's URI limit and the
    // whole Saved page failed.
    const ids = Array.from({ length: 260 }, (_, i) => `id-${i}`);
    const { client, batches } = fakeClient(new Set(['id-259', 'id-3', 'id-140']));
    const found = await shabadsByIds(client, ids);
    expect(batches.map((b) => b.length)).toEqual([100, 100, 60]);
    expect(found.map((p) => p.id)).toEqual(['id-3', 'id-140', 'id-259']);
  });

  it('fails the whole list when a batch fails, rather than showing part of it', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `id-${i}`);
    const { client } = fakeClient(new Set(ids), 2);
    await expect(shabadsByIds(client, ids)).rejects.toThrow('nope');
  });

  it('asks nothing for an empty list', async () => {
    const { client, batches } = fakeClient(new Set());
    expect(await shabadsByIds(client, [])).toEqual([]);
    expect(batches).toEqual([]);
  });
});

describe('shabadById', () => {
  const ID = '73368cfa-a6cd-4d34-83b9-5873f0c284f6';

  /** Answers `eq('id', …).maybeSingle()` with whatever it is handed. */
  function fakeClient(answer: { data: unknown; error: unknown }) {
    const asked: string[] = [];
    const client = {
      from: () => ({
        select: () => ({
          eq: (_col: string, id: string) => {
            asked.push(id);
            return { maybeSingle: () => Promise.resolve(answer) };
          },
        }),
      }),
    };
    return { client: client as unknown as KpClient, asked };
  }

  it('maps a published row to a Playable on the file`s clock', async () => {
    const { client, asked } = fakeClient({
      data: {
        id: ID,
        name: 'Mauli Dharati',
        url: 'https://example.test/set.mp3',
        start_sec: '109.33',
        end_sec: '495.00',
      },
      error: null,
    });
    const found = await shabadById(client, ID);
    expect(asked).toEqual([ID]);
    expect(found).toMatchObject({ id: ID, title: 'Mauli Dharati', startSec: 109.33, endSec: 495 });
  });

  it('is null for an id the view does not hold — unpublished, or never was', async () => {
    const { client } = fakeClient({ data: null, error: null });
    expect(await shabadById(client, ID)).toBeNull();
  });

  it('is null for a malformed id, without asking — Postgres would refuse it as a uuid', async () => {
    const { client, asked } = fakeClient({ data: null, error: null });
    expect(await shabadById(client, 'not-a-uuid')).toBeNull();
    expect(await shabadById(client, '')).toBeNull();
    expect(asked).toEqual([]);
  });

  it('is null for a row that fails the schema, rather than a half-built Playable', async () => {
    const { client } = fakeClient({ data: { id: ID, name: 'No url' }, error: null });
    expect(await shabadById(client, ID)).toBeNull();
  });

  it('throws a real failure, so a link that could not load is not called missing', async () => {
    const { client } = fakeClient({ data: null, error: { code: '08006', message: 'down' } });
    await expect(shabadById(client, ID)).rejects.toThrow('down');
  });
});

describe('searchPage', () => {
  const row = (id: string, verseId: number | null) => ({
    shabad: { id, name: id, url: 'u', track_id: 't', shabad_id: 7, play_count: 0 },
    verse_id: verseId,
    gurmukhi: 'ਜਗਿ ਜੀਵਨੁ',
    gurmukhi_keys: 'jig jIvnu',
    roman: 'jag jeevan',
  });
  const clientAnswering = (rows: unknown[]) => {
    const rpc = vi.fn((_name: string, _args: Record<string, unknown>) =>
      Promise.resolve({ data: rows, error: null })
    );
    return { client: { rpc } as unknown as KpClient, rpc };
  };

  it('sends initials as stored letters, and words as typed', async () => {
    const { client, rpc } = clientAnswering([row('a', 1)]);
    await searchPage(client, 'jjs', 'pa');
    expect(rpc.mock.calls[0]![1]).toMatchObject({ letters: 'ਜਜਸ', words: 'jjs', script: 'pa' });
  });

  it('asks for English by its sound as well, and for Gurmukhi only as typed', async () => {
    const { client, rpc } = clientAnswering([row('a', 1)]);
    await searchPage(client, 'Man Bairagi', 'en');
    await searchPage(client, 'mnu bYrwgI', 'pa');
    expect(rpc.mock.calls.map(([, args]) => args.script)).toEqual(['sound', 'pa']);
  });

  it('sends no letters for a term with spaces, or one too short to be initials', async () => {
    const { client, rpc } = clientAnswering([row('a', 1)]);
    await searchPage(client, 'jag jeevan', 'en');
    await searchPage(client, 'jj', 'en');
    expect(rpc.mock.calls[0]![1].letters).toBe('');
    expect(rpc.mock.calls[1]![1].letters).toBe('');
  });

  it('keeps the line that found a recording, and none for a title match', async () => {
    const { client } = clientAnswering([row('a', 21696), row('b', null)]);
    const page = await searchPage(client, 'jjs', 'en');
    expect(page.items.map((item) => item.id)).toEqual(['a', 'b']);
    expect(page.lines.map((line) => line.hit.verseId)).toEqual([21696]);
  });

  it('keeps which words were heard, for a line found by its sound', async () => {
    const { client } = clientAnswering([
      { ...row('a', 1), nearness: 0.5, first_word: 0, last_word: 1 },
      { ...row('b', 2), nearness: 2, first_word: null, last_word: null },
      // As the database answered before it could search by sound.
      row('c', 3),
    ]);
    const page = await searchPage(client, 'jug jivan', 'en');
    expect(page.lines.map((line) => line.hit.heard)).toEqual([
      { first: 0, last: 1, nearness: 0.5 },
      undefined,
      undefined,
    ]);
  });
});

const shabadRow = (id: string) => ({ id, name: id, url: 'u', track_id: 't', artist: `Bhai ${id}` });

/** Answers one `rpc`, recording how it was asked. */
function rpcAnswering(rows: unknown[]) {
  const rpc = vi.fn((_name: string, _args: Record<string, unknown>) =>
    Promise.resolve({ data: rows, error: null })
  );
  return { client: { rpc } as unknown as KpClient, rpc };
}

describe('newShabads', () => {
  const now = new Date(2026, 11, 23, 18, 30);
  const counted = (shabads: number[], ragis: number[]) => [
    { shabad: shabadRow('a'), new_counts: shabads, new_ragis: ragis },
    { shabad: shabadRow('b'), new_counts: shabads, new_ragis: ragis },
  ];

  it('gives each date its own count, whatever order they were asked in', async () => {
    const { client, rpc } = rpcAnswering(counted([5, 90, 40], [3, 30, 20]));
    const visit = new Date(2026, 11, 20, 9).getTime();
    const { items, counts } = await newShabads(client, newSince(visit, now));

    const asked = (rpc.mock.calls[0]![1].since as string[]).map((date) => new Date(date));
    expect(asked[0]).toEqual(new Date(2026, 11, 23));
    expect(asked[1]).toEqual(new Date(2026, 11, 16, 18, 30));
    expect(asked[2]).toEqual(new Date(visit));
    expect(counts).toEqual({
      today: { shabads: 5, ragis: 3 },
      week: { shabads: 90, ragis: 30 },
      visit: { shabads: 40, ragis: 20 },
    });
    expect(items.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('asks nothing about a visit that never was, and counts nothing in an empty archive', async () => {
    const { client, rpc } = rpcAnswering([]);
    const { items, counts } = await newShabads(client, newSince(null, now));
    expect(rpc.mock.calls[0]![1].since).toHaveLength(2);
    expect(items).toEqual([]);
    expect(counts).toEqual({
      today: { shabads: 0, ragis: 0 },
      week: { shabads: 0, ragis: 0 },
      visit: null,
    });
  });
});

describe('pickShabads', () => {
  it('leaves out what it was not asked, so the database uses no filter', async () => {
    const { client, rpc } = rpcAnswering([shabadRow('a')]);
    await pickShabads(client, 3);
    expect(JSON.parse(JSON.stringify(rpc.mock.calls[0]![1]))).toEqual({ how_many: 3 });
  });

  it('asks Quick listen for ten opening on a line of the right length', async () => {
    const { client, rpc } = rpcAnswering([shabadRow('a')]);
    await pickLines(client, { part: dayPartById('morning'), shabadId: 7 });
    expect(rpc.mock.calls[0]![1]).toEqual({
      how_many: 10,
      sung_from: 21600,
      sung_to: 36000,
      of_shabad: 7,
      line_min: 15,
      line_max: 60,
    });
  });
});

describe('shabadsSungIn', () => {
  function clientHolding(total: number) {
    const chain = {
      select: () => chain,
      gte: () => chain,
      lt: () => chain,
      order: () => chain,
      range: (from: number, to: number) =>
        Promise.resolve({
          data: Array.from({ length: Math.min(to + 1, total) - from }, (_, i) =>
            shabadRow(`${from + i}`)
          ),
          count: total,
          error: null,
        }),
    };
    return { from: () => chain } as unknown as KpClient;
  }
  const part = dayPartById('night')!;

  it('says how many there are in all, not how many came', async () => {
    const page = await shabadsSungIn(clientHolding(190), part);
    expect(page.items).toHaveLength(PAGE_SIZE);
    expect(page).toMatchObject({ total: 190, hasMore: true });
  });

  it('is finished at the last row, even when that fills the page', async () => {
    // Asking for a page past the end of a counted list is refused, not empty.
    const client = clientHolding(PAGE_SIZE * 2);
    expect((await shabadsSungIn(client, part)).hasMore).toBe(true);
    expect((await shabadsSungIn(client, part, PAGE_SIZE)).hasMore).toBe(false);
  });
});
