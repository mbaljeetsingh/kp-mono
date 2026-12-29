# Architecture

Three frontends over one Supabase backend, with the rules that are easy to get
wrong extracted into plain TypeScript that all three share.

The backend is not part of this story: the migrations, the crawler and the
aligner know nothing about a frontend.

## Why there is a native app

Background playback with lock-screen controls. An installed PWA on iOS stops
roughly 30 seconds after being paused from the lock screen, which kills the one
use case that matters — a 70-minute set left running.

Native did not have to mean React Native. Capacitor around the previous Nuxt app
would have reached the same OS integration via `@capgo/native-audio`. React
Native was a deliberate choice to learn the stack on a project worth caring
about, taken with the cost understood.

## Layout

```
apps/
  mobile/   Expo SDK 57 · Expo Router · expo-audio · NativeWind v5
  player/   Vite · React · TanStack Router · Tailwind 4 · shadcn/ui
  admin/    Vite · React · TanStack Router · Tailwind 4 · shadcn/ui   (workbench)
packages/
  core/      segment model, row mapper, repeat, timings — no framework
  playback/  Zustand store + audio drivers (expo-audio | HTMLAudio)
  api/       Supabase client, TanStack Query hooks, Zod schemas
  shared/    types, stations, ragas
  ui/        shadcn/ui on Base UI — web and admin
  ui-native/ React Native Reusables — the same model for the phone, on NativeWind
  tokens/    design tokens → one CSS variable set for web and native
```

## What can and cannot be shared

Components cannot. One renders DOM, the other renders native views, and no
amount of structure changes that. React Native Web and Tamagui would, at the
cost of the whole web app inheriting RN's component vocabulary — a bad trade for
a data-dense admin workbench that is keyboard-driven, with a real
`<input type="range">` on the timeline, a `<table>` for the permission matrix,
and focus management that comes free from Base UI.

What is shared instead is the _vocabulary_. `packages/ui` and
`packages/ui-native` are both shadcn, and both style themselves from the same CSS
variables in `packages/tokens`, so `bg-primary` means one colour in a Vite build
and in Metro. A component has a twin on the other side rather than a translation.

The duplication that remains is components: ArtTile, ShabadRow, QueueList, the
shabad search, Home's shelves and Quick listen are each drawn twice, against
nearly eight thousand lines of logic that genuinely are shared. That ratio is
the whole argument for this shape.

Everything else goes in `packages/`. The rule: **if it does not render, it does
not belong in an app.**

## Components

`packages/ui` is shadcn on Base UI, shared by player and admin. Its components
import relative paths rather than a `@/` alias, so consuming apps need no alias
config; each app's stylesheet adds `@source` for the package, or Tailwind scans
only the app and strips every class the components use.

`packages/ui-native` is the same idea for the phone. Three things about it are
worth knowing before running the CLI:

- It writes `@/lib/utils` imports, which shadcn projects resolve through a
  tsconfig path. That cannot work here — Metro resolves aliases globally rather
  than per package, so `@/` inside the package would point at whichever app is
  bundling. `scripts/derelative.mjs` rewrites them, and `pnpm add` runs it.
- The registry targets **NativeWind v4** and we are on the v5 RC. `cssInterop` is
  gone in v5 (its replacement is `styled`, which returns a wrapped component
  rather than mutating), and `placeholderClassName` is now a `placeholder:`
  variant. Both are patched locally; the components are ours once copied.
- The package typechecks standalone (`pnpm --filter @kp/ui-native typecheck`).
  That is the only way those errors surface, because an app compiles only what
  it imports — thirty unused components would otherwise sit there broken and
  silent.

All 32 components are present; Button, Input and Badge are adopted so far.

Icons come from `lucide-react-native`, which draws through `react-native-svg`.
Nothing in the app imports `react-native-svg` directly, so a dependency audit
will offer to remove it — and removing it blanks every icon in the app.

## Decisions

**expo-audio, not react-native-track-player.** RNTP v5 went commercial in May
2026 — EUR 99/month or 999/year, with no documented exemption for open source. v4
stays Apache-2.0 but is frozen. Putting core playback on that footing is the same
trade we refused when we passed on Uniwind for paywalling Reanimated 4.
expo-audio ships in the SDK, does background playback, `setActiveForLockScreen()`
and `seekTo`, and its config plugin writes Android's foreground service so no
native code lives here.

**Zustand, not React Context.** There is exactly one audio element app-wide, and
the direct port of that is Context — which re-renders every consumer on any
change. At a 100ms status interval that is the whole subtree, ten times a second,
forever. Zustand with selector subscriptions keeps it to the seek bar and the
read-along.

