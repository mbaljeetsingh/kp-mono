import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import type { Playable } from '@kp/core';

import type { AudioDriver } from './driver';
import { memoryStorage } from './memory-storage';
import { createPlayerStore } from './store';

/** Records what the store asked for, so intent can be asserted without sound. */
function fakeDriver() {
  const calls: string[] = [];
  const driver: AudioDriver = {
    load: (url, at, _, again) => calls.push(`load ${url}@${at}${again ? ' again' : ''}`),
    play: () => calls.push('play'),
    pause: () => calls.push('pause'),
    seek: (s) => calls.push(`seek ${s}`),
  };
  return { driver, calls };
}

const segment = (id: string, start: number, end: number): Playable => ({
  id,
  title: id,
  url: `https://x/${id}.mp3`,
  startSec: start,
  endSec: end,
});

const whole = (id: string): Playable => ({ id, title: id, url: `https://x/${id}.mp3` });

let store: ReturnType<typeof createPlayerStore>;
let fake: ReturnType<typeof fakeDriver>;

beforeEach(() => {
  fake = fakeDriver();
  store = createPlayerStore({ storage: memoryStorage() });
  store.getState().attach(fake.driver);
});

describe('swapCurrent', () => {
  it('puts the other recording in place, so what was next stays next', () => {
    store.getState().playList([segment('a', 0, 10), segment('b', 0, 10), segment('c', 0, 10)], 1);
    store.getState().swapCurrent(segment('b2', 50, 60));
    expect(store.getState().items.map((i) => i.id)).toEqual(['a', 'b2', 'c']);
    expect(store.getState().index).toBe(1);
    expect(store.getState().current?.id).toBe('b2');
    expect(fake.calls.at(-2)).toBe('load https://x/b2.mp3@50');
  });

  it('does not leave the recording queued a second time', () => {
    store.getState().playList([segment('a', 0, 10), segment('b', 0, 10), segment('c', 0, 10)], 0);
    store.getState().swapCurrent(segment('b', 0, 10));
    expect(store.getState().items.map((i) => i.id)).toEqual(['b', 'c']);
    expect(store.getState().index).toBe(0);
  });

  it('plays it outright with nothing loaded', () => {
    store.getState().swapCurrent(segment('a', 0, 10));
    expect(store.getState().current?.id).toBe('a');
  });
});

describe('playFrom', () => {
  const status = (position: number, playing: boolean) =>
    store.getState().onStatus({ position, duration: 100, playing });

  it('moves there and leaves a playing shabad playing', () => {
    store.getState().play(segment('a', 0, 100));
    status(5, true);
    fake.calls.length = 0;
    store.getState().playFrom(40);
    expect(fake.calls).toEqual(['seek 40']);
    expect(store.getState().position).toBe(40);
  });

  it('starts a paused one', () => {
    store.getState().play(segment('a', 0, 100));
    status(5, true);
    store.getState().toggle();
    fake.calls.length = 0;
    store.getState().playFrom(40);
    expect(fake.calls).toEqual(['seek 40', 'play']);
  });

  it('loads one that failed again, at the moment pressed', () => {
    store.getState().play(segment('a', 0, 100));
    store.getState().onStatus({ position: 0, duration: 0, playing: false, failed: true });
    fake.calls.length = 0;
    store.getState().playFrom(40);
    expect(fake.calls).toEqual(['seek 40', 'load https://x/a.mp3@40 again', 'play']);
    expect(store.getState()).toMatchObject({ position: 40, starting: 'a', failed: null });
  });

  it('counts as the last press, whether or not something was playing', () => {
    store.getState().play(segment('a', 0, 100));
    status(5, true);
    const isLatest = store.getState().ask();
    store.getState().playFrom(40);
    expect(isLatest()).toBe(false);
  });

  it('does not give up on one still connecting', () => {
    store.getState().play(segment('a', 0, 100));
    fake.calls.length = 0;
    store.getState().playFrom(40);
    expect(fake.calls).toEqual(['seek 40']);
    expect(store.getState().starting).toBe('a');
  });
});

