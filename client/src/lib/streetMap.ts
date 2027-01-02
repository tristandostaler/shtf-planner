import { useSyncExternalStore } from 'react';
import * as maplibregl from 'maplibre-gl';
import { ancestorPart, ONLINE_MAPS, onlineMap, packTiles, REFUSALS_LIMIT, TILE_HEAD, readTileHead, tileAddress } from '../../../shared/maptiles.mjs';
import { api, BASE } from './api';

// The online maps (street, topographic, dark, satellite: ONLINE_MAPS), saved on Ready's server (server/tilecache.mjs), so that every
// browser and phone of the household has them without internet. Every tile viewed is saved there, saved tiles show without
// internet, and a missing one is replaced by the closest zoomed-out tile, enlarged. The browser downloads (the server never does)
// and keeps nothing for itself: a tile waits in its IndexedDB only until Ready has it. Until 1.77 browsers kept their own copy
// there; `moveToHub` brings those to Ready.

const REFRESH_MS = 30 * 86400_000;
const DAY_MS = 86400_000;
const TIMEOUT_MS = 10_000;
/** After a failed connection, how long to go without trying again, so saved tiles are not held up. */
const PAUSE_MS = 15_000;

/** Without data: the map has no picture there at that zoom. */
type Tile = { data: ArrayBuffer; at: number };
type Size = { bytes: number; count: number };
/** By map id. `hub`: what is saved on Ready. `waiting`: what this browser still has to send there. `problem`: why it can't. */
type State = { waiting: Record<string, Size>; problem: string; offline: Record<string, boolean>; hub: Record<string, Size>; saving: { map: string; done: number; total: number } | null };

// ---------------------------------------------------------------- state shown on the page

let state: State = { waiting: {}, problem: '', offline: {}, hub: {}, saving: null };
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

/** Tiles waiting to be sent, when the browser does not let Ready store anything (a private window, for example). */
const held = new Map<string, Tile>();
const HELD_MAX = 1000;

async function saved(key: string, signal?: AbortSignal): Promise<Tile | undefined> {
  const have = recent.get(key) ?? held.get(key) ?? (await stored(key)) ?? (await fromHub(key, signal)) ?? undefined;
  if (have) remember(key, have);
  return have;
}
async function stored(key: string): Promise<Tile | undefined> {
  try { return await result((await db()).transaction('tiles').objectStore('tiles').get(key)); } catch { return undefined; }
}

/** Saves one tile and keeps the running total, in one transaction (several tabs can save at once). */
/** Saves one tile: it waits here, with a running total, until it is on Ready. */
async function put(key: string, tile: Tile) {
  remember(key, tile);
  try { await store(key, tile); } catch (e) {
    if (held.size >= HELD_MAX) throw e;
    held.set(key, tile);
  }
  unsent.add(key);
  sendSoon(1000);
}
async function store(key: string, tile: Tile) {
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
}
/** Takes tiles of one map off this browser: they are on Ready. One saved again meanwhile (newer than `at`) stays. */
async function discard(map: string, keys: [key: string, at: number][]) {
  for (const [key, at] of keys) if ((held.get(key)?.at ?? Infinity) <= at) held.delete(key);
  const t = (await db()).transaction(['tiles', 'meta'], 'readwrite');
  const done = finished(t);
  done.catch(() => {});
  const tiles = t.objectStore('tiles'), meta = t.objectStore('meta');
  const [total, ...old] = await Promise.all([result<any>(meta.get(totalKey(map))), ...keys.map(([key]) => result<Tile | undefined>(tiles.get(key)))]);
  let bytes = total?.bytes || 0, count = total?.count || 0;
  (old as (Tile | undefined)[]).forEach((o, i) => {
    if (!o || o.at > keys[i][1]) return;
    tiles.delete(keys[i][0]);
    bytes -= o.data.byteLength; count--;
  });
  const next = { bytes: Math.max(0, bytes), count: Math.max(0, count) };
  meta.put(next, totalKey(map));
  await done;
  showSize(map, next);
}

/** The size shown on the page, a few times a second at most: every change redraws the page, also while the map moves. */
let changed: Record<string, Size> = {};
let sizeTimer = 0;
function showSize(map: string, next: Size) {
  changed[map] = next;
  sizeTimer ||= window.setTimeout(() => { sizeTimer = 0; set({ waiting: { ...state.waiting, ...changed } }); changed = {}; }, 500);
}

