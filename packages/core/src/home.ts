/**
 * What Home shows and in what order, on the web and in the app alike.
 *
 * Each app draws its own shelves. Which ones there are, what they say and when
 * one is worth showing is here, so the two cannot drift apart a shelf at a time.
 */
import type { DayPart } from './day-parts';
import type { Playable } from './types';

/**
 * Top to bottom: what is on now, a way in for somebody with nothing in mind,
 * what is new, what is theirs, then ways to wander.
 *
 * Browsing by raag belongs after 'hour', once there are raags to browse. The one
 * BaniDB gives is the raag a shabad is written in, and ragis often sing it in
 * another. What was sung is `renditions.raag`: people mark it by ear, and almost
 * nothing carries it yet.
 */
export const HOME_SECTIONS = [
  'live',
  'hukamnama',
  'start',
  'new',
  'recent',
  'hour',
  'ragi',
  'many',
  'ragis',
] as const;

export type HomeSection = (typeof HOME_SECTIONS)[number];

/** The words on them. */
export const HOME_COPY = {
  // A narrow phone has room for the site's name alone.
  hukamnama: { title: 'Today’s Hukamnama', read: 'Read on', site: 'hukamnama.app' },
  play: { title: 'Play something', note: 'Any shabad, any ragi' },
  quick: {
    title: 'Quick listen',
    note: 'Ten lines, ten ragis',
    about:
      'One line each from ten ragis, one after another. Then it stops, and you choose what to hear in full.',
    heard: 'You just heard',
    more: 'Play more',
  },
  recent: { title: 'Recently played' },
  hour: {
    title: 'Sung at this hour',
    note: (part: DayPart) => `Sri Harimandir Sahib, ${part.when}`,
  },
  ragi: { title: (name: string) => `More from ${name}` },
  many: { title: 'One shabad, many ragis', note: 'The same line, sung differently' },
  ragis: { title: 'Ragis' },
  parts: { title: 'Time of day' },
} as const;

/** Where "Read on hukamnama.app" goes: that app has the text and the Katha, this one the kirtan. */
export const HUKAMNAMA_URL = 'https://hukamnama.app/';

/** Rows of Recently played, two across, and of Sung at this hour. */
export const HOME_RECENT = 6;
export const HOME_HOUR = 3;

/** "1,564 shabads", "1 ragi". */
export function counted(n: number, noun: string): string {
  return `${n.toLocaleString('en')} ${noun}${n === 1 ? '' : 's'}`;
}

// ── what is new ─────────────────────────────────────────────────────────────

/** How many shabads went live since some moment, and by how many ragis. */
export interface NewCount {
  shabads: number;
  ragis: number;
}

/** The moments Home asks about: the last visit when there was one, today, this week. */
export interface NewSince<T> {
  visit: T | null;
  today: T;
  week: T;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** "Today" is the listener's, from their own midnight. */
export function newSince(lastVisit: number | null, now: Date): NewSince<Date> {
  return {
    visit: lastVisit === null ? null : new Date(lastVisit),
    today: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    week: new Date(now.getTime() - 7 * DAY_MS),
  };
}

/**
 * Fewer than this and "New since your last visit" would stand over one or two
 * covers. The ordinary shelf shows them first anyway.
 */
export const NEW_SHELF_MIN = 4;

/**
 * The heading over what is new, and what goes under it.
 *
 * `items` is one per ragi, newest first (new_shabads), so the ones since the
 * last visit are the first `visit.ragis` of them.
 */
export function newShelf(
  items: readonly Playable[],
  counts: NewSince<NewCount>
): { title: string; note: string | null; items: readonly Playable[] } {
  const { visit, today, week } = counts;
  if (visit && visit.ragis >= NEW_SHELF_MIN) {
    return {
      title: 'New since your last visit',
      note: `${counted(visit.shabads, 'shabad')}, by ${counted(visit.ragis, 'ragi')}`,
      items: items.slice(0, visit.ragis),
    };
  }
  const [count, when] = today.shabads ? [today, 'today'] : [week, 'this week'];
  return {
    title: 'Recently added',
    note: count.shabads
      ? `${counted(count.shabads, 'shabad')} ${when}, by ${counted(count.ragis, 'ragi')}`
      : null,
    items,
  };
}

// ── more from a ragi ────────────────────────────────────────────────────────

/** Fewer than this left to hear is not worth a shelf. */
const MORE_MIN = 3;

/** The ragi "More from" follows: whoever was played last. */
export function ragiToFollow(recent: readonly Playable[]): { artist: string; name: string } | null {
  const item = recent.find(({ artist }) => artist);
  return item ? { artist: item.artist!, name: item.subtitle ?? item.artist! } : null;
}

/** That ragi's shabads without the ones already on the page above, or nothing. */
export function moreFromRagi(
  shabads: readonly Playable[],
  recent: readonly Playable[]
): readonly Playable[] {
  const heard = new Set(recent.map(({ id }) => id));
  const rest = shabads.filter(({ id }) => !heard.has(id));
  return rest.length >= MORE_MIN ? rest : [];
}

// ── today's Hukamnama ───────────────────────────────────────────────────────

/** The hour in Amritsar by which the day's Hukamnama has been taken, with an hour to spare. */
const TAKEN_BY = 6;

/** The clock in Amritsar, as if it were UTC. India has no daylight saving: a fixed 5:30 ahead. */
const inAmritsar = (now: Date) => now.getTime() + 5.5 * HOUR_MS;

/**
 * Whether BaniDB's latest Hukamnama, dated `YYYY-MM-DD`, is today's.
 *
 * It is taken before dawn, so yesterday's stands until then. After that a date
 * that has not moved means BaniDB is late, and the card says nothing rather
 * than the wrong day.
 */
export function isTodaysHukamnama(date: string, now: Date): boolean {
  const there = inAmritsar(now);
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  if (date === day(there)) return true;
  return date === day(there - DAY_MS) && new Date(there).getUTCHours() < TAKEN_BY;
}

/** How long until yesterday's stops standing for today's, in milliseconds. */
export function untilNextHukamnama(now: Date): number {
  const sinceTaken = (inAmritsar(now) - TAKEN_BY * HOUR_MS) % DAY_MS;
  return DAY_MS - sinceTaken;
}
