/**
 * The player, as state plus intent.
 *
 * Zustand rather than React Context, deliberately. `usePlayer.ts` uses
 * module-level Vue refs because there is exactly one audio element app-wide,
 * and the naive port of that is Context — which re-renders every consumer on
 * any change. At a 100ms status interval that is the whole subtree, ten times
 * a second, forever. A store with selector subscriptions keeps it to the seek
 * bar and the lyrics panel.
 *
 * Every rule worth arguing about — what follows this item, where a segment
 * ends, whether a position is worth remembering — lives in @kp/core as a pure
 * function. This file decides nothing; it carries decisions out.
 */
import {
  excerpt,
  hasReachedEnd,
  inFull,
  isExcerpt,
  onEnded,
  onNext,
  onPrevious,
  mergeRecent,
  parseRecentIds,
  parseRepeatMode,
  canShuffle,
  newToQueue,
  segmentStart,
  shuffledQueue,
  unshuffledQueue,
  shouldRememberResume,
  startPositionFor,
  elapsedIn,
  nextRepeatMode,
  withRecent,
  type Playable,
  type QueueState,
  type RepeatMode,
} from '@kp/core';
import { createStore } from 'zustand/vanilla';

import type { AudioDriver, DriverStatus, NowPlaying, PlayerStorage } from './driver';

const QUEUE_KEY = 'kp:queue';
const REPEAT_KEY = 'kp:repeat';
const RESUME_KEY = 'kp:resume';
const RECENT_KEY = 'kp:recent';
/**
 * What `failed` says, in a bar and over a full player's transport. Not whose fault it
 * is: from here SGPC's server and the listener's own connection look the same.
 */
export const LOAD_FAILED = 'Couldn’t load';
export const LOAD_FAILED_RETRY = `${LOAD_FAILED}. Press Play to try again.`;

/** As long as the mobile driver lets a load settle before giving up on it. */
const STARTING_TIMEOUT_MS = 15_000;

// Every runtime this runs in has timers; this package compiles against neither
// the DOM's types nor Node's, so it says which two it uses.
declare function setTimeout(callback: () => void, ms: number): unknown;
declare function clearTimeout(id: unknown): void;

/**
 * A Quick listen, for the page that shows it: what has been heard, which is its
 * closing list, and whether it has stopped. The lines themselves are the queue
 * while it runs.
 */
export interface QuickListen {
  /** The shabads whose lines have played, whole, in the order they were heard. */
  heard: readonly Playable[];
  done: boolean;
}

export interface PlayerState {
  current: Playable | null;
  items: Playable[];
  index: number;
  repeat: RepeatMode;
  /** The list's ids in their order before shuffling; null when it is not shuffled. */
  shuffleOrder: readonly string[] | null;
  playing: boolean;
  /** Absolute seconds on the file's clock. Segment-relative views derive. */
  position: number;
  duration: number;
  /** True between asking for an item and the driver reporting it playing. */
  starting: string | null;
  /**
   * What was asked for and would not load, until it plays or something else is
   * asked for. Not set for a queue restored at launch, which nobody pressed.
   */
  failed: string | null;
  /** Renditions played on this device, latest first. See @kp/core's recent.ts. */
  recentIds: readonly string[];
  /** Storage has been read, so `recentIds` is the whole list and not just this session's. */
  recentReady: boolean;
  /** The Quick listen on screen, running or finished. Null when there is none. */
  quick: QuickListen | null;

  attach(driver: AudioDriver): void;
  hydrate(): Promise<void>;

  /** Called by the driver on its own interval. */
  onStatus(status: DriverStatus): void;

