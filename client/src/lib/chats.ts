import { useSyncExternalStore } from 'react';
import { api, streamPost, BASE } from './api';
import { MAX_PHOTOS } from './photos';
import { MAX_DOCUMENTS, type Doc } from './documents';
import { refresh } from './store';

/**
 * Assistant conversations live here, outside the panel, so several can run at once, switching between them
 * (or closing the panel) never interrupts one, and messages sent while a conversation is busy wait in its queue.
 */

export type Msg = { id: number; role: string; content: string; reasoning?: string; batch?: string; meta?: any; tool_calls?: any[] };
export type Live = { text: string; reasoning: string; tools: { id: string; label: string; status: string; error?: string; summary?: string }[]; error?: string; done?: boolean; batch?: string; changes?: number };
/** `replaces` is the id of a sent message to edit or retry. Its own photos (as their URLs) and documents (with `id`) can be sent again. */
export type Queued = { text: string; images: string[]; docs: Doc[]; replaces?: number };
export type Session = {
  id: number;
  msgs: Msg[];
  live: Live | null;
  liveUser: string;
  liveImages: string[];
  liveDocs: Doc[];
  /** Newest saved message id when the live turn started; history past it is that turn, shown live instead. */
  liveFrom: number | null;
  /** Messages sent while the assistant was busy; they all go out together as the next message. */
  queue: Queued[];
};

const blank = (id: number): Session => ({ id, msgs: [], live: null, liveUser: '', liveImages: [], liveDocs: [], liveFrom: null, queue: [] });
export const isBusy = (s?: Session) => !!s && !!s.live && !s.live.done;

// ---- store ----
let sessions = new Map<number, Session>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const patch = (id: number, p: Partial<Session>) => { sessions = new Map(sessions).set(id, { ...(sessions.get(id) || blank(id)), ...p }); emit(); };
export const useSessions = () => useSyncExternalStore(subscribe, () => sessions);

// ---- which conversation the panel shows (null = a new, empty one) ----
let active: number | null = Number(localStorage.getItem('ready-chat')) || null;
export const getActive = () => active;
export const setActive = (id: number | null) => {
  active = id;
  if (id) localStorage.setItem('ready-chat', String(id)); else localStorage.removeItem('ready-chat');
  emit();
};
export const useActive = () => useSyncExternalStore(subscribe, () => active);

// ---- callbacks the panel provides ----
type Handlers = { onNavigate?: (page: string, id?: number | null, extra?: { pdf_page?: number }) => void; onTurnEnd?: (error?: string, refused?: boolean) => void };
let handlers: Handlers = {};
export const setChatHandlers = (h: Handlers) => { handlers = h; };

const imageUrl = (chatId: number, id: number) => `${BASE}/api/chats/${chatId}/images/${id}`;
export const messageImages = (chatId: number, m: Msg): string[] => (m.meta?.images || []).map((id: number) => imageUrl(chatId, id));
export const messageDocs = (m: Msg): Doc[] => (m.meta?.documentInfo || []).map((d: any) => ({ ...d, text: '' }));
/** The id of a photo already on the server, or null for a new one (a data URL). */
const storedImage = (src: string) => (src.startsWith('data:') ? null : Number(src.split('/').pop()));

let creating: Promise<number> | null = null;
const aborts = new Map<number, AbortController>();
const contexts = new Map<number, string>();

export async function loadChat(id: number) {
  try {
    const r = await api(`/chats/${id}`);
    patch(id, { msgs: r.messages });
  } catch (e: any) {
    if (e?.status !== 404) return; // out of reach for a moment: the conversation is still there
    if (active === id) setActive(null);
    forget(id);
  }
}

/** Opens a conversation from history: shows what is saved, unless it is busy and already up to date. */
export function openChat(id: number) {
  setActive(id);
  if (!isBusy(sessions.get(id))) loadChat(id);
}

export function forget(id: number) {
  aborts.get(id)?.abort();
  aborts.delete(id);
  contexts.delete(id);
  if (sessions.has(id)) { sessions = new Map(sessions); sessions.delete(id); emit(); }
}