async function loadWaiting() {
  try {
    const meta = (await db()).transaction('meta').objectStore('meta');
    const totals = await Promise.all(ONLINE_MAPS.map((m) => result<any>(meta.get(totalKey(m.id)))));
    set({ waiting: Object.fromEntries(ONLINE_MAPS.map((m, i) => [m.id, { bytes: totals[i]?.bytes || 0, count: totals[i]?.count || 0 }])) });
  } catch { /* storage is blocked: nothing is waiting */ }
}

async function waitingKeys(map: string): Promise<string[]> {
  try { return (await result((await db()).transaction('tiles').objectStore('tiles').getAllKeys(keysOf(map)))) as string[]; } catch { return []; }
}
/** The saved tiles of one map, as "z/x/y". Throws when Ready is out of reach. */
export async function savedTileKeys(map: string): Promise<Set<string>> {
  const keys = [...(await hubTiles(map)).keys(), ...(await waitingKeys(map))];
  return new Set(map === STREET ? keys : keys.map((k) => k.slice(map.length + 1)));
}

/** Clears a map on Ready, for everyone, and what this browser still had to send of it. */
export async function clearStreetMap(map: string) {
  dropRefreshes(map);
  for (const k of [...unsent]) if (parseKey(k).map === map) unsent.delete(k);
  await sending;
  await api(`/tiles/${map}`, { method: 'DELETE' });
  onHub.delete(map);
  for (const m of [recent, held]) for (const key of [...m.keys()]) if (parseKey(key).map === map) m.delete(key);
  try {
    const t = (await db()).transaction(['tiles', 'meta'], 'readwrite');
    t.objectStore('tiles').delete(keysOf(map));
    t.objectStore('meta').delete(totalKey(map));
    await finished(t);
  } catch { /* storage is blocked: nothing was waiting */ }
  delete changed[map];
  set({ waiting: { ...state.waiting, [map]: { bytes: 0, count: 0 } } });
  await loadHubTiles();
}

// ---------------------------------------------------------------- what is saved on Ready

type HubMap = Size & { id: string; rev: number; cleared: number };
const SEND_BYTES = 2 * 1024 * 1024;
const SEND_COUNT = 100;
const unsent = new Set<string>();
let sendTimer = 0;
let sending: Promise<void> | null = null;
function sendSoon(ms: number) { sendTimer ||= window.setTimeout(() => { sendTimer = 0; send(); }, ms); }
/** Sends what waits. Never throws: `state.problem` says why something could not be sent, and it is tried again later. */
const send = () => (sending ??= sendAll().finally(() => { sending = null; }));

