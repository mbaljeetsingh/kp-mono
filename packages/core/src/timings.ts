/**
 * Read-along lookup.
 *
 * Timings are sparse on purpose — a gap is alaap, instrumental or katha, where
 * nothing is being sung — so "no line at this moment" is a correct answer, not
 * a missing one.
 */
import { segmentStart } from './segment';
import type { LineTiming, Playable } from './types';

/** The line being sung at `position`, or null in a gap. */
export function lineAt(
  timings: LineTiming[] | null | undefined,
  position: number
): LineTiming | null {
  return timings?.find((l) => position >= l.start && position < l.end) ?? null;
}

/**
 * Which verse the lyrics panel should light.
 *
 * Aligned renditions follow the singing; everything else — most of the archive
 * — keeps holding the one line the tagger pinned.
 *
 * `jump` is the last line the listener pressed, if any: it is lit from the press,
 * not from the end of the lead-in it was given.
 */
export function highlightVerseId(
  item: Playable | null,
  position: number,
  jump: LineJump | null = null
): number | null {
  if (jump && isLandingOn(jump, item, position)) return jump.verseId;
  const timings = item?.lineTimings;
  if (!timings?.length) return item?.mainVerseId ?? null;
  return lineAt(timings, position)?.verse_id ?? null;
}

/**
 * `item`, with the timings its row has if it came without any: the saved queue leaves
 * them out. Not once the row is linked to another shabad, whose lines they would name.
 */
export function withTimings(item: Playable, row: Playable | null | undefined): Playable {
  if (item.lineTimings !== undefined || !row || row.shabadId !== item.shabadId) return item;
  return { ...item, lineTimings: row.lineTimings };
}

/** Does this rendition follow the singing, or just hold the tagged line? */
export function isAligned(item: Playable | null): boolean {
  return (item?.lineTimings?.length ?? 0) > 0;
}

/** A press on a line: which singing of it was chosen, and where playback goes to hear it. */
export interface LineJump {
  itemId: string;
  verseId: number;
  /** Where to seek, in file seconds: a little before `start`. */
  to: number;
  /** Where that singing starts. */
  start: number;
}

/**
 * How far before a line to land. Line starts are about a second out either way
 * (docs/line-alignment-prototype.md), and landing late loses the first word.
 */
const JUMP_LEAD_IN_SEC = 1.5;

/**
 * A line that stops for less than this and carries on is one singing of it. The
 * aligner leaves a hole where it could not make out the words, and a second press
 * that moved on by three seconds would look like it had done nothing.
 */
const SAME_SINGING_SEC = 5;

/** A seek may land a little short of where it was sent. */
const LANDING_SLACK_SEC = 1;

/** Is playback still in the lead-in of this jump, with the line itself yet to start? */
function isLandingOn(jump: LineJump, item: Playable | null, position: number): boolean {
  return (
    jump.itemId === item?.id && position >= jump.to - LANDING_SLACK_SEC && position < jump.start
  );
}

/**
 * The jump for as long as it still says something: until its line has started, or
 * playback has gone somewhere else. Kept after that, it lit its line early whenever
 * the shabad came past the same moment again, on repeat or after going back.
 *
 * The slack after the start is for a seek to the very start of a shabad, which has no
 * lead-in and may land just short of it.
 */
export function pendingJump(
  jump: LineJump | null,
  item: Playable | null,
  position: number
): LineJump | null {
  if (!jump || jump.itemId !== item?.id) return null;
  const from = jump.to - LANDING_SLACK_SEC;
  return position >= from && position < jump.start + LANDING_SLACK_SEC ? jump : null;
}

/** Where each singing of a line starts, inside the part of the file that plays. */
function singingsOf(item: Playable, verseId: number): number[] {
  const from = segmentStart(item);
  const until = item.endSec ?? Infinity;
  const starts: number[] = [];
  let before: LineTiming | undefined;
  for (const line of item.lineTimings ?? []) {
    const carriesOn =
      before?.verse_id === verseId &&
      before.end > from &&
      line.start - before.end < SAME_SINGING_SEC;
    before = line;
    if (line.verse_id !== verseId || carriesOn) continue;
    // Quick listen plays one line of a shabad that has the timings of them all.
    if (line.end > from && line.start < until) starts.push(Math.max(from, line.start));
  }
  return starts;
}

/**
 * Where pressing a line goes: the next time it is sung, or the first when it is not
 * sung again. So pressing it over and over walks through every singing of a refrain.
 *
 * `last` is the jump before this one. While its lead-in plays, the singing it chose
 * is still ahead, and without it a second press would choose the same one again.
 *
 * Null when there is nowhere to go: no timings, or a line that is never sung.
 */
export function jumpToLine(
  item: Playable | null,
  verseId: number,
  position: number,
  last: LineJump | null = null
): LineJump | null {
  if (!item?.shabadId) return null;
  const starts = singingsOf(item, verseId);
  const landing = last?.verseId === verseId && isLandingOn(last, item, position);
  const after = landing ? last.start : position;
  const start = starts.find((s) => s > after) ?? starts[0];
  if (start === undefined) return null;
  return {
    itemId: item.id,
    verseId,
    to: Math.max(segmentStart(item), start - JUMP_LEAD_IN_SEC),
    start,
  };
}
