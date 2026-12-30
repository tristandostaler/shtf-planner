import { useSyncExternalStore } from 'react';
import { api, BASE } from './api';
import { myDevice } from './people';
import { announce, notifying, subscribe, tidy } from './notify';
import { directChat, FAMILY_CHAT, personKey } from '../../../shared/messages.mjs';
import { isReaction, oneLine, reactionText, withReactions } from '../../../shared/richmessages.mjs';

/** Messages between people (server/messages.mjs). This device keeps only whose it is, and what was read until the server knows it too. */
export type Message = { rev: number; uid: string; from: string; to: string | null; time: number; text: string; via: 'hub' | 'mesh'; file: { id: string; name: string; mime: string; size: number; tag: string } | null };
export type Someone = { name: string; ago: number; radio: string | null; radio_name: string | null; radio_ago: number | null };
type State = { name: string; loaded: boolean; error: string; messages: Message[]; people: Someone[]; channel: { name: string; key: string } | null; read: Record<string, number> };

/** The conversation with everyone; the others are directChat() of a person. */
export const FAMILY = FAMILY_CHAT;
const KEY = 'ready.messages';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } })();
let state: State = { name: saved.name || '', loaded: false, error: '', messages: [], people: [], channel: null, read: Object.fromEntries(Object.entries(saved.read || {}).map(([c, r]) => [c === FAMILY || c.startsWith('p:') ? c : `p:${c}`, Number(r) || 0])) };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ name: state.name, read: state.read })); } catch {} };
export const useMessages = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);

export const isMine = (m: Message, s = state) => personKey(m.from) === personKey(s.name);
export const chatOf = (m: Message, s = state) => (!m.to ? FAMILY : directChat(isMine(m, s) ? m.to : m.from));
export const unreadIn = (s: State, chat: string) => s.messages.filter((m) => !isMine(m, s) && !isReaction(m) && chatOf(m, s) === chat && m.rev > (s.read[chat] || 0)).length;
export const unreadCount = (s: State) => s.messages.filter((m) => !isMine(m, s) && !isReaction(m) && m.rev > (s.read[chatOf(m, s)] || 0)).length;
export type Reaction = { emoji: string; from: string; message: Message };
/** One conversation, oldest first, with what people reacted to each message. */
export function conversation(s: State, chat: string) {
  const all = s.messages.filter((m) => chatOf(m, s) === chat).sort((a, b) => a.time - b.time || a.rev - b.rev);
  const radio = new Map(s.people.map((p) => [personKey(p.name), p.radio_name]));
  return withReactions(all, chat !== FAMILY, (name: string) => [radio.get(personKey(name))].filter((x) => x && x !== name) as string[]) as { messages: Message[]; reactions: Map<Message, Map<string, Reaction>> };
}
/** Conversations with something unread, the latest first. */
export function unreadChats(s: State) {
  const chats = new Map<string, { id: string; name: string; count: number; last: Message }>();
  for (const m of s.messages) {
    const id = chatOf(m, s);
    if (isMine(m, s) || isReaction(m) || m.rev <= (s.read[id] || 0)) continue;
    const c = chats.get(id);
    chats.set(id, { id, name: id === FAMILY ? 'Family' : m.from, count: (c?.count || 0) + 1, last: !c || m.time >= c.last.time ? m : c.last });
  }
  return [...chats.values()].sort((a, b) => b.last.time - a.last.time);
}
export const fileUrl = (id: string) => `${BASE}/api/messages/files/${id}`;

/** The conversation on screen: nothing needs to be announced for it. */
let onScreen: string | null = null;
export const setOnScreen = (chat: string | null) => { onScreen = chat; };

/** Whatever device of this person got further. */
function further(reads: Record<string, number> = {}) {
  const read = { ...state.read };
  for (const [c, rev] of Object.entries(reads)) read[c] = Math.max(read[c] || 0, rev);
  return read;
}
let told = '';
function tellRead(known: Record<string, number> = {}) {
  const reads = Object.fromEntries(Object.entries(state.read).filter(([c, rev]) => rev > (known[c] || 0)));
  const what = JSON.stringify([myDevice(), reads]);
  if (!Object.keys(reads).length || what === told) return;
  told = what;
  // Not reached: told again with the next messages.
  api('/messages/read', { body: { device: myDevice(), reads } }).catch(() => { told = ''; });
}
/** Another device of `reader` read something, or a message came (without `reader`). */
export const concernsMe = (reader?: string) => !reader || reader === personKey(state.name);

