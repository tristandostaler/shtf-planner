import { useSyncExternalStore } from 'react';
import { api, uid, BASE } from './api';
import { loadVault } from './vault';
import { gotPeople } from './people';
import { concernsMe, loadMessages } from './messages';
import { notifying } from './notify';

export type Row = Record<string, any> & { id: number };
type State = {
  loaded: boolean;
  offline: boolean;
  meta: any;
  settings: Record<string, any>;
  data: Record<string, Row[]>;
  dashboard: any;
  maps: any[];
  ha: any;
  /** Stored manual PDFs by file id: pages, index status, bookmarks (server/manuals.mjs). */
  manualFiles: Record<number, any>;
  /** The library's items and the free disk space (server/library.mjs). Null until loaded. */
  library: { items: any[]; free: number | null } | null;
};

let state: State = { loaded: false, offline: false, meta: null, settings: {}, data: {}, dashboard: null, maps: [], ha: null, manualFiles: {}, library: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state));
}
export const getState = () => state;
export const useRows = (name: string) => useStore((s) => s.data[name] || EMPTY);
export const useSettings = () => useStore((s) => s.settings);
export const useDashboard = () => useStore((s) => s.dashboard);
export const useMeta = () => useStore((s) => s.meta);
export const useMaps = () => useStore((s) => s.maps);
export const useHa = () => useStore((s) => s.ha);
export const useManualFiles = () => useStore((s) => s.manualFiles);
export const useLibrary = () => useStore((s) => s.library);
export async function loadLibrary() { try { set({ library: await api('/library') }); } catch {} }
export async function loadManualFiles() { try { set({ manualFiles: await api('/manuals/files') }); } catch {} }
export async function loadMaps() { try { set({ maps: await api('/maps') }); } catch {} }
export async function loadHa() { try { set({ ha: await api('/ha') }); } catch {} }
const EMPTY: Row[] = [];

export async function bootstrap() {
  try {
    const [meta, boot] = await Promise.all([api('/meta'), api('/bootstrap')]);
    set({ meta, settings: boot.settings, data: Object.fromEntries(Object.entries<Row[]>(boot.data).map(([n, rows]) => [n, withPending(n, rows)])), loaded: true, offline: false });
    rev = boot.rev;
    refreshDashboard();
    loadVault();
    loadMaps();
    loadHa();
    loadManualFiles();
  } catch (e: any) {
    if (e.status === 503) set({ offline: true });
    throw e;
  }
}

let dashTimer: any;
export function refreshDashboard() {
  clearTimeout(dashTimer);
  dashTimer = setTimeout(async () => {
    try { set({ dashboard: await api('/dashboard') }); } catch {}
  }, 60);
}

/** Re-read the schema: dropdown values, defaults and the template catalog follow settings and custom templates. */
export async function refreshMeta() {
  try { set({ meta: await api('/meta') }); } catch {}
}

export async function refresh(names: string[]) {
  const wanted = names.includes('templates') ? Object.keys(state.data) : names;
  if (names.includes('settings')) loadHa();
  if (names.includes('manuals') || names.includes('equipment_docs')) loadManualFiles();
  if (names.some((n) => ['settings', 'custom_templates', 'templates'].includes(n))) refreshMeta();
  await Promise.all(wanted.map(async (n) => {
    if (n === 'settings') { set({ settings: await api('/settings') }); return; }
    if (n === 'vault') { await loadVault(); return; }
    if (n === 'library') { if (state.library) await loadLibrary(); return; }
    if (n === 'maps') { await loadMaps(); return; }
    if (n === 'ha') { await loadHa(); return; }
    if (!(n in state.data)) return;
    const rows = await api(`/c/${n}`);
    set({ data: { ...state.data, [n]: withPending(n, rows) } });
  }));
  refreshDashboard();
}

// ---------- live updates ----------

/** The server's plan revision this browser's data is at (see planRev in server/crud.mjs). */
let rev = '';
let heardAt = 0; // when the live connection last delivered something
let catching = false;

/** Reload everything when the server is at another revision: changes were missed while disconnected or asleep. */
async function catchUp(serverRev: string) {
  if (!serverRev || serverRev === rev || catching) return;
  catching = true;
  try { await bootstrap(); } catch {} finally { catching = false; }
}
async function checkForChanges() {
  if (document.hidden) { if (notifying()) loadMessages(); return; }
  if (catching) return;
  try { await catchUp((await api('/changes')).rev); } catch {}
  loadMessages();
}

