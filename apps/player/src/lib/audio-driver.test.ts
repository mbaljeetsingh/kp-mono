/**
 * The real web driver over a fake `<audio>`, driven by the real store.
 *
 * The store's own tests use a driver that records calls, which cannot see the
 * one thing that goes wrong between the two: the element's events arriving
 * for a load the store has already moved on from. A load waits for
 * `loadedmetadata` to seek; when a second load cancels the first, the browser
 * never fires the first's event, so its seek is still listening when the next
 * track's metadata arrives.
 */
import type { Playable } from '@kp/core';
import { check, shrinkArray, type Rng } from '@kp/core/prop';
import { createPlayerStore, memoryStorage } from '@kp/playback';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { createWebAudioDriver } from './audio-driver';

/**
 * An `<audio>` as far as the driver can tell, following the HTML load
 * algorithm where it matters: setting `src` (even to the same URL) abandons
 * the previous fetch, whose `loadedmetadata` then never fires, resets the clock
 * and marks a playing element paused without a `pause` event. It does not
 * clear a seek held before metadata: the spec resets that only once it has been
 * applied, so one made during an abandoned load lands on the next file. Metadata
 * arrives only when the test says so.
 */
class FakeAudio extends EventTarget {
  preload = '';
  paused = true;
  duration = NaN;
  readyState = 0;
  error: { code: number } | null = null;
  #src = '';
  #time = 0;
  // A seek before metadata is held as the "default playback start position"
  // and applied when the file becomes seekable, before `loadedmetadata` fires.
  #held = 0;