describe('recently played', () => {
  it('remembers what starts, latest first, across a restart', async () => {
    const storage = memoryStorage();
    const first = createPlayerStore({ storage });
    await first.getState().hydrate();
    first.getState().play(segment('a', 0, 10));
    first.getState().play(segment('b', 0, 10));
    expect(first.getState().recentIds).toEqual(['b', 'a']);

    const second = createPlayerStore({ storage });
    await second.getState().hydrate();
    expect(second.getState().recentIds).toEqual(['b', 'a']);
  });

  it('keeps the saved list when a play starts before storage is read', async () => {
    const storage = memoryStorage();
    await storage.setItem('kp:recent', JSON.stringify(['old']));
    const early = createPlayerStore({ storage });
    early.getState().play(segment('a', 0, 10));
    expect(await storage.getItem('kp:recent')).toBe(JSON.stringify(['old']));

    await early.getState().hydrate();
    expect(early.getState().recentIds).toEqual(['a', 'old']);
    expect(await storage.getItem('kp:recent')).toBe(JSON.stringify(['a', 'old']));
  });

  it('counts a shared link once it is played, not when it is cued', () => {
    store.getState().cue(segment('a', 0, 10), 0);
    expect(store.getState().recentIds).toEqual([]);
    store.getState().toggle();
    expect(store.getState().recentIds).toEqual(['a']);
  });
});

