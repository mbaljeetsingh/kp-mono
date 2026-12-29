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
 * the way back to what they played, what is new, then ways to wander.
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
  'recent',
  'new',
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
  play: { title: 'Play any shabad', note: 'Sung by any ragi' },
  quick: {
    title: 'Quick listen',
    note: 'Ten lines, ten ragis',
    about:
      'One line each from ten ragis, one after another. Then it stops, and you choose what to hear in full.',
    heard: 'You just heard',
    more: 'Play more',
  },
  recent: { title: 'Recently played' },
  // The same for everybody, and no count. It was "New since your last visit, 66
  // shabads, by 18 ragis": a date nobody remembers, and a number to catch up on.
  new: { title: 'Recently added' },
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

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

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