let es: EventSource | null = null;
export function connectLive() {
  if (es) return;
  // Some proxies hold back the live connection. The server says something every 25 s; when it is not heard, ask instead.
  setInterval(() => { if (Date.now() - heardAt > 35_000) checkForChanges(); }, 5000);
  document.addEventListener('visibilitychange', checkForChanges);
  es = new EventSource(`${BASE}/api/events`);
  es.addEventListener('change', (e: MessageEvent) => {
    try {
      const { collections, rev: r } = JSON.parse(e.data);
      heardAt = Date.now();
      rev = r;
      refresh(collections);
    } catch {}
  });
  es.addEventListener('alive', (e: MessageEvent) => {
    heardAt = Date.now();
    try { catchUp(JSON.parse(e.data).rev); } catch {}
  });
  es.addEventListener('people', (e: MessageEvent) => {
    heardAt = Date.now();
    try { gotPeople(JSON.parse(e.data)); } catch {}
  });
  es.addEventListener('messages', (e: MessageEvent) => {
    heardAt = Date.now();
    try { if (!concernsMe(JSON.parse(e.data).reader)) return; } catch {}
    loadMessages();
  });
  es.onerror = () => set({ offline: !navigator.onLine });
  es.onopen = () => { if (state.offline) { set({ offline: false }); bootstrap().catch(() => {}); } };
}

// ---------- mutations (optimistic where it matters) ----------

function patchLocal(name: string, id: number, changes: Record<string, any>) {
  const rows = state.data[name];
  if (!rows) return;
  set({ data: { ...state.data, [name]: rows.map((r) => (r.id === id ? { ...r, ...changes } : r)) } });
}

/** A waypoint and the meeting points linked to it share coordinates: the server moves them together, so do the same here. */
function movePlaces(name: string, row: Row) {
  const wid = name === 'waypoints' ? row.id : name === 'meeting_points' ? row.waypoint_id : null;
  if (wid == null) return;
  const at = { lat: row.lat, lon: row.lon };
  patchLocal('waypoints', wid, at);
  for (const p of state.data.meeting_points || []) if (p.waypoint_id === wid) patchLocal('meeting_points', p.id, at);
}

/** Changes of one record on their way to the server: sent in order, and shown over older answers until the last one is in. */
type Pending = { count: number; changes: Record<string, any>; last: Promise<unknown> };
const pending = new Map<string, Pending>();
const withPending = (name: string, rows: Row[]) => (pending.size ? rows.map((r) => { const p = pending.get(`${name}/${r.id}`); return p ? { ...r, ...p.changes } : r; }) : rows);

export async function createRow(name: string, data: Record<string, any>, batch = uid()) {
  const row = await api(`/c/${name}`, { body: data, batch });
  set({ data: { ...state.data, [name]: [...(state.data[name] || []), row] } });
  refresh([name]);
  return { row, batch };
}

export async function updateRow(name: string, id: number, changes: Record<string, any>, batch = uid()) {
  patchLocal(name, id, changes);
  const key = `${name}/${id}`;
  const p: Pending = pending.get(key) || { count: 0, changes: {}, last: Promise.resolve() };
  pending.set(key, p);
  p.count++;
  p.changes = { ...p.changes, ...changes };
  const sent = p.last.catch(() => {}).then(() => api(`/c/${name}/${id}`, { method: 'PATCH', body: changes, batch }));
  p.last = sent;
  const done = () => { if (--p.count === 0) pending.delete(key); return p.count === 0; };
  try {
    const row = await sent;
    if (done()) { patchLocal(name, id, row); movePlaces(name, row); }
    refreshDashboard();
    return { row, batch };
  } catch (e) {
    done();
    refresh([name]).catch(() => {});
    throw e;
  }
}

export async function deleteRow(name: string, id: number, batch = uid()) {
  const rows = state.data[name] || [];
  set({ data: { ...state.data, [name]: rows.filter((r) => r.id !== id) } });
  try {
    await api(`/c/${name}/${id}`, { method: 'DELETE', batch });
    refreshDashboard();
    return { batch };
  } catch (e) {
    refresh([name]);
    throw e;
  }
}

export async function bulk(name: string, ops: { create?: any[]; update?: { id: number; changes: any }[]; delete?: number[] }, batch = uid()) {
  for (const u of ops.update || []) patchLocal(name, u.id, u.changes);
  const r = await api(`/c/${name}/bulk`, { body: ops, batch });
  await refresh([name]);
  return { ...r, batch };
}

export async function saveSettings(changes: Record<string, any>, batch = uid()) {
  const before = state.settings;
  set({ settings: { ...before, ...changes } });
  let s;
  try { s = await api('/settings', { method: 'PATCH', body: changes, batch }); } catch (e) {
    // Not saved: show again what the server has, but for what changed since.
    const now = { ...state.settings };
    for (const k of Object.keys(changes)) if (now[k] === changes[k]) now[k] = before[k];
    set({ settings: now });
    throw e;
  }
  set({ settings: s });
  refreshMeta();
  refreshDashboard();
  return { batch };
}

export async function undo(batch: string) {
  const r = await api(`/history/${batch}/undo`, { body: {} });
  await refresh(r.collections.includes('settings') ? [...r.collections] : r.collections);
  return r;
}
