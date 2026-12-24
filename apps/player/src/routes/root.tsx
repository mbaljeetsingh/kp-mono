/**
 * The shell: navigation, the outlet, and a transport that never unmounts.
 *
 * The bar sits outside the outlet deliberately — rendering it inside would
 * remount it on every navigation, which stops playback.
 *
 * The phone tab bar is not a fallback. Most listeners arrive on a phone from a
 * shared link, and for them this is the product; the native app earns its place
 * on background audio and the lock screen rather than being a toll gate.
 */
import { Link, Outlet, useLocation } from '@tanstack/react-router';
import { Toaster } from '@kp/ui/sonner';
import {
  Github,
  Heart,
  House,
  Library,
  ListMusic,
  Radio,
  Search,
  Shield,
  Users,
} from 'lucide-react';

import { AccountButton } from '~/components/AccountButton';
import { NowPlayingPanel } from '~/components/NowPlaying';
import { AuthDialog } from '~/components/AuthDialog';
import { NewPlaylistDialog } from '~/components/NewPlaylistDialog';
import { PlayerBar } from '~/components/PlayerBar';
import { BrandMark } from '~/components/BrandMark';
import { AppBanner } from '~/components/AppBanner';
import { StoreBadges } from '~/components/StoreBadges';
import { SearchField } from '~/components/SearchField';
import { ThemeToggle } from '@kp/ui/app/theme-toggle';
import { CONTRIBUTE_URL, GITHUB_URL, PRIVACY_URL } from '~/lib/links';
import { usePlayerKeys } from '~/lib/keys';
import { usePlayer } from '~/lib/player';
import { usePageScroll } from '~/lib/scroll';
import { useSession } from '~/lib/session';
import { cn } from '~/lib/utils';

/**
 * Search is not listed on a computer, where its box is always in the header and
 * a click in it opens the page. The ragi directory is a shelf on Home.
 */
const HOME = { to: '/', label: 'Home', icon: House } as const;
const RADIO = { to: '/radio', label: 'Radio', icon: Radio } as const;
const MAIN = [HOME, RADIO] as const;

const LIBRARY = [
  { to: '/favorites', label: 'Saved', icon: Heart },
  { to: '/playlists', label: 'Playlists', icon: ListMusic },
] as const;

/** The phone's, in the app's order. Library is Saved and Playlists together. */
const TABS = [
  HOME,
  { to: '/search', label: 'Search', icon: Search },
  RADIO,
  { to: '/favorites', label: 'Library', icon: Library },
] as const;

/** The tab a page belongs under. Everything else opens from one of Home's shelves. */
function tabFor(pathname: string): (typeof TABS)[number]['to'] {
  if (/^\/(search|time)\b/.test(pathname)) return '/search';
  if (/^\/radio\b/.test(pathname)) return '/radio';
  if (/^\/(favorites|playlists)\b/.test(pathname)) return '/favorites';
  return '/';
}

