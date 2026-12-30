import { useSyncExternalStore } from 'react';
import * as maplibregl from 'maplibre-gl';
import { ancestorPart, ONLINE_MAPS, onlineMap, packTiles, REFUSALS_LIMIT, TILE_HEAD, readTileHead, tileAddress } from '../../../shared/maptiles.mjs';
import { api, BASE } from './api';

// The online maps (street, topographic, dark, satellite: ONLINE_MAPS), kept on this device: every tile viewed is saved,
// saved tiles show without internet, and a missing one is replaced by the closest zoomed-out tile, enlarged. Tiles are in this browser's IndexedDB; a copy
// goes to Ready's server, from which the family's phones take them (server/tilecache.mjs). IndexedDB rather than the service worker's cache, because it also works inside Home
// Assistant and over plain http, where there is no service worker.

const REFRESH_MS = 30 * 86400_000;
const DAY_MS = 86400_000;
const TIMEOUT_MS = 10_000;
/** After a failed connection, how long to go without trying again, so saved tiles are not held up. */
const PAUSE_MS = 15_000;

/** Without data: the map has no picture there at that zoom. */
type Tile = { data: ArrayBuffer; at: number };
type Size = { bytes: number; count: number };
/** `sizes`, `offline` and `hub` (what Ready's server has) by map id. */
type State = { sizes: Record<string, Size>; offline: Record<string, boolean>; hub: Record<string, Size>; saving: { map: string; done: number; total: number } | null };

// ---------------------------------------------------------------- state shown on the page

let state: State = { sizes: {}, offline: {}, hub: {}, saving: null };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => {
  if ((Object.keys(p) as (keyof State)[]).every((k) => state[k] === p[k])) return;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
const setOffline = (map: string, offline: boolean) => { if (!!state.offline[map] !== offline) set({ offline: { ...state.offline, [map]: offline } }); };
export const useStreetMap = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

// ---------------------------------------------------------------- storage

let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('ready-street-map', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('tiles'); r.result.createObjectStore('meta'); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; resolve(r.result); };
    r.onerror = () => reject(r.error);
  }).catch((e) => { opening = null; throw e; });
  return opening;
}
const result = <T,>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const finished = (t: IDBTransaction) => new Promise<void>((resolve, reject) => { t.oncomplete = () => resolve(); t.onabort = t.onerror = () => reject(t.error || new Error('Could not save')); });

// Street-map tiles are kept under "z/x/y", as before there were other maps; the others under "map/z/x/y".
const STREET = 'online';
const keyOf = (map: string, z: number, x: number, y: number) => `${map === STREET ? '' : `${map}/`}${z}/${x}/${y}`;
function parseKey(key: string): { map: string; z: number; x: number; y: number } {
  const p = key.split('/'), map = p.length > 3 ? p.shift()! : STREET;
  const [z, x, y] = p.map(Number);
  return { map, z, x, y };
}
/** All the keys of one map (':' comes right after '9', '0' right after '/'). */
const keysOf = (map: string) => (map === STREET ? IDBKeyRange.bound('0', ':') : IDBKeyRange.bound(`${map}/`, `${map}0`));
const totalKey = (map: string) => (map === STREET ? 'total' : `total/${map}`);

/** The last tiles used, so going back over them does not wait for storage (and they still show if storage is blocked). */
const recent = new Map<string, Tile>();
const RECENT_MAX = 400;
function remember(key: string, tile: Tile) {
  recent.delete(key);
  recent.set(key, tile);
  if (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value!);
}

async function saved(key: string): Promise<Tile | undefined> {
  const have = recent.get(key) ?? (await stored(key));
  if (have) remember(key, have);
  return have;
}
async function stored(key: string): Promise<Tile | undefined> {
  try { return await result((await db()).transaction('tiles').objectStore('tiles').get(key)); } catch { return undefined; }
}

/** Saves one tile and keeps the running total, in one transaction (several tabs can save at once). */
async function put(key: string, tile: Tile) {
  remember(key, tile);
  const { map } = parseKey(key);
  const t = (await db()).transaction(['tiles', 'meta'], 'readwrite');
  const done = finished(t);
  done.catch(() => {}); // reported below; an early failure must not be an unhandled one
  const tiles = t.objectStore('tiles'), meta = t.objectStore('meta');
  const [old, total] = await Promise.all([result<Tile | undefined>(tiles.get(key)), result<any>(meta.get(totalKey(map)))]);
  const next = { bytes: (total?.bytes || 0) + tile.data.byteLength - (old?.data.byteLength || 0), count: (total?.count || 0) + (old ? 0 : 1) };
  tiles.put(tile, key);
  meta.put(next, totalKey(map));
  await done;
  showSize(map, next);
  toHub(key);
}

