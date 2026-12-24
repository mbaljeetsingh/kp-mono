/**
 * Routes, defined in code.
 *
 * Code-based rather than file-based: the file-based router needs a codegen step
 * and a Vite plugin, and this tree is shorter than the one it would generate.
 *
 * Each route is spelled out rather than built by a helper. TanStack Router
 * derives its whole type-safe surface — every `to`, every `params` — from these
 * literals, and wrapping createRoute in a function collapses all of it to
 * `"/" | "." | ".."`.
 */
import { closeQuickListen } from '@kp/api';
import { dayPartById } from '@kp/core';
import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';

import { playerStore } from '~/lib/player';
import { FavoritesRoute } from '~/routes/favorites';
import { HomeRoute } from '~/routes/index';
import { ManyRagisRoute } from '~/routes/many-ragis';
import { PlaylistRoute } from '~/routes/playlist';
import { PlaylistsRoute } from '~/routes/playlists';
import { QuickListenRoute } from '~/routes/quick-listen';
import { RadioRoute } from '~/routes/radio';
import { RagiRoute } from '~/routes/ragi';
import { RagisRoute } from '~/routes/ragis';
import { RecentRoute } from '~/routes/recent';
import { RootLayout } from '~/routes/root';
import { SearchRoute } from '~/routes/search';
import { ShabadRoute } from '~/routes/shabad';
import { ShabadsRoute } from '~/routes/shabads';
import { openSharedLink } from '~/routes/shared';
import { TimeRoute } from '~/routes/time';

const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomeRoute,
});
const shabadsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shabads',
  validateSearch: (s: Record<string, unknown>): { sort?: 'popular' } =>
    s.sort === 'popular' ? { sort: 'popular' } : {},
  component: ShabadsRoute,
});
const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search',
  validateSearch: (s: Record<string, unknown>): { q?: string } =>
    typeof s.q === 'string' ? { q: s.q } : {},
  component: SearchRoute,
});
const timeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/time/$part',
  beforeLoad: ({ params }) => {
    if (!dayPartById(params.part)) throw redirect({ to: '/search', replace: true });
  },
  component: TimeRoute,
});
const manyRagisRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/many-ragis',
  component: ManyRagisRoute,
});
const shabadRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shabad/$shabadId',
  beforeLoad: ({ params }) => {
    if (!/^\d{1,9}$/.test(params.shabadId)) throw redirect({ to: '/many-ragis', replace: true });
  },
  component: ShabadRoute,
});
const quickListenRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/quick-listen',
  validateSearch: (s: Record<string, unknown>): { part?: string; shabad?: number } => ({
    ...(typeof s.part === 'string' && dayPartById(s.part) ? { part: s.part } : {}),
    ...(Number.isSafeInteger(s.shabad) ? { shabad: s.shabad as number } : {}),
  }),
  // The page closing, however it closes. Not an effect's clean-up, which also runs
  // when React mounts the page twice in development.
  onLeave: () => closeQuickListen(playerStore),
  component: QuickListenRoute,
});
const ragisRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ragis',
  component: RagisRoute,
});
const ragiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ragis/$name',
  component: RagiRoute,
});
const radioRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/radio',
  component: RadioRoute,
});
const favoritesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/favorites',
  component: FavoritesRoute,
});
const recentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/recent',
  component: RecentRoute,
});
const playlistsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/playlists',
  component: PlaylistsRoute,
});
const playlistRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/playlists/$id',
  component: PlaylistRoute,
});
const sharedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/r/$id',
  // `t` is passed through raw; what counts as a usable one is core's call.
  validateSearch: (s: Record<string, unknown>): { t?: unknown } => ({ t: s.t }),
  loaderDeps: ({ search }) => ({ t: search.t }),
  loader: ({ params, deps }) => openSharedLink(params.id, deps.t),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  shabadsRoute,
  searchRoute,
  timeRoute,
  manyRagisRoute,
  shabadRoute,
  quickListenRoute,
  ragisRoute,
  ragiRoute,
  radioRoute,
  favoritesRoute,
  recentRoute,
  playlistsRoute,
  playlistRoute,
  sharedRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
