/**
 * Quick listen: one line each from ten ragis, one after another.
 *
 * The fastest way to find a voice or a shabad you like in a catalogue you do
 * not know. It plays the first line a ragi sings, whole, and moves on; after
 * the tenth it stops and lists them. It is not a feed: it has an end, and
 * hearing a line is not listening to the shabad, so nothing here counts as a
 * play or lands in Recently played.
 *
 * A line is the same `Playable` with nearer edges, and `full` to say where the
 * shabad really starts and ends. Stopping, seeking and drawing progress all
 * read the edges, so none of them know the difference.
 */
import type { LineTiming, Playable } from './types';

export const QUICK_LISTEN_SIZE = 10;

/**
 * The lines worth hearing alone, in seconds. Under fifteen the raag has hardly
 * opened; over a minute, ten of them is no longer quick. About two in three
 * shabads open on one.
 */
export const QUICK_LINE = { min: 15, max: 60 };

/** Fewer ragis than this is not a way to compare them, and the button is not drawn. */
const QUICK_LISTEN_MIN = 3;

/** A breath before the line, when the shabad opens with alaap or instruments. */
const LEAD_IN_SEC = 1.5;

/** The first line sung, when it is one worth playing alone. */
export function quickLine(item: Playable): LineTiming | null {
  const line = item.lineTimings?.[0];
  if (!line) return null;
  // To the hundredth, as the database compares them: 490.58 - 475.58 is a hair
  // under 15 here and exactly 15 there.
  const seconds = Math.round((line.end - line.start) * 100) / 100;
  return seconds >= QUICK_LINE.min && seconds <= QUICK_LINE.max ? line : null;
}

/** Only that line of it, or null when it has none to play. */
export function excerpt(item: Playable): Playable | null {
  const line = quickLine(item);
  if (!line || item.startSec === undefined || item.endSec === undefined) return null;
  return {
    ...item,
    startSec: Math.max(item.startSec, line.start - LEAD_IN_SEC),
    endSec: Math.min(item.endSec, line.end),
    full: { startSec: item.startSec, endSec: item.endSec },
  };
}

export function isExcerpt(item: Playable | null | undefined): boolean {
  return Boolean(item?.full);
}

/** The whole shabad again. Anything that is not an excerpt is returned as it is. */
export function inFull(item: Playable): Playable {
  if (!item.full) return item;
  const { full, ...rest } = item;
  return { ...rest, ...full };
}

/** Whether a list has the ragis for it, before offering it over that list. */
export function canQuickListen(items: readonly Playable[]): boolean {
  const ragis = new Set(items.filter(quickLine).map((item) => item.artist ?? item.id));
  return ragis.size >= QUICK_LISTEN_MIN;
}

/**
 * The line as its card sets it: the bar that closes it held to the last word, and a
 * refrain's number to its bars (॥੧॥). One line in six filled its last row to the end,
 * and the ॥ stood under it alone.
 */
export function cardLine(line: string): string {
  return line.replace(/\s+(?=[॥।])/g, '\u00A0').replace(/॥(?=[੦-੯])/g, '॥\u2060');
}
