# kp-mono — Kirtan Player

Search, play, and tag 20 years of kirtan from Sri Harmandir Sahib.

**[Player](https://kirtanplayer.com)** ·
**[Contribute](https://contribute.kirtanplayer.com)** (tagging workbench)

See [docs/BRD.md](docs/BRD.md), [docs/PRD.md](docs/PRD.md), and
[docs/sgpc-api.md](docs/sgpc-api.md) (verified source-API reference).

## Layout

```
apps/player/       public listening app — account optional (favorites, playlists)
apps/admin/        tagging workbench — auth required
apps/mobile/       Expo app — the reason any of this is native (background audio)

packages/core/     the playback and tagging model: segments, queue, read-along,
                   coverage. Plain TypeScript, no framework, and the only place
                   those rules exist.
packages/playback/ player store + the audio driver seam (expo-audio | <audio>)
packages/api/      Supabase client, Zod schemas, TanStack Query hooks
packages/ui/       shadcn/ui, shared by player and admin
packages/tokens/   theme and brand marks, shared by web and mobile
packages/shared/   types, stations, ragas

packages/crawler/  crawls sgpc.net → JSON → Postgres. Runs on cron, not in an app.
packages/aligner/  Python: suggests shabads from audio, writes line timings.
                   Same shape as the crawler — cron or by hand, never in an app.
supabase/          migrations
```

The frontends are React: Vite + TanStack Router on the web, Expo on mobile.
[docs/architecture.md](docs/architecture.md) records the shape and the
decisions behind it — what is shared, what deliberately is not, and why.

## Running locally

```bash
pnpm install
npx supabase start                              # Postgres + Auth + Studio
pnpm --filter @kp/player dev                    # → :3000
pnpm --filter @kp/admin  dev                    # → :3001
```

The phone needs a native build rather than a dev server, because the whole
point of it is background audio:

```bash
cp apps/mobile/.env.example apps/mobile/.env    # then fill in the two values
pnpm --filter @kp/mobile ios                    # builds and opens the simulator
```

After the first build, `npx expo start` in `apps/mobile` is enough — only a
native dependency needs building again.

That is the whole first run: a committed seed (`supabase/seed.sql`, issue #27)
is applied automatically after migrations, so a fresh clone gets a working
player and tagging queue with no network access — ~430 tracks sampled across
all three source trees, every artist, a handful of published shabads (some
with synced lyrics), and two accounts for testing the permission split:

| account                        | password   | trust         |
| ------------------------------ | ---------- | ------------- |
| `admin@kirtanplayer.com`       | `password` | `admin`       |
| `contributor@kirtanplayer.com` | `password` | `contributor` |

The same seed makes `supabase db reset` cheap — reset, and the sample is back.
It holds no shabad lines, which search by first letters reads: `pnpm fill:lines`
fetches them from BaniDB.
Artist photos are seeded as paths only (the images are not in git); tiles fall
back to gradients until `pnpm seed:artists` fetches them.

### The full catalogue

The seed is a sample. For all 49k tracks, crawl and load:

```bash
node --experimental-strip-types packages/crawler/src/crawl.ts         # ~11 min
node --experimental-strip-types packages/crawler/src/crawl-artists.ts # photos
node --experimental-strip-types packages/crawler/src/seed.ts          # tracks
node --experimental-strip-types packages/crawler/src/seed-artists.ts  # photos
```

The two crawl steps come first: the seeders read `out/crawl.json` and
`out/artists.json`, neither of which exists in a fresh clone. `pnpm seed` and
`pnpm seed:artists` are the same two steps with the local `SECRET_KEY` filled
in for you.

Regenerate the committed seed with `pnpm seed:generate` whenever the schema
moves or the sample should refresh — it samples a database holding a full
crawl (and refuses to run against one that doesn't).

## Shabad suggestions and synced lyrics

Two batch jobs turn tagging work into player features, both in
[packages/aligner](packages/aligner/README.md) (one-time setup:
`cd packages/aligner && uv venv && uv pip install -e .`):

- **scan** — consumes the _Suggest_ queue from admin and drafts which shabads a
  recording contains, for a human to review and publish.
- **align** — gives every _published_ rendition with a `shabad_id` its per-line
  timings, which the player's lyrics panel follows during playback.

On the deployed project these run themselves — `.github/workflows/scan.yml` and
`align.yml` as soon as there is work (a database trigger dispatches them, given
a `github_dispatch_token` in Vault — see `packages/aligner/README.md`) and
nightly as a sweep, `crawl.yml` weekly — once `SUPABASE_URL` and
`SUPABASE_SERVICE_KEY` exist as repo secrets. The weekly run covers all four
crawler steps, artists and photos included, so a deployed project needs no
manual seeding after the first one. Locally there is no scheduler on
purpose (a sleeping laptop makes cron a lie); after a tagging session run

```bash
pnpm pipeline
```

which is `pnpm scan && pnpm align` against the local stack, keys filled in the
same way the seed scripts do it. Publishing is the only human step in the loop:
someone reviews the boundaries in the workbench and presses publish. On the
deployed project the scan's strongest drafts skip that step and publish
themselves (`AUTO_PUBLISH` in `.github/workflows/scan.yml`).

Nothing about the crawl is committed — `packages/crawler/out` is gitignored, and
the seeders write to whatever `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` point
at, defaulting to the local stack. So loading a deployed project is the same two
commands with that project's values in the environment, from anywhere:

```bash
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_KEY=<service key> \
  node --experimental-strip-types packages/crawler/src/seed-artists.ts
```

The service key bypasses RLS, so it belongs in a CI secret or a shell that does
not keep history — never in an app or a committed file.

Re-crawl (~670 requests, ~11 min) with
`node --experimental-strip-types packages/crawler/src/crawl.ts`, then re-seed.
The crawl is a full re-crawl by design: incremental logic costs the same number
of requests and adds a class of bugs where changes are silently missed.

`--sample` crawls three artists per tree into `out/crawl.sample.json`. It never
writes `out/crawl.json`, and the seeder refuses a sample file even if you rename
it, because a sample crawl is a _successful_ crawl and nothing downstream could
otherwise tell the difference. A full run rotates the last good crawl to
`out/crawl.previous.json` first.

**A tree that returns nothing fails the crawl.** SGPC serves `403` to
datacentre IPs intermittently, and a tree whose root listing never arrived used
to come back as an empty array — one run reported 7,960 tracks as a complete
archive with ragiwise, 84% of it, missing. A `403` is now retried like a rate
limit, and a zero-track tree refuses to write `crawl.json` at all, so the last
good crawl survives and the workflow goes red. `--allow-partial` overrides it;
`--sample` is exempt.

**From GitHub, the crawl leaves through a home connection.** From 18 Oct 2026
the `403` stopped being intermittent: SGPC's Cloudflare challenges the crawler
from every GitHub-hosted runner, and serves the same request from a home
connection. So `crawl.yml` joins the runner to a
[Tailscale](https://tailscale.com) network and, for the two steps that read
SGPC, sends its traffic out through an exit node at home. Nothing from the
repository runs on that machine; it only forwards traffic. It does have to be
on: if it is not, the run fails in its first two minutes and says so, and can be
started again by hand.

The tailnet needs the exit node approved, `tag:ci` in `tagOwners`, and an
OAuth client with the `auth_keys` write scope tagged `tag:ci`. The workflow
needs three repository secrets:

| name                 | value                                             |
| -------------------- | ------------------------------------------------- |
| `TS_OAUTH_CLIENT_ID` | the OAuth client's ID                             |
| `TS_OAUTH_SECRET`    | the OAuth client's secret                         |
| `TS_EXIT_NODE`       | the exit node's Tailscale name or `100.x` address |

**After any `supabase db reset`, run `seed-artists.ts` too.** Object bytes live
outside Postgres, so a reset (or restoring a `pg_dump` into a fresh project)
brings back the `artists.photo_path` values while the images themselves are
gone — the ragi tiles go blank with nothing in the database to explain it. The
bucket itself is a migration now, so it always exists; only the uploads need
replaying, and they are idempotent.

## Deploying

Both web apps are Cloudflare Workers serving their built files, deployed by
`.github/workflows/deploy.yml`: a push to `main` deploys production
(kirtanplayer.com, contribute.kirtanplayer.com), and a pull request uploads a
preview version with its own workers.dev URL. Each app's config is
`apps/<app>/wrangler.jsonc`; `pnpm --filter @kp/<app> preview:cf` serves a
build locally the way Cloudflare does.

The workflow needs, in the repository settings:

| kind     | name                    | value                                                  |
| -------- | ----------------------- | ------------------------------------------------------ |
| secret   | `CLOUDFLARE_API_TOKEN`  | "Edit Cloudflare Workers" token, kirtanplayer.com zone |
| secret   | `CLOUDFLARE_ACCOUNT_ID` | the Cloudflare account                                 |
| variable | `VITE_SUPABASE_URL`     | the production project URL                             |
| variable | `VITE_SUPABASE_KEY`     | the **publishable** key (it ships in the bundle)       |

A build without the two `VITE_*` variables throws on first load, because
`src/lib/supabase.ts` refuses to ship a bundle pointing at `127.0.0.1`. See
`apps/<app>/.env.example`.

## Notes

- **Audio is never proxied.** It streams straight from SGPC, whose servers answer
  `206` with `accept-ranges: bytes`. Since 30 December 2026 the ragi-wise files
  play from `kirtan.sgpc.net`, and only in the phone app: a browser on another
  site gets `403`, unless Cloudflare still has a copy from somebody else's play.
- **Where a tree plays from is one row to edit**, in `audio_base_urls`, with no
  app update. If the old address comes back, delete the row: it plays on the web
  as well. The workbench, the scan and the aligner read `tracks.url`, which the
  row does not change.
- **Track ids are keyed on listing metadata, never on the URL.** SGPC has
  reorganised this archive once already; URL-keyed ids would strand every tag on
  the next move. Worth stating the limit precisely, because "content-keyed" over-
  promises: the key is who/when/which-slot, so it survives a **path change** but
  not a **rename**. Only dated daywise files survive both — every other tree
  includes the filename or a title derived from it. Closing that gap is
  reconciliation (match a renamed file on its unchanged size + mtime), not a
  better hash; tracked in #26. The definition lives in one place,
  `packages/crawler/src/track-id.ts`, because it was duplicated in the crawler
  and the seeder and the copies silently drifted.
- **The seeder never deletes.** `renditions.track_id` is `ON DELETE CASCADE`, so
  dropping a track row would take its tags with it. Files that vanish from the
  archive are stamped `missing_since` instead, which every view already excludes.
  It also refuses to run on a sample crawl, on a crawl with too many errors, or
  on one that would shrink the catalogue by more than 10% — `--force` overrides
  the last two, never the first.
- **No Web Audio** — the MP3s send no CORS headers, so waveforms and visualizers
  are unavailable without proxying. Playback and scrubbing are unaffected.
- **Listening never requires an account.** Signing in (email + password, same
  `auth.users` as admin) only moves favorites and recently played off one
  device and unlocks playlists. Guests keep both lists in localStorage, and they
  migrate into the account on first sign-in. Player auth is client-side only —
  the Supabase client persists no session on the server, so SSR renders every
  page signed-out and personalises after hydration.

## License

[AGPL-3.0-only](LICENSE) — the code. If you run a modified copy as a public
service, you must offer its source to the people using it.

The recordings are not ours to license: they are
published by SGPC at sgpc.net and streamed from there, never copied or
redistributed here. What this repo commits about them is catalogue metadata —
filenames, dates, artist directories — not audio.
