import { describe, expect, it } from 'vite-plus/test';

import { knownBy } from './shabad';
import type { Playable } from './types';

const sung = (id: string, titleGurmukhi: string | null): Playable => ({
  id,
  title: 'Charan Kamal',
  titleGurmukhi,
  url: 'u',
});

describe('knownBy', () => {
  it('is titled as most of them are, not as the first is', () => {
    expect(knownBy([sung('a', 'ਹੋਰ'), sung('b', 'ਚਰਨ'), sung('c', 'ਚਰਨ')])?.id).toBe('b');
  });

  it('is the first of equals, and nothing for nothing', () => {
    expect(knownBy([sung('a', 'ਹੋਰ'), sung('b', null)])?.id).toBe('a');
    expect(knownBy([])).toBeNull();
  });
});
