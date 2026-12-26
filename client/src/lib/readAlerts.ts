import { useSyncExternalStore } from 'react';
import { stillRead } from '../../../shared/alertread.mjs';

// Alerts marked as read, remembered by this browser only: one person must not silence a water leak for the others.
const KEY = 'ready-read-alerts';
const load = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
let read = load();
const listeners = new Set<() => void>();
const changed = (next: string[]) => { read = next; listeners.forEach((l) => l()); };
const save = (next: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* until the page closes */ } changed(next); };
// Marked in another tab.
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) changed(load()); });

export const useReadAlerts = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => read);
export const markRead = (key: string, on: boolean) => save(on ? [...read.filter((k) => k !== key), key] : read.filter((k) => k !== key));

/** Forgets the ones that are over: `keysOn` are all official alerts (or all others) of now. */
export function forgetEnded(keysOn: string[], official: boolean) {
  const next = stillRead(read, keysOn, official);
  if (next.length !== read.length) save(next);
}
