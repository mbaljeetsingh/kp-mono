# Store submission pack

Everything needed to fill in App Store Connect and Play Console without
rediscovering it on submission day. Modelled on np-mono's, minus what EAS does
for us (signing, native versioning).

| File                                       | What it answers                                                    |
| ------------------------------------------ | ------------------------------------------------------------------ |
| [privacy-answers.md](./privacy-answers.md) | Apple App Privacy + Play Data safety, derived from code            |
| [listing.md](./listing.md)                 | Name, subtitle, descriptions, keywords, categories, screenshots    |
| [review-notes.md](./review-notes.md)       | App Review / Play "App access" notes and the one-time declarations |

## Public URLs

| What           | URL                                      | Source                                         |
| -------------- | ---------------------------------------- | ---------------------------------------------- |
| Privacy policy | https://kirtanplayer.com/privacy/        | `apps/player/public/privacy/index.html`        |
| Delete account | https://kirtanplayer.com/delete-account/ | `apps/player/public/delete-account/index.html` |
| Support / site | https://kirtanplayer.com                 |                                                |
| Support email  | kirtanplayer@beejaysoft.com              |                                                |

Static pages, so a future landing page takes them over as files. Keep the URLs:
both stores hold them.

## Before the first build

- [x] **EAS environment variables.** `EXPO_PUBLIC_SUPABASE_URL` and
      `EXPO_PUBLIC_SUPABASE_KEY` are set for production and preview
      (2026-10-07), plaintext, matching the web apps' values. A build
      without them throws on launch (`src/lib/supabase.ts`).
- [x] **Migration `20261006000000_delete_own_account` on prod** (confirmed
      2026-10-13: `db push` reports the remote up to date). The app's Delete
      account calls it; without it the button errors.
- [ ] **Play/Apple records exist**: App Store Connect app for
      `com.beejaysoft.kirtanplayer`, Play Console app for the same package.
- [ ] **Demo account** created on production and signed into once (see
      review-notes.md).

## Open risks (decide before submitting)

1. **SGPC permission — none yet (2026-10-07).** The app streams the SGPC's
   archive and live stream from sgpc.net. Apple guideline 5.2.2 lets a
   reviewer ask for proof that the content's owner permits it, and Play's IP
   policy covers the same ground, so this is the likeliest rejection.
   - Write to SGPC asking for permission, and keep whatever comes back (even
     a "no objection", or proof of having asked) for the review notes.
   - Without it, a submission is a gamble that costs one review cycle if it
     fails, not the account. Play first, while waiting, is reasonable.
   - The listing already says the app is independent, not affiliated with
     SGPC, and streams from its public archive.
2. **Microphone string.** The app never records, so `app.json` drops the
   microphone permission (and blocks `RECORD_AUDIO` on Android). expo-audio's
   recorder is still compiled in, though, so App Store Connect may email an
   ITMS-90683 "missing purpose string" notice after the first upload. If it
   does, set expo-audio's `microphonePermission` to a specific sentence
   rather than restoring the generic default.
3. **The URLs above.** Play fetches the policy URL at review. Open both on
   the deploy preview (`/privacy/`, `/delete-account/`) before pasting them
   in. Vite's dev server sends them to the SPA, so check them on a deployed
   version.

## Shared links and the expo-audio patch

- `/r/<id>` links open the app when it is installed, on kirtanplayer.com.
  app.json still lists the old kirtanplayer.beejaysoft.com too (links shared
  before 1.0.4), but that host was retired in 2026-12; drop it in the next
  native release. iOS checks
  `apps/player/public/.well-known/apple-app-site-association` on the live
  site (Universal Links). Android also needs
  `apps/player/public/.well-known/assetlinks.json`, which holds the SHA-256 of
  the **Play app signing** certificate (Play Console → App signing, added
  2026-10-07). Builds signed by anything else — the EAS upload key on a
  sideloaded `.aab`/`.apk` — are not verified and open links in the browser.