/** The size shown on the page, a few times a second at most: every change redraws the page, also while the map moves. */
let changed: Record<string, Size> = {};
let sizeTimer = 0;
function showSize(map: string, next: Size) {
  changed[map] = next;
  sizeTimer ||= window.setTimeout(() => { sizeTimer = 0; set({ sizes: { ...state.sizes, ...changed } }); changed = {}; }, 500);
}

export async function loadStreetMapSize() {
  try {
    const meta = (await db()).transaction('meta').objectStore('meta');
    const totals = await Promise.all(ONLINE_MAPS.map((m) => result<any>(meta.get(totalKey(m.id)))));
    set({ sizes: Object.fromEntries(ONLINE_MAPS.map((m, i) => [m.id, { bytes: totals[i]?.bytes || 0, count: totals[i]?.count || 0 }])) });
  } catch { /* storage is blocked: nothing is saved */ }
}

/** The saved tiles of one map, as "z/x/y". */
export async function savedTileKeys(map: string): Promise<Set<string>> {
  const keys = (await result((await db()).transaction('tiles').objectStore('tiles').getAllKeys(keysOf(map)))) as string[];
  return new Set(map === STREET ? keys : keys.map((k) => k.slice(map.length + 1)));
}

export async function clearStreetMap(map: string) {
  dropRefreshes(map);
  const t = (await db()).transaction(['tiles', 'meta'], 'readwrite');
  t.objectStore('tiles').delete(keysOf(map));
  t.objectStore('meta').delete(totalKey(map));
  await finished(t);
  for (const key of [...recent.keys()]) if (parseKey(key).map === map) recent.delete(key);
  delete changed[map];
  set({ sizes: { ...state.sizes, [map]: { bytes: 0, count: 0 } } });
}

// ---------------------------------------------------------------- the copy on Ready's server, for the phones

type HubMap = Size & { id: string; rev: number; cleared: number };
const SEND_BYTES = 2 * 1024 * 1024;
const SEND_COUNT = 100;
const unsent = new Set<string>();
let sendTimer = 0, sending = false;
function toHub(key: string) { unsent.add(key); sendSoon(3000); }
function sendSoon(ms: number) { sendTimer ||= window.setTimeout(() => { sendTimer = 0; send(); }, ms); }

