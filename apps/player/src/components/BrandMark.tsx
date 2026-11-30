/**
 * The badge mark in its light and dark variants.
 *
 * Both images are always in the DOM and CSS picks one, so the right mark is
 * there on first paint — the theme-preload script sets the class before it.
 * `className` sizes both (`size-7`); the visibility classes are added here.
 */
import { cn } from '~/lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <>
      <img src="/brand/logo-badge.svg" alt="" className={cn('dark:hidden', className)} />
      <img src="/brand/logo-badge-dark.svg" alt="" className={cn('hidden dark:block', className)} />
    </>
  );
}