**100ms status updates, not the 500ms default.** The read-along follows sparse
`lineTimings`, and half-second granularity visibly lags the singing. It also sets
how precisely playback can stop at a segment's end.

**`interruptionMode: 'doNotMix'`.** Required alongside `setActiveForLockScreen`,
which in turn is required or Android stops background playback after about three
minutes.

**NativeWind v5 RC, pinned exact.** Taken knowingly: v5 has sat on `5.0.0-rc.0`
for a while and `react-native-css` is also an RC. The payoff is Tailwind 4 on
both web and mobile, so `packages/tokens` emits one shape rather than two.
Neither RC may carry a caret. The cost shows up in the Reusables port above.

**MMKV, not AsyncStorage.** The player writes on every track change and again
whenever a resume position is worth keeping, which during playback is every few
seconds. MMKV is synchronous and in-process. The read matters more than the
write: `hydrate()` awaits three keys before the restored queue can paint. The
storage seam stays async because `@kp/playback` and `@kp/api` ask for that and a
web build fulfils it with localStorage. v4 is `createMMKV()`, not `new MMKV()`.

**Native tabs, not a hand-written bar.** The transport must sit above the tabs
and outside every screen or it unmounts on each tab change and playback stops —
and it cannot be a sibling of the navigator, because react-native-screens renders
into native views that paint over anything JS puts beside them. That once forced
a custom tab bar. `NativeTabs.BottomAccessory` is the slot iOS 26 puts above the
tab bar for exactly this, so the workaround became the platform's own answer.
Five tabs, because iOS hides the sixth onward behind "More"; playlists moved out
of the group and are reached from Saved.

**Home is one list, drawn twice.** `HOME_SECTIONS` in `@kp/core` says which
sections Home has and in what order, `HOME_COPY` what they are called, and the
rules for when one is worth showing sit beside them (`home.ts`). Each app maps a
section to its own component, so a new shelf that only one app knows about fails
that app's typecheck rather than letting the two drift. Popular is not on it:
the most played shabad had 21 plays when this was decided (December 2026), so
the shelf ranked very little. It is still a sort under "See all". Only the web
had been counting until then. Both apps count now, by one rule: thirty seconds of
a shabad heard (`listen.ts` in `@kp/core`).

**"New" is when it went live.** `renditions.published_at` is stamped by a trigger
the first time a row is published and never again. `created_at` is when it was
drafted, and on 23 December 2026 1,543 drafts from October and November were
published in an afternoon: "Recently added" listed them below everything drafted
since. The shelf holds one shabad per ragi (`new_shabads`), because recordings
are tagged a ragi's set at a time. It is "Recently added" for everybody, with no
count. Until 29 December 2026 it could be "New since your last visit: 66 shabads,
by 18 ragis", which counted from a date nobody remembers and read as a backlog.
The last visit is still kept on the device, because "More from" a ragi changes
once a visit, but it is no longer sent with a request. `new_shabads` still counts
by date for the installed apps that ask it to.

**Recently played keeps still while somebody is looking at it.** Every play puts
a shabad first in the list, so the tiles moved under the finger, and moved again
with each one the queue went on to. One already on screen now stays where it is,
and one that is not goes in front (`steadyOrder` in `@kp/core`). It is latest
first again whenever they come back to it, from another page or another app. The
full player opens over the page and closes back to it, so that is not leaving.

**Quick listen plays excerpts, and an excerpt is not a play.** One line each from
ten ragis, then it stops and lists them. An excerpt is the same `Playable` with
nearer edges, and `full` for where the shabad really starts and ends, so
stopping, seeking and progress need no second path. Hearing a line must not count
as a play, land in Recently played, leave a resume position or repeat, and each
of those asks for `full` where it is decided. It has an end on purpose. A feed of
lines that never stopped would get people through Gurbani, not to it.