- `patches/expo-audio@57.0.5.patch` adds lock-screen next/previous and a
  shabad-length scrub bar on both platforms, and no "LIVE" badge on iOS. Redo it
  on any expo-audio upgrade; each change in it is marked `kp-mono:`. On Android
  the patch only reaches a build because `expo.autolinking.android.buildFromSource`
  in `apps/mobile/package.json` names expo-audio: otherwise Gradle uses the
  prebuilt library inside the package and silently ignores the patched Kotlin.

## Build and submit

From `apps/mobile`. EAS holds the signing credentials and the build numbers
(`appVersionSource: remote`, `autoIncrement`); `version` in app.json is the
user-facing one and moves only on a user-visible release.

```bash
npx eas-cli build --platform all --profile production
npx eas-cli submit --platform ios --profile production --latest
npx eas-cli submit --platform android --profile production --latest
```

- **iOS** goes to TestFlight. `eas.json` holds the team (`appleTeamId`) and
  the App Store Connect app (`ascAppId` 6820055345); EAS holds an App Manager
  API key, so submitting asks for no Apple login.
- **Android**: Play's API cannot create an app's first release, so upload the
  first `.aab` by hand in Play Console (Internal testing). After that,
  `submit` rolls builds out to the internal track, so testers get them without
  a trip to the console (`eas.json`). Production stays a manual promotion there.
- **Xcode 27 by April 2027.** Build 10 (1.0.3) drew ITMS-90725: it was built
  with the iOS 26.5 SDK, and from April 2027 uploads need the iOS 27 SDK. It is
  a warning, not a rejection. `eas.json` sets no `image`, so SDK 57 builds on
  Xcode 26.x. Don't fix it by pinning an Xcode 27 image on SDK 57 alone: Expo's
  build-infrastructure page says apps built there launch on iOS 27 only with
  the UIKit scene lifecycle (`ios.enableSceneSupport` in
  `expo-build-properties`, which this app doesn't use). Do it with the SDK 58
  upgrade, whose default image is Xcode 27, and check background audio, the
  lock-screen controls and `/r/` links in TestFlight before production.

## The App Store listing, from the repo

`apps/mobile/store.config.json` is the App Store listing: description,
keywords, URLs, categories and review notes (EAS Metadata). Edit it
there, then push it to App Store Connect from `apps/mobile`:

```bash
KP_REVIEW_PHONE="+91 …" KP_REVIEW_DEMO_USERNAME="…" KP_REVIEW_DEMO_PASSWORD="…" npx eas-cli metadata:push
```

`store.config.js` adds what cannot live in the JSON: the App Store version,
read from `app.json` so it always matches the build, and the review contact's
phone (which Apple requires and a public repo cannot hold), from the
environment. For a new version, add `releaseNotes` (Apple shows none on the first version, whatever its number — 1.0.3 for Kirtan Player). Screenshots,
the App Privacy labels and the age rating are not covered by EAS Metadata — set
them in App Store Connect. The age rating used to be in the JSON (`advisory`),
but Apple's 2026 questions (social media, location sharing, dating) are
required and eas-cli 27.11 cannot send them, so every push failed on that step
(2026-11-28). Put it back once eas-cli sends `socialMedia`. Play has no equivalent; its listing is entered in Play Console
from `listing.md`.

## Track strategy

1. TestFlight and Play internal testing first. The real-device pass happens
   here: lock-screen and background audio, the media notification on Android,
   sign in, delete account.
2. Then production. Expect a day or two for Apple and several days for the
   first Play production review.

## Store assets

- The 1024 icon is `assets/images/icon.png` (no alpha, as Apple requires).
- Play also wants a 512×512 icon and a 1024×500 feature graphic, uploaded in
  the console: `store/screenshots/play-icon.png` (the 1024 icon scaled down)
  and `store/screenshots/play-feature-graphic.png`, rendered from
  `feature-graphic.html` next to it (the command is in its first comment).
- Screenshots: see listing.md.
