/**
 * Read-along.
 *
 * Always the whole shabad, with the sung line lit and scrolled to. An aligned
 * rendition once opened on the sung line alone — a projector view — and it
 * read well but was the wrong default: a shabad is a poem you follow, so the
 * lines already sung and the ones coming are the context that makes the lit
 * one mean anything.
 *
 * Pressing a line plays it from the next time it is sung (see `jumpToLine`).
 */
import {
  clock,
  elapsedIn,
  highlightVerseId,
  isAligned,
  jumpToLine,
  pendingJump,
  versePieces,
  type LineJump,
  type ReadAlongTextSize,
} from '@kp/core';
import { useShabadText, useWithTimings } from '@kp/api';
import { ShabadSearch } from '@kp/ui/app/shabad-search';
import { Button } from '@kp/ui/button';
import { Play, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';

import { playerActions, usePlayer } from '~/lib/player';
import { BANIDB_BASE } from '~/lib/links';
import { useReadAlongOptions } from '~/lib/read-along-options';
import { useSearchScript } from '~/lib/search-script';
import { supabase } from '~/lib/supabase';
import { cn } from '~/lib/utils';

const LINE_SIZE: Record<ReadAlongTextSize, string> = {
  small: 'text-[17px] leading-7',
  medium: 'text-[19px] leading-8',
  large: 'text-[26px] leading-10',
};

/**
 * The panel is the reader's once they scroll it — for a while.
 *
 * A listener who scrolled down to read a later translation must not be yanked
 * back to the sung line every time the singing advances. Wheel and touch mark
 * reader intent — `scroll` would also fire for our own scrollTo. But on an
 * aligned rendition the hold is a pause, not a hand-over: when it lapses the
 * panel returns to the sung line on its own, so the lit line is never left
 * somewhere off-screen while the singing carries on.
 */
const READER_HOLD_MS = 8000;

export function LyricsPanel({ className }: { className?: string }) {
  const [script, setScript] = useSearchScript();
  const current = useWithTimings(
    supabase,
    usePlayer((s) => s.current)
  );
  const position = usePlayer((s) => s.position);
  const [options] = useReadAlongOptions();

  /**
   * A shabad the listener looked up themselves.
   *
   * Most of the archive is untagged and a broadcast is never tagged at all, so
   * the panel would otherwise be a dead end exactly when somebody most wants it
   * — they are hearing a line right now and want to read along. Cleared when
   * the track changes, because it was chosen for that track.
   */
  const [pick, setPick] = useState<{ trackId: string; shabadId: number } | null>(null);

  // Paired with the track it was chosen for, rather than cleared by an effect
  // on `current?.id`. The effect ran a render *after* the new track arrived, so
  // the panel showed the previous track's shabad for a frame on every skip.
  const lookedUp = pick && pick.trackId === current?.id ? pick.shabadId : null;

  const shabadId = current?.shabadId ?? lookedUp;
  const query = useShabadText(BANIDB_BASE, shabadId);
  const lines = query.data?.verses ?? [];

  /** The last line pressed, which stays lit until it is sung. */
  const [pressed, setJump] = useState<LineJump | null>(null);
  const jump = pendingJump(pressed, current, position);
  // Forgotten for good, not only passed over: the same moment may come round again.
  if (jump !== pressed) setJump(jump);

  // Timings belong to the tagged rendition, so a looked-up shabad lights
  // nothing — there is nothing aligning it to this audio.
  const lit = current?.shabadId ? highlightVerseId(current, position, jump) : null;

  /**
   * Where the scroll goes. Falls back to the tagger's anchor when nothing is
   * being sung: opening mid-alaap on an aligned rendition must still position
   * the reader at the refrain rather than the top of the shabad. The visual
   * highlight stays `lit` alone — a gap lights nothing.
   */
  const anchorId = lit ?? current?.mainVerseId ?? null;

  const panel = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLParagraphElement | null>(null);
  const readerScrolledAt = useRef(0);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Read inside the timer, which outlives the render that armed it.
  const following = useRef(false);
  // A property of the rendition, not of this instant. Timings are sparse on
  // purpose — a gap is alaap, instrumental or katha — so `lit` is null for
  // minutes at a stretch, and gating on it meant a hold that happened to lapse
  // during an alaap turned the pause into a hand-over.
  const aligned = Boolean(current && isAligned(current));
  useEffect(() => {
    following.current = aligned;
  }, [aligned]);

  const follow = useCallback(() => {
    const box = panel.current;
    const line = anchor.current;
    if (!box || !line) return;

    // Aimed at the panel rather than `scrollIntoView`, which walks every
    // scrollable ancestor — inside the phone sheet that scrolled the sheet
    // itself, carrying the artwork and the transport off the top of the screen.
    const top = line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, []);

  const markReaderIntent = useCallback(() => {
    readerScrolledAt.current = Date.now();
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      if (following.current) follow();
    }, READER_HOLD_MS);
  }, [follow]);

  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    []
  );

  function playLine(to: LineJump, event: MouseEvent) {
    // The end of a drag to select a line is a click too. The keyboard's has no detail.
    if (event.detail > 0 && window.getSelection()?.type === 'Range') return;
    setJump(to);
    playerActions.playFrom(to.to);

    // Whoever scrolled here to find the line has found it: back to following. The
    // effect below does the scrolling, but not when this line was lit already.
    readerScrolledAt.current = 0;
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    if (to.verseId === anchorId) follow();
  }

  // `lines.length` too: the anchor is often known before BaniDB has answered,
  // and an effect keyed on the anchor alone would fire once, find no element,
  // and not run again until the singing moved on. `options` because every one
  // of them changes how tall the lines are, which moves the sung line away.
  useEffect(() => {
    if (anchorId == null) return;
    if (Date.now() - readerScrolledAt.current < READER_HOLD_MS) return;
    follow();
  }, [anchorId, lines.length, options, follow]);

  if (!shabadId) {
    return (
      <div className={cn('flex flex-col gap-3 overflow-y-auto p-4', className)}>
        <p className="text-sm text-muted-foreground">
          {current?.isLive
            ? 'Nothing is tagged on a live broadcast — search for the line you are hearing.'
            : 'No shabad linked to this rendition yet. Search for the line you are hearing.'}
        </p>
        <ShabadSearch
          base={BANIDB_BASE}
          script={script}
          onScriptChange={setScript}
          placeholder={script === 'pa' ? 'ਪਹਿਲੇ ਅੱਖਰ ਲਿਖੋ…' : undefined}
          onSelect={(chosen) =>
            current && setPick({ trackId: current.id, shabadId: chosen.shabadId })
          }
        />
      </div>
    );
  }

  return (
    <div
      ref={panel}
      onWheel={markReaderIntent}
      onTouchMove={markReaderIntent}
      className={cn('relative overflow-y-auto px-4 py-3', className)}
    >
      {/* A looked-up shabad is the listener's guess, not a tag — labelled so
          nobody reads it as something the archive asserts. */}
      {!current?.shabadId && lookedUp ? (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-accent/50 px-3 py-2">
          <p className="flex-1 text-xs text-muted-foreground">
            You looked this up — it is not tagged to this recording.
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Clear the looked-up shabad"
            onClick={() => setPick(null)}
          >
            <X />
          </Button>
        </div>
      ) : null}

      {query.isLoading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Loading the shabad…</p>
      ) : null}

      {query.isError ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Could not reach BaniDB for this shabad.
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        {lines.map((line) => {
          const isLit = line.verseId === lit;
          const to = jumpToLine(current, line.verseId, position, jump);
          return (
            // The whole line for a pointer; the button in it is for the keyboard and
            // for screen readers, so that the line itself stays text to read and copy.
            <p
              key={line.verseId}
              ref={line.verseId === anchorId ? anchor : undefined}
              // The second of two quick presses would select a word, and be taken for a
              // drag. Dragging to select still works.
              onMouseDown={to ? (event) => event.detail > 1 && event.preventDefault() : undefined}
              onClick={to ? (event) => playLine(to, event) : undefined}
              className={cn(
                // The edge is on every line, transparent, so lighting one never
                // shifts the text beside it.
                'group relative rounded-r-md border-l-2 px-3 py-1.5 font-gurbani text-verse transition-colors',
                to && 'cursor-pointer hover:bg-accent active:bg-accent',
                LINE_SIZE[options.textSize],
                // Larivaar has no spaces to wrap at. It wraps between its words, but
                // one drawn whole (see `verseSegments`) is wider than the panel.
                options.larivaar && 'wrap-anywhere',
                isLit
                  ? 'border-highlight bg-linear-to-r from-verse-active-from to-verse-active-to font-semibold'
                  : 'border-transparent'
              )}
            >
              {versePieces(line, options).map((piece, index) => (
                <Fragment key={index}>
                  {options.larivaar ? <wbr /> : null}
                  {/* An inline block rather than `nowrap`: the counts that close a whole
                      section are wider than the panel at the large size, and have to wrap. */}
                  <span className={piece.held ? 'inline-block' : undefined}>
                    {piece.runs.map((run, at) => (
                      <span key={at} className={run.accent ? 'text-highlight' : undefined}>
                        {run.text}
                      </span>
                    ))}
                  </span>
                </Fragment>
              ))}
              {options.transliteration && line.transliteration?.english ? (
                <span
                  className={cn(
                    'mt-0.5 block font-sans text-xs font-normal italic',
                    isLit ? 'text-muted-foreground' : 'text-verse-translation',
                    to && 'group-hover:text-muted-foreground'
                  )}
                >
                  {line.transliteration.english}
                </span>
              ) : null}
              {line.translation?.en?.bdb ? (
                <span
                  className={cn(
                    'mt-0.5 block font-sans text-xs font-normal',
                    // verse-translation is 3.8:1 on the lit line's blue, and no better on the tint
                    // under the pointer.
                    isLit ? 'text-muted-foreground' : 'text-verse-translation',
                    to && 'group-hover:text-muted-foreground'
                  )}
                >
                  {line.translation.en.bdb}
                </span>
              ) : null}
              {/* Over the line's top edge, not in it: a long line fills its row. No
                  handler of its own, since its click is the line's. Never selected, or
                  copying a few lines would take the times nobody can see with them. */}
              {to ? (
                <button
                  type="button"
                  aria-label={`Play this line from ${clock(elapsedIn(current, to.to))}`}
                  className="pointer-events-none absolute -top-2.5 right-2 flex select-none items-center gap-1 rounded-full bg-primary px-2 py-0.5 font-sans text-xs font-semibold tabular-nums text-primary-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Play className="size-2.5 fill-current" />
                  {clock(elapsedIn(current, to.to))}
                </button>
              ) : null}
            </p>
          );
        })}
      </div>

      {/* Unaligned renditions hold the tagger's line rather than following the
          singing. Said once, at the foot, so nobody reads the static highlight
          as a bug. Undefined is not known yet, which is not the same as having none. */}
      {lines.length && current?.lineTimings !== undefined && !isAligned(current) ? (
        <p className="py-4 text-center text-xs text-muted-foreground/60">
          This rendition has no line timings yet — the highlight is the tagged line.
        </p>
      ) : null}
    </div>
  );
}
