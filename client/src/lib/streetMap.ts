import { useSyncExternalStore } from 'react';
import * as maplibregl from 'maplibre-gl';
import { ancestorPart, OSM_MAX_ZOOM } from '../../../shared/maptiles.mjs';

// The street map (OpenStreetMap), kept on this device: every tile viewed is saved, saved tiles show without internet,
// and a missing one is replaced by the closest zoomed-out tile, enlarged. Tiles stay in this browser's IndexedDB and are
// never sent to Ready's server. IndexedDB rather than the service worker's cache, because it also works inside Home
// Assistant and over plain http, where there is no service worker.

const OSM = 'https://tile.openstreetmap.org/';
const REFRESH_MS = 30 * 86400_000;
const DAY_MS = 86400_000;
const TIMEOUT_MS = 10_000;
/** After a failed connection, how long to go without trying again, so saved tiles are not held up. */
const PAUSE_MS = 15_000;

type Tile = { data: ArrayBuffer; at: number };
type State = { bytes: number; count: number; offline: boolean; saving: { done: number; total: number } | null };

// ---------------------------------------------------------------- state shown on the page

let state: State = { bytes: 0, count: 0, offline: false, saving: null };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => {
  if ((Object.keys(p) as (keyof State)[]).every((k) => state[k] === p[k])) return;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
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
const id = (z: number, x: number, y: number) => `${z}/${x}/${y}`;

async function saved(key: string): Promise<Tile | undefined> {
  try { return await result((await db()).transaction('tiles').objectStore('tiles').get(key)); } catch { return undefined; }
}

/** Saves one tile and keeps the running total, in one transaction (several tabs can save at once). */
async function put(key: string, tile: Tile) {
  const t = (await db()).transaction(['tiles', 'meta'], 'readwrite');
  const done = finished(t);
  done.catch(() => {}); // reported below; an early failure must not be an unhandled one
  const tiles = t.objectStore('tiles'), meta = t.objectStore('meta');
  const [old, total] = await Promise.all([result<Tile | undefined>(tiles.get(key)), result<any>(meta.get('total'))]);
  const next = { bytes: (total?.bytes || 0) + tile.data.byteLength - (old?.data.byteLength || 0), count: (total?.count || 0) + (old ? 0 : 1) };
  tiles.put(tile, key);
  meta.put(next, 'total');
  await done;
  set(next);
}

export async function loadStreetMapSize() {
  try {
    const t = await result<any>((await db()).transaction('meta').objectStore('meta').get('total'));
    set({ bytes: t?.bytes || 0, count: t?.count || 0 });
  } catch { /* storage is blocked: nothing is saved */ }
}

export async function savedTileKeys(): Promise<Set<string>> {
  return new Set((await result((await db()).transaction('tiles').objectStore('tiles').getAllKeys())) as string[]);
}

export async function clearStreetMap() {
  toRefresh.clear();
  const t = (await db()).transaction(['tiles', 'meta'], 'readwrite');
  t.objectStore('tiles').clear();
  t.objectStore('meta').clear();
  await finished(t);
  set({ bytes: 0, count: 0 });
}

// ---------------------------------------------------------------- download

class NoConnection extends Error {}
let pausedUntil = 0;
let retry = false;

async function download(key: string, signal?: AbortSignal, cache: RequestCache = 'default'): Promise<ArrayBuffer> {
  if (!navigator.onLine || Date.now() < pausedUntil) { retry = true; set({ offline: true }); throw new NoConnection('No connection to the street map'); }
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, TIMEOUT_MS);
  try {
    // Ready sends no Referer anywhere (Referrer-Policy: no-referrer), but OpenStreetMap's tile servers block requests
    // without one. Send just the origin, and only to them.
    const r = await fetch(`${OSM}${key}.png`, { signal: ctl.signal, cache, credentials: 'omit', referrerPolicy: 'strict-origin' });
    // "Access blocked" comes as a picture with this header: never save it.
    if (!r.ok || r.headers.has('x-blocked')) { retry = true; throw new Error(`The street map answered ${r.status}`); }
    const data = await r.arrayBuffer();
    if (!data.byteLength) throw new Error('Empty tile');
    pausedUntil = 0;
    set({ offline: false });
    return data;
  } catch (e: any) {
    if (signal?.aborted) throw e; // moved away before it loaded
    if (e?.name === 'AbortError' || e instanceof TypeError) {
      pausedUntil = Date.now() + PAUSE_MS;
      retry = true;
      set({ offline: true });
      throw new NoConnection('No connection to the street map');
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
    if (e instanceof NoConnection) toRefresh.clear();
    else await put(key, { ...old, at: Date.now() - REFRESH_MS + DAY_MS }); // try again in a day
  }
}

// ---------------------------------------------------------------- the map's tile sources

const parse = (url: string) => url.split('://')[1].split('/').map(Number) as [number, number, number];

/** The tile itself: the saved one, else downloaded and saved. */
maplibregl.addProtocol('ready-street', async (req, abort) => {
  const key = id(...parse(req.url));
  const have = await saved(key);
  if (have) {
    if (Date.now() - have.at > REFRESH_MS) refresh(key);
    return { data: have.data };
  }
  const data = await download(key, abort.signal);
  put(key, { data: data.slice(0), at: Date.now() }).catch(() => {}); // storage full or blocked: still shows
  return { data };
});

/** One street-map tile for the route planner: the saved one, else (when allowed) downloaded and saved. Null when it can't be had. */
export async function streetTile(z: number, x: number, y: number, fetchIt: boolean): Promise<Blob | null> {
  const key = id(z, x, y);
  const have = await saved(key);
  if (have) return new Blob([have.data]);
  if (!fetchIt) return null;
  try {
    const data = await download(key);
    put(key, { data: data.slice(0), at: Date.now() }).catch(() => {});
    return new Blob([data]);
  } catch { return null; }
}

/** Under it: the closest saved zoomed-out tile, enlarged. Shows while a tile downloads, and when it can't be. */
maplibregl.addProtocol('ready-street-far', async (req) => {
  const [z, x, y] = parse(req.url);
  if (!(await saved(id(z, x, y)))) {
    for (let up = 1; up <= z; up++) {
      const p = ancestorPart(x, y, up);
      const t = await saved(id(z - up, p.x, p.y));
      if (t) return { data: await createImageBitmap(new Blob([t.data]), p.sx, p.sy, p.s, p.s, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'medium' }) };
    }
  }
  return { data: null as any }; // nothing to draw here
});

