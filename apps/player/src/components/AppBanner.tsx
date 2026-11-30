/**
 * Phone-only nudge to the native app, at the top of every page.
 *
 * The web player stops when the screen locks; the app is what plays in the
 * background, so that is the one reason given. One store, not two: a phone
 * knows which it is, and two black badges at the foot of a long list read as
 * an afterthought. An unrecognised device (a desktop browser narrowed to
 * phone width) gets both, since there is nothing to guess from.
 *
 * Closing it is remembered. Storage can throw (private windows, blocked site
 * data), so it fails open: the banner shows, and a close lasts the visit.
 */
import { useState } from 'react';
import { X } from 'lucide-react';

import { BrandMark } from '~/components/BrandMark';
import { STORES } from '~/lib/links';

const DISMISSED_KEY = 'kp:app-banner-dismissed';

type Store = 'ios' | 'android' | 'both';

function detectStore(): Store {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac with touch points.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  if (/Android/.test(ua)) return 'android';
  return 'both';
}

function wasDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

const GET =
  'rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90';

export function AppBanner() {
  const [open, setOpen] = useState(() => !wasDismissed());
  const [store] = useState(detectStore);
  if (!open) return null;

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      /* the banner stays closed for this visit only */
    }
  };

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-border bg-card p-3 sm:hidden">
      <BrandMark className="size-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium leading-tight">Kirtan Player app</p>
        <p className="text-xs leading-tight text-muted-foreground">Plays in the background</p>
      </div>
      {STORES.filter((s) => store === 'both' || s.id === store).map(({ id, url, label, alt }) => (
        // aria-label: the visible "Get" doesn't say where it goes; a screen
        // reader would otherwise announce just "Get, link". It starts with
        // "Get" so voice control ("tap Get") still matches what's on screen.
        <a
          key={id}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Get: ${alt}`}
          className={GET}
        >
          {store === 'both' ? label : 'Get'}
        </a>
      ))}
      <button
        type="button"
        onClick={close}
        aria-label="Dismiss"
        className="ml-1 -mr-2 flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/50"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
