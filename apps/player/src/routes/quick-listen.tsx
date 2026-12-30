/**
 * Quick listen: one line each from ten ragis, then the ten to choose from.
 *
 * What a line is and when it ends are @kp/core's quick-listen.ts, and the run is
 * the player's, so this page only draws it. The button that opened it has already
 * started it (useStartQuickListen): Safari lets a page make sound only on the back
 * of a tap. A reload or a shared link had no tap, and gets a button for one.
 *
 * On a phone it has the screen to itself (root.tsx) and its card is the player. On
 * a computer it sits in the middle column, over the player bar.
 */
import { useOpeningLine } from '@kp/api';
import {
  artworkFor,
  dayPartById,
  elapsedIn,
  HOME_COPY,
  inFull,
  LINE_CARD_TEXT_SIZE,
  playableTile,
  progressPct,
  segmentTotal,
  type Playable,
} from '@kp/core';
import { LOAD_FAILED } from '@kp/playback';
import { useCanGoBack, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { AudioLines, LoaderCircle, Pause, Play, SkipForward, X } from 'lucide-react';
import type { ReactNode } from 'react';

import { ArtTile, PlayableArt } from '~/components/ArtTile';
import { CoverShelf } from '~/components/Cover';
import { FavoriteButton } from '~/components/FavoriteButton';
import { ShabadList } from '~/components/ShabadList';
import { BANIDB_BASE } from '~/lib/links';
import { playerActions, usePlayer } from '~/lib/player';
import { useStartQuickListen } from '~/lib/quick-listen';
import { artistPhotoUrl } from '~/lib/supabase';
import { clock, cn } from '~/lib/utils';

const PRIMARY =
  'flex h-[54px] items-center justify-center gap-2 rounded-full bg-primary px-8 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60';

export function QuickListenRoute() {
  const { part, shabad } = useSearch({ from: '/quick-listen' });
  const { start, pending } = useStartQuickListen();
  const quick = usePlayer((s) => s.quick);
  const again = () => start({ part: dayPartById(part), shabadId: shabad });

  if (quick && !quick.done) return <Running />;

  if (quick) {
    return (
      <Frame title={HOME_COPY.quick.heard} note="Tap one to play it in full">
        <ShabadList items={[...quick.heard]} view={shabad ? 'recording' : 'shabad'} />
        {/* One shabad has only the ragis it has, and they have just been heard. */}
        {shabad ? null : (
          <button
            type="button"
            onClick={again}
            disabled={pending}
            className={cn(PRIMARY, 'sticky bottom-0 mt-3 w-full sm:w-auto sm:self-start')}
          >
            {pending ? <LoaderCircle className="size-5 animate-spin" /> : <AudioLines />}
            {HOME_COPY.quick.more}
          </button>
        )}
      </Frame>
    );
  }

  return (
    <Frame title={HOME_COPY.quick.title}>
      <div className="flex min-h-80 flex-1 flex-col items-center justify-center gap-6 rounded-2xl bg-muted px-8 text-center">
        <p className="max-w-xs text-pretty text-muted-foreground">{HOME_COPY.quick.about}</p>
        <button type="button" onClick={again} disabled={pending} className={PRIMARY}>
          {pending ? (
            <LoaderCircle className="size-5 animate-spin" />
          ) : (
            <Play className="size-4 fill-current" />
          )}
          Start
        </button>
      </div>
    </Frame>
  );
}

function Frame({
  title,
  note,
  alone,
  children,
}: {
  title: string;
  note?: string;
  /** Nothing else is on a phone's screen, so it fills it. */
  alone?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();

  return (
    <section className={cn('flex flex-col', alone && 'max-sm:min-h-[calc(100dvh-2rem)]')}>
      <header className="relative flex min-h-12.5 items-center justify-center pb-3.5 text-center sm:items-baseline sm:justify-between">
        <button
          type="button"
          aria-label="Close"
          onClick={() => (canGoBack ? router.history.back() : void navigate({ to: '/' }))}
          className="absolute top-0 left-0 flex size-9 items-center justify-center rounded-full bg-muted hover:bg-accent sm:hidden"
        >
          <X className="size-5" />
        </button>
        <div className="sm:flex sm:w-full sm:items-baseline sm:justify-between">
          <h1 className="leading-5 font-semibold sm:font-display sm:text-3xl">{title}</h1>
          {note ? (
            <p className="text-[12.5px] leading-4 text-muted-foreground tabular-nums sm:text-sm">
              {note}
            </p>
          ) : null}
        </div>
      </header>
      {children}
    </section>
  );
}

function Running() {
  const item = usePlayer((s) => s.current);
  const items = usePlayer((s) => s.items);
  const index = usePlayer((s) => s.index);
  const line = useOpeningLine(BANIDB_BASE, item);
  if (!item) return null;

  const ragi = item.subtitle ?? item.artist ?? '';
  const next = items[index + 1];

  return (
    <Frame title={HOME_COPY.quick.title} note={`${index + 1} of ${items.length}`} alone>
      <div className="flex flex-1 flex-col @2xl:grid @2xl:flex-none @2xl:grid-cols-[1.36fr_1fr] @2xl:gap-8">
        <LineCard item={item} line={line.text} index={index} total={items.length} />

        <div className="flex flex-col px-0.5">
          <p className="mt-3.5 line-clamp-3 min-h-[2lh] leading-[1.42] text-pretty text-muted-foreground @2xl:mt-1 @2xl:line-clamp-none @2xl:min-h-0 @2xl:text-[19px] @2xl:text-foreground">
            {line.translation}
          </p>
          <div className="mt-3.5 flex items-center gap-3 @2xl:mt-5">
            <ArtTile
              name={ragi}
              src={artistPhotoUrl(item.artistPhoto)}
              rounded="full"
              className="size-12 text-xl"
            />
            <div className="min-w-0">
              <p className="truncate leading-[21px] font-semibold">{ragi}</p>
              {/* Its line is held, so the buttons under it stay under the thumb. */}
              <p className="h-[17px] truncate text-[13px] leading-[17px] text-muted-foreground">
                {line.source}
              </p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3 @2xl:mt-6">
            <FavoriteButton
              id={item.id}
              name={item.title}
              className="size-[54px] shrink-0 bg-muted [&_svg]:size-6!"
            />
            <button
              type="button"
              onClick={playerActions.playInFull}
              className={cn(PRIMARY, 'min-w-0 flex-1 px-3 whitespace-nowrap')}
            >
              <Play className="size-4 shrink-0 fill-current max-[340px]:hidden" />
              Play in full
              <span className="text-sm font-normal tabular-nums opacity-75">
                {clock(segmentTotal(inFull(item), 0))}
              </span>
            </button>
            <button
              type="button"
              aria-label={next ? 'Next' : 'Finish'}
              onClick={playerActions.next}
              className="flex size-[54px] shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
            >
              <SkipForward className="size-6 fill-current" />
            </button>
          </div>
          <p className="mt-4 hidden items-center gap-2 text-[13px] text-muted-foreground @2xl:flex">
            <Key>L</Key> next <Key>J</Key> back
          </p>
        </div>
      </div>

      {next ? <NextUp item={next} /> : null}
      {next ? (
        <div className="mt-8 hidden @2xl:block">
          <CoverShelf
            title="Next"
            items={items.slice(index + 1)}
            onPress={(ahead) => playerActions.playAt(index + 1 + ahead)}
          />
        </div>
      ) : null}
    </Frame>
  );
}

/** The line itself, on its shabad's colour. A tap anywhere on it pauses. */
function LineCard({
  item,
  line,
  index,
  total,
}: {
  item: Playable;
  /** Null while BaniDB is being asked for it. */
  line: string | null;
  index: number;
  total: number;
}) {
  const playing = usePlayer((s) => s.playing);
  const starting = usePlayer((s) => s.starting !== null);
  const Icon = playing ? Pause : Play;

  return (
    <div
      // The button in its corner is what a keyboard and a screen reader press.
      onClick={(event) => {
        if (!(event.target as Element).closest('button')) playerActions.toggle();
      }}
      style={{ backgroundImage: artworkFor(playableTile(item).seed).backgroundImage }}
      className="@container relative flex max-h-[420px] min-h-60 flex-1 cursor-pointer flex-col overflow-hidden rounded-2xl text-white @2xl:h-[400px]"
    >
      <span aria-hidden className="absolute inset-0 bg-linear-to-b from-black/5 to-black/30" />
      <div className="relative flex flex-1 flex-col p-5 pb-4 @sm:px-7 @sm:pt-6">
        <Marks index={index} total={total} />
        <p
          lang={item.titleGurmukhi ? 'pa' : undefined}
          className="my-auto font-gurbani leading-[1.55] font-semibold text-balance"
          // As the card is wide, until four rows of it are as much as the card is tall.
          style={{ fontSize: `min(${LINE_CARD_TEXT_SIZE * 100}cqw, 56px)` }}
        >
          {line}
        </p>
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={playerActions.toggle}
            className="-m-2 p-2"
          >
            {starting ? (
              <LoaderCircle className="size-6 animate-spin" />
            ) : (
              <Icon className="size-6 fill-current" />
            )}
          </button>
          <LineClock />
        </div>
      </div>
    </div>
  );
}

/** One mark for each line: those heard, the one playing filling up, those to come. */
function Marks({ index, total }: { index: number; total: number }) {
  const pct = usePlayer((s) => progressPct(s.current, s.position, s.duration));
  return (
    <div aria-hidden className="flex gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-[3.5px] flex-1 overflow-hidden rounded-full',
            i < index ? 'bg-white' : 'bg-white/25'
          )}
        >
          {i === index ? (
            <span className="block h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
          ) : null}
        </span>
      ))}
    </div>
  );
}

