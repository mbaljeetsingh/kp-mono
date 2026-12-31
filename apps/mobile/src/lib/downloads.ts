/**
 * Shabads kept on this phone (#6).
 *
 * Only the shabad's own bytes, cut from the recording with a Range request: a
 * tagged shabad is a few MB and its recording can be hundreds. The phone can ask
 * for that where a browser cannot, because sgpc.net sends no CORS headers.
 *
 * The record holds a file name rather than a path, because iOS moves the app's
 * container on update and a stored path would stop resolving. It also holds the
 * whole item, timings included, because the list has to work with no connection
 * to fetch it from. That copy is what a listener deliberately kept, unlike the
 * queue's, which is why it may go stale here and not there.
 */
import { fetchShabadText, shabadById, type ShabadText } from '@kp/api';
import {
  confirmedKbps,
  id3Size,
  inFull,
  isExpectedSlice,
  readMp3Layout,
  sameRecording,
  sliceBytes,
  withTimings,
  type Mp3Layout,
  type Playable,
} from '@kp/core';
import { Directory, File, Paths } from 'expo-file-system';
import { useMemo, useSyncExternalStore } from 'react';
import { useMMKVString } from 'react-native-mmkv';

import { BANIDB_BASE } from './links';
import { isOnline } from './network';
import { mmkv } from './storage';
import { supabase } from './supabase';

const KEY = 'kp:downloads';

/** Enough for most ID3 tags and the first frame after them. */
const PROBE_BYTES = 65536;

interface Download {
  item: Playable;
  fileName: string;
  bytes: number;
  /** The words, so the read-along works with no connection as well. */
  text?: ShabadText;
}

type Downloads = Record<string, Download>;

function parse(raw: string | null | undefined): Downloads {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Downloads) : {};
  } catch {
    return {};
  }
}

function folder(): Directory {
  return new Directory(Paths.document, 'downloads');
}

function fileFor(fileName: string): File {
  return new File(folder(), fileName);
}

/**
 * Downloads under way, here rather than in the sheet that started one: the sheet
 * can close and reopen meanwhile, and a second run would write over the same file.
 */
const inFlight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function read(): Downloads {
  return parse(mmkv.getString(KEY));
}

function write(next: Downloads) {
  mmkv.set(KEY, JSON.stringify(next));
}

/** Only a tagged shabad has a slice to keep; a whole recording or a broadcast does not. */
export function canDownload(item: Playable): boolean {
  return !item.isLive && item.startSec != null && item.endSec != null;
}

