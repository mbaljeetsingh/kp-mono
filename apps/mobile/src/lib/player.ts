/**
 * The one player instance, and the hooks that read it.
 *
 * Selectors are not optional: the driver reports position ten times a second,
 * so any component reading the whole store re-renders at 10Hz forever.
 */
import { registerPlay } from '@kp/api';
import { playableTile, type Playable } from '@kp/core';
import { countListens, createPlayerStore, type PlayerState } from '@kp/playback';
import { useStore } from 'zustand';

import { createNativeAudioDriver } from './audio-driver';
import { isDownloaded, localSource } from './downloads';
import { isOnline } from './network';
import { storage } from './storage';
import { supabase } from './supabase';
import { tileArtworkUrl } from './lock-screen-art';

export const playerStore = createPlayerStore({
  storage,
  // The shabad's own tile, as on every row — not the ragi's photo. A URL only
  // once LockScreenArtwork has drawn it; it re-announces when it has.
  artworkUrl: (item) => tileArtworkUrl(playableTile(item)),
  canPlay: (item) => isOnline() || isDownloaded(item),
});

playerStore.getState().attach(
  createNativeAudioDriver(
    (status) => playerStore.getState().onStatus(status),
    // The lock screen's buttons do what the player's own do.
    (command) =>
      command === 'next' ? playerStore.getState().next() : playerStore.getState().previous(),
    localSource
  )
);

// Restore the queue on launch. Never auto-plays — see the store. The storage
// module carries anything AsyncStorage held across before answering a read, so
// there is no ordering to arrange here.
void playerStore.getState().hydrate();

// Best effort, as on the web: a lost count is not worth an error in front of a
// listener, and a download played with no connection goes uncounted.
countListens(playerStore, (id) => {
  registerPlay(supabase, id).catch(() => {});
});

export function usePlayer<T>(selector: (state: PlayerState) => T): T {
  return useStore(playerStore, selector);
}

/**
 * For a card that plays one thing: whether that is what is on, and what a press
 * does. A list reads the store once and tells its rows instead.
 */
export function usePlayable(item: Playable) {
  const isCurrent = usePlayer((s) => s.current?.id === item.id);
  const playing = usePlayer((s) => s.playing && s.current?.id === item.id);
  // Set only by an explicit attempt — inferring it from "selected but not
  // playing" is equally true of something somebody deliberately stopped.
  const starting = usePlayer((s) => s.starting === item.id);
  const press = () => (isCurrent ? playerActions.toggle() : playerActions.play(item));
  return { isCurrent, playing, starting, press };
}

/** Actions never change identity, so reading them causes no re-renders. */
export const playerActions = {
  play: (...args: Parameters<PlayerState['play']>) => playerStore.getState().play(...args),
  playList: (...args: Parameters<PlayerState['playList']>) =>
    playerStore.getState().playList(...args),
  toggle: () => playerStore.getState().toggle(),
  next: () => playerStore.getState().next(),
  previous: () => playerStore.getState().previous(),
  seek: (seconds: number) => playerStore.getState().seek(seconds),
  playFrom: (seconds: number) => playerStore.getState().playFrom(seconds),
  cue: (...args: Parameters<PlayerState['cue']>) => playerStore.getState().cue(...args),
  addToQueue: (...args: Parameters<PlayerState['addToQueue']>) =>
    playerStore.getState().addToQueue(...args),
  cycleRepeat: () => playerStore.getState().cycleRepeat(),
  toggleShuffle: () => playerStore.getState().toggleShuffle(),
  addRandomToQueue: (...args: Parameters<PlayerState['addRandomToQueue']>) =>
    playerStore.getState().addRandomToQueue(...args),
  swapCurrent: (...args: Parameters<PlayerState['swapCurrent']>) =>
    playerStore.getState().swapCurrent(...args),
  playAt: (index: number) => playerStore.getState().playAt(index),
  removeAt: (index: number) => playerStore.getState().removeAt(index),
  clearQueue: () => playerStore.getState().clearQueue(),
  playInFull: () => playerStore.getState().playInFull(),
  reannounce: () => playerStore.getState().reannounce(),
};
