import type { Playable } from '@kp/core';
import { beforeEach, expect, it } from 'vite-plus/test';

import { countListens } from './listens';
import { memoryStorage } from './memory-storage';
import { createPlayerStore, type PlayerStore } from './store';

const shabad = (id: string): Playable => ({
  id,
  title: id,
  url: `https://x/${id}.mp3`,
  artist: id,
  startSec: 100,
  endSec: 400,
  lineTimings: [{ verse_id: 1, start: 100, end: 150 }],
});

let store: PlayerStore;
let listens: string[];
let stop: () => void;

beforeEach(() => {
  store = createPlayerStore({ storage: memoryStorage() });
  store.getState().attach({ load() {}, play() {}, pause() {}, seek() {} });
  listens = [];
  stop = countListens(store, (id) => listens.push(id));
});

/** Time going by as both apps' drivers tell it, ten times a second. */
function hear(seconds: number) {
  for (let i = 0; i < seconds * 10; i++) {
    const { position, onStatus } = store.getState();
    onStatus({ position: position + 0.1, duration: 4200, playing: true });
  }
}

it('reports a shabad once, however long it plays on', () => {
  store.getState().play(shabad('a'));
  hear(29);
  expect(listens).toEqual([]);
  hear(2);
  expect(listens).toEqual(['a']);
  hear(200);
  expect(listens).toEqual(['a']);
});

it('reports the next in the queue, reached by itself, but none that were skipped', () => {
  store.getState().playList(['a', 'b', 'c', 'd'].map(shabad), 0);
  hear(10);
  store.getState().next();
  hear(10);
  store.getState().next();
  // All of c, and on into d.
  hear(340);
  expect(listens).toEqual(['c', 'd']);
});

it('reports nothing from a Quick listen until a shabad is played in full', () => {
  store.getState().quickListen([shabad('a'), shabad('b')]);
  hear(49);
  store.getState().next();
  hear(40);
  expect(listens).toEqual([]);

  // Thirty seconds from here: what was heard of the line does not go towards it.
  store.getState().playInFull();
  hear(29);
  expect(listens).toEqual([]);
  hear(2);
  expect(listens).toEqual(['b']);
});

it('stops when told to', () => {
  store.getState().play(shabad('a'));
  stop();
  hear(60);
  expect(listens).toEqual([]);
});
