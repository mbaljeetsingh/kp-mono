import { describe, expect, it } from 'vite-plus/test';

import { nextVisit, parseVisit, VISIT_GAP_MS } from './visits';

const NINE = Date.UTC(2026, 11, 23, 9);
const MINUTE = 60_000;

describe('nextVisit', () => {
  it('has nothing to be since on the first', () => {
    expect(nextVisit(null, NINE)).toEqual({ since: null, seen: NINE });
  });

  it('counts from when they were last here', () => {
    const yesterday = { since: null, seen: NINE - 24 * 60 * MINUTE };
    expect(nextVisit(yesterday, NINE)).toEqual({ since: yesterday.seen, seen: NINE });
  });

  it('holds still while the visit lasts, however often Home is opened', () => {
    let visit = nextVisit({ since: null, seen: 0 }, NINE);
    // Every hour until the evening: one visit, though it is longer than the gap.
    for (let h = 1; h <= 9; h++) visit = nextVisit(visit, NINE + h * 60 * MINUTE);
    expect(visit.since).toBe(0);
  });

  it('begins again after the gap, not before', () => {
    const visit = { since: 1, seen: NINE };
    expect(nextVisit(visit, NINE + VISIT_GAP_MS - 1).since).toBe(1);
    expect(nextVisit(visit, NINE + VISIT_GAP_MS).since).toBe(NINE);
  });

  it('gets over a clock that was once ahead', () => {
    // Stored while the phone thought it was next year.
    const ahead = nextVisit({ since: null, seen: NINE + 365 * 24 * 60 * MINUTE }, NINE);
    expect(ahead).toEqual({ since: null, seen: NINE });
    expect(nextVisit(ahead, NINE + VISIT_GAP_MS).since).toBe(NINE);
  });
});

describe('parseVisit', () => {
  it('reads back what was written', () => {
    const visit = nextVisit({ since: null, seen: 5 }, NINE);
    expect(parseVisit(JSON.stringify(visit))).toEqual(visit);
    expect(parseVisit(JSON.stringify({ since: null, seen: 5 }))).toEqual({ since: null, seen: 5 });
  });

  it('takes anything else as a first visit', () => {
    for (const raw of [null, undefined, '', 'nonsense', '{}', '[]', 'null', '{"seen":"5"}']) {
      expect(parseVisit(raw), String(raw)).toBeNull();
    }
  });
});
