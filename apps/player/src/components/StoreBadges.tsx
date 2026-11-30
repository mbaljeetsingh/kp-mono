/**
 * App Store and Google Play badges, side by side.
 *
 * New tab: these leave the site for a store page, and the player may be
 * mid-song — navigating away would stop it. Each badge takes half the row so
 * the pair scales to the sidebar's width. Phones use AppBanner instead.
 */
import { APP_STORE_URL, PLAY_STORE_URL } from '~/lib/links';
import { cn } from '~/lib/utils';

export function StoreBadges({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">
        <img
          src="/brand/badge-app-store.svg"
          alt="Download on the App Store"
          className="h-auto w-full"
        />
      </a>
      <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">
        <img
          src="/brand/badge-google-play.svg"
          alt="Get it on Google Play"
          className="h-auto w-full"
        />
      </a>
    </div>
  );
}