describe('play', () => {
  it('starts a segment at its own offset, not the file`s', () => {
    store.getState().play(segment('a', 2530, 2575));
    expect(fake.calls).toEqual(['load https://x/a.mp3@2530', 'play']);
    expect(store.getState().current?.id).toBe('a');
  });

  it('replaces the queue by default and appends when told not to', () => {
    store.getState().play(whole('a'));
    store.getState().play(whole('b'), false);
    expect(store.getState().items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(store.getState().index).toBe(1);
  });
});

describe('segment end', () => {
  it('advances the queue itself — no driver reports `ended` mid-file', () => {
    store.getState().play(segment('a', 60, 105));
    store.getState().addToQueue(segment('b', 200, 240));
    fake.calls.length = 0;

    store.getState().onStatus({ position: 105, duration: 372, playing: true });

    expect(fake.calls).toContain('load https://x/b.mp3@200');
    expect(store.getState().current?.id).toBe('b');
  });

  it('does not advance before the boundary', () => {
    store.getState().play(segment('a', 60, 105));
    store.getState().addToQueue(segment('b', 200, 240));
    fake.calls.length = 0;

    store.getState().onStatus({ position: 104.9, duration: 372, playing: true });

    expect(fake.calls).toEqual([]);
    expect(store.getState().current?.id).toBe('a');
  });

  it('restarts the segment under repeat-one', () => {
    store.getState().play(segment('a', 60, 105));
    store.getState().cycleRepeat(); // all
    store.getState().cycleRepeat(); // one
    store.getState().onStatus({ position: 70, duration: 372, playing: true });
    fake.calls.length = 0;

    store.getState().onStatus({ position: 105, duration: 372, playing: true });

    expect(fake.calls).toContain('seek 60');
    expect(store.getState().current?.id).toBe('a');
  });

  it('stops at the end of a queue with nothing following', () => {
    store.getState().play(segment('a', 60, 105));
    fake.calls.length = 0;

    store.getState().onStatus({ position: 105, duration: 372, playing: true });

    expect(fake.calls).toEqual(['pause']);
    expect(store.getState().playing).toBe(false);
  });

  it('starts over when played again after its end', () => {
    store.getState().play(segment('a', 60, 105));
    store.getState().onStatus({ position: 105, duration: 372, playing: true });
    fake.calls.length = 0;

    store.getState().toggle();

    // Resumed where it stopped, the next status would only stop it again.
    expect(fake.calls).toEqual(['load https://x/a.mp3@60', 'play']);
    expect(store.getState().position).toBe(60);
  });
});

describe('ask', () => {
  const list = [segment('a', 0, 10), segment('b', 0, 10), segment('c', 0, 10)];

  it('still wants an answer while nothing else is asked for', () => {
    store.getState().playList(list, 0);
    const wanted = store.getState().ask();
    // Pausing what is on, or queueing behind it, is not asking for something else.
    store.getState().onStatus({ position: 1, duration: 100, playing: true });
    store.getState().toggle();
    store.getState().addToQueue(segment('d', 0, 10));
    expect(wanted()).toBe(true);
  });

  it('still wants it when the queue moves on by itself', () => {
    store.getState().playList(list, 0);
    const wanted = store.getState().ask();
    store.getState().onStatus({ position: 10, duration: 100, playing: true });
    expect(store.getState().current?.id).toBe('b');
    expect(wanted()).toBe(true);
  });

  it('gives way to a later press, and to the last one only', () => {
    const first = store.getState().ask();
    const second = store.getState().ask();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it.each<[string, () => void]>([
    ['a row, the same one included', () => store.getState().playList(list, 0)],
    ['the queue', () => store.getState().playAt(1)],
    ['Next', () => store.getState().next()],
    ['Play', () => store.getState().toggle()],
    ['another recording', () => store.getState().swapCurrent(segment('a2', 0, 10))],
    ['a shared link', () => store.getState().cue(segment('z', 0, 10), 5)],
  ])('gives way to what the listener puts on: %s', (_name, press) => {
    store.getState().playList(list, 0);
    store.getState().onStatus({ position: 1, duration: 100, playing: false });
    // Only what it is asked over is under test, not the press that got here.
    store.setState({ starting: null });
    const wanted = store.getState().ask();
    press();
    expect(wanted()).toBe(false);
  });
});

describe('previous', () => {
  it('restarts the current segment when underway', () => {
    store.getState().play(segment('a', 60, 105));
    store.getState().onStatus({ position: 90, duration: 372, playing: true });
    fake.calls.length = 0;

    store.getState().previous();

    expect(fake.calls).toContain('seek 60');
  });

  it('steps back when pressed near the segment start', () => {
    store.getState().play(whole('a'));
    store.getState().addToQueue(whole('b'));
    store.getState().playAt(1);
    store.getState().onStatus({ position: 1, duration: 372, playing: true });
    fake.calls.length = 0;

    store.getState().previous();

    expect(fake.calls).toContain('load https://x/a.mp3@0');
  });
});

describe('resume positions', () => {
  it('remembers a mid-file position for whole-file playback', async () => {
    const storage = memoryStorage();
    const s = createPlayerStore({ storage });
    s.getState().attach(fake.driver);
    s.getState().play(whole('a'));

    s.getState().onStatus({ position: 600, duration: 4200, playing: true });

    expect(await storage.getItem('kp:resume')).toContain('600');
  });

  it('never remembers a segment, which always starts at its own offset', async () => {
    const storage = memoryStorage();
    const s = createPlayerStore({ storage });
    s.getState().attach(fake.driver);
    s.getState().play(segment('a', 60, 105));

    s.getState().onStatus({ position: 90, duration: 372, playing: true });

    expect(await storage.getItem('kp:resume')).toBeNull();
  });
});

describe('hydrate', () => {
  it('restores the queue but never starts playing', async () => {
    const storage = memoryStorage({
      'kp:queue': JSON.stringify({ items: [whole('a'), whole('b')], index: 1 }),
      'kp:repeat': 'all',
    });
    const s = createPlayerStore({ storage });
    s.getState().attach(fake.driver);

    await s.getState().hydrate();

    expect(s.getState().current?.id).toBe('b');
    expect(s.getState().repeat).toBe('all');
    expect(s.getState().playing).toBe(false);
    expect(fake.calls).not.toContain('play');
  });

  it('treats a corrupt queue as an empty one', async () => {
    const s = createPlayerStore({ storage: memoryStorage({ 'kp:queue': '{oh no' }) });
    s.getState().attach(fake.driver);
    await s.getState().hydrate();
    expect(s.getState().items).toEqual([]);
  });

  it('does not restore over something cued while storage was being read', async () => {
    const storage = memoryStorage({
      'kp:queue': JSON.stringify({ items: [whole('old')], index: 0 }),
      'kp:repeat': 'all',
    });
    const s = createPlayerStore({ storage });
    s.getState().attach(fake.driver);

    const pending = s.getState().hydrate();
    s.getState().cue(segment('linked', 60, 105), 90);
    await pending;

    expect(s.getState().current?.id).toBe('linked');
    expect(s.getState().position).toBe(90);
    expect(s.getState().repeat).toBe('all');
    expect(fake.calls).not.toContain('load https://x/old.mp3@0');
  });
});

describe('starting', () => {
  it('stops when the listener pauses during a skip', () => {
    store.getState().play(whole('a'));
    store.getState().onStatus({ position: 1, duration: 10, playing: true });
    store.getState().play(whole('b'));
    store.getState().toggle();
    expect(store.getState().playing).toBe(false);
    expect(store.getState().starting).toBeNull();
  });

  it('runs while a cued item is resumed, until it plays', () => {
    store.getState().cue(whole('a'), 5);
    store.getState().toggle();
    expect(store.getState().starting).toBe('a');
    store.getState().onStatus({ position: 5, duration: 10, playing: true });
    expect(store.getState().starting).toBeNull();
  });

  it('gives up when tapped again while connecting', () => {
    vi.useFakeTimers();
    try {
      store.getState().play(whole('a'));
      store.getState().toggle();
      expect(store.getState().starting).toBeNull();
      // And nothing starts it again once the starting timeout has run out.
      store.getState().onStatus({ position: 0, duration: 0, playing: false });
      vi.advanceTimersByTime(15_000);
      expect(fake.calls).toEqual(['load https://x/a.mp3@0', 'play', 'pause']);
      expect(store.getState().starting).toBeNull();
      expect(store.getState().playing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reconnects a paused broadcast rather than resuming its old buffer', () => {
    const live = { ...whole('live'), isLive: true };
    store.getState().play(live);
    store.getState().onStatus({ position: 1, duration: 0, playing: true });
    store.getState().toggle();
    store.getState().onStatus({ position: 1, duration: 0, playing: false });
    fake.calls.length = 0;
    store.getState().toggle();
    expect(fake.calls).toEqual(['load https://x/live.mp3@0', 'play']);
    expect(store.getState().starting).toBe('live');
  });

  it('stops when the item being started is cued instead', () => {
    store.getState().play(whole('a'));
    store.getState().cue(whole('a'), 5);
    expect(store.getState().starting).toBeNull();
  });

  it('gives up on a file that never plays, so the button stops spinning', () => {
    vi.useFakeTimers();
    try {
      store.getState().play(whole('a'));
      expect(store.getState().starting).toBe('a');
      vi.advanceTimersByTime(15_000);
      expect(store.getState().starting).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not let the last attempt end the next one early', () => {
    vi.useFakeTimers();
    try {
      store.getState().play(whole('a'));
      vi.advanceTimersByTime(10_000);
      store.getState().play(whole('b'));
      vi.advanceTimersByTime(10_000);
      expect(store.getState().starting).toBe('b');
      vi.advanceTimersByTime(5_000);
      expect(store.getState().starting).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('cue', () => {
  it('loads the item at the given position without playing it', () => {
    store.getState().cue(segment('a', 60, 105), 90);
    expect(fake.calls).toEqual(['pause', 'load https://x/a.mp3@90']);
    expect(store.getState().current?.id).toBe('a');
    expect(store.getState().position).toBe(90);
    expect(store.getState().playing).toBe(false);
    expect(store.getState().starting).toBeNull();
  });

  it('replaces the queue, and toggle then plays from where it was cued', () => {
    store.getState().play(whole('x'));
    store.getState().cue(segment('a', 60, 105), 90);
    expect(store.getState().items.map((i) => i.id)).toEqual(['a']);
    fake.calls.length = 0;

    store.getState().toggle();

    expect(fake.calls).toEqual(['play']);
  });
});

describe('queue edits', () => {
  it('keeps the cursor on the same item when something above it is removed', () => {
    store.getState().play(whole('a'));
    store.getState().addToQueue(whole('b'));
    store.getState().addToQueue(whole('c'));
    store.getState().playAt(2);

    store.getState().removeAt(0);

    expect(store.getState().index).toBe(1);
    expect(store.getState().current?.id).toBe('c');
  });

  it('drops line timings when persisting, so a stale alignment cannot be pinned', async () => {
    const storage = memoryStorage();
    const s = createPlayerStore({ storage });
    s.getState().attach(fake.driver);
    s.getState().addToQueue({ ...whole('a'), lineTimings: [{ verse_id: 1, start: 0, end: 2 }] });

    expect(await storage.getItem('kp:queue')).not.toContain('lineTimings');
  });
});

describe('reannounce', () => {
  it('tells the lock screen about artwork drawn since, and reloads nothing', () => {
    let art: string | undefined;
    const announced: (string | undefined)[] = [];
    const s = createPlayerStore({ storage: memoryStorage(), artworkUrl: () => art });
    s.getState().attach({ ...fake.driver, announce: (now) => announced.push(now.artworkUrl) });
    s.getState().play(whole('a'));
    fake.calls.length = 0;

    art = 'file://tile.png';
    s.getState().reannounce();
    expect(announced).toEqual(['file://tile.png']);
    expect(fake.calls).toEqual([]);
  });

  it('does nothing with nothing playing, or a driver that cannot announce', () => {
    store.getState().reannounce();
    store.getState().play(whole('a'));
    fake.calls.length = 0;
    store.getState().reannounce();
    expect(fake.calls).toEqual([]);
  });
});

describe('canPlay', () => {
  const a = segment('a', 0, 10);
  const b = segment('b', 0, 10);
  const c = segment('c', 0, 10);

  function offlineWith(...kept: string[]) {
    const fake = fakeDriver();
    const offline = createPlayerStore({
      storage: memoryStorage(),
      canPlay: (item) => kept.includes(item.id),
    });
    offline.getState().attach(fake.driver);
    return { offline, fake };
  }

  it('starts nothing and leaves the queue alone for an item it cannot play', () => {
    const { offline, fake } = offlineWith('a');
    offline.getState().playList([a, b], 0);
    fake.calls.length = 0;
    offline.getState().playList([b, c], 0);
    offline.getState().play(b);
    expect(fake.calls).toEqual([]);
    expect(offline.getState().current).toBe(a);
    expect(offline.getState().items).toEqual([a, b]);
  });

  it('skips forward past what it cannot play', () => {
    const { offline } = offlineWith('a', 'c');
    offline.getState().playList([a, b, c], 0);
    offline.getState().next();
    expect(offline.getState().current).toBe(c);
    expect(offline.getState().index).toBe(2);
  });

  it('skips backward past what it cannot play', () => {
    const { offline } = offlineWith('a', 'c');
    offline.getState().playList([a, b, c], 2);
    offline.getState().previous();
    expect(offline.getState().current).toBe(a);
  });

  it('keeps playing when Next finds nothing it can play', () => {
    const { offline, fake } = offlineWith('a');
    offline.getState().playList([a, b], 0);
    offline.getState().next();
    expect(offline.getState().current).toBe(a);
    expect(fake.calls).not.toContain('pause');
  });

  it('stops when the item runs out and nothing further along can play', () => {
    const { offline, fake } = offlineWith('a');
    offline.getState().playList([a, b], 0);
    offline.getState().onStatus({ position: 10, duration: 100, playing: true });
    expect(offline.getState().current).toBe(a);
    expect(fake.calls.at(-1)).toBe('pause');
  });
});

describe('setRecent', () => {
  it('replaces the list and survives a reload', async () => {
    const storage = memoryStorage();
    const first = createPlayerStore({ storage });
    await first.getState().hydrate();
    expect(first.getState().recentReady).toBe(true);
    first.getState().setRecent(['x', 'y']);

    const second = createPlayerStore({ storage });
    expect(second.getState().recentReady).toBe(false);
    await second.getState().hydrate();
    expect(second.getState().recentIds).toEqual(['x', 'y']);
  });
});

describe('shuffle', () => {
  const list = ['a', 'b', 'c', 'd', 'e'].map(whole);
  const ids = (items: Playable[]) => items.map((item) => item.id);

  function playing(index = 2) {
    const store = createPlayerStore({ storage: memoryStorage() });
    const { driver, calls } = fakeDriver();
    store.getState().attach(driver);
    store.getState().playList(list, index);
    calls.length = 0;
    return { store, calls };
  }

  it('reorders what is to come, without touching the audio or what is behind', () => {
    const { store, calls } = playing(1);
    store.getState().toggleShuffle();
    const s = store.getState();
    expect(s.current?.id).toBe('b');
    expect(s.index).toBe(1);
    expect(ids(s.items).slice(0, 2)).toEqual(['a', 'b']);
    expect(ids(s.items).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(calls).toEqual([]);
  });

  it('adds random shabads behind the list, without touching the audio', () => {
    const { store, calls } = playing(4);
    const before = ids(store.getState().items);
    store.getState().addRandomToQueue([
      { ...store.getState().items[0]!, id: 'z' },
      { ...store.getState().items[4]!, id: 'e' },
    ]);
    const s = store.getState();
    expect(s.current?.id).toBe('e');
    expect(s.index).toBe(4);
    expect(ids(s.items)).toEqual([...before, 'z']);
    expect(calls).toEqual([]);
  });

  it('can still be turned off once the list has shrunk', () => {
    const { store } = playing(0);
    store.getState().toggleShuffle();
    while (store.getState().items.length > 1) store.getState().removeAt(1);
    store.getState().toggleShuffle();
    expect(store.getState().shuffleOrder).toBeNull();
  });

  it('puts the order back when turned off', () => {
    const { store, calls } = playing();
    store.getState().toggleShuffle();
    store.getState().next();
    const playingNow = store.getState().current?.id;
    calls.length = 0;
    store.getState().toggleShuffle();
    const s = store.getState();
    expect(ids(s.items)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(s.items[s.index]?.id).toBe(playingNow);
    expect(s.shuffleOrder).toBeNull();
    expect(calls).toEqual([]);
  });

  it('leaves a list of one, the last item and a broadcast alone', () => {
    const atEnd = playing(4).store;
    atEnd.getState().toggleShuffle();
    expect(atEnd.getState().shuffleOrder).toBeNull();

    const store = createPlayerStore({ storage: memoryStorage() });
    store.getState().play(whole('a'));
    store.getState().toggleShuffle();
    expect(store.getState().shuffleOrder).toBeNull();

    const live = { ...whole('live'), isLive: true };
    store.getState().playList([live, whole('b')], 0);
    store.getState().toggleShuffle();
    expect(store.getState().shuffleOrder).toBeNull();
  });

  it('ends when a new list starts', () => {
    const { store } = playing();
    store.getState().toggleShuffle();
    store.getState().playList(list, 0);
    expect(store.getState().shuffleOrder).toBeNull();
    expect(ids(store.getState().items)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it("keeps a swapped recording in the old one's place in the order", () => {
    const { store } = playing();
    store.getState().toggleShuffle();
    store.getState().swapCurrent(whole('c2'));
    store.getState().toggleShuffle();
    expect(ids(store.getState().items)).toEqual(['a', 'b', 'c2', 'd', 'e']);
  });

  it('survives a restart', async () => {
    const storage = memoryStorage();
    const first = createPlayerStore({ storage });
    first.getState().playList(list, 2);
    first.getState().toggleShuffle();
    const order = ids(first.getState().items);

    const second = createPlayerStore({ storage });
    await second.getState().hydrate();
    expect(ids(second.getState().items)).toEqual(order);
    second.getState().toggleShuffle();
    expect(ids(second.getState().items)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(second.getState().current?.id).toBe('c');
  });
});

describe('quick listen', () => {
  /** 100 to 400 s of its file, opening on a line sung from 110 to 140. */
  const shabad = (id: string): Playable => ({
    ...segment(id, 100, 400),
    lineTimings: [
      { verse_id: 1, start: 110, end: 140 },
      { verse_id: 2, start: 140, end: 170 },
    ],
  });
  const lineEnds = (s = store) =>
    s.getState().onStatus({ position: 140, duration: 4200, playing: true });

  it('plays the first line of each, then stops with the last one whole again', () => {
    store.getState().quickListen([shabad('a'), shabad('b')]);
    expect(fake.calls).toEqual(['load https://x/a.mp3@108.5', 'play']);
    expect(store.getState().quick).toEqual({ heard: [shabad('a')], done: false });

    lineEnds();
    expect(fake.calls.at(-2)).toBe('load https://x/b.mp3@108.5');
    expect(store.getState().quick).toEqual({ heard: [shabad('a'), shabad('b')], done: false });
    fake.calls.length = 0;

    lineEnds();
    const s = store.getState();
    expect(s.playing).toBe(false);
    expect(s.quick).toEqual({ heard: [shabad('a'), shabad('b')], done: true });
    expect(s.current).toEqual(shabad('b'));
    expect(s.items).toEqual([shabad('b')]);
    // From the beginning, not from where its line ended.
    expect(fake.calls).toEqual(['pause', 'load https://x/b.mp3@100']);
    expect(s.position).toBe(100);
  });

  it('plays the last one in full after it, and that counts', () => {
    store.getState().quickListen([shabad('a'), shabad('b')]);
    lineEnds();
    lineEnds();
    expect(store.getState().recentIds).toEqual([]);
    fake.calls.length = 0;

    store.getState().toggle();

    expect(fake.calls).toEqual(['play']);
    expect(store.getState().recentIds).toEqual(['b']);
    expect(store.getState().quick?.done).toBe(true);
  });

  it('ends on Next at the last line too, and on neither repeat', () => {
    store.getState().cycleRepeat(); // all
    store.getState().quickListen([shabad('a'), shabad('b')]);
    store.getState().next();
    store.getState().next();
    expect(store.getState().quick).toEqual({ heard: [shabad('a'), shabad('b')], done: true });

    store.getState().cycleRepeat(); // one
    store.getState().quickListen([shabad('a')]);
    lineEnds();
    expect(store.getState().quick?.done).toBe(true);
    expect(store.getState().repeat).toBe('one');
  });

  it('leaves the repeat setting alone while a line plays', () => {
    store.getState().quickListen([shabad('a')]);
    store.getState().cycleRepeat();
    expect(store.getState().repeat).toBe('off');
  });

  it('lists what was heard, once each, whatever was jumped over or taken out', () => {
    const ids = () => store.getState().quick?.heard.map((item) => item.id);
    const lines = ['a', 'b', 'c', 'd', 'e'].map(shabad);
    store.getState().quickListen(lines);
    store.getState().playAt(3);
    store.getState().playInFull();
    expect(ids()).toEqual(['a', 'd']);

    store.getState().quickListen(lines);
    store.getState().removeAt(1);
    store.getState().removeAt(1);
    lineEnds();
    store.getState().previous();
    store.getState().next();
    lineEnds();
    lineEnds();
    expect(store.getState().quick?.done).toBe(true);
    expect(ids()).toEqual(['a', 'd', 'e']);
  });

  it('leaves out a shabad with no line worth playing, and does nothing with none', () => {
    store.getState().quickListen([segment('untimed', 0, 100), shabad('a')]);
    expect(store.getState().items.map((i) => i.id)).toEqual(['a']);

    const playing = store.getState();
    fake.calls.length = 0;
    store.getState().quickListen([segment('untimed', 0, 100)]);
    expect(store.getState()).toBe(playing);
    expect(fake.calls).toEqual([]);
  });

  it('is not listening: recently played and the saved queue are as they were', async () => {
    const storage = memoryStorage();
    const s = createPlayerStore({ storage });
    s.getState().attach(fake.driver);
    await s.getState().hydrate();
    s.getState().playList([segment('x', 0, 10), segment('y', 0, 10)], 1);
    const saved = await storage.getItem('kp:queue');

    s.getState().quickListen([shabad('a'), shabad('b')]);
    s.getState().next();
    expect(s.getState().recentIds).toEqual(['y']);
    expect(await storage.getItem('kp:queue')).toBe(saved);
  });

  it('plays one in full from the same moment, and that counts', async () => {
    const storage = memoryStorage();
    const announced: unknown[] = [];
    const s = createPlayerStore({ storage });
    s.getState().attach({ ...fake.driver, announce: (now) => announced.push(now) });
    await s.getState().hydrate();
    s.getState().quickListen([shabad('a'), shabad('b'), shabad('c')]);
    s.getState().next();
    s.getState().onStatus({ position: 120, duration: 4200, playing: true });
    fake.calls.length = 0;

    s.getState().playInFull();
    const now = s.getState();
    // Nothing loads and nothing seeks: the file is the same one.
    expect(fake.calls).toEqual([]);
    expect(now).toMatchObject({ current: shabad('b'), position: 120, playing: true, index: 0 });
    expect(now.items).toEqual([shabad('b')]);
    expect(now.quick).toEqual({ heard: [shabad('a'), shabad('b')], done: true });
    expect(now.recentIds).toEqual(['b']);
    expect(await storage.getItem('kp:recent')).toBe(JSON.stringify(['b']));
    expect(await storage.getItem('kp:queue')).toContain('"startSec":100');
    // The lock screen was drawing the line's length.
    expect(announced).toEqual([
      expect.objectContaining({ segment: { start: 100, end: 400 }, whole: undefined }),
    ]);

    // Past the line's end it is the shabad playing on.
    lineEnds(s);
    expect(s.getState().playing).toBe(true);
    expect(fake.calls).toEqual([]);
  });

  it('starts one played in full from a pause', () => {
    store.getState().quickListen([shabad('a')]);
    store.getState().onStatus({ position: 120, duration: 4200, playing: true });
    store.getState().toggle();
    fake.calls.length = 0;
    store.getState().playInFull();
    expect(fake.calls).toEqual(['play']);
    expect(store.getState().starting).toBe('a');
  });

  it('loads the shabad for Play in full when its line would not load', () => {
    store.getState().quickListen([shabad('a')]);
    const { position } = store.getState();
    store.getState().onStatus({ position: 0, duration: 0, playing: false, failed: true });
    fake.calls.length = 0;
    store.getState().playInFull();
    expect(fake.calls).toEqual([`load https://x/a.mp3@${position} again`, 'play']);
    expect(store.getState()).toMatchObject({ starting: 'a', failed: null });
  });

  it('stops a line when the page closes, and leaves a whole shabad playing', () => {
    store.getState().quickListen([shabad('a'), shabad('b')]);
    fake.calls.length = 0;
    store.getState().leaveQuickListen();
    expect(fake.calls).toEqual(['pause', 'load https://x/a.mp3@100']);
    expect(store.getState()).toMatchObject({ quick: null, playing: false, current: shabad('a') });

    store.getState().quickListen([shabad('a'), shabad('b')]);
    store.getState().playInFull();
    fake.calls.length = 0;
    store.getState().leaveQuickListen();
    expect(fake.calls).toEqual([]);
    expect(store.getState()).toMatchObject({ quick: null, current: shabad('a') });
  });

  it('keeps its list while the rows are played, and gives way to anything else before that', () => {
    store.getState().quickListen([shabad('a'), shabad('b')]);
    store.getState().next();
    store.getState().next();
    store.getState().playList([...store.getState().quick!.heard], 0);
    expect(store.getState().quick?.done).toBe(true);

    store.getState().quickListen([shabad('a'), shabad('b')]);
    store.getState().swapCurrent(shabad('z'));
    expect(store.getState().quick).toBeNull();
    expect(store.getState().items).toEqual([shabad('z')]);
  });
});

describe('a load that comes to nothing', () => {
  const failed = { position: 0, duration: 0, playing: false, failed: true };
  const playing = (position: number) => ({ position, duration: 4000, playing: true });

  it('stops the spinner and says so', () => {
    store.getState().play(segment('a', 600, 900));
    store.getState().onStatus(failed);
    expect(store.getState()).toMatchObject({ starting: null, playing: false, failed: 'a' });
  });

  it('loads again on Play, from where it was', () => {
    store.getState().play(segment('a', 600, 900));
    store.getState().onStatus(playing(700));
    store.getState().onStatus(failed);
    // What the dead source goes on to report is not where the listener was.
    store.getState().onStatus({ position: 0, duration: 0, playing: false });
    expect(store.getState().position).toBe(700);

    store.getState().toggle();
    expect(fake.calls.slice(-2)).toEqual(['load https://x/a.mp3@700 again', 'play']);
    expect(store.getState()).toMatchObject({ starting: 'a', failed: null });

    store.getState().onStatus(playing(701));
    store.getState().toggle();
    store.getState().toggle();
    // Loaded now, so resuming does not fetch it a third time.
    expect(fake.calls.slice(-2)).toEqual(['pause', 'play']);
  });

  it('does not run on through the queue', () => {
    store.getState().playList([segment('a', 0, 10), segment('b', 0, 10)], 0);
    store.getState().onStatus(failed);
    expect(store.getState().current?.id).toBe('a');
  });

  it('is forgotten when something else starts', () => {
    store.getState().playList([segment('a', 0, 10), segment('b', 0, 10)], 0);
    store.getState().onStatus(failed);
    store.getState().next();
    expect(store.getState()).toMatchObject({ starting: 'b', failed: null });
  });

  it('says so when nothing arrives in time, and takes it back if it was only slow', () => {
    vi.useFakeTimers();
    try {
      store.getState().play(segment('a', 600, 900));
      vi.advanceTimersByTime(15_000);
      expect(store.getState()).toMatchObject({ starting: null, failed: 'a', position: 600 });
      store.getState().onStatus(playing(600));
      expect(store.getState()).toMatchObject({ playing: true, failed: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells the driver to fetch again when a paused file never comes back', () => {
    vi.useFakeTimers();
    try {
      store.getState().play(segment('a', 600, 900));
      store.getState().onStatus(playing(700));
      store.getState().toggle();
      store.getState().toggle();
      vi.advanceTimersByTime(15_000);
      expect(store.getState().failed).toBe('a');
      store.getState().toggle();
      expect(fake.calls.slice(-2)).toEqual(['load https://x/a.mp3@700 again', 'play']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is quiet about a restored queue, but still loads it again when asked', async () => {
    const storage = memoryStorage();
    const item = segment('a', 600, 900);
    await storage.setItem('kp:queue', JSON.stringify({ items: [item], index: 0 }));
    const restored = createPlayerStore({ storage });
    restored.getState().attach(fake.driver);
    await restored.getState().hydrate();
    const load = 'load https://x/a.mp3@600';
    expect(fake.calls).toEqual([load]);

    restored.getState().onStatus(failed);
    expect(restored.getState().failed).toBeNull();
    restored.getState().toggle();
    expect(fake.calls).toEqual([load, `${load} again`, 'play']);
  });
});