export function RootLayout() {
  const { newPlaylistOpen, setNewPlaylistOpen } = useSession();
  usePlayerKeys();
  const pathname = useLocation({ select: (l) => l.pathname });
  const column = usePageScroll();
  // Quick listen has a phone to itself while its lines play: its card is the player.
  // Before and after them its page is like any other, over the bar and the tabs: what
  // was already on would play there with nothing to pause it.
  const quickListen = pathname === '/quick-listen';
  const lines = usePlayer((s) => s.quick !== null && !s.quick.done);
  const alone = quickListen && lines && 'max-sm:hidden';

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <div className="flex min-h-0 flex-1">
        <nav className="hidden w-56 shrink-0 flex-col gap-1 border-r border-border p-4 sm:flex">
          <Link to="/" className="mb-4 flex items-center gap-2">
            <BrandMark className="size-7" />
            <span className="font-display text-lg font-semibold">Kirtan Player</span>
          </Link>

          {MAIN.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              activeProps={{ className: 'bg-accent text-foreground' }}
              activeOptions={{ exact: to === '/' }}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}

          <p className="mt-4 px-3 text-[11px] uppercase tracking-wider text-muted-foreground">
            Library
          </p>
          {LIBRARY.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              activeProps={{ className: 'bg-accent text-foreground' }}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}

          {/* The player carries no editing UI: the archive grows in the
              workbench and the code grows on GitHub, so this is where it says so. */}
          <div className="mt-auto flex flex-col gap-2">
            {/* Offers the app rather than asking for help, so it sits above the
                ruled-off Contribute link, not in its stack. Phones get
                AppBanner instead; this sidebar is hidden there. */}
            <StoreBadges className="px-1" />
            {/*
              Ruled off above and below.

              This is the one link in the sidebar that asks something of the
              reader rather than offering them something, and the archive only
              grows if it is taken up. Sitting in a stack with Source it read as
              one more footer link; alone between two rules it reads as the
              thing the app wants.

              A new tab, because the workbench is another site: leaving in this
              one would stop whatever is playing.
            */}
            <a
              href={CONTRIBUTE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="my-1 flex items-center gap-2 border-y border-border py-3 pl-3 pr-2 text-sm font-medium text-primary hover:bg-primary/10"
            >
              <Users className="size-4 shrink-0" />
              Contribute shabads
            </a>
            <a
              href={GITHUB_URL}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
            >
              <Github className="size-4" />
              Source
            </a>
            {/* A static page in public/, not a route: the stores link to it,
                and it moves to the landing page unchanged when there is one. */}
            <a
              href={PRIVACY_URL}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
            >
              <Shield className="size-4" />
              Privacy
            </a>
            {/* The sidebar has the width to say which account this is, so it
                does; the phone header above does not, and keeps the circle. */}
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <AccountButton variant="row" />
              </div>
              <ThemeToggle />
            </div>
          </div>
        </nav>

        <main ref={column} className="min-w-0 flex-1 overflow-y-auto">
          {/* The mark, which a phone had lost entirely: it lives in the
              sidebar, and the sidebar is what a narrow screen drops — so the
              one corner every site puts its way home in was empty. The badge
              alone rather than the badge and the name: the home screen prints
              "Kirtan Player" in display type an inch below this. */}
          <div
            className={cn(
              'flex items-center justify-between gap-1 px-4 pt-3 sm:hidden',
              quickListen && 'hidden'
            )}
          >
            <Link
              to="/"
              aria-label="Kirtan Player — home"
              // Padded down and to the right rather than all round, so the tap
              // target clears 44px without pulling the badge out of line with
              // the content below it.
              className="flex items-center py-1.5 pr-2"
            >
              <BrandMark className="size-8" />
            </Link>

            <div className="flex items-center gap-1">
              <AccountButton />
              <ThemeToggle />
            </div>
          </div>
          <div className="sticky top-0 z-10 hidden justify-center border-b border-border bg-background/95 px-6 py-3 backdrop-blur sm:flex">
            <SearchField className="max-w-xl flex-1" />
          </div>
          {/* A container, for the pages to lay themselves out by: with the
              sidebar on one side and the player on the other, a wide window
              says little about how wide this column is. */}
          <div className="@container mx-auto max-w-4xl px-4 py-4 sm:py-6">
            {quickListen ? null : <AppBanner />}
            <Outlet />
          </div>
        </main>

        {/* Wide screens get the full player beside the list rather than behind
            a sheet — there is room, and hiding it would be a phone habit
            imported onto a desktop. */}
        <NowPlayingPanel />
      </div>

      <div className={cn(alone)}>
        <PlayerBar />
      </div>

      {/* Below the player, not above it: the tabs are the app's floor, as in
          every phone music app, and the strip of what is playing sits on top
          of them rather than wedged between them and the thumb. */}
      <nav className={cn('flex border-t border-border sm:hidden', alone)}>
        {TABS.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className={cn(
              'flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] text-muted-foreground',
              tabFor(pathname) === to && 'text-primary'
            )}
          >
            <Icon className="size-4" />
            {label}
          </Link>
        ))}
      </nav>

      <AuthDialog />
      <NewPlaylistDialog open={newPlaylistOpen} onOpenChange={setNewPlaylistOpen} />
      <Toaster />
    </div>
  );
}
