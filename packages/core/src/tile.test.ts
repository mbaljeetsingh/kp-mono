import { expect, it } from 'vite-plus/test';

import { coverTextSize, playableTile } from './tile';

const linked = {
  title: 'Jag Jivan Aisa Supane Jaisa',
  titleGurmukhi: 'ਜਗਿ ਜੀਵਨੁ ਐਸਾ ਸੁਪਨੇ ਜੈਸਾ',
  shabadId: 1234,
};

it('takes its colour from the shabad and its letters from the Gurmukhi', () => {
  expect(playableTile(linked)).toEqual({ seed: '1234', initials: 'ਜਜ', gurmukhi: true });
});

it('keeps the vowel of a word that opens on one, not a matra', () => {
  expect(playableTile({ title: 'x', titleGurmukhi: 'ਆਪਿ ਮੁਕਤੁ' }).initials).toBe('ਆਮ');
});

it('falls back to the roman title where there is no Gurmukhi', () => {
  // An unlinked rendition, or a queue persisted before the column existed.
  expect(playableTile({ title: 'Simran', titleGurmukhi: null })).toEqual({
    seed: 'Simran',
    initials: 'S',
    gurmukhi: false,
  });
  expect(playableTile({ title: 'Old queue' }).initials).toBe('OQ');
});

it('sets a long line smaller on its cover, and every short one alike', () => {
  expect(coverTextSize('ਅ')).toBe(coverTextSize('ਅ'.repeat(43)));
  expect(coverTextSize('ਅ'.repeat(44))).toBeLessThan(coverTextSize('ਅ'));
});
