/**
 * The web half of the driver seam.
 *
 * One `<audio>` element for the whole app, created here rather than rendered,
 * because there is exactly one and nothing should be able to unmount it. The
 * mobile app implements the same four methods over expo-audio; everything
 * above this line is shared.
 */
import type { AudioDriver, DriverStatus, NowPlaying } from '@kp/playback';

/**
 * How often to report position.
 *
 * The browser's own `timeupdate` fires around 4Hz and at the browser's
 * discretion, which is too coarse and too irregular for a read-along that
 * follows sparse line timings. A timer at the same 100ms the mobile app uses
 * keeps the two surfaces behaving identically.
 */
const STATUS_INTERVAL_MS = 100;

export function createWebAudioDriver(onStatus: (status: DriverStatus) => void): AudioDriver {
  const el = new Audio();
  el.preload = 'metadata';
  // `crossOrigin` is deliberately NOT set. Setting it to 'anonymous' makes the
  // browser *require* an Access-Control-Allow-Origin header, and sgpc.net sends
  // none — every track then fails with a CORS error before a byte is played.
  // Plain media playback needs no CORS at all; it only costs Web Audio analysis
  // and a tainted canvas, neither of which this player does. The Vue app never
  // set it either.

  let timer: ReturnType<typeof setInterval> | null = null;
  // The seek the current load is waiting to make. A new src abandons the old
  // load, whose metadata then never arrives, so its seek stayed attached and
  // fired on the next file's metadata instead: Next pressed twice quickly
  // moved the second track to the first one's start, and the store, finding
  // it past the second's end, skipped it (audio-driver.test.ts).
  let pendingSeek: (() => void) | null = null;
  // Where that seek goes. Until it lands the element's clock reads 0, and the
  // status timer, which setting src does not stop, would report that instead.
  let pendingAt = 0;

  // Seek once the file is seekable, replacing any seek still waiting. Never by
  // setting currentTime before metadata: the element holds that as the
  // default playback start position, which the spec clears only once applied,
  // so a load abandoned before it opened carried it into the next file, ahead
  // of every loadedmetadata listener.
  function seekOnMetadata(seconds: number) {
    if (pendingSeek) el.removeEventListener('loadedmetadata', pendingSeek);
    const seek = () => {
      el.currentTime = seconds;
      report();
      el.removeEventListener('loadedmetadata', seek);
      pendingSeek = null;
    };
    pendingSeek = seek;
    pendingAt = seconds;
    el.addEventListener('loadedmetadata', seek);
  }

  function report() {
    onStatus({
      position: pendingSeek ? pendingAt : el.currentTime,
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      // A file that will not open leaves the element unpaused, so on its own
      // `paused` said a refused recording was playing.
      playing: !el.paused && !el.error,
    });
  }

  // Not stopReporting, whose last report would follow this one.
  function fail() {
    if (timer) clearInterval(timer);
    timer = null;
    onStatus({ position: 0, duration: 0, playing: false, failed: true });
  }

  function startReporting() {
    if (timer) return;
    timer = setInterval(report, STATUS_INTERVAL_MS);
  }

  function stopReporting() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    // One last report so the UI settles on the true paused position rather
    // than wherever the previous tick left it.
    report();
  }

  el.addEventListener('playing', startReporting);
  el.addEventListener('pause', stopReporting);
  el.addEventListener('ended', stopReporting);
  el.addEventListener('error', fail);
  // Setting currentTime at readyState 0 fires no timeupdate, so without this
  // a restored-but-unplayed item would read 0:00 until playback started.
  el.addEventListener('loadedmetadata', report);

  /**
   * The browser's half of what the phone puts on the lock screen.
   *
   * Media Session is what fills macOS's Now Playing widget, the Windows volume
   * flyout and Android's notification, and it is what makes the keyboard's
   * play/pause key reach this tab rather than whatever else is making noise.
   * Guarded because Safari on older iOS and every non-browser environment lack
   * it, and a missing widget must not stop the audio.
   */
  function announce(nowPlaying?: NowPlaying) {
    if (!('mediaSession' in navigator) || !nowPlaying) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: nowPlaying.title,
        artist: nowPlaying.artist,
        artwork: nowPlaying.artworkUrl ? [{ src: nowPlaying.artworkUrl }] : [],
      });
      /*
       * The same reasoning as the lock screen: a segment is a byte range of a
       * 70-minute file, so the element's own duration is the wrong number to
       * publish and seeking against it would leave the shabad. Clearing the
       * position state hides the scrubber rather than showing a misleading one.
       */
      navigator.mediaSession.setPositionState?.(undefined);
    } catch {
      /* an unsupported artwork type must not take the track down with it */
    }
  }

  return {
    load(url, startAt, nowPlaying) {
      announce(nowPlaying);
      el.src = url;
      // Assigning src resets the clock, so the seek has to follow it — and it
      // only lands once the browser knows the file is seekable.
      seekOnMetadata(startAt);
    },
    play() {
      // A refused play must not leave the transport claiming to be playing —
      // autoplay policies reject this routinely on first load.
      void el.play().catch(() => report());
    },
    pause() {
      el.pause();
    },
    seek(seconds) {
      // While a load is waiting, the scrub replaces its seek (the segment
      // start would otherwise win when the file opens), and a later load drops
      // it. Reported as the seek it waits to make (report()).
      if (pendingSeek) {
        seekOnMetadata(seconds);
        report();
        return;
      }
      el.currentTime = seconds;
      report();
    },
    // For one line becoming the whole shabad: the same audio, playing on.
    announce,
  };
}