const cleared: Record<string, number> = {};
async function sendAll() {
  try {
    while (unsent.size) {
      const { map } = parseKey(unsent.values().next().value!);
      const keys: string[] = [], tiles: { z: number; x: number; y: number; at: number; data: Uint8Array }[] = [], sent: [string, number][] = [];
      let size = 0;
      if (cleared[map] == null) await loadHubTiles();
      for (const key of unsent) {
        const p = parseKey(key);
        if (p.map !== map) continue;
        const t = held.get(key) ?? (await stored(key)) ?? recent.get(key);
        keys.push(key);
        if (t) {
          // Ready refuses what was saved before the map was cleared there. It is the only copy now, so it goes as saved after.
          tiles.push({ z: p.z, x: p.x, y: p.y, at: Math.max(t.at, (cleared[map] || 0) + 1), data: new Uint8Array(t.data) });
          sent.push([key, t.at]);
          size += t.data.byteLength;
        }
        if (size >= SEND_BYTES || keys.length >= SEND_COUNT) break;
      }
      // Taken off first: one saved again meanwhile is then sent again.
      keys.forEach((k) => unsent.delete(k));
      if (!tiles.length) continue;
      try {
        const r = await fetch(`${BASE}/api/tiles/${map}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: packTiles(tiles) as BodyInit, credentials: 'same-origin' });
        if (r.status === 400) continue; // not accepted, and never will be: it stays in this browser
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `Ready answered ${r.status}`);
      } catch (e) { keys.forEach((k) => unsent.add(k)); throw e; }
      const list = await onHub.get(map)?.catch(() => null);
      tiles.forEach((t) => list?.set(keyOf(map, t.z, t.x, t.y), t.at));
      await discard(map, sent).catch(() => {}); // storage is blocked: they were only held in memory
    }
    set({ problem: '' });
    await loadHubTiles();
  } catch (e: any) {
    set({ problem: e instanceof TypeError ? 'Ready is out of reach' : e?.message || 'Ready is out of reach' });
    sendSoon(60_000);
  }
}

async function loadHubTiles(): Promise<HubMap[]> {
  const list = await api<HubMap[]>('/tiles');
  for (const m of list) cleared[m.id] = m.cleared;
  set({ hub: Object.fromEntries(list.map((m) => [m.id, { bytes: m.bytes, count: m.count }])) });
  return list;
}

/**
 * When the page opens: what is saved on Ready, with what other browsers added meanwhile, and sends what this browser
 * still has, also the copies it kept for itself before 1.78. They are deleted here only once Ready has them.
 */
export async function openStreetMaps() {
  await loadWaiting();
  try {
    await loadHubTiles();
    onHub.clear();
    for (const { id } of ONLINE_MAPS) {
      const keys = await waitingKeys(id);
      if (!keys.length) continue;
      const there = await hubTiles(id);
      const both = keys.filter((k) => there.has(k));
      for (let i = 0; i < both.length; i += 500) await discard(id, both.slice(i, i + 500).map((k) => [k, unsent.has(k) ? 0 : Date.now()]));
      for (const k of keys) if (!there.has(k)) unsent.add(k);
    }
    if (unsent.size) sendSoon(500);
  } catch { setTimeout(() => { if (!document.hidden) openStreetMaps(); }, 60_000); }
}

/** What Ready has of each map: when each tile was saved, by key. Asked for once a visit; what is sent is added. */
const onHub = new Map<string, Promise<Map<string, number>>>();
let hubPausedUntil = 0;
function hubTiles(map: string): Promise<Map<string, number>> {
  let list = onHub.get(map);
  if (!list) {
    list = (async () => {
      const r = await fetch(`${BASE}/api/tiles/${map}/index`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error(`Ready answered ${r.status}`);
      const view = new DataView(await r.arrayBuffer()), tiles = new Map<string, number>();
      for (let p = 0; p + TILE_HEAD <= view.byteLength; p += TILE_HEAD) { const t = readTileHead(view, p); tiles.set(keyOf(map, t.z, t.x, t.y), t.at); }
      return tiles;
    })();
    onHub.set(map, list);
    list.catch(() => { if (onHub.get(map) === list) onHub.delete(map); });
  }
  return list;
}

/** A tile saved on Ready, or null when it is not there or Ready is out of reach. */
async function fromHub(key: string, signal?: AbortSignal): Promise<Tile | null> {
  if (Date.now() < hubPausedUntil) return null;
  const { map, z, x, y } = parseKey(key);
  const ctl = new AbortController(), stop = () => ctl.abort();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, TIMEOUT_MS);
  try {
    const list = await hubTiles(map), at = list.get(key);
    if (at == null) return null;
    const r = await fetch(`${BASE}/api/tiles/${map}/${z}/${x}/${y}`, { credentials: 'same-origin', signal: ctl.signal });
    if (r.status === 404) { list.delete(key); return null; } // cleared by someone else
    if (!r.ok) throw new Error(`Ready answered ${r.status}`);
    return { data: r.status === 204 ? new ArrayBuffer(0) : await r.arrayBuffer(), at };
  } catch (e) {
    if (signal?.aborted) throw e; // moved away before it loaded
    hubPausedUntil = Date.now() + PAUSE_MS;
    return null;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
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
    let t = await saved(k, signal);
    if (!t) {
      t = { data: await download(k, signal), at: Date.now() };
      put(k, t).catch(() => {}); // nowhere to keep it: still shows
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

type Stopped = '' | 'hub' | 'cancelled' | 'offline' | 'refused' | 'storage';
/** Downloads tiles to keep. Goes on when you leave the page; stops at the first sign of no connection, or when the service keeps refusing. */
export async function saveTiles(map: string, list: [number, number, number][]): Promise<{ saved: number; failed: number; stopped: Stopped }> {
  if (stopSaving) throw new Error('An area is already being saved');
  const ctl = (stopSaving = new AbortController());
  await send(); // whether Ready takes them, before anything is downloaded
  let next = 0, ok = 0, failed = 0, refusals = 0;
  let stopped: Stopped = '';
  set({ saving: { map, done: 0, total: list.length } });
  const worker = async () => {
    while (next < list.length && !stopped) {
      if (state.problem) { stopped ||= 'hub'; break; } // Ready is full or out of reach: this browser is not the place to keep them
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
  try {
    await Promise.all(Array.from({ length: SAVE_DOWNLOADS }, worker));
    await sending;
    await send();
    if (state.problem) stopped ||= 'hub';
  } finally { stopSaving = null; set({ saving: null }); }
  return { saved: ok, failed, stopped };
}