async function probe(url: string, from: number): Promise<Uint8Array> {
  const res = await fetch(url, {
    headers: { Range: `bytes=${from}-${from + PROBE_BYTES - 1}` },
  });
  // A 200 would be the whole recording arriving on a phone's data plan.
  if (res.status !== 206) throw new Error(`The archive answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function layoutOf(url: string): Promise<Mp3Layout> {
  const head = await probe(url, 0);
  const tag = id3Size(head);
  const layout = tag < head.length ? readMp3Layout(head.subarray(tag), tag) : null;
  if (layout) return layout;
  // A tag longer than the probe, with cover art in it, say. Otherwise the file
  // really is one this cannot cut, and looking again costs one small request.
  const after = await probe(url, tag);
  const found = readMp3Layout(after, tag);
  if (!found) throw new Error('This recording cannot be cut into a download.');
  return found;
}

/** Asking for one already on its way joins it rather than starting another. */
export function downloadRendition(item: Playable): Promise<void> {
  const running = inFlight.get(item.id);
  if (running) return running;
  const started = fetchSlice(item).finally(() => {
    inFlight.delete(item.id);
    notify();
  });
  inFlight.set(item.id, started);
  notify();
  return started;
}

export function useIsDownloading(id: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => inFlight.has(id)
  );
}

async function fetchSlice(asked: Playable): Promise<void> {
  if (!canDownload(asked)) throw new Error('Only a tagged shabad can be downloaded.');
  // The Downloaded tab hands over the copy it kept, with the address of its day: removed
  // there after the archive moved, a shabad could not be downloaded again. Not asked for
  // offline, where the client tries again for seven seconds before it gives up.
  const today = isOnline() ? await shabadById(supabase, asked.id).catch(() => null) : null;
  const item = { ...asked, url: today?.url ?? asked.url };
  const layout = await layoutOf(item.url);
  const { from, to } = sliceBytes(layout, item.startSec!, item.endSec!);

  // The cut assumes one bitrate throughout, and the first frame cannot promise
  // that. Looking where the cut lands, and halfway through, catches a variable
  // or stitched recording before it plays the wrong passage under the wrong words.
  for (const at of [from, Math.floor((from + to) / 2)]) {
    if (confirmedKbps(await probe(item.url, at)) !== layout.kbps) {
      throw new Error('This recording cannot be cut into a download.');
    }
  }

  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true });
  // Removed and asked for again while it plays, the file is still here, open in the
  // player. Fetched again, Android empties it first, and the rest of it is silence.
  const file =
    findLocal(item.url, { start: item.startSec!, end: item.endSec! }) ??
    (await File.downloadFileAsync(item.url, fileFor(`${item.id}.mp3`), {
      headers: { Range: `bytes=${from}-${to}` },
      idempotent: true,
    }));
  if (!isExpectedSlice(file.size, layout, { from, to })) {
    file.delete();
    throw new Error('The download did not arrive whole. Try again.');
  }
  // On record as soon as it is whole, because a file no record claims is deleted at the
  // next launch. The words are not waited for: an answer that never came would keep a
  // finished download off the list.
  write({ ...read(), [item.id]: { item, fileName: file.name, bytes: file.size } });
  void addWords(item.id);
}

/**
 * The words, and where each line is sung if the item came without that: the shabad that
 * is on when the app opens is from a saved queue, which has no timings. Both may fail,
 * and are then asked for again at the next launch.
 */
async function addWords(id: string): Promise<void> {
  const entry = read()[id];
  if (!entry) return;
  const { shabadId, lineTimings } = entry.item;
  const [text, row] = await Promise.all([
    entry.text ??
      (shabadId ? fetchShabadText(BANIDB_BASE, shabadId).catch(() => undefined) : undefined),
    lineTimings === undefined ? shabadById(supabase, id).catch(() => null) : null,
  ]);
  const all = read();
  const kept = all[id];
  // Removed while they were on their way, or kept again as another shabad.
  if (!kept || kept.item.shabadId !== shabadId) return;
  write({ ...all, [id]: { ...kept, item: withTimings(kept.item, row), text } });
}

export function removeDownload(id: string) {
  const all = read();
  const entry = all[id];
  if (!entry) return;
  const { [id]: _removed, ...rest } = all;
  write(rest);
  sweep();
}

export function removeAllDownloads() {
  write({});
  sweep();
}

/**
 * The file the player has open, and the slice it holds. Left alone until the player moves
 * on, and played from until then though its download was removed: offline there is
 * nothing else to play it from, and Play did nothing.
 */
let open: { fileName: string; url: string; start: number; end: number } | null = null;

/**
 * Delete every file no record claims. Removing a download only drops its record
 * and lands here, so the shabad playing keeps its file until the next one loads,
 * and a download cut off by the app being killed does not take up room for good.
 */
function sweep() {
  try {
    const dir = folder();
    if (!dir.exists) return;
    const kept = new Set(Object.values(read()).map((e) => e.fileName));
    for (const entry of dir.list()) {
      if (!(entry instanceof File)) continue;
      if (kept.has(entry.name) || entry.name === open?.fileName) continue;
      if (inFlight.has(entry.name.replace(/\.mp3$/, ''))) continue;
      entry.delete();
    }
  } catch {
    // Tidying up: a file left behind costs room, and must not stop the audio.
  }
}

// At launch, with nothing playing and nothing under way.
sweep();
for (const [id, { item, text }] of Object.entries(read())) {
  if ((item.shabadId && !text) || item.lineTimings === undefined) void addWords(id);
}

/**
 * The local file for what is about to load, if there is one. Called by the audio
 * driver, which works in URLs: two shabads of one recording share a URL, so the
 * segment is what tells them apart.
 */
export function localSource(url: string, segment?: { start: number; end: number }): string | null {
  const next = segment ? findLocal(url, segment) : null;
  const before = open?.fileName;
  open = next && segment ? { fileName: next.name, url, ...segment } : null;
  if (open?.fileName !== before) sweep();
  return next?.uri ?? null;
}

function findLocal(url: string, segment: { start: number; end: number }): File | null {
  const slices = Object.values(read()).map(({ fileName, item }) => ({
    fileName,
    url: item.url,
    start: item.startSec,
    end: item.endSec,
  }));
  const held = [...slices, ...(open ? [open] : [])].find(
    (at) => sameRecording(at.url, url) && at.start === segment.start && at.end === segment.end
  );
  if (!held) return null;
  // Gone from under the record (the listener cleared storage, say): play from
  // the archive rather than fail.
  const file = fileFor(held.fileName);
  return file.exists ? file : null;
}

/** Whether this exact rendition can play from the phone, file and all. One line of it can, too. */
export function isDownloaded(item: Playable): boolean {
  const { url, startSec, endSec } = inFull(item);
  if (startSec == null || endSec == null) return false;
  return findLocal(url, { start: startSec, end: endSec }) !== null;
}

/**
 * The words of a shabad, if a download holds them. Renditions of one shabad share them.
 * As a hook, so that words which came with a download replace a panel saying they could
 * not be reached; and memoised, because the full player renders with every position
 * update and this parses the whole list.
 */
export function useSavedShabadText(shabadId: number | null | undefined): ShabadText | undefined {
  const [raw] = useMMKVString(KEY, mmkv);
  return useMemo(() => {
    if (!shabadId) return undefined;
    return Object.values(parse(raw)).find((e) => e.item.shabadId === shabadId && e.text)?.text;
  }, [raw, shabadId]);
}

/** The copy a download keeps of its item, timings and all, which the saved queue has not. */
export function useSavedItem(id: string | undefined): Playable | undefined {
  const [raw] = useMMKVString(KEY, mmkv);
  return useMemo(() => (id ? parse(raw)[id]?.item : undefined), [raw, id]);
}

/** What is kept here, newest last, and how much room it takes. */
export function useDownloads() {
  const [raw] = useMMKVString(KEY, mmkv);
  return useMemo(() => {
    const entries = Object.values(parse(raw));
    return {
      ids: new Set(entries.map((e) => e.item.id)),
      items: entries.map((e) => e.item),
      bytes: entries.reduce((sum, e) => sum + e.bytes, 0),
    };
  }, [raw]);
}