export function stopChat(id: number) {
  aborts.get(id)?.abort();
  api(`/chats/${id}/stop`, { body: {} }).catch(() => {});
}

export function unqueue(id: number, index: number) {
  const s = sessions.get(id);
  if (s) patch(id, { queue: s.queue.filter((_, i) => i !== index) });
}

/**
 * Sends a message to conversation `id`, or to a new one when it is null. If that conversation is busy the message
 * waits in its queue. Returns the conversation's id.
 */
export async function submit(id: number | null, q: Queued, context: string): Promise<number> {
  if (id == null) {
    // Messages sent before the new conversation exists all go to the same one.
    creating ??= api('/chats', { body: {} }).then((c) => {
      patch(c.id, {});
      if (active == null) setActive(c.id);
      return c.id as number;
    }).finally(() => { creating = null; });
    id = await creating;
  }
  contexts.set(id, context);
  if (q.replaces && sessions.get(id)?.live) throw new Error('Wait for the assistant to finish, or stop it first');
  if (isBusy(sessions.get(id))) patch(id, { queue: [...sessions.get(id)!.queue, q] });
  else void run(id, q);
  return id;
}

/** Everything queued becomes one message. */
function merge(queue: Queued[]): Queued {
  return {
    text: queue.map((q) => q.text.trim()).filter(Boolean).join('\n\n'),
    images: queue.flatMap((q) => q.images).slice(0, MAX_PHOTOS),
    docs: queue.flatMap((q) => q.docs).slice(0, MAX_DOCUMENTS),
  };
}

async function run(id: number, q: Queued) {
  const { text, images, docs, replaces } = q;
  const l: Live = { text: '', reasoning: '', tools: [] };
  patch(id, {
    liveUser: text || (docs.length ? 'Here is a document. Read it, tell me what matters, and update my plan where it helps.' : 'Here is a photo of what I have. Identify it and update my plan.'),
    liveImages: images,
    liveDocs: docs,
    liveFrom: replaces ? replaces - 1 : (sessions.get(id)?.msgs || []).reduce((m, x) => Math.max(m, x.id), 0),
    live: { ...l },
  });
  const ac = new AbortController();
  aborts.set(id, ac);
  const touched = new Set<string>();
  let refused = false;
  const body = {
    text, images: images.filter((i) => storedImage(i) == null), documents: docs.filter((d) => !d.id), context: contexts.get(id),
    ...(replaces ? { replaces, keep_images: images.map(storedImage).filter((i) => i != null), keep_documents: docs.map((d) => d.id).filter(Boolean) } : {}),
  };
  try {
    await streamPost(`/chats/${id}/messages`, body, (ev, data) => {
      if (ev === 'text') l.text += data.delta;
      else if (ev === 'reasoning') l.reasoning += data.delta;
      else if (ev === 'tool') {
        const i = l.tools.findIndex((t) => t.id === data.id);
        if (i >= 0) l.tools[i] = data; else l.tools.push(data);
        if (data.summary) touched.add(data.name);
      } else if (ev === 'navigate') { if (active === id) handlers.onNavigate?.(data.page, data.id, data); }
      else if (ev === 'error') l.error = data.message;
      else if (ev === 'done') { l.done = true; l.batch = data.batch; l.changes = data.changes; }
      patch(id, { live: { ...l, tools: [...l.tools] } });
    }, ac.signal);
  } catch (e: any) {
    if (e.name !== 'AbortError') { l.error = e.message; refused = true; }
  }
  if (aborts.get(id) === ac) aborts.delete(id);
  if (!sessions.has(id)) return; // deleted while it ran
  l.done = true;
  patch(id, { live: { ...l } });
  await loadChat(id);
  if (!sessions.has(id)) return;
  patch(id, { live: null, liveFrom: null, liveUser: '', liveImages: [], liveDocs: [] });
  handlers.onTurnEnd?.(l.error, refused);
  if (touched.size) refresh(['templates']);

  // The queue is read now: everything waiting goes out as one message.
  const queue = sessions.get(id)!.queue;
  if (queue.length) {
    patch(id, { queue: [] });
    void run(id, merge(queue));
  }
}
