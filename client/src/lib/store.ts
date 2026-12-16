import { useSyncExternalStore } from 'react';
import { api, uid, BASE } from './api';
import { loadVault } from './vault';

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
};

let state: State = { loaded: false, offline: false, meta: null, settings: {}, data: {}, dashboard: null, maps: [], ha: null, manualFiles: {} };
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
export async function loadManualFiles() { try { set({ manualFiles: await api('/manuals/files') }); } catch {} }
export async function loadMaps() { try { set({ maps: await api('/maps') }); } catch {} }
export async function loadHa() { try { set({ ha: await api('/ha') }); } catch {} }
const EMPTY: Row[] = [];

export async function bootstrap() {
  try {
    const [meta, boot] = await Promise.all([api('/meta'), api('/bootstrap')]);
    set({ meta, settings: boot.settings, data: boot.data, loaded: true, offline: false });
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
    if (n === 'maps') { await loadMaps(); return; }
    if (n === 'ha') { await loadHa(); return; }
    if (!(n in state.data)) return;
    const rows = await api(`/c/${n}`);
    set({ data: { ...state.data, [n]: rows } });
  }));
  refreshDashboard();
}

let es: EventSource | null = null;
export function connectLive() {
  if (es) return;
  es = new EventSource(`${BASE}/api/events`);
  es.addEventListener('change', (e: MessageEvent) => {
    try {
      const { collections } = JSON.parse(e.data);
      refresh(collections);
    } catch {}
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

export async function createRow(name: string, data: Record<string, any>, batch = uid()) {
  const row = await api(`/c/${name}`, { body: data, batch });
  set({ data: { ...state.data, [name]: [...(state.data[name] || []), row] } });
  refresh([name]);
  return { row, batch };
}

export async function updateRow(name: string, id: number, changes: Record<string, any>, batch = uid()) {
  patchLocal(name, id, changes);
  try {
    const row = await api(`/c/${name}/${id}`, { method: 'PATCH', body: changes, batch });
    patchLocal(name, id, row);
    refreshDashboard();
    return { row, batch };
  } catch (e) {
    refresh([name]);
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
  set({ settings: { ...state.settings, ...changes } });
  const s = await api('/settings', { method: 'PATCH', body: changes, batch });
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
