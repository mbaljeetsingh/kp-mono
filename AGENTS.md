# CLAUDE.md

pnpm monorepo on [Vite+](https://viteplus.dev) (`vp`): **Kirtan Player** — search, play and tag 20 years of kirtan from Sri Harmandir Sahib (audio streams straight from sgpc.net), plus a Python pipeline that identifies shabads in recordings and times their lyrics. [README.md](README.md) is the setup guide; [docs/architecture.md](docs/architecture.md) holds the decisions and why — read the relevant section before changing a layer.

## Layout

```
apps/player        public listening app (Vite + React + TanStack Router), account optional
apps/admin         tagging workbench ("Contribute"), auth required
apps/mobile        Expo app — exists for background audio
packages/core      @kp/core: segments, queue, read-along, coverage — the only place those rules live
packages/playback  @kp/playback: player store + audio driver seam (expo-audio | <audio>)
packages/api       @kp/api: Supabase client, Zod schemas, TanStack Query hooks (all data access)
packages/ui        shadcn/ui shared by player + admin; packages/ui-native for mobile
packages/tokens    theme + brand marks for web and native
packages/shared    types, stations, ragas
packages/crawler   sgpc.net → JSON → Postgres (cron or by hand, never in an app)
packages/aligner   Python: scan (which shabads, where) + align (line timings); see its README
supabase/          migrations + committed sample seed
```

## Commands

```bash
pnpm dev:player | dev:admin                  # https://kirtan-player.localhost / https://kirtan-admin.localhost (portless)
                                             # .claude/launch.json runs dev:port instead: :3000 / :3001
pnpm --filter @kp/mobile ios                 # native build + simulator; then `npx expo start`
pnpm db:start                                # local Supabase: API :54521, DB :54522, Studio :54523
pnpm lint && pnpm typecheck && pnpm test     # CI runs these, plus the checks below
pnpm format:check && pnpm tokens:check && pnpm theme:check && pnpm build
pnpm migrations:check                        # no migration already on main changed
pnpm test:db && pnpm test:sql                # permission matrix + pgTAP catalog, local stack
pnpm pipeline                                # scan then align against the local stack
cd packages/aligner && uv venv && uv pip install -e .   # once, for the Python tools
```

Tooling is Vite+ (docs in `node_modules/vite-plus/docs`); the root `vite.config.ts` holds the lint (Oxlint), format (Oxfmt) and task-cache config, and each app keeps its own `vite.config.ts`. `typecheck`, `test` and `build` run every package through `vp run -r` — type checks stay `tsc --noEmit` — and replay an unchanged package from the cache; a `VITE_*` variable or an app's `.env` changing is a cache miss, so a cached bundle never points at the wrong database. Tests import from `vite-plus/test`.

CI (`.github/workflows/ci.yml`) runs migrations:check, tokens:check, theme:check, format:check, lint, typecheck, test and build on every PR, and in a second job test:db and test:sql against a fresh local stack. `scan.yml`/`align.yml` start as soon as there is work — a database trigger dispatches them (`supabase/migrations/20260930000000_dispatch_scan_and_align.sql`) — and also run nightly as a sweep; the nightly scan then scans up to eight recordings nobody asked for (ragi-wise, untagged: #41). `crawl.yml` runs weekly. All run against the deployed project. `scan.yml` can also be run by hand with a `track_id` (one queued recording), `backfill` (the nightly eight) or `eval` (read-only measurement of the scan against published tags).

## Supabase — read this before touching the database

- **Migrations are applied in production. Never edit an existing file**; every schema change is a new timestamped file in `supabase/migrations/`. Revoke-then-grant for new objects, as `authz.sql` does.
- **The remote project is read-only for agents.** No writes, DDL, `db push` or `db reset` against it. Apply and test migrations locally (`npx supabase migration up --local`); the owner pushes them. When a change needs a migration on prod before the code deploys (a new column the admin selects, say), say so in the PR.
- The Supabase MCP server points at the **local** stack (`127.0.0.1:54521`), not prod.
- The local Docker volume may hold a full 49k-track crawl and hand-tagged renditions. `supabase db reset` restores only the committed sample seed — don't reset without asking.
- The seed accounts (README) are for local testing only: `admin@kirtanplayer.com` / `contributor@kirtanplayer.com`, password `password`.
- The service key bypasses RLS: CI secrets or a history-less shell only, never an app or a committed file.
- The GitHub token the dispatch trigger uses lives in Vault (`github_dispatch_token`), created by the owner in the SQL editor — never in a migration or a file. Test the trigger locally with a dummy secret only: a real token starts real runs against prod.

## Generated or checked copies — never edit by hand

- `packages/tokens/tokens-native.css` and `colors.ts`: `pnpm tokens:generate` (tokens:check fails on drift).
- The `theme-preload` block is duplicated in `apps/player/index.html` and `apps/admin/index.html` on purpose (it must run before paint); theme:check fails if they differ.
- `supabase/seed.sql`: `pnpm seed:generate`, sampled from a database holding a full crawl.

## Conventions

- **Data access goes through `@kp/api`** (queries, schemas, hooks); domain rules through `@kp/core`. Apps don't talk to Supabase or re-derive those rules themselves.
- **Oxlint enforces the rules of hooks** (eslint-plugin-react-hooks, loaded as `react-hooks-js`, so a suppression reads `// oxlint-disable-next-line react-hooks-js/<rule>`) — that's where this codebase's bugs have lived. Don't write refs during render; see the known-warnings note in architecture.md before "fixing" one. Lint is type-aware: an un-awaited promise is an error (`void` it if letting it go is deliberate).
- **Comments explain why**, often with the incident that forced the code. Match the density of the file you're in; keep a comment accurate when the code under it changes.
- **Tests**: Vitest (through `vp test`), in `core`, `playback`, `api` and the player's audio driver. Property and model tests use `@kp/core/prop`: a fixed seed in CI, `KP_DEEP=1` for a deep random run, `KP_SEED=<n>` to replay a failure — set on the package's own run (`KP_DEEP=1 pnpm --filter @kp/core test`), since `pnpm test` replays its cache and ignores both. A known bug a check found is pinned with `it.fails` and its smallest case until the fix lands; remove the `.fails` with the fix. There is no E2E; UI changes are verified in the browser (preview tools / Simulator) before they're called done.
- **Design**: gold palette, Google Sans for headings and Mukta Mahee for Gurbani, both from Google Fonts, the system font for the rest, three text tiers; mockup first for new UI.
- **Commits and PR titles**: `area[, area]: what changed, in plain words` — e.g. `aligner: …`, `player, mobile: …`, lowercase area, no conventional-commit prefixes.
- Don't add dependencies without asking; one used by more than one package goes in the `pnpm-workspace.yaml` catalog (`"catalog:"`). Formatting is Oxfmt, with Prettier's settings; a PostToolUse hook formats edited files.

## The scan → align pipeline (`packages/aligner`)

- **People publish, except the scan's strongest drafts.** Scan drafts are `status = 'shabad_linked'`, `source = 'scan'`, invisible to the player until someone reviews the edges and publishes. `scan.yml` sets `AUTO_PUBLISH`, so a draft that clears every `AUTO_*` gate in `scan_track.py` and overlaps nothing publishes itself, owned by nobody: `created_by` counts on the trust ladder. `scan_verdict` records which did. `pnpm pipeline` leaves it unset.
- **Deleting a scan draft is a rejection.** A trigger records it in `scan_rejections`; the scan never re-suggests that shabad on the recording, and `scan_draft_outcomes` (the auto-publish report) counts it. `renditions` holds only live rows.
- **Published is settled.** The scan never edits a rendition and suggests nothing mostly inside a published one. That rule lives in `write_drafts`, not the matching: `eval_scan.py` scores the scan against exactly those renditions. Mostly inside a person's own draft, it leaves a pointer rather than a second draft.
- **One scale.** Scan and align share `runtime.py` (model revision, `MIN_CONFIDENCE` 0.60). A model or decoding change means re-measuring with `eval_scan.py` (read-only; `--truth` takes a SQL-editor export) before changing any threshold.
- Transcripts are cached on disk and in the `transcripts` bucket, keyed by model and by how the audio was cut: another model's text, or text cut differently, is a different scale, never a cache hit.
- The audio is fetched server-side because sgpc.net sends no CORS headers; the browser cannot read archive audio.

## Deployment

Cloudflare Workers, one per app: `apps/<app>/wrangler.jsonc` (static assets plus the BaniDB proxy Worker, `packages/api/src/banidb-proxy.ts`), deployed by `.github/workflows/deploy.yml` — production on push to main, a preview version on PRs, only for apps whose workspace graph changed. It needs the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` (publishable key). Mobile builds go through EAS. Merging to `main` deploys the web apps, so anything that needs a migration first must say so before merge.

Checks and rollback are in docs/architecture.md ("Building and shipping"). Never run `wrangler deploy`, `versions upload` or `login` yourself; `pnpm --filter @kp/<app> preview:cf` is the local check.

Mobile releases, all from `apps/mobile` on an up-to-date `main` (`apps/mobile/store/README.md` has the detail):

- **JS-only change** → `npx eas-cli update --channel production --message "…"`. No store review; reaches installs of the same `version` (runtime policy `appVersion`).
- **Native change** (a native package, `app.json` native config, `patches/`, an SDK upgrade) → bump `version` in `app.json`, add `releaseNotes` in `store.config.json`, then `npx eas-cli build --platform all --profile production --auto-submit` and `KP_REVIEW_PHONE=… npx eas-cli metadata:push`. Build numbers auto-increment; the App Store version is read from `app.json` by `store.config.js` — never set it by hand.
- Builds and submits are the owner's call (they cost EAS quota and reach testers): propose them, don't run them unasked. Never commit signing keys, the service-account JSON or the review phone.

## Worktrees

A SessionStart hook runs `scripts/worktree/setup.sh` in a new worktree; it symlinks the gitignored files listed in `.worktreeinclude` (the apps' and supabase `.env`) from the main checkout, so editing one edits the original.

## Git

Never commit or stage; leave changes unstaged for the owner.
