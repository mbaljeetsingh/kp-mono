/**
 * How a listener likes the read-along set, remembered per device.
 *
 * The rules live here so the web player and the phone cannot disagree on what
 * a choice means or which words a line shows; each app only decides how a size
 * is drawn and where the choice is kept.
 */

export type ReadAlongTextSize = 'small' | 'medium' | 'large';

export interface ReadAlongOptions {
  /** Roman spelling under the Gurmukhi, for a listener still learning the script. */
  transliteration: boolean;
  /** The line as it stands in the Guru Granth Sahib, with no breaks between words. */
  larivaar: boolean;
  textSize: ReadAlongTextSize;
}

/** Off and medium: what the read-along showed before there was a choice. */
export const DEFAULT_READ_ALONG_OPTIONS: ReadAlongOptions = {
  transliteration: false,
  larivaar: false,
  textSize: 'medium',
};

export const READ_ALONG_TEXT_SIZES: readonly { value: ReadAlongTextSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

/**
 * A stored value, taken field by field: a stale or hand-edited one loses only
 * the part that no longer reads, and a choice added later starts at its default.
 */
export function parseReadAlongOptions(value: unknown): ReadAlongOptions {
  if (typeof value !== 'object' || value === null) return DEFAULT_READ_ALONG_OPTIONS;
  const stored = value as Partial<Record<keyof ReadAlongOptions, unknown>>;
  return {
    transliteration: stored.transliteration === true,
    larivaar: stored.larivaar === true,
    textSize:
      READ_ALONG_TEXT_SIZES.find((size) => size.value === stored.textSize)?.value ??
      DEFAULT_READ_ALONG_OPTIONS.textSize,
  };
}

/** The same, from the JSON a device stored. Private mode and bad JSON read as the defaults. */
export function readAlongOptionsFromJson(raw: string | null | undefined): ReadAlongOptions {
  if (!raw) return DEFAULT_READ_ALONG_OPTIONS;
  try {
    return parseReadAlongOptions(JSON.parse(raw));
  } catch {
    return DEFAULT_READ_ALONG_OPTIONS;
  }
}

interface VerseText {
  unicode?: string;
  gurmukhi?: string;
}

/**
 * The Gurmukhi a line shows. A verse without larivaar text falls back to the
 * pad-chhed: a line with spaces is better than an empty one.
 */
export function verseGurmukhi(
  line: { verse?: VerseText; larivaar?: VerseText },
  options: Pick<ReadAlongOptions, 'larivaar'>
): string {
  const larivaar = options.larivaar
    ? (line.larivaar?.unicode ?? line.larivaar?.gurmukhi)
    : undefined;
  return larivaar || line.verse?.unicode || line.verse?.gurmukhi || '';
}

/** One run of a line's Gurmukhi, drawn in the verse colour or its accent. */
export interface VerseSegment {
  text: string;
  accent: boolean;
}

/** A letter, so the `॥੧॥` that closes a line is not counted as a word. */
const GURMUKHI_LETTER = /[ਅ-ਹਖ਼-ਫ਼ੲ-ੴ]/;

/**
 * The line in runs to draw, with every other word of larivaar in the accent.
 *
 * Larivaar has no breaks to find a word by, so a learner cannot tell where one
 * ends; alternating colour shows it without adding the spaces back. BaniDB's
 * larivaar carries no word boundaries, so they come from the pad-chhed. If the
 * two ever disagree on the letters, the line is drawn whole: one colour is
 * better than a colour change in the middle of a word.
 */
export function verseSegments(
  line: { verse?: VerseText; larivaar?: VerseText },
  options: Pick<ReadAlongOptions, 'larivaar'>
): VerseSegment[] {
  const whole = [{ text: verseGurmukhi(line, options), accent: false }];
  const larivaar = line.larivaar?.unicode;
  if (!options.larivaar || !larivaar) return whole;

  const words = line.verse?.unicode?.split(/\s+/).filter(Boolean) ?? [];
  if (words.join('') !== larivaar.replace(/\s+/g, '')) return whole;

  let counted = 0;
  return words.map((text) => {
    if (!GURMUKHI_LETTER.test(text)) return { text, accent: false };
    counted += 1;
    return { text, accent: counted % 2 === 0 };
  });
}

/**
 * The word before a closing mark, with the mark: `ਗਾਈਐ ॥`, `ਦਾਤੇ ॥੧॥`, `ਘਰੁ ੧ ॥`, and
 * `ਲਾਵੈ।`, as Bhai Gurdas Ji's lines have it, which larivaar can split too.
 *
 * Kept on one row. Text may wrap before a `॥` and again after it, so a line that just
 * missed fitting left the mark, or half of a `॥੨॥੨॥`, on a row of its own.
 */
const CLOSING_MARK = /(\S+\s*(?:[੦-੯]+\s+)?[।॥][੦-੯।॥]*)/;

/** The same in larivaar, which comes a word to a segment: a number or a mark by itself. */
const MARK_ALONE = /^[੦-੯।॥]+$/;

/** A piece of a line. A `held` one is a word and the mark that closes it. */
export interface VersePiece {
  held: boolean;
  runs: VerseSegment[];
}

/** The line in pieces to draw, each of which stays on one row if it is `held`. */
export function versePieces(
  line: { verse?: VerseText; larivaar?: VerseText },
  options: Pick<ReadAlongOptions, 'larivaar'>
): VersePiece[] {
  const pieces: VersePiece[] = [];
  for (const segment of verseSegments(line, options)) {
    const before = pieces.at(-1);
    if (before && MARK_ALONE.test(segment.text)) {
      before.held = true;
      before.runs.push(segment);
      continue;
    }
    // A split with a capture puts what it matched at the odd places.
    segment.text.split(CLOSING_MARK).forEach((text, at) => {
      if (text) pieces.push({ held: at % 2 === 1, runs: [{ ...segment, text }] });
    });
  }
  return pieces;
}

/**
 * The longest held piece joined for a phone. The counts that close a whole section run
 * past the width of a small one at the large size, where `ਦਿਖਾਈ॥੨॥੩੯॥੧੩॥੧੫॥੬੭॥`, at 20,
 * is already too wide: joined, it lost its last mark instead of wrapping after one.
 */
const JOINED_MAX = 19;

/**
 * Keeps what is on either side of it on one row, and draws nothing. The older of the two
 * characters that do: Mukta Mahee has neither, and for U+2060 Android goes looking for
 * another font.
 */
const JOINER = '\ufeff';

/** A place a row may end, and draws nothing. */
const MAY_WRAP = '\u200b';

/**
 * The line for a phone, whose text has no box to hold a piece in: the pieces are joined
 * instead by characters that a row does not break at.
 *
 * Larivaar has no spaces to break at either, and without one a row ends in the middle of
 * whichever word fills it. So it may end before any word: with only the last one marked,
 * Android evened out the rows before it and took one more than it needed.
 */
export function joinedVerseSegments(
  line: { verse?: VerseText; larivaar?: VerseText },
  options: Pick<ReadAlongOptions, 'larivaar'>
): VerseSegment[] {
  return versePieces(line, options).flatMap(({ held, runs }, index) => {
    const length = runs.reduce((sum, run) => sum + run.text.length, 0);
    const joined = held && length <= JOINED_MAX;
    return runs.map((run, at) => {
      const text = joined
        ? run.text
            .replace(/\s+/g, '\u00a0')
            // A row may end after a mark, so a joiner before whatever follows it.
            .replace(/([।॥])(?=.)/g, `$1${JOINER}`)
        : run.text;
      const startsWord = options.larivaar && index > 0 && at === 0;
      return { ...run, text: startsWord ? MAY_WRAP + text : text };
    });
  });
}
