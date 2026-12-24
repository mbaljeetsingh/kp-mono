import { describe, expect, it } from 'vite-plus/test';

import {
  DEFAULT_READ_ALONG_OPTIONS,
  joinedVerseSegments,
  parseReadAlongOptions,
  readAlongOptionsFromJson,
  verseGurmukhi,
  versePieces,
  verseSegments,
} from './read-along';

describe('parseReadAlongOptions', () => {
  it('reads anything that is not an object as the defaults', () => {
    expect(parseReadAlongOptions(null)).toEqual(DEFAULT_READ_ALONG_OPTIONS);
    expect(parseReadAlongOptions('large')).toEqual(DEFAULT_READ_ALONG_OPTIONS);
  });

  it('keeps the good fields of a partly stale value', () => {
    expect(parseReadAlongOptions({ transliteration: true, textSize: 'huge' })).toEqual({
      transliteration: true,
      larivaar: false,
      textSize: 'medium',
    });
  });

  it('only takes a real true for a switch', () => {
    expect(parseReadAlongOptions({ larivaar: 'yes' }).larivaar).toBe(false);
  });
});

describe('readAlongOptionsFromJson', () => {
  it('reads a stored choice', () => {
    expect(readAlongOptionsFromJson('{"larivaar":true,"textSize":"large"}')).toEqual({
      transliteration: false,
      larivaar: true,
      textSize: 'large',
    });
  });

  it('reads nothing or bad JSON as the defaults', () => {
    expect(readAlongOptionsFromJson(undefined)).toEqual(DEFAULT_READ_ALONG_OPTIONS);
    expect(readAlongOptionsFromJson('{nope')).toEqual(DEFAULT_READ_ALONG_OPTIONS);
  });
});

describe('verseGurmukhi', () => {
  const line = {
    verse: { unicode: 'ਸਤਿ ਨਾਮੁ', gurmukhi: 'siq nwmu' },
    larivaar: { unicode: 'ਸਤਿਨਾਮੁ' },
  };

  it('shows the pad-chhed by default', () => {
    expect(verseGurmukhi(line, { larivaar: false })).toBe('ਸਤਿ ਨਾਮੁ');
  });

  it('shows larivaar when chosen', () => {
    expect(verseGurmukhi(line, { larivaar: true })).toBe('ਸਤਿਨਾਮੁ');
  });

  it('falls back to the pad-chhed when a verse has no larivaar', () => {
    expect(verseGurmukhi({ verse: line.verse }, { larivaar: true })).toBe('ਸਤਿ ਨਾਮੁ');
  });

  it('is empty rather than undefined for a verse with no text', () => {
    expect(verseGurmukhi({}, { larivaar: false })).toBe('');
  });
});

describe('verseSegments', () => {
  const line = {
    verse: { unicode: 'ਆਦਿ ਸਚੁ ਜੁਗਾਦਿ ਸਚੁ ॥੧॥' },
    larivaar: { unicode: 'ਆਦਿਸਚੁਜੁਗਾਦਿਸਚੁ॥੧॥' },
  };

  it('accents every other word of larivaar, and never the closing mark', () => {
    expect(verseSegments(line, { larivaar: true })).toEqual([
      { text: 'ਆਦਿ', accent: false },
      { text: 'ਸਚੁ', accent: true },
      { text: 'ਜੁਗਾਦਿ', accent: false },
      { text: 'ਸਚੁ', accent: true },
      { text: '॥੧॥', accent: false },
    ]);
  });

  it('draws pad-chhed whole, spaces and all', () => {
    expect(verseSegments(line, { larivaar: false })).toEqual([
      { text: 'ਆਦਿ ਸਚੁ ਜੁਗਾਦਿ ਸਚੁ ॥੧॥', accent: false },
    ]);
  });

  it('draws a line whole when the two texts disagree on the letters', () => {
    const differs = { ...line, larivaar: { unicode: 'ਆਦਿਸਚੁ' } };
    expect(verseSegments(differs, { larivaar: true })).toEqual([{ text: 'ਆਦਿਸਚੁ', accent: false }]);
  });

  it('falls back to the pad-chhed when a verse has no larivaar', () => {
    expect(verseSegments({ verse: line.verse }, { larivaar: true })).toEqual([
      { text: line.verse.unicode, accent: false },
    ]);
  });
});

/** A verse as BaniDB sends it, both ways of writing it. */
const verse = (unicode: string) => ({
  verse: { unicode },
  larivaar: { unicode: unicode.replace(/\s+/g, '') },
});

