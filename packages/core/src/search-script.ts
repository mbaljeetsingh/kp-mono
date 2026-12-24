/**
 * Which letters a listener searches with: roman first letters, or Gurmukhi.
 *
 * This used to be a language, chosen from a menu at the top of every page, and
 * it decided the script of every title as well. A row shows both scripts now,
 * so all that is left to choose is the keyboard, and that sits in the search
 * box itself.
 */

export type SearchScript = 'en' | 'pa';

/**
 * Where each app keeps the choice. Still the old menu's key: whoever picked
 * ਪੰਜਾਬੀ there was also choosing to search in Gurmukhi, and still is.
 */
export const SEARCH_SCRIPT_KEY = 'kp:title-script';

/** Anything else — a stale or hand-edited stored value — reads as roman. */
export function parseSearchScript(value: unknown): SearchScript {
  return value === 'pa' ? 'pa' : 'en';
}

/** What the button in the search box switches to. */
export function otherScript(script: SearchScript): SearchScript {
  return script === 'pa' ? 'en' : 'pa';
}