  get src() {
    return this.#src;
  }
  set src(url: string) {
    this.#src = url;
    this.error = null;
    this.readyState = 0;
    this.duration = NaN;
    this.#time = 0;
    this.paused = true;
  }
  get currentTime() {
    return this.readyState === 0 ? this.#held : this.#time;
  }
  set currentTime(seconds: number) {
    if (this.readyState === 0) this.#held = seconds;
    else this.#time = seconds;
  }
  play() {
    if (this.paused) {
      this.paused = false;
      this.dispatchEvent(new Event('play'));
      // Before metadata, `playing` waits for the data.
      if (this.readyState > 0) this.dispatchEvent(new Event('playing'));
    }
    return Promise.resolve();
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
  /** The current src's metadata lands; once per load, like the browser. */
  arriveMetadata() {
    if (!this.#src || this.readyState > 0) return;
    this.readyState = 1;
    this.duration = 4000;
    this.#time = this.#held;
    this.#held = 0;
    this.dispatchEvent(new Event('loadedmetadata'));
    if (!this.paused) this.dispatchEvent(new Event('playing'));
  }
  /** The server refuses the file. As in a browser, `paused` is left as it was. */
  refuse() {
    this.error = { code: 4 };
    this.dispatchEvent(new Event('error'));
  }
  /** Sound coming out: the clock only moves on a loaded, unpaused element. */
  elapse(seconds: number) {
    if (!this.paused && this.readyState > 0) this.#time += seconds;
  }
}

const at = (id: string, file: string, startSec: number, endSec: number): Playable => ({
  id,
  title: id,
  url: `https://x/${file}.mp3`,
  startSec,
  endSec,
});

/** Wired the way player.ts wires the app's one player. */
function harness(items: Playable[], first: number) {
  vi.clearAllTimers();
  const el = new FakeAudio();
  vi.stubGlobal('Audio', function () {
    return el;
  });
  const store = createPlayerStore({ storage: memoryStorage() });
  store.getState().attach(createWebAudioDriver((status) => store.getState().onStatus(status)));
  store.getState().playList(items, first);
  // One status interval of sound, then the driver's report.
  const tick = () => {
    el.elapse(0.1);
    vi.advanceTimersByTime(100);
  };
  return { el, store, tick };
}

beforeEach(() => {
  vi.useFakeTimers();
  // No Media Session here, so announce() steps aside, as on older Safari.
  vi.stubGlobal('navigator', {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('web audio driver', () => {
  it('says when a file is refused, and plays the shabad once it is served again', () => {
    const { el, store, tick } = harness([at('b', 'F2', 600, 900)], 0);
    el.refuse();
    tick();
    expect(store.getState()).toMatchObject({
      failed: 'b',
      playing: false,
      starting: null,
      position: 600,
    });

    store.getState().toggle();
    el.arriveMetadata();
    for (let i = 0; i < 10; i++) tick();
    expect(store.getState()).toMatchObject({ failed: null, playing: true });
    expect(store.getState().position).toBeCloseTo(601, 5);
  });

  it('seeks to the segment once its metadata arrives, and plays that segment', () => {
    const { el, store, tick } = harness([at('b', 'F2', 600, 900)], 0);
    expect(el.currentTime).toBe(0);

    el.arriveMetadata();
    expect(el.currentTime).toBe(600);
    expect(store.getState().position).toBe(600);
    for (let i = 0; i < 10; i++) tick();

    expect(store.getState().current?.id).toBe('b');
    expect(store.getState().playing).toBe(true);
    expect(store.getState().position).toBeCloseTo(601, 5);
  });

  // A scrub or arrow-key nudge before the file has loaded: the element holds it
  // until metadata, and the load's own seek to the segment start used to land
  // after it and win, so playback snapped back to the start of the shabad.
  it('keeps a seek made while the file is still loading', () => {
    const { el, store } = harness([at('b', 'F2', 600, 900)], 0);
    store.getState().seek(650);

    el.arriveMetadata();

    expect(el.currentTime).toBe(650);
    expect(store.getState().position).toBe(650);
  });

  // Setting src fires no `pause`, so the previous track's status timer runs on
  // through the next load. It read the element's clock, which says 0 until
  // metadata, and wiped the scrub from the store within 100 ms; Previous in
  // that window read the position as before B's start and went back to A.
  it('keeps showing a scrub made during a load while the old timer runs', () => {
    const items = [at('a', 'F1', 100, 200), at('b', 'F2', 600, 900)];
    const { el, store, tick } = harness(items, 0);
    el.arriveMetadata();
    tick();
    store.getState().playAt(1);
    store.getState().seek(700);

    vi.advanceTimersByTime(300);

    expect(store.getState().current?.id).toBe('b');
    expect(store.getState().position).toBe(700);
  });

  // A scrub during A's load, then B chosen before A opened: the element held
  // 2500 as where to start, carried it to B's file, and applied it before
  // loadedmetadata, where report() told the store B was at 2500, past its end,
  // and the store skipped B.
  it('drops a seek made during a load the listener then left', () => {
    const items = [at('a', 'F1', 2400, 2700), at('b', 'F2', 600, 900), at('c', 'F3', 0, 300)];
    const { el, store } = harness(items, 0);
    store.getState().seek(2500);
    expect(store.getState().position).toBe(2500);
    store.getState().playAt(1);

    el.arriveMetadata();

    expect(store.getState().current?.id).toBe('b');
    expect(el.currentTime).toBe(600);
  });

  // The seek for a load whose metadata never came stayed attached and fired on
  // B's metadata: the element jumped to 2400, past B's end, and the store
  // skipped B. A listener who tapped another shabad while the first was still
  // loading heard the one after it instead.
  it('plays the shabad chosen while the previous file was still loading', () => {
    const items = [at('a', 'F1', 2400, 2700), at('b', 'F2', 600, 900), at('c', 'F3', 0, 300)];
    const { el, store } = harness(items, 0);
    store.getState().playAt(1);

    el.arriveMetadata();

    expect(store.getState().current?.id).toBe('b');
    expect(el.currentTime).toBe(600);
  });

  // The same leftover seek inside one recording: B's seek (1500) fired on A's
  // metadata, 1500 is A's end, and the store moved on to B. Previous pressed
  // twice quickly landed one shabad short.
  it('lands two back when Previous is pressed twice quickly in one recording', () => {
    const items = [at('a', 'F', 1200, 1500), at('b', 'F', 1500, 1800), at('c', 'F', 1800, 2100)];
    const { el, store } = harness(items, 2);
    el.arriveMetadata();
    store.getState().previous();
    store.getState().previous();

    el.arriveMetadata();

    expect(store.getState().current?.id).toBe('a');
    expect(el.currentTime).toBe(1200);
  });
});

type Op =
  | { op: 'playAt'; index: number }
  | { op: 'seek'; offset: number }
  | { op: 'next' | 'previous' | 'toggle' | 'metadata' }
  | { op: 'tick'; times: number };

// Three back-to-back shabads in one recording, and two in files of their own.
// Four seconds each, so ticks can run one out and Previous can restart one.
const QUEUE = [
  at('a', 'F1', 100, 104),
  at('b', 'F1', 104, 108),
  at('c', 'F1', 108, 112),
  at('d', 'F2', 50, 54),
  at('e', 'F3', 200, 204),
];

function generate(r: Rng) {
  const ops: Op[] = Array.from({ length: r.int(1, 20) }, (): Op => {
    const kind = r.pick([
      'playAt',
      'next',
      'previous',
      'toggle',
      'metadata',
      'metadata',
      'tick',
      'seek',
    ] as const);
    if (kind === 'playAt') return { op: kind, index: r.int(0, QUEUE.length - 1) };
    if (kind === 'seek') return { op: kind, offset: r.int(0, 3) };
    if (kind === 'tick') return { op: kind, times: r.int(1, 15) };
    return { op: kind };
  });
  return { first: r.int(0, QUEUE.length - 1), ops };
}

/**
 * Whatever the listener last chose is what plays once its metadata lands, at a
 * position inside it. Only the clock running past the segment's end may move
 * the player on by itself.
 */
function holdsTheChoice({ first, ops }: { first: number; ops: Op[] }) {
  const { el, store, tick } = harness(QUEUE, first);
  let chosen = store.getState().current;
  for (const step of ops) {
    if (step.op === 'metadata') {
      // Only a load that lands has a seek to check: at the end of the queue the
      // clock stops a tick past the last segment, and nothing arrives then.
      const landing = el.readyState === 0;
      el.arriveMetadata();
      const now = store.getState().current;
      if (now !== chosen) throw new Error(`metadata moved ${chosen?.id} to ${now?.id}`);
      if (landing && (el.currentTime < chosen!.startSec! || el.currentTime > chosen!.endSec!))
        throw new Error(`${chosen!.id} is at ${el.currentTime}`);
    } else if (step.op === 'tick') {
      for (let i = 0; i < step.times; i++) {
        const runsOut = el.readyState > 0 && !el.paused && el.currentTime + 0.1 >= chosen!.endSec!;
        tick();
        const now = store.getState().current;
        if (now === chosen) continue;
        if (!runsOut) throw new Error(`a tick moved ${chosen?.id} to ${now?.id} early`);
        chosen = now;
      }
    } else if (step.op === 'seek') {
      // A scrub inside what is chosen, loaded or not.
      store.getState().seek(chosen!.startSec! + step.offset);
    } else {
      if (step.op === 'playAt') store.getState().playAt(step.index);
      else store.getState()[step.op]();
      chosen = store.getState().current;
    }
  }
}

describe('web audio driver under any sequence of presses', () => {
  // Found the leftover `loadedmetadata` seek above from random presses. Its
  // smallest case at seed 1: on d, playAt(c), Next before c's metadata, then
  // d's metadata lands and c's seek (108, past d's end) skips d to e.
  it('plays what the listener last chose', () => {
    check(generate, holdsTheChoice, {
      shrink: (value) => shrinkArray(value.ops).map((ops) => ({ ...value, ops })),
    });
  });
});