describe('versePieces', () => {
  const held = (unicode: string, larivaar = false) =>
    versePieces(verse(unicode), { larivaar })
      .filter((piece) => piece.held)
      .map((piece) => piece.runs.map((run) => run.text).join(''));

  it('keeps a closing mark with the word before it', () => {
    expect(versePieces(verse('ਆਦਿ ਸਚੁ ਜੁਗਾਦਿ ਸਚੁ ॥੧॥'), { larivaar: false })).toEqual([
      { held: false, runs: [{ text: 'ਆਦਿ ਸਚੁ ਜੁਗਾਦਿ ', accent: false }] },
      { held: true, runs: [{ text: 'ਸਚੁ ॥੧॥', accent: false }] },
    ]);
  });

  it('keeps each mark of a line that has two', () => {
    expect(held('ਸੁਖ ਸਮੂਹ ਕੇ ਦਾਤੇ ॥੧॥ ਰਹਾਉ ॥')).toEqual(['ਦਾਤੇ ॥੧॥', 'ਰਹਾਉ ॥']);
  });

  it('keeps the number that ends a heading with the word it counts', () => {
    expect(held('ਰਾਗੁ ਬਿਲਾਵਲੁ ਮਹਲਾ ੧ ਚਉਪਦੇ ਘਰੁ ੧ ॥')).toEqual(['ਘਰੁ ੧ ॥']);
    expect(held('ਰਾਗੁ ਬਿਲਾਵਲੁ ਮਹਲਾ ੧ ਚਉਪਦੇ ਘਰੁ ੧ ॥', true)).toEqual(['ਮਹਲਾ੧', 'ਘਰੁ੧॥']);
  });

  it('keeps the mark and the colours of larivaar', () => {
    expect(versePieces(verse('ਆਦਿ ਸਚੁ ॥੧॥'), { larivaar: true })).toEqual([
      { held: false, runs: [{ text: 'ਆਦਿ', accent: false }] },
      {
        held: true,
        runs: [
          { text: 'ਸਚੁ', accent: true },
          { text: '॥੧॥', accent: false },
        ],
      },
    ]);
  });

  it('holds a word its mark is already joined to', () => {
    expect(held('ਛਾਹਿ ਮੁਹਿ ਲਾਵੈ।', true)).toEqual(['ਲਾਵੈ।']);
  });

  it('holds nothing in a line with no mark', () => {
    expect(held('ਆਦਿ ਸਚੁ ਜੁਗਾਦਿ ਸਚੁ')).toEqual([]);
  });
});

describe('joinedVerseSegments', () => {
  const text = (unicode: string, larivaar = false) =>
    joinedVerseSegments(verse(unicode), { larivaar }).map((segment) => segment.text);

  it('joins a mark to its word, and the parts of the mark to each other', () => {
    expect(text('ਆਦਿ ਸਚੁ ॥੨॥੨॥')).toEqual(['ਆਦਿ ', 'ਸਚੁ\u00a0॥\ufeff੨॥\ufeff੨॥']);
  });

  it('lets larivaar wrap between its words, and nowhere in the last one', () => {
    expect(text('ਆਦਿ ਸਚੁ ਜੁਗਾਦਿ ਸਚੁ ॥੧॥', true)).toEqual([
      'ਆਦਿ',
      '\u200bਸਚੁ',
      '\u200bਜੁਗਾਦਿ',
      '\u200bਸਚੁ',
      '॥\ufeff੧॥',
    ]);
  });

  it('leaves a count longer than a phone is wide free to wrap', () => {
    for (const count of ['॥੨॥੩੯॥੧੩॥੧੫॥੬੭॥', '॥੨॥੨੧॥੯॥੧੧॥੧੦॥੧੦॥੨੨॥੬੦॥੧੪੩॥']) {
      expect(text(`ਦਿਖਾਈ ${count}`)).toEqual([`ਦਿਖਾਈ ${count}`]);
      expect(text(`ਦਿਖਾਈ ${count}`, true)).toEqual(['ਦਿਖਾਈ', count]);
    }
  });

  it('adds nothing that can be seen', () => {
    for (const unicode of ['ਸੁਖ ਸਮੂਹ ਕੇ ਦਾਤੇ ॥੧॥ ਰਹਾਉ ॥', 'ਮਹਲਾ ੫ ॥', 'ਆਦਿ ਸਚੁ']) {
      const seen = text(unicode)
        .join('')
        .replace(/\u00a0/g, ' ')
        .replace(/[\u200b\ufeff]/g, '');
      expect(seen).toBe(unicode);
    }
  });
});