const TILES = ['ready-street://{z}/{x}/{y}'];
export const streetStyle = (background: string): any => ({
  version: 8,
  sources: {
    far: { type: 'raster', tiles: ['ready-street-far://{z}/{x}/{y}'], tileSize: 256, maxzoom: OSM_MAX_ZOOM },
    base: { type: 'raster', tiles: TILES, tileSize: 256, maxzoom: OSM_MAX_ZOOM, attribution: '© OpenStreetMap contributors' },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': background } },
    { id: 'far', type: 'raster', source: 'far', paint: { 'raster-fade-duration': 0 } },
    { id: 'base', type: 'raster', source: 'base' },
  ],
});

/** Tries tiles that failed again when the connection is back. Returns a function that stops it. */
export function keepTrying(m: maplibregl.Map) {
  const again = () => {
    if (!retry || document.hidden) return;
    retry = false;
    pausedUntil = 0;
    (m.getSource('base') as maplibregl.RasterTileSource | undefined)?.setTiles(TILES);
  };
  // On a home network without internet the browser still says it is online, so also try now and then.
  const timer = setInterval(again, 30_000);
  window.addEventListener('online', again);
  return () => { clearInterval(timer); window.removeEventListener('online', again); };
}

// ---------------------------------------------------------------- saving an area

let stopSaving: AbortController | null = null;
export const cancelSaving = () => stopSaving?.abort();

/** Downloads tiles to keep. Goes on when you leave the page; stops at the first sign of no connection. */
export async function saveTiles(list: [number, number, number][]): Promise<{ saved: number; failed: number; stopped: '' | 'cancelled' | 'offline' | 'storage' }> {
  if (stopSaving) throw new Error('An area is already being saved');
  const ctl = (stopSaving = new AbortController());
  // Ask the browser not to delete the map when the device runs low on space.
  navigator.storage?.persist?.().catch(() => {});
  let next = 0, ok = 0, failed = 0;
  let stopped: '' | 'cancelled' | 'offline' | 'storage' = '';
  set({ saving: { done: 0, total: list.length } });
  const worker = async () => {
    while (next < list.length && !stopped) {
      const key = id(...list[next++]);
      let data: ArrayBuffer;
      try { data = await download(key, ctl.signal); } catch (e) {
        if (ctl.signal.aborted) stopped = 'cancelled';
        else if (e instanceof NoConnection) stopped = 'offline';
        else failed++;
        continue;
      }
      try { await put(key, { data, at: Date.now() }); ok++; } catch { stopped = 'storage'; }
      set({ saving: { done: ok + failed, total: list.length } });
    }
  };
  try { await Promise.all([worker(), worker()]); } finally { stopSaving = null; set({ saving: null }); }
  return { saved: ok, failed, stopped };
}
