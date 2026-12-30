import { useSyncExternalStore } from 'react';
import { api, BASE } from './api';

/**
 * Notifications of messages in this browser. An open page shows them itself, so that works without internet. Where the browser can,
 * the server also reaches it while Ready is closed (server/push.mjs, public/sw.js). Both use one tag for a conversation and the uid of the message,
 * so that nothing is announced twice.
 */
const KEY = 'ready.notify';
/** `closed`: also while Ready is closed. */
type State = { on: boolean; closed: boolean; permission: NotificationPermission | 'none' };
const permission = (): State['permission'] => ('Notification' in window && window.isSecureContext ? Notification.permission : 'none');
let state: State = { on: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(), closed: false, permission: permission() };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useNotify = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
// Turned on or off in another tab.
window.addEventListener('storage', (e) => { if (e.key === KEY) set({ on: e.newValue === '1', permission: permission() }); });
export const notifying = () => state.on && permission() === 'granted';

const tagOf = (chat: string) => `ready-message-${chat}`;
const worker = async () => ('serviceWorker' in navigator && !BASE ? (await navigator.serviceWorker.getRegistration()) || null : null);
/** One page at a time, so that two open ones do not both announce a message. */
const alone = (f: () => Promise<void>) => (navigator.locks ? navigator.locks.request('ready-notify', f) : f());
const shown = new Map<string, Notification>();

export async function turnOn(device: string) {
  if (permission() === 'none') return;
  const p = await Notification.requestPermission();
  set({ permission: p });
  if (p !== 'granted') return;
  try { localStorage.setItem(KEY, '1'); } catch {}
  set({ on: true });
  await subscribe(device);
}
export async function turnOff(device: string) {
  try { localStorage.removeItem(KEY); } catch {}
  set({ on: false, closed: false });
  await api(`/messages/push/${device}`, { method: 'DELETE' }).catch(() => {});
  await (await (await worker())?.pushManager?.getSubscription())?.unsubscribe().catch(() => false);
}

/** Has the server reach this browser while Ready is closed. Called at each start: subscriptions end by themselves, and a restored server lost them. */
export async function subscribe(device: string) {
  if (!notifying()) { set({ permission: permission() }); return; }
  try {
    const push = (await worker())?.pushManager;
    if (!push) return;
    const { key } = await api('/messages/push');
    const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    let sub = await push.getSubscription();
    const used = sub?.options.applicationServerKey;
    // The server has another key than when this browser subscribed.
    if (sub && used && new Uint8Array(used).some((b, i) => b !== raw[i])) { await sub.unsubscribe(); sub = null; }
    sub ||= await push.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    await api(`/messages/push/${device}`, { method: 'PUT', body: sub.toJSON() });
    set({ closed: true });
  } catch { set({ closed: false }); }
}

export type News = { chat: string; uid: string; title: string; body: string };
export async function announce(n: News) {
  if (!notifying()) return;
  await alone(async () => {
    const tag = tagOf(n.chat), options = { body: n.body, tag, data: n, renotify: true, icon: `${BASE}/icon-192.png` };
    const sw = await worker();
    if (sw) {
      const old = await sw.getNotifications({ tag });
      if (!old.some((o) => o.data?.uid === n.uid)) await sw.showNotification(n.title, options);
      return;
    }
    try {
      const it = new Notification(n.title, options);
      it.onclick = () => { window.focus(); it.close(); openChat(n.chat); };
      shown.set(tag, it);
    } catch {} // Some browsers only have those of a service worker.
  }).catch(() => {});
}

/** Takes away the notifications of conversations with nothing unread, also when they were read on another device. */
export async function tidy(unread: string[]) {
  if (permission() !== 'granted') return;
  const keep = new Set(unread.map(tagOf));
  for (const [tag, n] of shown) if (!keep.has(tag)) { n.close(); shown.delete(tag); }
  for (const n of (await (await worker())?.getNotifications()) || []) if (n.tag.startsWith(tagOf('')) && !keep.has(n.tag)) n.close();
}

const OPEN = 'ready-open-chat';
const openChat = (chat: string) => window.dispatchEvent(new CustomEvent(OPEN, { detail: chat }));
/** Somebody tapped a notification. */
export function onOpenChat(f: (chat: string) => void) {
  const here = (e: Event) => f((e as CustomEvent).detail);
  const fromWorker = (e: MessageEvent) => { if (e.data?.type === OPEN) f(e.data.chat); };
  window.addEventListener(OPEN, here);
  navigator.serviceWorker?.addEventListener('message', fromWorker);
  return () => { window.removeEventListener(OPEN, here); navigator.serviceWorker?.removeEventListener('message', fromWorker); };
}