function LineClock() {
  const text = usePlayer((s) =>
    s.failed !== null
      ? LOAD_FAILED
      : `${clock(elapsedIn(s.current, s.position))} / ${clock(segmentTotal(s.current, s.duration))}`
  );
  return <span className="text-[13px] tabular-nums text-white/90">{text}</span>;
}

/** Who is next, on a phone. Asking for their line here also has it ready in time. */
function NextUp({ item }: { item: Playable }) {
  const { text } = useOpeningLine(BANIDB_BASE, item);
  return (
    <button
      type="button"
      onClick={playerActions.next}
      className="-mx-4 mt-5 -mb-4 rounded-t-2xl border-t border-border bg-card px-[18px] pt-3 pb-5 text-left sm:hidden"
    >
      <span className="block text-[12.5px] leading-4 text-muted-foreground">Next</span>
      <span className="mt-1.5 flex items-center gap-3">
        <PlayableArt item={item} className="size-11 text-lg" />
        <span className="min-w-0 flex-1">
          <span
            lang={item.titleGurmukhi ? 'pa' : undefined}
            className="block truncate font-gurbani leading-[23px]"
          >
            {text}
          </span>
          <span className="block truncate text-[12.5px] leading-[17px] text-muted-foreground">
            {item.subtitle ?? item.artist}
          </span>
        </span>
      </span>
    </button>
  );
}

function Key({ children }: { children: string }) {
  return (
    <kbd className="rounded-md border border-input px-1.5 py-0.5 font-sans text-xs font-semibold text-foreground not-first:ml-2">
      {children}
    </kbd>
  );
}
