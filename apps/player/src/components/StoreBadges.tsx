/**
 * App Store and Google Play badges, side by side.
 *
 * New tab: these leave the site for a store page, and the player may be
 * mid-song — navigating away would stop it. Each badge takes half the row so
 * the pair scales to the sidebar's width. Phones use AppBanner instead.
 */
import { STORES } from '~/lib/links';
import { cn } from '~/lib/utils';

export function StoreBadges({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      {STORES.map(({ id, url, badge, alt }) => (
        <a key={id} href={url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">
          <img src={badge} alt={alt} className="h-auto w-full" />
        </a>
      ))}
    </div>
  );
}