/** Sends what was saved, a piece at a time. What could not be sent waits for the next try. */
async function send() {
  if (sending) return;
  sending = true;
  try {
    while (unsent.size) {
      const { map } = parseKey(unsent.values().next().value!);
      const keys: string[] = [], tiles: { z: number; x: number; y: number; at: number; data: Uint8Array }[] = [];
      let size = 0;
      for (const key of unsent) {
        const p = parseKey(key);
        if (p.map !== map) continue;
        const t = recent.get(key) ?? (await stored(key));
        keys.push(key);
        if (t) { tiles.push({ z: p.z, x: p.x, y: p.y, at: t.at, data: new Uint8Array(t.data) }); size += t.data.byteLength; }
        if (size >= SEND_BYTES || keys.length >= SEND_COUNT) break;
      }
      // Taken off first: one saved again meanwhile is then sent again.
      keys.forEach((k) => unsent.delete(k));
      if (!tiles.length) continue;
      try {
        const r = await fetch(`${BASE}/api/tiles/${map}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: packTiles(tiles) as BodyInit, credentials: 'same-origin' });
        if (r.status === 400) continue; // not accepted, and never will be
        if (!r.ok) throw new Error(`Ready answered ${r.status}`);
      } catch (e) { keys.forEach((k) => unsent.add(k)); throw e; }
    }
    await loadHubTiles();
  } catch { sendSoon(5 * 60_000); } finally { sending = false; }
}

export async function loadHubTiles(): Promise<HubMap[]> {
  const list = await api<HubMap[]>('/tiles');
  set({ hub: Object.fromEntries(list.map((m) => [m.id, { bytes: m.bytes, count: m.count }])) });
  return list;
}

const clearedKey = (map: string) => `ready-tiles-cleared-${map}`;
let compared = false;
/** Once per visit: sends what this browser saved before and Ready does not have. */
export async function shareSavedTiles() {
  try {
    const list = await loadHubTiles();
    if (compared) return;
    compared = true;
    for (const { id, cleared } of list) {
      // Cleared on Ready, and what was saved before that was gone through already: only what is saved from now on is sent.
      if (cleared && localStorage.getItem(clearedKey(id)) === String(cleared)) continue;
      const mine = await savedTileKeys(id);
      if (mine.size) {
        const r = await fetch(`${BASE}/api/tiles/${id}/index`, { credentials: 'same-origin' });
        if (!r.ok) throw new Error(`Ready answered ${r.status}`);
        const view = new DataView(await r.arrayBuffer());
        for (let p = 0; p + TILE_HEAD <= view.byteLength; p += TILE_HEAD) { const t = readTileHead(view, p); mine.delete(`${t.z}/${t.x}/${t.y}`); }
        for (const k of mine) { const [z, x, y] = k.split('/').map(Number); unsent.add(keyOf(id, z, x, y)); }
      }
      if (cleared) localStorage.setItem(clearedKey(id), String(cleared));
    }
    if (unsent.size) sendSoon(1000);
  } catch { compared = false; /* storage is blocked, or Ready is out of reach: next visit */ }
}

export async function clearHubTiles(map: string) {
  for (const k of [...unsent]) if (parseKey(k).map === map) unsent.delete(k);
  await api(`/tiles/${map}`, { method: 'DELETE' });
  await loadHubTiles();
}

// ---------------------------------------------------------------- download

class NoConnection extends Error {}
/** The service answered, but does not give the tile: too many requests, blocked, or in trouble. */
class Refused extends Error {}
/** By map: one service being down does not hold up the others. */
const pausedUntil: Record<string, number> = {};

/** One tile from its map's service, names included. Empty when the map has no picture there at that zoom. */
async function download(key: string, signal?: AbortSignal, cache: RequestCache = 'default', timeout = TIMEOUT_MS): Promise<ArrayBuffer> {
  const { map, z, x, y } = parseKey(key), m = onlineMap(map)!;
  const [data, labels] = await Promise.all([m.url, m.labels].map((t) => (t ? fetchTile(map, tileAddress(t, z, x, y), signal, cache, timeout) : null)));
  // Where there is nothing, Esri sends a small picture saying so. (It can answer 404 instead, but without the header
  // browsers need to tell that from a lost connection.) Small pictures can also be real ones, so ask.
  if (m.tilemap && data!.byteLength < 4000) {
    const there = JSON.parse(new TextDecoder().decode(await fetchTile(map, tileAddress(m.tilemap, z, x, y), signal, cache, timeout)));
    if (there?.data?.[0] === 0) return new ArrayBuffer(0);
  }
  // Names are PNG; the "nothing here" picture is not.
  return labels && new Uint8Array(labels)[0] === 0x89 ? overlay(data!, labels) : data!;
}

async function overlay(below: ArrayBuffer, above: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = await Promise.all([below, above].map((d) => createImageBitmap(new Blob([d]))));
  const c = document.createElement('canvas');
  c.width = a.width; c.height = a.height;
  const g = c.getContext('2d')!;
  g.drawImage(a, 0, 0);
  g.drawImage(b, 0, 0, a.width, a.height);
  a.close(); b.close();
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Could not draw the map tile');
  return blob.arrayBuffer();
}

async function fetchTile(map: string, url: string, signal?: AbortSignal, cache: RequestCache = 'default', timeout = TIMEOUT_MS): Promise<ArrayBuffer> {
  if (!navigator.onLine || Date.now() < (pausedUntil[map] || 0)) { setOffline(map, true); throw new NoConnection('No connection to the map'); }
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, timeout);
  try {
    // Ready sends no Referer anywhere (Referrer-Policy: no-referrer), but OpenStreetMap's tile servers block requests
    // without one. Send just the origin, and only to them.
    const r = await fetch(url, { signal: ctl.signal, cache, credentials: 'omit', referrerPolicy: 'strict-origin' });
    // "Access blocked" comes as a picture with this header: never save it.
    if (!r.ok || r.headers.has('x-blocked')) throw new (r.status === 404 ? Error : Refused)(`The map answered ${r.status}`);
    const data = await r.arrayBuffer();
    if (!data.byteLength) throw new Error('Empty tile');
    pausedUntil[map] = 0;
    setOffline(map, false);
    return data;
  } catch (e: any) {
    if (signal?.aborted) throw e; // moved away before it loaded
    if (e?.name === 'AbortError' || e instanceof TypeError) {
      pausedUntil[map] = Date.now() + PAUSE_MS;
      setOffline(map, true);
      throw new NoConnection('No connection to the map');
    }
    throw e;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

/**
 * Re-downloads tiles saved over a month ago, two at a time; the others wait their turn. The saved copy stays if that
 * fails. Without a connection the queue is dropped: the tiles are queued again the next time they are viewed.
 */
const toRefresh = new Set<string>();
const refreshing = new Set<string>();
function dropRefreshes(map: string) { for (const k of [...toRefresh]) if (parseKey(k).map === map) toRefresh.delete(k); }
function refresh(key: string) {
  if (!refreshing.has(key)) toRefresh.add(key);
  while (refreshing.size < 2 && toRefresh.size) {
    const next = toRefresh.values().next().value!;
    toRefresh.delete(next);
    refreshing.add(next);
    refreshOne(next).catch(() => {}).finally(() => {
      refreshing.delete(next);
      const more = toRefresh.values().next().value;
      if (more) refresh(more);
    });
  }
}
async function refreshOne(key: string) {
  const old = await saved(key);
  if (!old || Date.now() - old.at <= REFRESH_MS) return; // cleared, or saved again, while it waited
  try {
    await put(key, { data: await download(key, undefined, 'no-cache'), at: Date.now() });
  } catch (e) {
    if (e instanceof NoConnection) dropRefreshes(parseKey(key).map);
    else await put(key, { ...old, at: Date.now() - REFRESH_MS + DAY_MS }); // try again in a day
  }
}

// ---------------------------------------------------------------- the map's tile sources

/** Tiles on the map that are drawn from a zoomed-out one (or empty) because they are not saved yet. */
const standIns = new Set<string>();
let fillIn = () => {};

/**
 * The saved tile, or the closest saved zoomed-out one, enlarged. Never waits for a download: MapLibre loads only a few
 * tiles at a time while the map moves, so one slow download would hold up tiles that are saved. `keepFilled` downloads.
 */
maplibregl.addProtocol('ready-street', async (req) => {
  const { map, z, x, y } = parseKey(req.url.split('://')[1]);
  const key = keyOf(map, z, x, y);
  const have = await saved(key);
  if (have && Date.now() - have.at > REFRESH_MS) refresh(key);
  if (have?.data.byteLength) {
    standIns.delete(key);
    return { data: have.data.slice(0) };
  }
  const { picture, closest } = await enlarged(map, z, x, y);
  // No picture at this zoom, and the closest one there is is shown: nothing left to download.
  if (have && closest) standIns.delete(key);
  else { standIns.add(key); fillIn(); }
  return { data: picture as any }; // null: nothing to draw here
});

/** The closest saved zoomed-out tile, enlarged. `closest`: the ones skipped are known to have no picture, so it is the best there is. */
async function enlarged(map: string, z: number, x: number, y: number): Promise<{ picture: ImageBitmap | null; closest: boolean }> {
  let closest = true;
  for (let up = 1; up <= z; up++) {
    const p = ancestorPart(x, y, up);
    const t = await saved(keyOf(map, z - up, p.x, p.y));
    if (t?.data.byteLength) return { picture: await createImageBitmap(new Blob([t.data]), p.sx, p.sy, p.s, p.s, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'medium' }), closest };
    if (!t) closest = false;
  }
  return { picture: null, closest };
}

/** Gets a tile that is not saved; where the map has no picture at that zoom, also the closest zoomed-out one that has. */
async function obtain(key: string, signal: AbortSignal) {
  const { map, z, x, y } = parseKey(key);
  for (let up = 0; up <= z; up++) {
    const p = ancestorPart(x, y, up), k = keyOf(map, z - up, p.x, p.y);
    let t = await saved(k);
    if (!t) {
      t = { data: await download(k, signal), at: Date.now() };
      put(k, t).catch(() => {}); // storage full or blocked: still shows
    }
    if (t.data.byteLength) return;
  }
}

/** One tile of an online map for the route planner: the saved one, else (when allowed) downloaded and saved. Null when it can't be had. */
export async function streetTile(map: string, z: number, x: number, y: number, fetchIt: boolean): Promise<Blob | null> {
  const key = keyOf(map, z, x, y);
  const have = await saved(key);
  if (have) return have.data.byteLength ? new Blob([have.data]) : null;
  if (!fetchIt) return null;
  try {
    const data = await download(key);
    put(key, { data: data.slice(0), at: Date.now() }).catch(() => {});
    return data.byteLength ? new Blob([data]) : null;
  } catch { return null; }
}

export const streetStyle = (map: string, background: string): any => ({
  version: 8,
  sources: {
    base: { type: 'raster', tiles: [`ready-street://${map}/{z}/{x}/{y}`], tileSize: 256, maxzoom: onlineMap(map)!.maxzoom, attribution: onlineMap(map)!.attribution },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': background } },
    { id: 'base', type: 'raster', source: 'base', paint: { 'raster-fade-duration': 0 } },
  ],
});

const DOWNLOADS = 6;

/**
 * Downloads the tiles on screen that are not saved, and puts each on the map when it arrives. Tiles that leave the
 * screen are given up; failed ones are tried again when the connection is back. Returns a function that stops it.
 */
export function keepFilled(m: maplibregl.Map, map: string) {
  const running = new Map<string, AbortController>();
  const settling = new Set<string>(); // just put on the map: give it a moment to be drawn
  const failed = new Set<string>();
  let timer = 0, stopped = false;
  const later = () => { if (!stopped) timer ||= window.setTimeout(update, 100); };
  const update = () => {
    clearTimeout(timer);
    timer = 0;
    if (stopped || (!standIns.size && !running.size)) return;
    const wanted = new Set(m.coveringTiles({ tileSize: 256, minzoom: 0, maxzoom: onlineMap(map)!.maxzoom, roundZoom: true })
      .map((t) => keyOf(map, t.canonical.z, t.canonical.x, t.canonical.y)).filter((k) => standIns.has(k)));
    running.forEach((ctl, key) => { if (!wanted.has(key)) { ctl.abort(); running.delete(key); } });
    for (const key of wanted) {
      if (running.size >= DOWNLOADS) break;
      if (!running.has(key) && !settling.has(key) && !failed.has(key)) get(key);
    }
  };
  const get = async (key: string) => {
    const ctl = new AbortController();
    running.set(key, ctl);
    try {
      await obtain(key, ctl.signal);
      if (stopped) return;
      const { z, x, y } = parseKey(key);
      m.refreshTiles('base', [{ z, x, y }]);
      settling.add(key);
      setTimeout(() => { settling.delete(key); later(); }, 300);
    } catch { if (!ctl.signal.aborted) failed.add(key); } finally {
      if (running.get(key) === ctl) running.delete(key);
      update();
    }
  };
  const again = () => {
    if (!failed.size || document.hidden) return;
    failed.clear();
    pausedUntil[map] = 0;
    update();
  };
  standIns.clear();
  fillIn = later;
  m.on('move', later);
  // On a home network without internet the browser still says it is online, so also try now and then.
  const retry = setInterval(again, 30_000);
  window.addEventListener('online', again);
  return () => {
    stopped = true;
    if (fillIn === later) fillIn = () => {};
    clearTimeout(timer);
    clearInterval(retry);
    window.removeEventListener('online', again);
    running.forEach((ctl) => ctl.abort());
  };
}

// ---------------------------------------------------------------- saving an area

/** Downloads at once. Browsers open at most 6 connections to a service without HTTP/2 (Esri's); the rest wait their turn. */
const SAVE_DOWNLOADS = 12;
/** Longer than for the map on screen: the downloads share the connection, and one timing out stops the whole area. */
const SAVE_TIMEOUT_MS = 30_000;

let stopSaving: AbortController | null = null;
export const cancelSaving = () => stopSaving?.abort();

type Stopped = '' | 'cancelled' | 'offline' | 'refused' | 'storage';
/** Downloads tiles to keep. Goes on when you leave the page; stops at the first sign of no connection, or when the service keeps refusing. */
export async function saveTiles(map: string, list: [number, number, number][]): Promise<{ saved: number; failed: number; stopped: Stopped }> {
  if (stopSaving) throw new Error('An area is already being saved');
  const ctl = (stopSaving = new AbortController());
  // Ask the browser not to delete the map when the device runs low on space.
  navigator.storage?.persist?.().catch(() => {});
  let next = 0, ok = 0, failed = 0, refusals = 0;
  let stopped: Stopped = '';
  set({ saving: { map, done: 0, total: list.length } });
  const worker = async () => {
    while (next < list.length && !stopped) {
      const key = keyOf(map, ...list[next++]);
      let data: ArrayBuffer;
      try { data = await download(key, ctl.signal, 'default', SAVE_TIMEOUT_MS); } catch (e) {
        // The first reason counts: the other downloads end after it, for whatever reason.
        if (ctl.signal.aborted) stopped ||= 'cancelled';
        else if (e instanceof NoConnection) stopped ||= 'offline';
        else {
          failed++;
          if (e instanceof Refused && ++refusals >= REFUSALS_LIMIT) stopped ||= 'refused';
        }
        continue;
      }
      refusals = 0;
      try { await put(key, { data, at: Date.now() }); ok++; } catch { stopped ||= 'storage'; }
      set({ saving: { map, done: ok + failed, total: list.length } });
    }
  };
  try { await Promise.all(Array.from({ length: SAVE_DOWNLOADS }, worker)); } finally { stopSaving = null; set({ saving: null }); }
  return { saved: ok, failed, stopped };
}
