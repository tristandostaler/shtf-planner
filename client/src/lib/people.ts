import { useEffect, useSyncExternalStore } from 'react';
import { api, uid, BASE } from './api';
import { STALE_S, replaces, worthSending } from '../../../shared/peoplepositions.mjs';

/** Somebody who shares their position with everyone on this Ready (server/people.mjs). `at` is by this device's clock. */
export type Person = { id: string; name: string; lat: number; lon: number; acc: number | null; alt: number | null; speed: number | null; heading: number | null; at: number };
export type Fix = { lat: number; lon: number; acc: number | null; alt?: number | null; speed?: number | null; heading?: number | null; at: number; ha?: boolean };

const ageS = (p: { at: number }) => Math.max(0, (Date.now() - p.at) / 1000);
export const isStale = (p: { at: number }) => ageS(p) > STALE_S;
export function ageText(p: { at: number }) {
  const s = ageS(p), m = Math.floor(s / 60);
  return s < 45 ? 'now' : m < 1 ? 'less than a minute ago' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
}
const COLORS = ['#7c3aed', '#c2410c', '#0f766e', '#be185d', '#4d7c0f', '#b91c1c', '#0369a1', '#a16207'];
export const personColor = (id: string) => COLORS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % COLORS.length];
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('').toUpperCase();

// ---------- this device's position ----------

/**
 * Follows this device's position, as precisely as it can. Where the page gets no location (the Home Assistant app), uses where
 * Home Assistant last saw this user's phone. `onFail`: it cannot be had, and this has stopped. Returns how to stop.
 */
export function watchMe({ onFix, onWaiting, onFail }: { onFix: (f: Fix) => void; onWaiting?: (reason: string) => void; onFail: (reason: string) => void }) {
  let timer: any, again: any, stopped = false, found = false, id: number | null = null;
  const fromHomeAssistant = async (reason: string) => {
    try {
      const p = await api('/ha/location');
      if (stopped) return;
      found = true;
      onFix({ ...p, at: p.at ? Date.parse(p.at) : Date.now(), ha: true });
    } catch (e: any) {
      if (stopped) return;
      // Once found, a failed refresh keeps the last position, with its age.
      if (!found) { stopped = true; onFail(BASE && e?.code !== 'NOT_INGRESS' ? `${reason} ${e.message}` : reason); return; }
    }
    timer = setTimeout(() => fromHomeAssistant(reason), 30000);
  };
  if (!('geolocation' in navigator) || !window.isSecureContext) fromHomeAssistant('Location needs a secure connection (https or localhost).');
  else {
    let fixAt = Date.now();
    const got = ({ coords: c, timestamp }: GeolocationPosition) => {
      if (stopped) return;
      fixAt = Date.now();
      onFix({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude, speed: c.speed, heading: Number.isFinite(c.heading) ? c.heading : null, at: Math.min(timestamp, Date.now()) });
    };
    const precise = { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 };
    id = navigator.geolocation.watchPosition(got, (e) => {
      if (e.code !== 1) { onWaiting?.('No GPS position yet'); return; }
      if (id != null) navigator.geolocation.clearWatch(id);
      clearInterval(again);
      fromHomeAssistant('Location was refused. Allow it for this site in your browser and phone settings.');
    }, precise);
    // Browsers only tell of movement: ask again when it is quiet, to know that this device is still there.
    again = setInterval(() => { if (Date.now() - fixAt > 15_000) navigator.geolocation.getCurrentPosition(got, () => {}, precise); }, 10_000);
  }
  return () => { stopped = true; clearTimeout(timer); clearInterval(again); if (id != null) navigator.geolocation.clearWatch(id); };
}

// ---------- everyone, and sharing this device's ----------

