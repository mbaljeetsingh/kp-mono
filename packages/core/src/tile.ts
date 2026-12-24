/**
 * What a shabad's tile draws, before either app paints it.
 *
 * Lettered in Gurmukhi whatever the title beside it is in: the letters are the
 * opening of the line, which is how a shabad is known, and a tile is the one
 * place a list has room for them on a small player or a lock screen that shows
 * the English title.
 */
import { artworkFor } from './artwork';
import type { Playable } from './types';

type Titled = Pick<Playable, 'title' | 'titleGurmukhi'>;

export interface PlayableTile {
  /** Picks the gradient: the shabad, so one shabad has one colour whoever sings it. */
  seed: string;
  initials: string;
  /** The initials are Gurmukhi, for the Gurbani face. */
  gurmukhi: boolean;
}

/**
 * Two letters: ਜਜ for ਜਗਿ ਜੀਵਨੁ.
 *
 * The first code point of each word, which in Gurmukhi is the letter (a vowel
 * sign follows the consonant it belongs to). Roman initials where there is no
 * Gurmukhi: a rendition with no shabad linked, a broadcast, or a queue persisted
 * before the column existed.
 */
function titleInitials(item: Titled): string {
  if (!item.titleGurmukhi) return artworkFor(item.title).initials;
  return item.titleGurmukhi
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('');
}

/**
 * A rendition's tile, coloured by the shabad rather than the ragi. A ragi's tile
 * on every row made one ragi's list a column of identical squares, while the
 * same shabad sung by two ragis looked unrelated; keyed on the BaniDB id it is
 * the other way round.
 */
export function playableTile(item: Titled & Pick<Playable, 'shabadId'>): PlayableTile {
  return {
    seed: String(item.shabadId ?? item.title),
    initials: titleInitials(item),
    gurmukhi: Boolean(item.titleGurmukhi),
  };
}

/**
 * How big a shabad's line is set on its cover, as a share of the cover's width.
 *
 * Measured over every published title: two rows hold most of them, and four the
 * longest there is, in under two thirds of the cover. One size for all, or a
 * shelf has as many sizes as it has covers.
 */
export const COVER_TEXT_SIZE = 0.105;

/** The same on Quick listen's card: four rows at most, of every line in the archive. */
export const LINE_CARD_TEXT_SIZE = 0.095;
