import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import type { KpClient } from './client';
import { todaysHukamnama } from './hukamnama';

/** Midday in Amritsar on the 23rd. */
const NOW = new Date('2026-12-23T06:30:00Z');

function banidbSays(day: number, shabadIds: number[]) {
  const answer = {
    date: { gregorian: { year: 2026, month: 12, date: day } },
    shabadIds,
    shabads: shabadIds.map((shabadId) => ({
      shabadInfo: {
        shabadId,
        pageNo: 660 + shabadId,
        source: { sourceId: 'G' },
        writer: { english: 'Guru Amar Daas Ji' },
      },
    })),
  };
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, json: () => Promise.resolve(answer) }));
}

function clientHolding(rows: unknown[]) {
  const asked: number[][] = [];
  const chain = {
    select: () => chain,
    in: (_col: string, ids: number[]) => (asked.push(ids), chain),
    order: () => chain,
    limit: () => Promise.resolve({ data: rows, error: null }),
  };
  return { client: { from: () => chain } as unknown as KpClient, asked };
}

const sung = (shabadId: number) => ({ id: 'r', name: 'n', url: 'u', shabad_id: shabadId });

afterEach(() => vi.unstubAllGlobals());

describe('todaysHukamnama', () => {
  it('is a ragi singing it, and where it is from', async () => {
    banidbSays(23, [5, 6]);
    const { client, asked } = clientHolding([sung(6)]);
    const found = await todaysHukamnama(client, '/banidb', NOW);
    expect(asked).toEqual([[5, 6]]);
    expect(found?.shabad.shabadId).toBe(6);
    expect(found?.source).toBe('Guru Amar Daas Ji · Ang 666');
  });

  it('is nothing on a day no ragi here has sung it', async () => {
    banidbSays(23, [5]);
    expect(await todaysHukamnama(clientHolding([]).client, '/banidb', NOW)).toBeNull();
  });

  it('is nothing when BaniDB is still on yesterday, and does not go looking', async () => {
    banidbSays(22, [5]);
    const { client, asked } = clientHolding([sung(5)]);
    expect(await todaysHukamnama(client, '/banidb', NOW)).toBeNull();
    expect(asked).toEqual([]);
  });
});