const KEY = 'ready.share-position'; // on this device only: { id, on, name, forget }
/** `forget`: sharing was turned off but the server could not be told yet. */
type Saved = { id: string; on: boolean; name: string; forget?: boolean };
function read(): Saved {
  try { const v = JSON.parse(localStorage.getItem(KEY) || ''); if (v?.id) return v; } catch {}
  // Kept at once: messages use the id too, also when no position was ever shared.
  const fresh = { id: uid(), on: false, name: '' };
  try { localStorage.setItem(KEY, JSON.stringify(fresh)); } catch {}
  return fresh;
}
type State = { people: Person[]; saved: Saved; error: string };
let state: State = { people: [], saved: read(), error: '' };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
function save(patch: Partial<Saved>) {
  const saved = { ...state.saved, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {}
  set({ saved });
}
export const myDevice = () => state.saved.id;
export const usePeople = () => useSyncExternalStore(subscribe, () => state.people);
export const useSharing = () => useSyncExternalStore(subscribe, () => state.saved);
export const useSharingError = () => useSyncExternalStore(subscribe, () => state.error);

let heardAt = 0;
export function gotPeople(list: (Omit<Person, 'at'> & { age: number })[]) {
  heardAt = Date.now();
  set({ people: list.map(({ age, ...p }) => ({ ...p, at: Date.now() - age * 1000 })) });
}

/** While the map is open: gets the positions, asks for them when the live connection is quiet, and lets the ages move on. */
export function usePeopleUpdates() {
  useEffect(() => {
    const ask = () => api('/people').then((r) => gotPeople(r.people)).catch(() => {});
    ask();
    const t = setInterval(() => {
      if (document.hidden) return;
      if (Date.now() - heardAt > 9000) ask();
      // New objects, so that the markers are drawn again with their age.
      if (state.people.length) set({ people: state.people.map((p) => ({ ...p })) });
    }, 10_000);
    return () => clearInterval(t);
  }, []);
}

let stop: (() => void) | null = null;
let retry: any;
let best: Fix | null = null, sent: Fix | null = null, sentAt = 0;
let sending: Promise<void> | null = null;

function send() {
  const { on, id, name } = state.saved;
  if (!on || !best || sending || !worthSending(sent, sentAt, best, Date.now())) return;
  const fix = best;
  sentAt = Date.now();
  sending = api(`/people/${id}`, { method: 'PUT', body: { name, lat: fix.lat, lon: fix.lon, acc: fix.acc, alt: fix.alt ?? null, speed: fix.speed ?? null, heading: fix.heading ?? null, age: Math.max(0, (Date.now() - fix.at) / 1000) } })
    .then((r) => { sent = fix; if (state.saved.on) set({ error: '' }); gotPeople(r.people); })
    .catch((e) => { sent = null; set({ error: `Not sent: ${e.message}` }); })
    .finally(() => { sending = null; });
}

function begin() {
  if (stop) return;
  // Sends again what was refused, and what came too soon after the one before.
  const beat = setInterval(send, 3000);
  const end = watchMe({
    onFix: (f) => { if (replaces(best, f)) best = f; set({ error: '' }); send(); },
    onWaiting: (reason) => { if (!best) set({ error: reason }); },
    onFail: (reason) => {
      set({ error: reason });
      clearTimeout(retry);
      retry = setTimeout(() => { if (state.saved.on) { stop?.(); stop = null; begin(); } }, 60_000);
    },
  });
  stop = () => { clearInterval(beat); clearTimeout(retry); end(); };
}

async function forget() {
  await sending; // a position on its way must not arrive after this
  if (state.saved.on || !state.saved.forget) return;
  try {
    const r = await api(`/people/${state.saved.id}`, { method: 'DELETE' });
    save({ forget: false });
    gotPeople(r.people);
  } catch { setTimeout(forget, 15_000); }
}

export function startSharing(name: string) {
  best = sent = null; sentAt = 0;
  save({ on: true, name: name.trim(), forget: false });
  begin();
}
export function stopSharing() {
  stop?.(); stop = null;
  best = sent = null;
  save({ on: false, forget: true });
  set({ error: '' });
  return forget();
}
/** When Ready opens: goes on sharing if it was on. */
export function resumeSharing() {
  if (state.saved.on) begin();
  else if (state.saved.forget) forget();
}
