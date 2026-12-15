/**
 * Proposals: a contributor's fix to a scan draft, or suggested change to a
 * published rendition, waiting for a reviewer
 * (supabase/migrations/20261215000000_rendition_proposals.sql).
 *
 * The database decides credit; these are the same rules for the page, so the
 * workbench can say before sending whether a fix will count, and Review can
 * list exactly what a proposal changes.
 */

/**
 * How far an edge must move for a fix to earn a step on the trust ladder.
 * Must match private.is_real_fix(): proposals.db.test.ts sends 2.99 and 3.00
 * through approval, so a drift fails there. Under it is inside the edge
 * convention's own 1-2 s lead-in — nothing a reviewer could call wrong, and
 * a way to climb by nudging.
 */
export const FIX_EDGE_SECONDS = 3;

/** One side of a proposal: the row as it was, or what it should become. */
export interface ProposalSide {
  start: number;
  end: number;
  shabadId: number | null;
  mainVerseId: number | null;
  name: string;
  raag: string | null;
  taal: string | null;
}

/** Edges compare to the cent, as the columns (numeric(10,2)) store them. */
const cents = (v: number) => Math.round(v * 100);

/**
 * Whether approving this would earn credit, all else allowing: an edge moved far enough, or another shabad.
 *
 * Measured in cents, as private.is_real_fix measures numerics: in floats
 * 4.02 - 1.02 is 2.9999999999999996, so a fix of exactly the threshold read
 * as a nudge here ("No ladder credit" in Review) while the database credited it.
 */
export function isRealFix(base: ProposalSide, next: ProposalSide): boolean {
  const far = FIX_EDGE_SECONDS * 100;
  return (
    Math.abs(cents(next.start) - cents(base.start)) >= far ||
    Math.abs(cents(next.end) - cents(base.end)) >= far ||
    next.shabadId !== base.shabadId
  );
}

export type ProposalChange =
  | { field: 'start' | 'end'; from: number; to: number; by: number }
  | { field: 'shabad' | 'line'; from: number | null; to: number | null }
  | { field: 'name' | 'raag' | 'taal'; from: string | null; to: string | null };

/** Blank and missing are the same answer: the form sends '' for a cleared field. */
const text = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

/**
 * Every field the proposal changes, in reading order. Empty when nothing
 * did, which the database refuses as a fix: "nothing changed" is Looks right.
 * Edges compare to the cent, as the columns store them.
 */
export function proposalChanges(base: ProposalSide, next: ProposalSide): ProposalChange[] {
  const out: ProposalChange[] = [];
  for (const field of ['start', 'end'] as const) {
    if (cents(next[field]) !== cents(base[field])) {
      out.push({
        field,
        from: base[field],
        to: next[field],
        by: (cents(next[field]) - cents(base[field])) / 100,
      });
    }
  }
  if (next.shabadId !== base.shabadId) {
    out.push({ field: 'shabad', from: base.shabadId, to: next.shabadId });
  } else if (next.mainVerseId !== base.mainVerseId) {
    out.push({ field: 'line', from: base.mainVerseId, to: next.mainVerseId });
  }
  for (const field of ['name', 'raag', 'taal'] as const) {
    if (text(next[field]) !== text(base[field])) {
      out.push({ field, from: text(base[field]), to: text(next[field]) });
    }
  }
  return out;
}

/** How near the playhead must have been to an edge for it to count as heard. */
export const HEARD_WITHIN_SECONDS = 4;

/**
 * Whether the tagger played the audio around this edge. `heard` holds the
 * whole seconds the playhead passed while playing. Asked before sending a fix,
 * never enforced: the reviewer's listening is the check.
 */
export function edgeHeard(heard: ReadonlySet<number>, at: number): boolean {
  for (
    let s = Math.floor(at - HEARD_WITHIN_SECONDS);
    s <= Math.ceil(at + HEARD_WITHIN_SECONDS);
    s++
  ) {
    if (heard.has(s)) return true;
  }
  return false;
}
