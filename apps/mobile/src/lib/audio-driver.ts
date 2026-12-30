/**
 * The native half of the driver seam.
 *
 * expo-audio's player is created outside React so the store owns its lifetime:
 * a hook-created player is tied to whichever screen mounted it, and the whole
 * reason this app exists is that playback outlives the screen — and the app
 * being in the foreground at all.
 */
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioLockScreenOptions,
  type AudioPlayer,
} from 'expo-audio';
import type { AudioDriver, DriverStatus, NowPlaying } from '@kp/playback';

/**
 * 100ms rather than expo-audio's 500ms default.
 *
 * The read-along follows sparse line timings, and half-second granularity
 * visibly lags the singing. It also sets how precisely playback can stop at a
 * segment's end.
 */
const UPDATE_INTERVAL_MS = 100;

/** The lock screen's next and previous buttons, which the queue answers. */
export type LockScreenCommand = 'next' | 'previous';

export function createNativeAudioDriver(
  onStatus: (status: DriverStatus) => void,
  onCommand: (command: LockScreenCommand) => void,
  /** A file on this phone holding this slice of this recording, if there is one. */
  localSource: (url: string, segment?: { start: number; end: number }) => string | null
): AudioDriver {
  /*
   * One player for the whole session, its source swapped on each load.
   *
   * This used to remove the player and build a new one per shabad, and with the
   * phone locked the next shabad never started: removing a player can release
   * the audio session, and iOS will not let a backgrounded app take a
   * non-mixing session back. (Android's media service goes with its player in
   * the same way.) `keepAudioSessionActive` holds the session across pauses
   * and swaps for the same reason.
   */
  let player: AudioPlayer | null = null;
  let loadedUrl: string | null = null;
  /** What that was loaded for, to load it again once it is on the phone. */
  let loaded: { archiveUrl: string; nowPlaying?: NowPlaying } | null = null;

  /*
   * Where the loaded file begins on the recording's clock. Zero for the archive
   * file; a shabad's start for a downloaded slice. Everything above this driver
   * works in the recording's seconds, timings included, so the difference is
   * settled here, in the one place that talks to the player.
   */
  let clockOffset = 0;

  /*
   * Set while a load settles: from the swap until the new source is loaded and
   * the seek to the shabad has landed. Status in that window still carries the
   * previous position — 40 minutes into the last shabad's file, past this
   * one's end — and the store, which already holds the new item, would read it
   * as finished and skip straight past it. So it is not reported.
   */
  let settling: { id: number; startAt: number; seeking: boolean; play: boolean } | null = null;
  let loads = 0;

  /** The loaded source has opened, so it can be sought in rather than fetched again. */
  let ready = false;
  /** It will not, and what it reports is about nothing, unless it opens after all. */
  let broken = false;

  /*
   * Where a seek within the loaded file is going, until it lands. Status still
   * carries the old position until then, which put the highlight and the scroll
   * back on the line that was left for a moment after a new one was pressed.
   */
  let seekingTo: { position: number } | null = null;

  /*
   * How long a source may take to open before it is called failed, and then how
   * long its seek may take before status flows again regardless. One that never
   * loads — a dropped connection, a server that does not answer — would otherwise
   * swallow every status and every play for good: the store stuck on "starting",
   * the play button dead. It is left to arrive if it still can, and then starts at
   * the shabad.
   */
  const SETTLE_TIMEOUT_MS = 15_000;

  // `doNotMix` is required alongside setActiveForLockScreen — the lock screen
  // owns the session, so it cannot also duck under other apps.
  void setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: 'doNotMix',
    allowsRecording: false,
    shouldRouteThroughEarpiece: false,
  });

  function settle(id: number) {
    if (settling?.id !== id) return;
    const play = settling.play;
    settling = null;
    if (play) player?.play();
  }

  function giveUp(id: number) {
    if (settling?.id !== id || settling.seeking || broken) return;
    onStatus({ position: 0, duration: 0, playing: false, failed: true });
  }

  /** Timed from here, not from the load: a file can take most of that to open. */
  function seekThenSettle(id: number, startAt: number) {
    setTimeout(() => settle(id), SETTLE_TIMEOUT_MS);
    void player?.seekTo(startAt).finally(() => settle(id));
  }

  function create(url: string): AudioPlayer {
    const next = createAudioPlayer(
      { uri: url },
      { updateInterval: UPDATE_INTERVAL_MS, keepAudioSessionActive: true }
    );
    next.addListener('playbackStatusUpdate', (status) => {
      // Said in one status only: the ones after it carry no error, and 0:00. It can
      // be the last source's, already on its way when this one was swapped in. So
      // `settling` stays, and a source that does open is played after all.
      if (status.error) {
        broken = true;
        onStatus({ position: 0, duration: 0, playing: false, failed: true });
        return;
      }
      if (status.isLoaded) {
        ready = true;
        broken = false;
      }
      if (broken) return;
      if (settling) {
        if (!status.isLoaded || settling.seeking) return;
        const { id, startAt } = settling;
        if (startAt <= 0) {
          settle(id);
        } else {
          // A seek before the file reports itself loaded is dropped, and
          // playback would begin at 0:00 of the file rather than at the shabad.
          settling.seeking = true;
          seekThenSettle(id, startAt);
        }
        return;
      }
      onStatus({
        position: seekingTo?.position ?? (status.currentTime ?? 0) + clockOffset,
        duration: Number.isFinite(status.duration) ? (status.duration ?? 0) + clockOffset : 0,
        playing: status.playing ?? false,
      });
    });
    // Not in expo-audio: patches/expo-audio@57.0.5.patch adds the buttons and
    // this event.
    (
      next as unknown as {
        addListener(event: 'lockScreenCommand', cb: (e: { command: string }) => void): void;
      }
    ).addListener('lockScreenCommand', ({ command }) => {
      if (command === 'next' || command === 'previous') onCommand(command);
    });
    return next;
  }

  /*
   * What the lock screen is told about the clock.
   *
   * A shabad is a slice of a recording that often runs 70 minutes, and the
   * lock screen reads the file's clock: left alone it shows that 70-minute
   * bar, and a drag on it lands in some other shabad. The patch takes the slice
   * and shows the shabad as the whole track — its own length, its own position,
   * a drag that stays inside it. A broadcast has no length, and neither has
   * anything else without a slice, so `isLiveStream` hides the seek controls.
   */
  function lockScreenOptions(nowPlaying?: NowPlaying): AudioLockScreenOptions {
    if (!nowPlaying?.isLive && nowPlaying?.segment) {
      return {
        segmentStart: nowPlaying.segment.start - clockOffset,
        segmentEnd: nowPlaying.segment.end - clockOffset,
      };
    }
    return { isLiveStream: true };
  }

  /** The slice the lock screen was last told of. */
  let told: NowPlaying['segment'];

  function activate(nowPlaying?: NowPlaying) {
    told = nowPlaying?.segment;
    player?.setActiveForLockScreen(true, metadata(nowPlaying), lockScreenOptions(nowPlaying));
  }

  function metadata(nowPlaying?: NowPlaying) {
    return (
      nowPlaying && {
        title: nowPlaying.title,
        artist: nowPlaying.artist,
        artworkUrl: nowPlaying.artworkUrl,
      }
    );
  }

  /** One line of a shabad plays from the file the whole of it is kept in. */
  function keptSlice(nowPlaying?: NowPlaying) {
    return nowPlaying?.whole ?? nowPlaying?.segment;
  }

  function load(
    archiveUrl: string,
    recordingStartAt: number,
    nowPlaying?: NowPlaying,
    again = false
  ) {
    const id = ++loads;
    setTimeout(() => giveUp(id), SETTLE_TIMEOUT_MS);

    const kept = keptSlice(nowPlaying);
    const local = localSource(archiveUrl, kept);
    const url = local ?? archiveUrl;
    clockOffset = local ? (kept?.start ?? 0) : 0;
    seekingTo = null;
    const startAt = Math.max(0, recordingStartAt - clockOffset);

    const same = player !== null && url === loadedUrl && !again;
    if (same && settling && !ready) {
      // Still opening, for another shabad of the same recording.
      settling = { id, startAt, seeking: false, play: false };
    } else if (same && ready) {
      // The next shabad is often in the same recording: seek, don't reload.
      settling = { id, startAt, seeking: true, play: false };
      seekThenSettle(id, startAt);
    } else if (player) {
      settling = { id, startAt, seeking: false, play: false };
      // Paused first: on iOS, expo-audio resumes a source swapped in while
      // the old one played, once it is ready, and no later pause cancels
      // that. A station whose connection was given up on came on anyway.
      // Whether it plays is `settle`'s call, through `settling.play`.
      player.pause();
      ready = false;
      broken = false;
      player.replace({ uri: url });
    } else {
      settling = { id, startAt, seeking: false, play: false };
      player = create(url);
    }
    loadedUrl = url;
    loaded = { archiveUrl, nowPlaying };

    // Without this Android stops background playback after about three
    // minutes. The metadata is what fills the lock screen and Control Center.
    activate(nowPlaying);
  }

  /*
   * Downloaded while it streamed. The player keeps to the source it was given, and once
   * the connection has gone that one never sounds again: Play spun over a shabad that
   * was on the phone. Asked only while the archive's file is loaded, because asking
   * tells the downloads which of their files is in use.
   */
  function reloadIfDownloaded() {
    if (settling || !player || !loaded || loadedUrl !== loaded.archiveUrl) return;
    const { archiveUrl, nowPlaying } = loaded;
    if (localSource(archiveUrl, keptSlice(nowPlaying))) {
      // Asked for by a play that may follow a seek at once: a line pressed while paused.
      load(archiveUrl, seekingTo?.position ?? player.currentTime, nowPlaying);
    }
  }

  return {
    load,
    play() {
      reloadIfDownloaded();
      // Mid-load, play once the shabad is in place rather than from wherever
      // the swap left the file.
      if (settling) settling.play = true;
      else player?.play();
    },
    pause() {
      if (settling) settling.play = false;
      player?.pause();
    },
    seek(seconds) {
      if (!player) return;
      // Dropped by a file that has not loaded yet, which then began where the load
      // was told to. The lyrics are often here first, so a line can be pressed then.
      if (settling && !settling.seeking) {
        settling.startAt = Math.max(0, seconds - clockOffset);
        return;
      }
      const seek = { position: seconds };
      seekingTo = seek;
      // A newer seek, or a load, has taken over by the time an older one is done.
      void player.seekTo(Math.max(0, seconds - clockOffset)).finally(() => {
        if (seekingTo === seek) seekingTo = null;
      });
    },
    // The title and artwork alone, unless the slice has moved: one line has become the
    // whole shabad. The full call makes Android a new media session, and a tile drawn
    // just as its playback service connected would have two being made at once, both
    // under the same id, which crashes the app.
    announce(nowPlaying) {
      if (loaded) loaded.nowPlaying = nowPlaying;
      const { segment } = nowPlaying;
      if (segment?.start !== told?.start || segment?.end !== told?.end) {
        activate(nowPlaying);
        return;
      }
      const m = metadata(nowPlaying);
      if (m) player?.updateLockScreenMetadata(m);
    },
  };
}
