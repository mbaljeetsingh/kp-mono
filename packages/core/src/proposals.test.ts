import { describe, expect, it } from 'vite-plus/test';

import { check } from '@kp/core/prop';

import {
  edgeHeard,
  FIX_EDGE_SECONDS,
  isRealFix,
  proposalChanges,
  type ProposalSide,
} from './proposals';

const base: ProposalSide = {
  start: 100,
  end: 400,
  shabadId: 7,
  mainVerseId: 70,
  name: 'Har har naam',
  raag: null,
  taal: null,
};

describe('isRealFix', () => {
  it('counts an edge moved the full threshold, and not a hair under it', () => {
    expect(isRealFix(base, { ...base, start: base.start - FIX_EDGE_SECONDS })).toBe(true);
    expect(isRealFix(base, { ...base, end: base.end + FIX_EDGE_SECONDS })).toBe(true);
    expect(isRealFix(base, { ...base, start: base.start - FIX_EDGE_SECONDS + 0.01 })).toBe(false);
  });

  it('measures the move to the cent, as the database does', () => {
    // 4.02 - 1.02 is 2.9999999999999996 in floats; numeric(10,2) says 3.00.
    expect(isRealFix({ ...base, start: 4.02 }, { ...base, start: 1.02 })).toBe(true);
    expect(isRealFix({ ...base, end: 401.02 }, { ...base, end: 404.02 })).toBe(true);
    expect(isRealFix({ ...base, start: 4.02 }, { ...base, start: 1.03 })).toBe(false);
  });

  it('counts another shabad however little the edges moved', () => {
    expect(isRealFix(base, { ...base, shabadId: 8, mainVerseId: 80 })).toBe(true);
  });

  it('does not count a name, raag, taal or line on their own', () => {
    expect(
      isRealFix(base, { ...base, name: 'Other', raag: 'Asa', taal: 'Teen', mainVerseId: 71 })
    ).toBe(false);
  });

  it('nothing changed is never a fix, and never a change', () => {
    check(
      (r) => ({
        ...base,
        start: r.int(0, 5000) / 100,
        end: 6000 + r.int(0, 5000) / 100,
        shabadId: r.pick([null, 1, 2]),
      }),
      (side) => !isRealFix(side, side) && proposalChanges(side, side).length === 0
    );
  });

  it('a fix always has a change to show the reviewer', () => {
    check(
      (r) => ({
        ...base,
        start: base.start + r.int(-1000, 1000) / 100,
        end: base.end + r.int(-1000, 1000) / 100,
        shabadId: r.pick([7, 8]),
      }),
      (next) => !isRealFix(base, next) || proposalChanges(base, next).length > 0
    );
  });
});

describe('proposalChanges', () => {
  it('lists a single changed field as one change', () => {
    expect(proposalChanges(base, { ...base, raag: 'Asa' })).toEqual([
      { field: 'raag', from: null, to: 'Asa' },
    ]);
  });

  it('says how far each edge moved, to the cent', () => {
    expect(proposalChanges(base, { ...base, start: 94.5, end: 400.004 })).toEqual([
      { field: 'start', from: 100, to: 94.5, by: -5.5 },
    ]);
  });

  it('names a new shabad once, not its line as well', () => {
    expect(proposalChanges(base, { ...base, shabadId: 8, mainVerseId: 80 })).toEqual([
      { field: 'shabad', from: 7, to: 8 },
    ]);
    expect(proposalChanges(base, { ...base, mainVerseId: 71 })).toEqual([
      { field: 'line', from: 70, to: 71 },
    ]);
  });

  it('reads a blank field as no value', () => {
    expect(proposalChanges({ ...base, raag: '' }, { ...base, raag: null })).toEqual([]);
  });
});

describe('edgeHeard', () => {
  it('counts the playhead passing near the edge, on either side', () => {
    expect(edgeHeard(new Set([96]), 100)).toBe(true);
    expect(edgeHeard(new Set([104]), 100)).toBe(true);
    expect(edgeHeard(new Set([90, 110]), 100)).toBe(false);
    expect(edgeHeard(new Set(), 100)).toBe(false);
  });
});