**Both scripts, and no language menu.** A row shows the Gurmukhi line and the
English title, which left the menu at the top of every page nothing to choose
but the letters to search with. That is the ਅ button in the search box now,
stored under the menu's old key, so whoever picked ਪੰਜਾਬੀ still searches in
Gurmukhi. Where only one line fits, the small player and the lock screen, it is
the English title, beside a tile lettered in Gurmukhi (the web's lock screen has
the ragi's photo).

**No browsing by raag yet; time of day instead.** BaniDB has the raag a shabad is
written in, and ragis often sing it in another, so a shelf by it would be wrong
about what you hear. `renditions.raag` is the raag it was sung in, marked by ear
in the workbench, and almost no row has one. When enough do, it belongs after
"Sung at this hour" in `HOME_SECTIONS`. The hour is already a fact about the
recording: the archive names each one's slot (`shabads.sung_sec`).

**Reanimated needs a Babel config.** NativeWind v5 needs no preset — styling runs
through Metro — so this app had no `babel.config.js` at all, and Reanimated was
installed and quietly unusable. Worklets are ordinary functions until a plugin
rewrites them to run on the UI thread, and without it `useAnimatedStyle` fails at
runtime rather than at build time. In v4 the plugin lives in
`react-native-worklets`, and it must go last.

**The trust ladder counts published renditions and approved fixes.**
`maybe_promote` makes a contributor `trusted` at 20, counting their published
renditions plus the fixes a reviewer approved for credit (`private.ladder_count`,
which the trigger and approvals share; `contribution_stats` and `admin_users`
count the same two parts apart, to show them, so a change to one belongs in all
three); the admin sidebar
shows the climb (`useStanding`). A scan draft belongs to whoever requested the
scan, so if contributors could request scans, clicking Scan twenty times and
having a reviewer accept the drafts would earn autonomy for judgment the
contributor never exercised. That holds only because `scans.request` stays
with trusted and up. An admin's demotion holds: `set_trust` marks a lowered
account (`profiles.demoted_at`), the ladder skips it, and only promoting by
hand, to trusted or above, clears the mark; unblocking keeps it, or the next
publish would undo the block.

**Contributors fix the scan's drafts through proposals, never by editing
them.** Most tagging became checking the scanner: its drafts carry the shabad
and the line, and the person's work is the edges. Any account that tags can
read scan drafts and send a proposal on a nightly one (a scan somebody asked
for drafts into their hands, theirs to finish) (`rendition_proposals`, through
`propose_rendition`): a fix (new edges, shabad or line), "looks right", or
"not a shabad here", and for a published rendition a suggested change. The
renditions policies are untouched: an UPDATE right on a nightly draft would
also let a contributor set `created_by` to themselves and collect the scanner's
work. The live row stays what listeners hear until a reviewer approves in
Review's Proposals tab (`decide_proposal`), which applies it and, for a scan
draft, publishes it. A proposal records the row as its proposer saw it; if the
row changes first (a reviewer re-cuts it, another proposal lands) it goes stale
rather than overwriting. One fix holds a scan draft at a time; "looks right"
and "not a shabad" hold nothing, so a click a draft cannot take the shelf from
everyone else, and twenty waiting is each person's limit. A second proposal
from the same person replaces their first. While a fix waits, nobody
acts on the draft around it, reviewers included: Review and the tag page offer
"Fix waiting" in place of Publish, Reject and the edges, because publishing the
scanner's version would stale the fix unseen and rejecting it would delete it.
Everyone who tags sees every suggestion waiting, read-only and without who sent
it (`open_proposals`), so nobody fixes again what is already in review; the
table's own policy still shows each person only theirs. A reviewer who wants
it slightly different approves, then edits. Until the
page knows whether a fix waits, it offers neither. An approval writes only
what the proposal changed, and goes stale rather than overwrite a field
someone else changed since. Trusted
publishes a nightly draft it fixed straight away, as it publishes its own work,
but only a real fix (below); its "looks right", a nudge or a raag still goes
past a reviewer: the scan publishes its strongest drafts itself (`AUTO_PUBLISH`
in `scan.yml`), so one still waiting is one it was not sure enough of, or one
from before that was on. One it published belongs to nobody, or asking for
twenty scans would have climbed the ladder. The scan only ever adds
drafts (`write_drafts`), so a rescan cannot take a waiting fix with it.

Credit is decided once, at approval, from what the proposer sent: an edge moved
`FIX_EDGE_SECONDS` (3 s, `private.is_real_fix`) or more, or another shabad, on a
rendition they did not create, once per person per rendition. Under 3 s sits
inside the edge convention's own 1–2 s lead-in, where a reviewer cannot call
the old edge wrong and nudging would be a way to climb; on local data no
published scan draft had its larger edge moved between 1.5 and 3 s. "Looks
right" and "not a shabad" never earn: agreeing with the machine is not the
judgment the ladder promotes for. Whether the proposer played near each moved
edge is asked, not enforced, and shown to the reviewer: the page can be lied
to, and the reviewer's listening is the check.

**English search compares sounds, and only the database knows how.** BaniDB
writes `man bairaagee`, our titles say `Man Bairagi`, and people type `kirtan`
for its `keeratan`, so comparing text found a line only in BaniDB's own spelling.
`roman_sound` reduces a spelling to how it sounds, and `search_shabads` lists what
sounds like the term, nearest first, after everything the first letters or the
text as typed find. A line's sound is a generated column: it cannot drift from the
line and nothing has to refill it, and what `prettyShabadName` changes in a
spelling is lost in its sound, so the titles need no rule of their own. Changing
the rule takes a migration that also recomputes the column (`alter column sound set
expression`): replacing the function alone leaves every stored sound as it was. The
search also returns which words it heard, because an app could only mark them by
holding a second copy of the rule.

An app asks for it with `script: 'sound'`. One that asks for `'en'`, as an installed
app does until it is updated, gets the page it always got: it lists a recording
titled by the matched line above the rest, which would put what was only heard over
the line that was typed. A database without the migration reads `'sound'` as English,
so the web app and the migration can go out in either order.

## Testing

`pnpm test` runs the workspace: 139 tests across `core`, `playback` and `api`.
They cover the parts that are pure and easy to get wrong — the clamps in
`progressPct`, landing half a second short of `endSec`, the sparse-timing lookup
where a gap is alaap and "no line" is the right answer, the row mapper's refusal
to mint `NaN` bounds, and the PostgREST filter escaping that a comma in a search
term used to break.

That coverage stops at the app boundary, and the gap is real. Every bug this
project shipped recently lived past it: favourites written through a
`localStorage` global React Native does not have, a sign-in button that set a
flag only the web renders, Next doing nothing on a queue of one, a 24pt touch
target. All four typechecked perfectly.

Nothing automated closes that gap today. Four Maestro flows were written for it
and then deleted unrun: they cost a third-party Homebrew tap and a JVM to
execute, and inspection showed they would have failed anyway — wrong bundle id,
and `id:` selectors aimed at testIDs this app does not set, since it labels
controls for VoiceOver with `accessibilityLabel` instead. Unrun flows are worse
than none, because they read as coverage.

If E2E comes back, the shape to keep is a flow per bug — one exists because
something got through, not because a screen exists — and the first four should
be the four above.

Oxlint runs over the whole workspace (`pnpm lint`, and in CI), configured in the
root `vite.config.ts`. It is scoped to what the formatter and tsc cannot see —
the rules of hooks — because that is where this codebase's bugs live. The rules
are eslint-plugin-react-hooks' own, React Compiler rules included, run by Oxlint
as a JS plugin: Oxlint's native port has only rules-of-hooks and exhaustive-deps,
and reserves the `react-hooks` name for it, so the plugin loads as
`react-hooks-js` and a suppression names it that way. It earned its place
immediately, as ESLint before the move to Vite+: it found a ref written during
render in `InfiniteScroll`, the same defect already fixed by hand in the admin
workbench's player and missed everywhere else. Lint is also type-aware now, with
`no-floating-promises` an error; the one it found on arrival was the splash
screen hold in the Expo app's root layout, which is fire-and-forget by design
and now says so with `void`.

## Building and shipping

Local development is `npx expo run:ios` — fast, free, no queue. EAS is for
anything that leaves the machine, mostly because it manages Apple code signing.

The project is `@beejaysoft/kirtan-player`, bundle id
`com.beejaysoft.kirtanplayer` (reverse-DNS of kirtanplayer.beejaysoft.com), with
development, preview and production profiles in `eas.json`.

`.env` is gitignored and never uploaded, and `src/lib/supabase.ts` throws without
its two variables — so a cloud build reads them from EAS rather than from a file.
`apps/mobile/.env.example` carries the commands. The publishable key is plaintext
on purpose: it is public by design and already ships in the web bundle.

**The web apps are Cloudflare Workers with static assets**, one per app:
`apps/<app>/wrangler.jsonc` (`kirtan-player` on kirtanplayer.com,
`kirtan-player-admin` on contribute.kirtanplayer.com, both as custom domains).
They moved from Netlify in 2026-12; the old kirtanplayer.beejaysoft.com host was
retired with it, so links shared before 1.0.4 no longer resolve.

- The SPA fallback is `not_found_handling: "single-page-application"`. Real
  files still win — `/privacy/`, `/delete-account/`, `/brand/*`,
  `/.well-known/*` — and a missing file gets index.html with a 200.
  `/privacy` answers 307 to `/privacy/`.
- The BaniDB proxy can't be a `_redirects` rule — Workers assets don't proxy
  to another origin — so it is a Worker, `packages/api/src/banidb-proxy.ts`,
  which both configs use as `main`. It lives in @kp/api so that a change to it
  redeploys both apps through the workspace graph. Listing `/banidb/*` in
  `run_worker_first` puts it ahead of the fallback; the incident that ordering
  prevents is in the file.
- The apple-app-site-association type comes from `apps/player/public/_headers`.

`.github/workflows/deploy.yml` builds with `pnpm --filter @kp/<app> build` and
runs wrangler: `deploy` on a push to main, `versions upload --preview-alias
pr-<n>` on a pull request (a workers.dev URL, no traffic moved). It deploys an
app only when pnpm's graph says the app or a dependency changed since the
commit that app last deployed successfully, so no hand-kept path list can go
stale, and, by diffing from the last success rather than the last push, a
failed run can't leave an app stale. `pnpm --filter @kp/<app> preview:cf`
builds and serves an app under `wrangler dev` locally (:8787 player, :8788
admin). The secrets and variables it needs are in the README.

- A production deploy creates each Worker and attaches its custom domain,
  which owns that hostname's DNS record. Cloudflare refuses the attach while
  any other record holds the name ("already has externally managed DNS
  records", code 100117 — wrangler 4.171 does not override it in CI, whatever
  its prompt suggests), so the Netlify records were deleted by hand at the
  cutover. Pull request previews need the Worker to exist first.
- The token is the "Edit Cloudflare Workers" template limited to this account
  and the kirtanplayer.com zone. If attaching a domain fails, add Zone → DNS →
  Edit.
- After a deploy, check `/`, `/search` and `/banidb/shabads/1` (BaniDB's JSON,
  not HTML) on both hosts, and on the player also `/privacy/` and
  `/.well-known/apple-app-site-association` (200, `application/json`, no
  redirect). The admin ships neither file, so there those paths return the
  SPA's HTML.
- www.kirtanplayer.com is a proxied record with a Cloudflare Redirect Rule to
  the apex (301, path and query kept), not a Worker.
- Rollback: Workers → the app → Deployments → roll back to an earlier version,
  or `git revert` and let main redeploy. Cut over 2026-12-09.

## Known gaps

- The tab bar does not minimise on scroll, and the reason is upstream. The prop
  reaches UIKit, but UIKit minimizes against a scroll view registered through
  `setContentScrollView` — which react-native-screens only calls from
  `registerDescendantScrollView`, compiled in behind the `RNS_GAMMA_ENABLED`
  pod-install flag (off by default) and driven by a `ScrollViewMarker` the
  package does not export. A plain FlatList is never registered. Enabling an
  experimental flag across the navigation layer is not worth a scroll
  animation; the prop starts working when gamma ships by default.
- SGPC's Cloudflare challenges the crawler from every GitHub-hosted runner: 200
  from a residential connection, 403 from a runner. The weekly crawl therefore
  leaves through a Tailscale exit node at home (`crawl.yml`, and the README for
  its settings), which can be off or offline. When it is, that week's run fails
  early and is started again by hand, or the crawl and seed are run from a
  laptop.
- The `react-hooks` findings that stand are suppressed at the line, each with
  its reason, and no other is reported: ten findings at eight sites,
  counted when lint moved from ESLint to Oxlint (December 2026; both reported
  the same ten). `immutability` four times in the Expo now-playing screen is
  refs written in callbacks an effect also reads; `refs` around SeekBar's
  gesture builder (three) is a chain the rule cannot see through;
  `set-state-in-effect` resets the workbench player's clock when its file
  changes; `exhaustive-deps` is omitted on purpose twice — the
  workbench player, where "correcting" it restarts a 70-minute file, and the
  Expo `r/[id]` link handler, which runs once per arrival. The compiler-rule
  ones have the usual fix — derive the value, or remount on a `key` — but each
  is a behaviour change in a flow verified by hand rather than by a test.
  Type-aware lint adds five warnings from Oxlint's default set (an `unknown` in
  a template literal, two sorts without a comparator, a `void` on a value, a
  `String()` of a possible object): preferences so far, not defects, and
  warnings do not fail CI.
- No end-to-end run is automated, on a machine or in CI. Unit tests stop at the
  app boundary and every bug this project shipped recently lived past it, so
  this is the largest real gap — see Testing for what was tried.

## History

The frontends were Nuxt/Vue until 2026. `layers/ui` held 61 shadcn-vue
components, and shadcn-vue is itself a port of shadcn/ui, so the React apps
started from the original rather than from hand-written markup — same names, same
props, same classes. The Nuxt apps, `layers/ui`, `shared-theme/` and the root
`components.json` were deleted at cutover and the React apps took their names.
