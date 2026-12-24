# Privacy form answers — derived from code

Fill Apple's App Privacy section and Play's Data safety form from this file,
not from memory. If the code starts collecting something new (analytics, crash
reports), change this file, `apps/player/public/privacy/index.html` and both
store forms in the same release.

## What the app sends anywhere

| Data                       | Where                                                                        | Code                                                         |
| -------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Email address, password    | Supabase auth (password stored hashed)                                       | `src/app/sign-in.tsx` → `signInWithPassword` / `signUp`      |
| Saved shabads (signed in)  | Supabase `favorites`                                                         | `useFavorites` in `@kp/api`, via `src/lib/session.tsx`       |
| Playlists                  | Supabase `playlists`, `playlist_items`                                       | `src/components/PlaylistsList.tsx`, `@kp/api`                |
| Shabads played (signed in) | Supabase `recent_plays`: every shabad played, and when it was last played    | `useRecentSync` in `@kp/api`, via `src/lib/session.tsx`      |
| User ID                    | Supabase, as the owner of the rows above                                     | `profiles` (`supabase/migrations/20260804000000_schema.sql`) |
| Play counts                | Supabase `renditions.play_count`: a total for each shabad, nothing about who | `countListens` in `@kp/playback`, via `src/lib/player.ts`    |

Signed out, saved shabads, what was played lately, the queue, resume position and
settings live on the device only (MMKV, `src/lib/storage.ts`). On-device data is
not "collected" in either store's sense.

Other traffic, none of it carrying personal data: audio from sgpc.net, Gurbani
text from api.banidb.com (`src/lib/links.ts`), and our own database's published
shabads. Home asks it what went live since the last visit (`new_shabads`, called
from `newShabads` in `@kp/api`): the date is kept on the device
(`kp:visit`), goes with the request to be counted from, and is not stored.

**Not collected — do not declare:** analytics (there is no analytics SDK in any
app; what it keeps about listening is declared below), crash or diagnostics data
(no Sentry), location, contacts, photos, audio (the app never records: the
microphone permission is removed in `app.json`), advertising identifiers,
purchases.

## Apple — App Privacy

- Data used to track you: **None**. No ATT prompt;
  `NSUserTrackingUsageDescription` is absent and stays absent.
- Data linked to you:

| Apple category | Items                                             | Purpose           |
| -------------- | ------------------------------------------------- | ----------------- |
| Contact Info   | Email Address                                     | App Functionality |
| User Content   | Other User Content (saved shabads, playlists)     | App Functionality |
| Identifiers    | User ID                                           | App Functionality |
| Usage Data     | Product Interaction (shabads played, play counts) | App Functionality |

- Data not linked to you: none. Apple counts "music listening data" as Product
  Interaction. It is linked because an account keeps the shabads it has played;
  a play count alone would not be.

## Play — Data safety

- Collects data: **Yes** · Shares data: **No**
- Encrypted in transit: **Yes** (HTTPS only)
- Users can request deletion: **Yes** →
  `https://kirtanplayer.com/delete-account/`
- Account creation: **Yes**, username and password; in-app deletion: Library
  → account button (top right) → Delete account.

| Play category | Type                         | Optional                        | Purpose                                         |
| ------------- | ---------------------------- | ------------------------------- | ----------------------------------------------- |
| Personal info | Email address                | Yes — listening needs none      | Account management                              |
| Personal info | User IDs                     | Yes                             | Account management                              |
| App activity  | Other user-generated content | Yes                             | App functionality (saves and playlists)         |
| App activity  | App interactions             | No — a play count has no switch | App functionality (shabads played, play counts) |

## Apple export compliance

Standard HTTPS only. `ios.config.usesNonExemptEncryption: false` in
`app.json` sets `ITSAppUsesNonExemptEncryption`, so App Store Connect does not
ask on every build.

## Ratings

Devotional music, no user-to-user content in the app (tagging happens on the
web workbench, not here), no ads, no purchases. Expect Everyone / 4+.
