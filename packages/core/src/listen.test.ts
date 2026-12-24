import { describe, expect, it } from 'vite-plus/test';

import { heardSoFar, isListen, type Listen } from './listen';
import type { Playable } from './types';

const shabad = (id: string, over: Partial<Playable> = {}): Playable => ({
  id,
  title: id,
  url: `https://example.test/${id}.mp3`,
  startSec: 1000,
  endSec: 1600,
  ...over,
});

/** What the player reports while `seconds` go by from `from`, ten times in each. */
function play(listen: Listen | null, current: Playable, from: number, seconds: number) {
  for (let i = 0; i <= seconds * 10; i++) {
    listen = heardSoFar(listen, { current, playing: true, position: from + i / 10 });
  }
  return listen;
}

describe('a listen', () => {
  it('is thirty seconds of a shabad', () => {
    expect(isListen(null)).toBe(false);
    expect(isListen(play(null, shabad('a'), 1000, 29))).toBe(false);
    expect(isListen(play(null, shabad('a'), 1000, 31))).toBe(true);
  });

  it('is time heard, not how far along the position is', () => {
    const start = play(null, shabad('a'), 1000, 20);
    // Forward over five minutes: none of them were heard.
    const ahead = play(start, shabad('a'), 1320, 5);
    expect(isListen(ahead)).toBe(false);
    // And back to the beginning, which takes nothing away.
    expect(isListen(play(ahead, shabad('a'), 1000, 4))).toBe(false);
    expect(isListen(play(ahead, shabad('a'), 1000, 6))).toBe(true);
  });

  it('does not go on while paused, dragged about or not', () => {
    let listen = play(null, shabad('a'), 1000, 29);
    for (let i = 0; i < 100; i++) {
      listen = heardSoFar(listen, { current: shabad('a'), playing: false, position: 1029 + i });
    }
    expect(isListen(listen)).toBe(false);
  });

  it('starts again with another shabad', () => {
    const a = play(null, shabad('a'), 1000, 31);
    const b = play(a, shabad('b'), 1000, 29);
    expect(isListen(b)).toBe(false);
    expect(isListen(play(b, shabad('a'), 1000, 29))).toBe(false);
  });

  it('is never the radio, nor one line of a shabad', () => {
    expect(play(null, shabad('live', { isLive: true }), 0, 60)).toBeNull();
    const line = shabad('a', { endSec: 1060, full: { startSec: 1000, endSec: 1600 } });
    expect(play(null, line, 1000, 60)).toBeNull();
  });
});