  play(item: Playable, replaceQueue?: boolean): void;
  /**
   * Load one item as the whole queue, parked at `at` (file seconds), and do
   * not start it — what a shared link does, since browsers block autoplay.
   */
  cue(item: Playable, at: number): void;
  /** Load a whole shelf as the queue and start at one of its rows. */
  playList(items: Playable[], index: number): void;
  playAt(index: number): void;
  /**
   * Another recording of what is playing, in its place. A different voice for
   * the same shabad is not a change of plan: what was next stays next.
   */
  swapCurrent(item: Playable): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  /** Seek, and start if paused: for a press that asks to hear that moment, not to move to it. */
  playFrom(seconds: number): void;
  addToQueue(item: Playable): void;
  /** Random shabads behind what is queued, leaving what is playing alone. */
  addRandomToQueue(rows: readonly Playable[]): void;
  removeAt(index: number): void;
  clearQueue(): void;
  cycleRepeat(): void;
  /** Shuffle what is still to come without touching what is playing, or put the order back. */
  toggleShuffle(): void;
  /** The whole recent list, as an account's sync settled it. */
  setRecent(ids: readonly string[]): void;
  /**
   * Play the first line of each of these, one after another, then stop. A shabad
   * with no line to play is left out. See @kp/core's quick-listen.ts.
   */
  quickListen(shabads: readonly Playable[]): void;
  /** Carry on with the shabad whose line is playing, from the same moment. */
  playInFull(): void;
  /**
   * The page closed. A line still playing stops, and its shabad stays loaded whole,
   * from the beginning: nothing outside that page should have to know what a line is.
   */
  leaveQuickListen(): void;
  /** Tell the lock screen again what is playing, now its artwork has been drawn. */
  reannounce(): void;
  /**
   * For a press that has to fetch what it plays. Taken at the press and asked once
   * the answer is in: false says the listener has put something on since, or pressed
   * for something else, and the last press is the one that counts.
   */
  ask(): () => boolean;
}

export interface PlayerStoreOptions {
  storage: PlayerStorage;
  /**
   * Where a rendition's artwork actually lives.
   *
   * Taken as a function because the store has no business knowing about
   * Supabase storage paths, and the two apps resolve them differently. Omitted,
   * the lock screen simply shows no art — which is what it did before any of
   * this existed.
   */
  artworkUrl?: (item: Playable) => string | undefined;
  /**
   * Whether this item can start at all, right now. Asked here because so many
   * things start one: a row, Next, the lock screen's buttons, a segment running
   * out. A phone with no connection can only play what it has downloaded, and
   * only the app knows that. Omitted, everything can.
   */
  canPlay?: (item: Playable) => boolean;
}

