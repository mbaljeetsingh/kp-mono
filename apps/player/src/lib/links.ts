/**
 * The doors out of the player, named once.
 *
 * The player deliberately carries no editing UI: the archive grows in the
 * tagging workbench and the code grows on GitHub, so this is where the app
 * says so. A file rather than inline hrefs so a domain change is one line.
 *
 * `contribute.`, not `admin.`: the workbench is the public door for tagging,
 * and "admin" told visitors it wasn't for them — the opposite of the trust
 * model, where every signed-in account may tag.
 */
export const GITHUB_URL = 'https://github.com/mbaljeetsingh/kp-mono';
/** Static, in public/privacy — see the comment there. */
export const PRIVACY_URL = '/privacy/';
/**
 * The native apps, for background audio and the lock screen. One list so the
 * sidebar badges and the phone banner cannot disagree about which stores exist.
 * `label` is the short text button; `alt` is what the badge image says;
 * `badgeWidth` is the official badge's width at 40px tall, so a row of them
 * can share space in proportion and stay the same height.
 */
export const STORES = [
  {
    id: 'ios',
    label: 'App Store',
    alt: 'Download on the App Store',
    url: 'https://apps.apple.com/app/id6820055345',
    badge: '/brand/badge-app-store.svg',
    badgeWidth: 120,
  },
  {
    id: 'android',
    label: 'Play',
    alt: 'Get it on Google Play',
    url: 'https://play.google.com/store/apps/details?id=com.beejaysoft.kirtanplayer',
    badge: '/brand/badge-google-play.png',
    badgeWidth: 134,
  },
] as const;
export const CONTRIBUTE_URL = 'https://contribute.kirtanplayer.beejaysoft.com/';

/**
 * BaniDB, through the dev proxy.
 *
 * Same-origin in dev as well as production: BaniDB caches its allow-origin
 * header across ports, so a direct call from :3000 gets a response cached for
 * another origin and is blocked. See the proxy in vite.config.ts.
 */
export const BANIDB_BASE = '/banidb';
