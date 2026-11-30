/**
 * App Store and Google Play badges, side by side.
 *
 * New tab: these leave the site for a store page, and the player may be
 * mid-song — navigating away would stop it.
 *
 * The official badges differ in width (App Store 120×40, Google Play 134×40)
 * and belong at equal height, so each takes a share of the row in proportion
 * to its own width rather than half of it. In the sidebar that comes out
 * around 29px tall, under Apple's suggested 40px; side by side was preferred
 * over stacking them. Phones use AppBanner instead.
 */
import { STORES } from '~/lib/links';
import { cn } from '~/lib/utils';

export function StoreBadges({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      {STORES.map(({ id, url, badge, alt, badgeWidth }) => (
        <a
          key={id}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-0"
          style={{ flex: `${badgeWidth} 1 0` }}
        >
          <img src={badge} alt={alt} className="h-auto w-full" />
        </a>
      ))}
    </div>
  );
}
