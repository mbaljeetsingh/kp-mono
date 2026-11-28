# App Review notes

## Review notes (App Store Connect "App Review Information"; Play "App access" takes the same text)

Everything plays signed out, but Apple gets a demo account anyway (since the
first submission, 2026-11-29) so a reviewer can check sync and deletion
without making one. `demoRequired` is true in `store.config.json`; the
username and password come from `KP_REVIEW_DEMO_USERNAME` and
`KP_REVIEW_DEMO_PASSWORD` at push time, never the repo. Play's "App access"
form asks the same; answer that all functionality is available without
special access.

> Kirtan Player streams recorded kirtan (Sikh devotional music) from the
> public archive of the Shiromani Gurdwara Parbandhak Committee (sgpc.net),
> the body that runs Sri Harmandir Sahib.
>
> Everything in the app works without an account. An account only syncs saved
> shabads and playlists between devices.
>
> No sign-in is needed to review the app. To check accounts, create one from
> Library → account button (top right) → Sign in → Create one.
>
> - **Account deletion** (5.1.1(v)): Library → account button (top right) →
>   Delete account. Also
>   described for people without the app at
>   https://kirtanplayer.beejaysoft.com/delete-account/.
> - **Background audio**: playback continues with the screen locked
>   (UIBackgroundModes audio), which is the point of a listening app.
> - **Content**: all audio is the SGPC's own public archive, streamed from
>   sgpc.net; the app hosts none. There are no purchases and no ads.

## Play Console declarations (one-time)

- Ads: **No**
- App access: all functionality is available without special access
- Target audience: 13+ (accounts exist; nothing is child-directed)
- News app: **No**
- Content rating (IARC): music, no user-generated content in the app
- Data safety: from [privacy-answers.md](./privacy-answers.md)
- Account deletion URL: `https://kirtanplayer.beejaysoft.com/delete-account/`
- Foreground service (media playback): Android asks why the app runs one —
  playing audio the user started, with a media notification to control it.
