/**
 * The day at Sri Harimandir Sahib, in the parts a listener would name.
 *
 * A music app sorts by genre and mood. Kirtan has an older order: it is sung
 * from before dawn until late at night, and the hour is part of what is heard.
 * The archive says when each recording was made, so this is a fact about it, not
 * a label somebody chose.
 *
 * Names, hours and colours live here so a part looks the same on the web and
 * the phone. The colours are hex because React Native cannot read oklch.
 */

import type { Playable } from './types';

export type DayPartId = 'amrit-vela' | 'morning' | 'midday' | 'evening' | 'night';

export interface DayPart {
  id: DayPartId;
  name: string;
  gurmukhi: string;
  /** Seconds after midnight: `from` is in it, `to` is the start of the next. */
  from: number;
  to: number;
  /** On a tile. */
  hours: string;
  /** After "Sri Harimandir Sahib," in a sentence. */
  when: string;
  /** The tile's gradient, top left to bottom right. White text sits on it. */
  colors: readonly [string, string];
  /** The icon each app draws from its own set. */
  sky: 'moon-star' | 'low-sun' | 'high-sun' | 'moon';
}

const HOUR = 3600;

export const DAY_PARTS: readonly DayPart[] = [
  {
    id: 'amrit-vela',
    name: 'Amrit vela',
    gurmukhi: 'ਅੰਮ੍ਰਿਤ ਵੇਲਾ',
    from: 0,
    to: 6 * HOUR,
    hours: 'before 6 am',
    when: 'before 6 in the morning',
    colors: ['#3b3f8f', '#151a3d'],
    sky: 'moon-star',
  },
  {
    id: 'morning',
    name: 'Morning',
    gurmukhi: 'ਸਵੇਰ',
    from: 6 * HOUR,
    to: 10 * HOUR,
    hours: '6 to 10 am',
    when: '6 to 10 in the morning',
    colors: ['#9c6212', '#6d3b0e'],
    sky: 'low-sun',
  },
  {
    id: 'midday',
    name: 'Midday',
    gurmukhi: 'ਦੁਪਹਿਰ',
    from: 10 * HOUR,
    to: 16 * HOUR,
    hours: '10 am to 4 pm',
    when: '10 am to 4 pm',
    colors: ['#2a79b0', '#174a7c'],
    sky: 'high-sun',
  },
  {
    id: 'evening',
    name: 'Evening',
    gurmukhi: 'ਸ਼ਾਮ',
    from: 16 * HOUR,
    to: 19 * HOUR,
    hours: '4 to 7 pm',
    when: '4 to 7 in the evening',
    colors: ['#ad5039', '#4c2350'],
    sky: 'low-sun',
  },
  {
    id: 'night',
    name: 'Night',
    gurmukhi: 'ਰਾਤ',
    from: 19 * HOUR,
    to: 24 * HOUR,
    hours: 'after 7 pm',
    when: 'after 7 in the evening',
    colors: ['#2a3a5e', '#0d1322'],
    sky: 'moon',
  },
];

/** From a URL, so it may be anything. */
export function dayPartById(id: string | undefined): DayPart | null {
  return DAY_PARTS.find((part) => part.id === id) ?? null;
}

/**
 * The part of the day it is for the listener, by their own clock and not
 * Amritsar's. Somebody up at 4 in Toronto wants what is sung at 4, and by
 * Amritsar's clock they would get the afternoon. What is being sung there right
 * now is what Live is for.
 */
export function dayPartAt(now: Date): DayPart {
  const sec = now.getHours() * HOUR + now.getMinutes() * 60;
  return DAY_PARTS.find((part) => sec < part.to)!;
}

/**
 * "7:10 am", from `sung_sec`.
 *
 * To five minutes, which is as fine as the timetable it is worked out from.
 * Down, never to the nearest: the parts begin on the hour, and a shabad sung
 * just before 6 would otherwise say "6:00 am" on the page for before 6.
 */
export function sungTime(sec: number): string {
  const minutes = Math.floor(sec / 300) * 5;
  const h = Math.floor(minutes / 60) % 24;
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "1 Oct 2026", from a `date` column. Read as text: `new Date('2026-10-01')` is
 * midnight in London, which west of there is still September.
 */
export function sungDate(date: string): string {
  const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(date) ?? [];
  const month = MONTHS[Number(m) - 1];
  return month ? `${Number(d)} ${month} ${y}` : date;
}

/** "1 Oct 2026 · 2:20 pm": when a recording was made, as far as the archive says. */
export function sungOn({ date, sungSec }: Pick<Playable, 'date' | 'sungSec'>): string {
  const time = sungSec === undefined ? undefined : sungTime(sungSec);
  return [date && sungDate(date), time].filter(Boolean).join(' · ');
}
