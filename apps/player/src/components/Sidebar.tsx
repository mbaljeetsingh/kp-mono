/**
 * The navigation beside the page, on anything wider than a phone.
 *
 * It shrinks to its icons and stays that way on this device. On a laptop the list sits
 * between this and the player, and the list is what runs short of room. The names stay,
 * small and under the icons as on the phone's tabs: an icon alone has to be learned.
 */
import { ThemeToggle } from '@kp/ui/app/theme-toggle';
import { Button } from '@kp/ui/button';
import { Link } from '@tanstack/react-router';
import {
  Github,
  Heart,
  House,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Shield,
  Users,
} from 'lucide-react';

import { AccountButton } from '~/components/AccountButton';
import { BrandMark } from '~/components/BrandMark';
import { StoreBadges } from '~/components/StoreBadges';
import { CONTRIBUTE_URL, GITHUB_URL, PRIVACY_URL } from '~/lib/links';
import { useSmallSidebar } from '~/lib/sidebar';
import { cn } from '~/lib/utils';

/**
 * Search is not listed on a computer, where its box is always in the header and
 * a click in it opens the page. The ragi directory is a shelf on Home.
 */
export const HOME = { to: '/', label: 'Home', icon: House } as const;
export const RADIO = { to: '/radio', label: 'Radio', icon: Radio } as const;
const MAIN = [HOME, RADIO] as const;

const LIBRARY = [
  { to: '/favorites', label: 'Saved', icon: Heart },
  { to: '/playlists', label: 'Playlists', icon: ListMusic },
] as const;

export function Sidebar() {
  const [small, setSmall] = useSmallSidebar();
  const row = cn(
    'flex items-center rounded-lg text-muted-foreground hover:bg-accent/50 hover:text-foreground',
    small ? 'flex-col gap-1 py-2 text-[11px] leading-[14px]' : 'gap-2 px-3 py-2 text-sm'
  );
  const icon = cn('shrink-0', small ? 'size-5' : 'size-4');

  const links = (items: typeof MAIN | typeof LIBRARY) =>
    items.map(({ to, label, icon: Icon }) => (
      <Link
        key={to}
        to={to}
        className={row}
        activeProps={{ className: 'bg-accent text-foreground' }}
        activeOptions={{ exact: to === '/' }}
      >
        <Icon className={icon} />
        {label}
      </Link>
    ));

  return (
    <nav
      className={cn(
        'hidden shrink-0 flex-col gap-1 border-r border-border sm:flex',
        small ? 'w-19 px-2 py-4' : 'w-56 p-4'
      )}
    >
      <div
        className={cn('mb-4 flex items-center', small ? 'flex-col gap-3' : 'justify-between gap-2')}
      >
        <Link
          to="/"
          aria-label={small ? 'Kirtan Player — home' : undefined}
          className="flex items-center gap-2"
        >
          <BrandMark className={small ? 'size-8' : 'size-7'} />
          {small ? null : <span className="font-display text-lg font-semibold">Kirtan Player</span>}
        </Link>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={small ? 'Open the sidebar' : 'Shrink the sidebar'}
          title={small ? 'Open the sidebar' : 'Shrink the sidebar'}
          onClick={() => setSmall(!small)}
          className={cn('text-muted-foreground', !small && '-mr-2')}
        >
          {small ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
      </div>

      {links(MAIN)}

      {small ? (
        <hr className="mx-2 my-2 border-border" />
      ) : (
        <p className="mt-4 px-3 text-[11px] uppercase tracking-wider text-muted-foreground">
          Library
        </p>
      )}
      {links(LIBRARY)}

      {/* The player carries no editing UI: the archive grows in the
          workbench and the code grows on GitHub, so this is where it says so. */}
      <div className="mt-auto flex flex-col gap-2">
        {/* Offers the app rather than asking for help, so it sits above the
            ruled-off Contribute link, not in its stack. Phones get
            AppBanner instead; this sidebar is hidden there. */}
        {small ? null : <StoreBadges className="px-1" />}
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
          className={cn(
            'my-1 flex items-center border-y border-border font-medium text-primary hover:bg-primary/10',
            small
              ? 'flex-col gap-1 py-2.5 text-[11px] leading-[14px]'
              : 'gap-2 py-3 pl-3 pr-2 text-sm'
          )}
        >
          <Users className={icon} />
          {small ? 'Contribute' : 'Contribute shabads'}
        </a>
        {small ? null : (
          <>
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
          </>
        )}
        {/* The sidebar has the width to say which account this is, so it
            does; the phone header above does not, and keeps the circle. */}
        <div className={cn('flex items-center gap-1', small && 'flex-col')}>
          <div className={small ? undefined : 'min-w-0 flex-1'}>
            <AccountButton variant={small ? 'avatar' : 'row'} />
          </div>
          <ThemeToggle />
        </div>
      </div>
    </nav>
  );
}