export function createPlayerStore({
  storage,
  artworkUrl,
  canPlay = () => true,
}: PlayerStoreOptions) {
  let driver: AudioDriver | null = null;
  let resume: Record<string, number> = {};
  // Until storage has been read, writing the recent list would replace what is
  // saved with the one play this session knows about. Hydrate writes it instead.
  let recentRead = false;
  // The driver holds a source that came to nothing, so Play has to load it again.
  // On 30 December 2026 every ragi-wise recording answered 503 for hours, and only
  // playing something else first would have brought one back once the server was.
  let dead = false;
  // What the listener asked for last, by number. See `ask`.
  let asked = 0;

  return createStore<PlayerState>()((set, get) => {
    function queueState(): QueueState {
      const s = get();
      // A repeat left on belongs to listening: ten lines, and it stops.
      const repeat = isExcerpt(s.current) ? 'off' : s.repeat;
      return { items: s.items, index: s.index, repeat };
    }

    function persistQueue() {
      const s = get();
      // Not a Quick listen: after a reload the queue from before it comes back,
      // rather than ten lines with no page around them.
      if (isExcerpt(s.current)) return;
      // Timings are dropped rather than carried: a persisted copy never
      // refreshes, so it would pin whatever the aligner had produced at queue
      // time — forever, across re-alignments.
      const items = s.items.map(({ lineTimings, ...rest }) => rest);
      void storage.setItem(
        QUEUE_KEY,
        JSON.stringify({ items, index: s.index, shuffleOrder: s.shuffleOrder })
      );
    }

    /** What the operating system should show while this item plays. */
    function nowPlaying(item: Playable): NowPlaying {
      return {
        title: item.title,
        artist: item.subtitle ?? item.artist,
        artworkUrl: artworkUrl?.(item),
        isLive: item.isLive,
        segment:
          item.startSec != null && item.endSec != null
            ? { start: item.startSec, end: item.endSec }
            : undefined,
        whole: item.full && { start: item.full.startSec, end: item.full.endSec },
      };
    }

    /** Every load but a restored queue's, so none forgets to say that the last one died. */
    function load(item: Playable, at: number) {
      const again = dead;
      dead = false;
      driver?.load(item.url, at, nowPlaying(item), again);
    }

    let startingTimer: unknown;

    function markStarting(id: string) {
      // Only playing clears `starting`, and a file sgpc.net has moved never
      // plays: without this the play button would spin for good.
      if (startingTimer) clearTimeout(startingTimer);
      startingTimer = setTimeout(() => {
        if (get().starting !== id) return;
        dead = true;
        set({ starting: null, failed: id });
      }, STARTING_TIMEOUT_MS);
      set({ starting: id, failed: null });
    }

    /** It is being listened to from here on, which is what Recently played lists. */
    function remember(item: Playable) {
      const recentIds = withRecent(get().recentIds, item);
      set({ recentIds });
      if (recentRead) void storage.setItem(RECENT_KEY, JSON.stringify(recentIds));
    }

    /** One more line heard. Going back to one does not hear it twice. */
    function withLine(quick: QuickListen, line: Playable): QuickListen {
      if (quick.heard.some(({ id }) => id === line.id)) return quick;
      return { ...quick, heard: [...quick.heard, inFull(line)] };
    }

    /**
     * Load an item and start it. `ended` says the one before it ran out: the queue
     * moving on by itself is not the listener changing their mind (see `ask`).
     */
    function start(item: Playable, index: number, ended = false) {
      if (!canPlay(item)) return;
      if (!ended) asked++;
      const { quick } = get();
      markStarting(item.id);
      set({
        current: item,
        index,
        position: startPositionFor(item, resume[item.id]),
        // Its closing list stays while its rows are played from; one still
        // running is over the moment anything else starts.
        quick: !quick || quick.done ? quick : isExcerpt(item) ? withLine(quick, item) : null,
      });
      remember(item);
      load(item, startPositionFor(item, resume[item.id]));
      driver?.play();
      persistQueue();
    }

    /** Load an item as the whole queue at `at` (file seconds), and leave it there. */
    function park(item: Playable, at: number, quick: QuickListen | null) {
      // Paused first: a new src on a playing element is not guaranteed to
      // stop it, and a cue must never start sound by itself.
      driver?.pause();
      set({
        items: [item],
        index: 0,
        shuffleOrder: null,
        current: item,
        position: at,
        playing: false,
        starting: null,
        failed: null,
        quick,
      });
      load(item, at);
      persistQueue();
    }

    /** Stop, with nothing following. */
    function stop() {
      const { current, quick } = get();
      if (!current?.full) {
        driver?.pause();
        set({ playing: false, starting: null });
        return;
      }
      // A line is over, and a Quick listen with it. Its shabad has not been
      // listened to, so what waits is the whole of it, from the beginning.
      park(inFull(current), current.full.startSec, quick && { ...quick, done: true });
    }

    /**
     * `step` is the way to keep looking when the queue's choice cannot play, and
     * `ended` says the item ran out, rather than somebody pressing a button: only
     * then does finding nothing stop the player. A press leaves it playing.
     */
    function perform(advance: ReturnType<typeof onNext>, step: 1 | -1 = 1, ended = false) {
      const s = get();
      switch (advance.kind) {
        case 'play': {
          // Past what cannot play, rather than stopping on it: with no connection
          // a queue is downloads with gaps between them. Off the end of the list
          // is the end of the road, even on repeat, where it would only come
          // round to what is playing.
          for (let i = advance.index; s.items[i]; i += step) {
            if (canPlay(s.items[i]!)) {
              start(s.items[i]!, i, ended);
              return;
            }
          }
          if (ended) stop();
          return;
        }
        case 'restart': {
          const to = segmentStart(s.current);
          driver?.seek(to);
          set({ position: to });
          // Only a genuine finish resumes playback. A paused player dragged to
          // the end must stay paused rather than snapping back and starting.
          if (s.playing) driver?.play();
          return;
        }
        case 'stop':
          stop();
          return;
        case 'none':
          return;
      }
    }

    return {
      current: null,
      items: [],
      index: -1,
      repeat: 'off',
      shuffleOrder: null,
      playing: false,
      position: 0,
      duration: 0,
      starting: null,
      failed: null,
      recentIds: [],
      recentReady: false,
      quick: null,

      attach(next) {
        driver = next;
      },

      async hydrate() {
        const [rawQueue, rawRepeat, rawResume, rawRecent] = await Promise.all([
          storage.getItem(QUEUE_KEY),
          storage.getItem(REPEAT_KEY),
          storage.getItem(RESUME_KEY),
          storage.getItem(RECENT_KEY),
        ]);

        // Merged rather than replaced: something may have started while storage
        // was being read, and that play is the newest thing on the list.
        const stored = parseRecentIds(rawRecent);
        const fresh = get().recentIds;
        const recentIds = mergeRecent(fresh, stored);
        recentRead = true;
        set({ recentIds, recentReady: true });
        if (fresh.length) void storage.setItem(RECENT_KEY, JSON.stringify(recentIds));

        try {
          resume = rawResume ? JSON.parse(rawResume) : {};
        } catch {
          resume = {};
        }

        let items: Playable[] = [];
        let index = -1;
        let shuffleOrder: string[] | null = null;
        try {
          const parsed = rawQueue ? JSON.parse(rawQueue) : null;
          if (Array.isArray(parsed?.items)) {
            items = parsed.items;
            index = typeof parsed.index === 'number' ? parsed.index : -1;
            if (Array.isArray(parsed.shuffleOrder)) shuffleOrder = parsed.shuffleOrder;
          }
        } catch {
          /* a corrupt queue is an empty queue */
        }

        // Something was loaded while storage was being read — a shared link
        // cued on arrival. That is what the listener came for; restoring last
        // session's queue over it would swap the shabad out from under them.
        if (get().current) {
          set({ repeat: parseRepeatMode(rawRepeat) });
          return;
        }

        // Restore, but never auto-play: resuming sound on launch is hostile,
        // and browsers block it outright.
        const current = items[index] ?? null;
        set({
          items,
          index,
          current,
          shuffleOrder,
          repeat: parseRepeatMode(rawRepeat),
          position: current ? startPositionFor(current, resume[current.id]) : 0,
        });
        if (current) {
          driver?.load(
            current.url,
            startPositionFor(current, resume[current.id]),
            nowPlaying(current)
          );
        }
      },

      onStatus({ position, duration, playing, failed }) {
        const s = get();
        if (failed) {
          dead = true;
          // The position stays, because it is where Play picks up again.
          const wanted = s.playing || s.starting !== null;
          set({
            playing: false,
            starting: null,
            failed: wanted ? (s.current?.id ?? null) : s.failed,
          });
          return;
        }
        // A source that never opened reads 0:00. One that was only slow does play.
        if (dead && !playing) return;
        dead = false;
        set({
          position,
          duration,
          playing,
          starting: playing ? null : s.starting,
          failed: playing ? null : s.failed,
        });

        if (!s.current) return;

        // A segment's end is not the file's end, so no driver will ever report
        // `ended` here. The store watches the clock and advances itself.
        if (playing && hasReachedEnd(s.current, position)) {
          perform(onEnded(queueState(), s.current.isLive === true), 1, true);
          return;
        }

        if (shouldRememberResume(s.current, position, duration)) {
          resume[s.current.id] = Math.floor(position);
          void storage.setItem(RESUME_KEY, JSON.stringify(resume));
        }
      },

      play(item, replaceQueue = true) {
        if (!canPlay(item)) return;
        if (replaceQueue) {
          set({ items: [item], index: 0, shuffleOrder: null });
          start(item, 0);
          return;
        }
        const items = [...get().items, item];
        set({ items });
        start(item, items.length - 1);
      },

      cue(item, at) {
        asked++;
        park(item, at, null);
      },

      playList(items, index) {
        const item = items[index];
        if (!item || !canPlay(item)) return;
        // The queue becomes the shelf, which is what makes one tap on a list
        // play a shabad and line up what follows — without this the queue holds
        // a single row and playback stops dead at its end.
        // A new list starts in its own order: shuffle belonged to the old one.
        set({ items, shuffleOrder: null });
        start(item, index);
      },

      playAt(index) {
        const item = get().items[index];
        if (item) start(item, index);
      },

      swapCurrent(item) {
        if (!canPlay(item)) return;
        const s = get();
        // Among the lines of a Quick listen there is no place of its own to take.
        if (s.index < 0 || !s.items[s.index] || isExcerpt(s.current)) {
          get().play(item);
          return;
        }
        // Dropped from elsewhere in the queue: a list from search already holds
        // every recording, and this one should not then come round again.
        const before = s.items.slice(0, s.index).filter((it) => it.id !== item.id);
        const after = s.items.slice(s.index + 1).filter((it) => it.id !== item.id);
        set({
          items: [...before, item, ...after],
          // In the old recording's place, or turning shuffle off would send it to the end.
          shuffleOrder: s.shuffleOrder?.map((id) => (id === s.current?.id ? item.id : id)) ?? null,
        });
        start(item, before.length);
      },

      toggle() {
        const s = get();
        if (!s.current) return;
        if (s.playing) {
          driver?.pause();
          // Tapped mid-skip: nothing is starting any more, so nothing may spin.
          set({ playing: false, starting: null });
          return;
        }
        // Tapped while it is still connecting: the listener is giving up on the
        // attempt, and resuming again would only restart the wait.
        if (s.starting === s.current.id) {
          driver?.pause();
          set({ starting: null });
          return;
        }
        // Asked to resume something it no longer has any way of fetching.
        if (!canPlay(s.current)) return;
        // A broadcast resumes where it is now, not where it was paused: playing
        // the old source picks up minutes behind, or not at all once the server
        // has dropped the connection. And a shabad that has run out starts over:
        // resumed past its own end, it was stopped again at the next tick.
        if (s.current.isLive || hasReachedEnd(s.current, s.position)) {
          start(s.current, s.index);
          return;
        }
        asked++;
        // A shared link, or what a Quick listen ended on, is first played here.
        remember(s.current);
        // A restored or cued file may still be settling, so this can wait too.
        markStarting(s.current.id);
        if (dead) load(s.current, s.position);
        driver?.play();
      },

      next() {
        perform(onNext(queueState(), get().current?.isLive === true));
      },

      previous() {
        const s = get();
        perform(onPrevious(queueState(), elapsedIn(s.current, s.position)), -1);
      },

      seek(seconds) {
        driver?.seek(seconds);
        set({ position: seconds });
      },

      playFrom(seconds) {
        // Something was asked to sound, so an answer still on its way is out of date.
        asked++;
        get().seek(seconds);
        const { current, playing, starting } = get();
        // Still connecting is already on its way: `toggle` would take it as giving up.
        if (!playing && starting !== current?.id) get().toggle();
      },

      addToQueue(item) {
        set({ items: [...get().items, item] });
        persistQueue();
      },

      addRandomToQueue(rows) {
        const items = get().items;
        set({ items: [...items, ...newToQueue(items, rows)] });
        persistQueue();
      },

      removeAt(index) {
        const s = get();
        const items = s.items.filter((_, i) => i !== index);
        // Keep the cursor pointing at the same item: removing something above
        // it would otherwise silently advance the queue.
        set({ items, index: index < s.index ? s.index - 1 : s.index });
        persistQueue();
      },

      clearQueue() {
        set({ items: [], index: -1, shuffleOrder: null });
        persistQueue();
      },

      cycleRepeat() {
        // A line has no button for it, and the R key would have changed it unseen.
        if (isExcerpt(get().current)) return;
        const repeat = nextRepeatMode(get().repeat);
        set({ repeat });
        void storage.setItem(REPEAT_KEY, repeat);
      },

      toggleShuffle() {
        const s = get();
        // A broadcast is not in any order, and it keeps the queue for afterwards.
        // Quick listen's lines came at random.
        if (s.current?.isLive || isExcerpt(s.current)) return;
        if (s.shuffleOrder) {
          set({ ...unshuffledQueue(s.items, s.index, s.shuffleOrder), shuffleOrder: null });
        } else {
          if (!canShuffle(s)) return;
          set({
            shuffleOrder: s.items.map((item) => item.id),
            items: shuffledQueue(s.items, s.index),
          });
        }
        persistQueue();
      },

      setRecent(ids) {
        set({ recentIds: ids });
        void storage.setItem(RECENT_KEY, JSON.stringify(ids));
      },

      quickListen(shabads) {
        const lines = shabads.flatMap((item) => excerpt(item) ?? []);
        const first = lines[0];
        if (!first || !canPlay(first)) return;
        set({
          items: lines,
          shuffleOrder: null,
          quick: { heard: [], done: false },
        });
        start(first, 0);
      },

      playInFull() {
        const { current, quick, playing } = get();
        if (!current?.full) return;
        asked++;
        // Nothing is loaded for it, unless its line would not load: the file is the
        // same one and only the edges move, which the lock screen has to be told.
        const item = inFull(current);
        set({
          current: item,
          items: [item],
          index: 0,
          shuffleOrder: null,
          quick: quick && { ...quick, done: true },
        });
        driver?.announce?.(nowPlaying(item));
        persistQueue();
        remember(item);
        if (playing) return;
        markStarting(item.id);
        if (dead) load(item, get().position);
        driver?.play();
      },

      leaveQuickListen() {
        // By now it may be a shabad from the closing list, or one played in full.
        if (isExcerpt(get().current)) stop();
        set({ quick: null });
      },

      /*
       * An item's artwork may be drawn only after it has loaded (the phone's
       * tiles are), and the lock screen would go without until the next.
       */
      reannounce() {
        const { current } = get();
        if (current) driver?.announce?.(nowPlaying(current));
      },

      ask() {
        const mine = ++asked;
        return () => mine === asked;
      },
    };
  });
}

export type PlayerStore = ReturnType<typeof createPlayerStore>;
