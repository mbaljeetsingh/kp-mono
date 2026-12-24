/**
 * The explore queries against the real functions and view, as a visitor with no
 * account: that anon may call them, and that what comes back fits the schemas.
 * What the functions themselves promise is in supabase/tests/explore.test.sql.
 *
 * Local stack only, as permissions.db.test.ts is. Reads whatever it holds.
 */
import { DAY_PARTS, knownBy, newSince } from '@kp/core';
import { createClient } from '@supabase/supabase-js';
import { expect, inject, it } from 'vite-plus/test';

import type { KpClient } from './client';
import {
  listShabads,
  manyRagis,
  newShabads,
  pickShabads,
  recordingsOf,
  shabadsSungIn,
} from './queries';

const anon = createClient(inject('supabaseUrl'), inject('supabaseKey'), {
  auth: { persistSession: false, autoRefreshToken: false },
}) as unknown as KpClient;

it('lists the newest by when they went live', async () => {
  const { items } = await listShabads(anon);
  expect(items.length).toBeGreaterThan(0);
});

it('has a shelf of what is new, one per ragi, with a count for each date', async () => {
  const { items, counts } = await newShabads(anon, newSince(0, new Date()));
  expect(items.length).toBeGreaterThan(0);
  expect(new Set(items.map((item) => item.artist)).size).toBe(items.length);
  expect(counts.visit!.shabads).toBeGreaterThanOrEqual(items.length);
  expect(counts.visit!.shabads).toBeGreaterThanOrEqual(counts.week.shabads);
});

it('picks one each from a few ragis', async () => {
  const picked = await pickShabads(anon, 3);
  expect(picked.length).toBeGreaterThan(0);
  expect(new Set(picked.map((item) => item.artist)).size).toBe(picked.length);
});

it('puts every shabad with a time in one part of the day', async () => {
  for (const part of DAY_PARTS) {
    const { items, total } = await shabadsSungIn(anon, part);
    expect(total).toBeGreaterThanOrEqual(items.length);
    for (const { sungSec } of items) {
      expect(sungSec).toBeGreaterThanOrEqual(part.from);
      expect(sungSec).toBeLessThan(part.to);
    }
  }
});

it('answers for shabads with many ragis, and for one of them', async () => {
  const { items } = await manyRagis(anon);
  for (const { shabad_id: shabadId, ragis, faces } of items.slice(0, 2)) {
    expect(faces.length).toBeGreaterThanOrEqual(3);
    const recordings = await recordingsOf(anon, shabadId);
    expect(new Set(recordings.map((item) => item.artist)).size).toBe(ragis);
  }
});

// Picked in SQL for the card and in @kp/core for the page, by what is meant to be one rule.
it('names a card by the line the page it opens is headed by', async () => {
  const { items } = await manyRagis(anon);
  const cards = items.map((card) => [card.shabad_id, card.name, card.name_gurmukhi]);
  const pages = await Promise.all(
    items.map(async ({ shabad_id: shabadId }) => {
      const known = knownBy(await recordingsOf(anon, shabadId));
      return [shabadId, known?.title, known?.titleGurmukhi];
    })
  );
  expect(cards).toEqual(pages);
});