let loading: Promise<void> | null = null, again = false, toldAgain = false;
/** Gets what is new. One at a time; asked during another, it runs once more. */
export function loadMessages(): Promise<void> {
  if (!state.name) return Promise.resolve();
  if (loading) { again = true; return loading; }
  loading = (async () => {
    try {
      let more = true;
      // What was there before this page opened is not news: the dashboard shows it.
      const quiet = !state.loaded, news: Message[] = [];
      while (more) {
        const after = state.messages.at(-1)?.rev || 0;
        const r = await api(`/messages?device=${myDevice()}&after=${after}`);
        const fresh = new Set(r.messages.map((m: Message) => `${m.uid} ${m.to}`));
        // The latest change is last; a message told again replaces what was here.
        const known = new Set(state.messages.map((m) => `${m.uid} ${m.to}`));
        news.push(...r.messages.filter((m: Message) => !known.has(`${m.uid} ${m.to}`)));
        const messages = [...state.messages.filter((m) => !fresh.has(`${m.uid} ${m.to}`)), ...r.messages];
        set({ messages, people: r.people, channel: r.channel, loaded: true, error: '', read: further(r.reads) });
        more = r.more;
        // Read here while the server was away, or before it kept this (older servers give no `reads`).
        if (!more && r.reads) tellRead(r.reads);
      }
      toldAgain = false;
      keep();
      tidy(unreadChats(state).map((c) => c.id));
      if (!quiet && notifying()) for (const c of unreadChats(state)) {
        const m = news.filter((x) => !isMine(x) && !isReaction(x) && chatOf(x) === c.id && x.rev > (state.read[c.id] || 0)).at(-1);
        if (m && !(c.id === onScreen && !document.hidden)) announce({ chat: c.id, uid: m.uid, title: c.name, body: `${m.to ? '' : `${m.from}: `}${oneLine(m)}` });
      }
    } catch (e: any) {
      // The server does not know this device (any more): say again whose it is, once, and then ask again.
      if (e.status === 409 && !toldAgain) { toldAgain = true; await register(state.name).then(() => { again = true; }, (x) => set({ error: x.message })); }
      else set({ error: e.message });
    } finally { loading = null; }
    if (again) { again = false; await loadMessages(); }
  })();
  return loading;
}

/** Says whose device this is. Does not load: loadMessages itself uses it, and would wait for itself. */
async function register(name: string) {
  const r = await api(`/messages/devices/${myDevice()}`, { method: 'PUT', body: { name } });
  const other = personKey(name) !== personKey(state.name);
  set({ name: name.trim(), people: r.people, channel: r.channel, ...(other ? { messages: [], read: {}, loaded: false } : {}) });
  keep();
}
export async function chooseName(name: string) {
  await register(name);
  await loadMessages();
  subscribe(myDevice());
}

/** For all devices of this person. */
export function markRead(chat: string) {
  const last = state.messages.filter((m) => chatOf(m) === chat).at(-1)?.rev || 0;
  if (last > (state.read[chat] || 0)) { set({ read: { ...state.read, [chat]: last } }); keep(); tellRead(); tidy(unreadChats(state).map((c) => c.id)); }
}

let lastTime = 0;
export async function sendMessage(to: string | null, body: { text?: string; file?: string }) {
  // Two messages of one person never have the same second: that is part of what tells them apart.
  lastTime = Math.max(lastTime + 1, Math.floor(Date.now() / 1000));
  await api('/messages', { body: { device: myDevice(), to, time: lastTime, ...body } });
  await loadMessages();
}

/** `emoji`: null to take the reaction back. */
export const react = (to: string | null, m: Message, emoji: string | null) => sendMessage(to, { text: reactionText(m, emoji, !!to) });

export async function sendFile(to: string | null, blob: Blob, name: string) {
  const res = await fetch(`${BASE}/api/messages/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': blob.type || 'application/octet-stream' }, body: blob, credentials: 'same-origin' });
  const r = await res.json().catch(() => null);
  if (!res.ok) throw new Error(r?.error || (res.status === 413 ? 'This file is too large' : `Upload failed (${res.status})`));
  await sendMessage(to, { file: r.id });
}

export async function renewChannel() { set({ channel: await api('/messages/channel/renew', { method: 'POST' }) }); }
