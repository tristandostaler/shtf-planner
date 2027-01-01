import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { useNavigate } from 'react-router-dom';
import { X, Plus, Send, Square, Sparkles, Undo2, Check, Loader2, AlertTriangle, ChevronDown, History, Trash2, Brain, Camera, Paperclip, FileText, Globe, QrCode, BookOpen, Pencil, RotateCcw } from 'lucide-react';
import { api, BASE } from '../lib/api';
import { IMAGE_ACCEPT, isImage, toDrawable } from '../lib/images';
import { photoToDataUrl, MAX_PHOTOS } from '../lib/photos';
import { decodeQr, qrLabel } from '../lib/qr';
import { attachDocument, isDocument, DOCUMENT_ACCEPT, MAX_DOCUMENTS, type Doc } from '../lib/documents';
import { undo, useSettings, refresh } from '../lib/store';
import { useSessions, useActive, setActive, setChatHandlers, loadChat, forget, stopChat, unqueue, submit, isBusy, messageImages, messageDocs, type Msg } from '../lib/chats';
import { toast, toastError, confirmDialog } from './ui';
import { PhotoLink } from './ZoomPhoto';
import { DeepSeekCard, useAiStatus } from '../pages/Settings';
import { getPageContext, usePendingPrompt, takePendingPrompt, takePendingImages } from '../App';

marked.setOptions({ gfm: true, breaks: true });
const md = (s: string) => DOMPurify.sanitize(marked.parse(s || '') as string);

type Turn = { user: Msg; parts: Msg[] };

function toTurns(msgs: Msg[]): Turn[] {
  const turns: Turn[] = [];
  for (const m of msgs) {
    if (m.role === 'user') turns.push({ user: m, parts: [] });
    else if (turns.length) turns[turns.length - 1].parts.push(m);
  }
  return turns;
}

const SUGGESTIONS: Record<string, string[]> = {
  default: [
    'What are the 5 most important things I should do next?',
    'Which documents should I print, and which are most critical?',
    'How much water, food and batteries do I need for 2 weeks?',
    'Add a 2-week pantry to my supplies with calories.',
  ],
  Supplies: ['Which of my supplies expire soonest? Make a rotation plan.', 'Add 20 gallons of water and 10 kg of rice to my supplies.', 'Set sensible targets on items that have none.'],
  List: ['What is missing from this list for my household?', 'Check off everything critical on this list that I already have in supplies.', 'Split this list into two kits for two people.'],
  Scenario: ['What should I do first for this scenario?', 'Add steps specific to my location to this plan.', 'Create a go-bag checklist linked to this scenario.'],
  Documents: ['Mark passports, licenses and insurance cards as printed and in the go-bag.', 'Which documents am I missing for kids and pets?'],
  Manuals: ['Find the user manuals for my generator, power stations and other gear.', 'Which of my equipment is still under warranty?', 'Add maintenance tasks from my manuals\' schedules.'],
  Doc: ['Read this and fill in the purchase and warranty details.', 'Is this still under warranty, and how do I make a claim?', 'Link this to the right equipment in my plan.'],
  Manual: ['Summarize this manual and build its table of contents.', 'What maintenance does this need, and how often?', 'What are the most important safety warnings?'],
};

function Photos({ srcs, onRemove }: { srcs: string[]; onRemove?: (i: number) => void }) {
  if (!srcs.length) return null;
  return (
    <div className="photo-strip">
      {srcs.map((src, i) => (
        <div key={i} className="photo-thumb">
          <PhotoLink src={src} alt={`Photo ${i + 1}`}><img src={src} alt={`Photo ${i + 1}`} /></PhotoLink>
          {onRemove && <button type="button" className="photo-remove" onClick={() => onRemove(i)} aria-label={`Remove photo ${i + 1}`}><X size={12} /></button>}
        </div>
      ))}
    </div>
  );
}

/** Makes a PDF attached in this chat a manual (the user's own button, without asking the assistant). */
async function addToManuals(chatId: number, d: { id: number; name: string }, go: (id: number) => void) {
  try {
    const r = await api(`/chats/${chatId}/documents/${d.id}/manual`, { body: {} });
    await refresh(['manuals']);
    toast(r.duplicate ? `${d.name} is already in your manuals` : `Added ${r.manual.name} to your manuals`, r.batch ? { batch: r.batch } : undefined);
    go(r.manual.id);
  } catch (e) { toastError(e); }
}

function Docs({ docs, onRemove, chatId, onOpenManual }: { docs: { id?: number; name: string; shortened?: boolean; file_id?: number }[]; onRemove?: (i: number) => void; chatId?: number | null; onOpenManual?: (id: number) => void }) {
  if (!docs.length) return null;
  return (
    <div className="doc-strip">
      {docs.map((d, i) => (
        <span key={i} className="doc-chip" title={d.shortened ? `${d.name} (shortened to fit)` : d.name}>
          <FileText size={13} />
          <span className="ellipsis">{d.name}</span>
          {d.shortened && <span className="muted">· shortened</span>}
          {onRemove && <button type="button" className="doc-remove" onClick={() => onRemove(i)} aria-label={`Remove ${d.name}`}><X size={12} /></button>}
          {chatId && d.id && d.file_id && onOpenManual && <button type="button" className="doc-remove" onClick={() => addToManuals(chatId, d as any, onOpenManual)} aria-label={`Add ${d.name} to manuals`} title="Add to manuals"><BookOpen size={12} /></button>}
        </span>
      ))}
    </div>
  );
}

function ToolChip({ t }: { t: { label: string; status: string; error?: string; summary?: string } }) {
  return (
    <span className={`tool-chip ${t.status}`} title={t.error || t.label}>
      {t.status === 'running' ? <Loader2 size={13} className="spin" /> : t.status === 'error' ? <AlertTriangle size={13} /> : <Check size={13} />}
      <span className="ellipsis">{t.label}</span>
      {t.summary && <span className="muted">· {t.summary}</span>}
    </span>
  );
}

function TurnFoot({ batch, changed, undone, onUndo, onRetry }: { batch?: string; changed: boolean; undone: boolean; onUndo: () => void; onRetry?: () => void }) {
  const undoable = batch && changed;
  if (!undoable && !onRetry) return null;
  return (
    <div className="turn-foot">
      {onRetry && <button className="btn ghost sm" onClick={onRetry}><RotateCcw size={13} /> Retry</button>}
      {undoable && (undone ? <span className="badge">Changes undone</span> : <button className="btn sm" onClick={onUndo}><Undo2 size={13} /> Undo these changes</button>)}
    </div>
  );
}

function Reasoning({ text, live }: { text: string; live?: boolean }) {
  const [open, setOpen] = useState(!!live);
  if (!text) return null;
  return (
    <div>
      <button className="btn ghost sm" style={{ padding: '0 4px', height: 24 }} onClick={() => setOpen(!open)}><Brain size={13} /> {live ? 'Thinking…' : 'Thought process'} <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : '' }} /></button>
      {open && <div className="reasoning">{text}</div>}
    </div>
  );
}

export function Assistant({ onClose, onNavigate }: { onClose: () => void; onNavigate: (page: string, id?: number | null, extra?: { pdf_page?: number }) => void }) {
  const nav = useNavigate();
  const [status, loadStatus] = useAiStatus();
  const chatId = useActive();
  const sessions = useSessions();
  const session = chatId ? sessions.get(chatId) : undefined;
  const msgs = session?.msgs || [];
  const live = session?.live || null;
  const liveUser = session?.liveUser || '';
  const liveImages = session?.liveImages || [];
  const liveDocs = session?.liveDocs || [];
  const liveFrom = session?.liveFrom ?? null;
  const queue = session?.queue || [];
  const settings = useSettings();
  const [input, setInput] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  // QR codes found in the photos above (same order); sent as text so the assistant can open the link.
  const [qrs, setQrs] = useState<(string | null)[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [readingPhotos, setReadingPhotos] = useState(false);
  // A sent message being edited in the composer; what was being typed comes back afterwards.
  const [editing, setEditing] = useState<{ id: number; chatId: number; draft: { input: string; photos: string[]; qrs: (string | null)[]; docs: Doc[] } } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const [chats, setChats] = useState<any[] | null>(null);
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const bodyRef = useRef<HTMLDivElement>(null);
  // Follow new text only while the reader is at the bottom; scrolling up to read stops it, scrolling back down resumes it.
  const stickRef = useRef(true);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const pending = usePendingPrompt();
  const running = isBusy(session);
  const othersBusy = [...sessions.values()].some((s) => s.id !== chatId && (isBusy(s) || s.queue.length > 0));

  useEffect(() => {
    setChatHandlers({
      onNavigate,
      onTurnEnd: (error, refused) => { if (error && refused) toastError(new Error(error)); if (error && /sign in|api key|expired/i.test(error)) loadStatus(); },
    });
  }, [onNavigate, loadStatus]);
  // Show the saved messages when the panel opens or a conversation is picked; a busy one is already live in memory.
  useEffect(() => { if (chatId && !isBusy(sessions.get(chatId))) loadChat(chatId); }, [chatId]);
  useEffect(() => { stickRef.current = true; }, [chatId]);
  useEffect(() => { if (stickRef.current) bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight }); }, [chatId, msgs, live?.text, live?.tools.length, liveUser, queue.length]);
  useEffect(() => {
    if (!status || status.active) return;
    const t = setInterval(() => loadStatus(), 2500); // pick up a sign-in done in the card or another tab
    return () => clearInterval(t);
  }, [status?.active]);

  const addPhotos = async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) { toast(`Up to ${MAX_PHOTOS} photos per message`); return; }
    setReadingPhotos(true);
    // One at a time, so a photo that cannot be read does not take the others with it.
    const got: { url: string; code: string | null }[] = [];
    for (const f of [...files].slice(0, room)) {
      try {
        const drawable = await toDrawable(f).catch(() => f); // converted once for both; a failure is reported below
        const [url, code] = await Promise.all([photoToDataUrl(new File([drawable], f.name, { type: drawable.type })), decodeQr(drawable).catch(() => null)]);
        got.push({ url, code });
      } catch (e) { toastError(e); }
    }
    setPhotos((p) => [...p, ...got.map((g) => g.url)].slice(0, MAX_PHOTOS));
    setQrs((q) => [...q, ...got.map((g) => g.code)].slice(0, MAX_PHOTOS));
    if (got.some((g) => g.code)) toast('Found a QR code in the photo: I will send its link along');
    setReadingPhotos(false);
    taRef.current?.focus();
  };

  /** Photos and documents can be dropped, pasted or picked together; each goes where it belongs. */
  const addFiles = async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    const list = [...files];
    const imgs = list.filter(isImage);
    const dd = list.filter(isDocument);
    if (!imgs.length && !dd.length) { toast('Add photos, PDFs, Word or text files'); return; }
    if (imgs.length) addPhotos(imgs);
    if (!dd.length) return;
    const room = MAX_DOCUMENTS - docs.length;
    if (room <= 0) { toast(`Up to ${MAX_DOCUMENTS} documents per message`); return; }
    setReadingPhotos(true);
    const got: Doc[] = [];
    for (const f of dd.slice(0, room)) { try { got.push(await attachDocument(f)); } catch (e) { toastError(e); } }
    if (got.some((d) => d.file_id && !d.text)) toast('A PDF has no readable text (a scan?): I cannot read it, but I can keep it as a manual or receipt');
    if (got.some((d) => d.shortened)) toast('A long document was shortened; I can only read the first part');
    setDocs((p) => [...p, ...got].slice(0, MAX_DOCUMENTS));
    setReadingPhotos(false);
    taRef.current?.focus();
  };

  const fill = (d: { input: string; photos: string[]; qrs: (string | null)[]; docs: Doc[] }) => {
    setInput(d.input); setPhotos(d.photos); setQrs(d.qrs); setDocs(d.docs);
    setTimeout(() => { const t = taRef.current; if (t) { t.style.height = 'auto'; t.style.height = `${Math.min(160, t.scrollHeight)}px`; } });
  };
  const startEditing = (m: Msg) => {
    const images = messageImages(chatId!, m);
    setEditing({ id: m.id, chatId: chatId!, draft: editing?.draft || { input, photos, qrs, docs } });
    fill({ input: m.content, photos: images, qrs: images.map(() => null), docs: messageDocs(m) });
    setTimeout(() => taRef.current?.focus());
  };
  const finishEditing = () => { if (editing) { fill(editing.draft); setEditing(null); } };
  // An edit belongs to its conversation.
  useEffect(() => { if (editing && editing.chatId !== chatId) finishEditing(); }, [chatId]);

  /** Asks again for the answer to a message; confirms first when that drops later messages or the plan was changed. */
  const retry = async (m: Msg, risky: boolean) => {
    if (risky && !(await confirmDialog('Retry this message?', { ok: 'Retry', detail: 'Its answer and everything after it are replaced. Changes the assistant already made to your plan stay: use "Undo these changes" first if you don\'t want them made twice.' }))) return;
    finishEditing();
    stickRef.current = true;
    submit(chatId, { text: m.content, images: messageImages(chatId!, m), docs: messageDocs(m), replaces: m.id }, getPageContext() || location.pathname).catch(toastError);
  };

  /** Sends to the open conversation; while it is busy the message waits and goes out with the others queued. */
  const send = (text: string, images: string[] = photos, documents: Doc[] = docs) => {
    text = text.trim();
    if ((!text && !images.length && !documents.length) || readingPhotos) return;
    if (editing && live) { toast('Wait for the assistant to finish, or stop it first'); return; }
    const codes = images === photos ? qrs.map((q, i) => (q ? `[QR code in photo ${i + 1}: ${q.replace(/[\r\n\]]+/g, ' ').slice(0, 2000)}]` : '')).filter(Boolean) : [];
    if (codes.length) text = `${text || 'I scanned this QR code. Find out what it leads to; if it is for my equipment, find its user manual and save it to my manuals.'}\n\n${codes.join('\n')}`;
    fill(editing?.draft || { input: '', photos: [], qrs: [], docs: [] });
    setEditing(null);
    stickRef.current = true;
    submit(chatId, { text, images, docs: documents, ...(editing ? { replaces: editing.id } : {}) }, getPageContext() || location.pathname).catch(toastError);
  };

  // Buttons elsewhere in the app ("What should I do next?", "Find gaps"…) each start a conversation of their own.
  useEffect(() => {
    if (!pending) return;
    if (status?.active) {
      const p = takePendingPrompt();
      if (p) { setActive(null); submit(null, { text: p, images: takePendingImages(), docs: [] }, getPageContext() || location.pathname).catch(toastError); }
    } else if (status && !status.active) { const p = takePendingPrompt(); if (p) { setInput(p); setPhotos(takePendingImages()); } }
  }, [pending, status?.active]);

  const stop = () => { if (chatId) stopChat(chatId); };
  const newChat = () => { setActive(null); setEditing(null); setChats(null); setInput(''); setPhotos([]); setQrs([]); setDocs([]); setTimeout(() => taRef.current?.focus(), 50); };
  const doUndo = async (batch: string) => {
    try { const r = await undo(batch); setUndone(new Set([...undone, batch])); toast(`Undid ${r.undone} change${r.undone === 1 ? '' : 's'}`); } catch (e) { toastError(e); }
  };
  const openHistory = async () => { if (chats) { setChats(null); return; } try { setChats(await api('/chats')); } catch (e) { toastError(e); } };

  // Creating a chat (or reopening it) reloads history mid-stream, which already holds the message being answered.
  const turns = useMemo(() => toTurns(liveFrom == null ? msgs : msgs.filter((m) => m.id <= liveFrom)), [msgs, liveFrom]);
  const ctx = getPageContext();
  const sugKey = ctx.startsWith('Supplies') ? 'Supplies' : ctx.startsWith('List "') ? 'List' : ctx.startsWith('Scenario "') ? 'Scenario' : ctx.startsWith('Documents') ? 'Documents' : ctx.startsWith('Manual "') ? 'Manual' : ctx.startsWith('Receipt or warranty "') ? 'Doc' : ctx.startsWith('Manuals') ? 'Manuals' : 'default';
  // Links the assistant writes to pages of the app (e.g. a manual page) open in place instead of reloading the app.
  const openInternal = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest?.('a');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    let u: URL;
    try { u = new URL(a.href); } catch { return; }
    if (u.origin !== location.origin || u.pathname.startsWith(`${BASE}/api/`)) return;
    e.preventDefault();
    nav((u.pathname.startsWith(BASE) ? u.pathname.slice(BASE.length) : u.pathname) + u.search);
  };

  return (
    <aside className="ai-panel no-print" aria-label="Assistant">
      <div className="ai-head">
        <div className="ai-avatar"><Sparkles size={17} /></div>
        <div className="grow"><div className="strong">Ready assistant</div><div className="tiny muted ellipsis">{status?.active ? `DeepSeek · ${status.active === 'account' ? 'your account' : 'API key'}` : 'Not connected'}</div></div>
        <button className="icon-btn" style={{ position: 'relative' }} onClick={openHistory} aria-label="Chat history" title="Chat history"><History size={18} />{othersBusy && <span className="badge-dot" style={{ position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: 4, background: 'var(--accent)' }} />}</button>
        <button className="icon-btn" onClick={newChat} aria-label="New chat" title="New chat"><Plus size={18} /></button>
        <button className="icon-btn" onClick={onClose} aria-label="Close assistant"><X size={18} /></button>
      </div>

      {chats && (
        <div style={{ borderBottom: '1px solid var(--border)', maxHeight: '45%', overflowY: 'auto' }}>
          {chats.length === 0 && <div className="small muted" style={{ padding: 16 }}>No conversations yet.</div>}
          {chats.map((c) => (
            <div key={c.id} className="item-row" style={{ cursor: 'pointer', minHeight: 44, padding: '8px 14px', background: c.id === chatId ? 'var(--surface-2)' : undefined }} onClick={() => { setActive(c.id); setChats(null); }}>
              {isBusy(sessions.get(c.id)) && <Loader2 size={14} className="spin" aria-label="Working" />}
              <div className="grow"><div className="small strong ellipsis">{c.title || 'New conversation'}</div><div className="tiny muted">{isBusy(sessions.get(c.id)) ? 'Working…' : new Date(c.updated_at).toLocaleString()}</div></div>
              <button className="icon-btn danger" aria-label="Delete conversation" onClick={async (e) => { e.stopPropagation(); forget(c.id); await api(`/chats/${c.id}`, { method: 'DELETE' }); if (c.id === chatId) newChat(); setChats(chats.filter((x) => x.id !== c.id)); }}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}

      <div className="ai-body" ref={bodyRef} onClick={openInternal} onScroll={(e) => { const b = e.currentTarget; stickRef.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}>
        {status && !status.active && (
          <div className="col" style={{ gap: 12 }}>
            <p className="small muted">Connect your DeepSeek account to let the assistant plan with you and edit anything in Ready. Requests are billed to your DeepSeek credits.</p>
            <DeepSeekCard />
          </div>
        )}

        {status?.active && turns.length === 0 && !liveUser && (
          <div className="col" style={{ gap: 16, marginTop: 8 }}>
            <div>
              <h2>How can I help you prepare?</h2>
              <p className="small muted mt-8">I can see and change your whole plan — supplies, lists, scenarios, documents, contacts, tasks and settings. Every change I make can be undone.</p>
              <p className="small muted mt-8"><Camera size={13} style={{ verticalAlign: -2 }} /> Snap a photo of a shelf, a bin of gear or your go-bag and I'll identify what's there and add it to your supplies.</p>
              <p className="small muted mt-8"><Paperclip size={13} style={{ verticalAlign: -2 }} /> Attach a PDF, Word or text file (an insurance policy, a manual, a contact sheet) and I'll read it and use it in your plan.</p>
              {settings.ai_web !== false && <p className="small muted mt-8"><Globe size={13} style={{ verticalAlign: -2 }} /> I can look things up on the internet, but I can't reach your home network.</p>}
            </div>
            <div className="suggestions">
              {(SUGGESTIONS[sugKey] || SUGGESTIONS.default).map((s) => <button key={s} className="suggestion" onClick={() => send(s)}><Sparkles size={15} color="var(--accent)" style={{ flexShrink: 0 }} />{s}</button>)}
            </div>
          </div>
        )}

        {turns.map((t, i) => {
          const tools = t.parts.filter((p) => p.role === 'tool');
          const texts = t.parts.filter((p) => p.role === 'assistant');
          const reasoning = texts.map((p) => p.reasoning).filter(Boolean).join('\n\n');
          const batch = texts.find((p) => p.batch)?.batch;
          const changed = tools.some((p) => p.meta?.summary);
          const error = texts.find((p) => p.meta?.error)?.meta?.error;
          const content = texts.map((p) => p.content).filter(Boolean).join('\n\n');
          // Not until the last turn is saved and reloaded (live is gone): before that the list is a turn behind.
          const onRetry = !live && status?.active ? () => retry(t.user, changed || i < turns.length - 1) : undefined;
          return (
            <div key={t.user.id} className="col" style={{ gap: 10 }}>
              <div className={`msg user${editing?.id === t.user.id ? ' editing' : ''}`}><Photos srcs={messageImages(chatId!, t.user)} /><Docs docs={t.user.meta?.documentInfo || []} chatId={chatId} onOpenManual={(id) => onNavigate('manual', id)} />{t.user.content}</div>
              {onRetry && (
                <div className="msg-actions">
                  <button className="icon-btn" onClick={() => startEditing(t.user)} aria-label="Edit message" title="Edit message"><Pencil size={14} /></button>
                  <button className="icon-btn" onClick={onRetry} aria-label="Retry message" title="Retry message"><RotateCcw size={14} /></button>
                </div>
              )}
              <div className="msg assistant">
                <Reasoning text={reasoning} />
                {tools.length > 0 && <div style={{ marginBottom: 6 }}>{tools.map((p) => <ToolChip key={p.id} t={{ label: p.meta?.label || 'Tool', status: p.meta?.error ? 'error' : 'done', error: p.meta?.error, summary: p.meta?.summary }} />)}</div>}
                {content && <div className="md" dangerouslySetInnerHTML={{ __html: md(content) }} />}
                {error && <div className="small" style={{ color: 'var(--red)' }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {error}</div>}
                <TurnFoot batch={batch} changed={changed} undone={undone.has(batch!)} onUndo={() => doUndo(batch!)} onRetry={onRetry} />
              </div>
            </div>
          );
        })}

        {liveUser && live && (
          <div className="col" style={{ gap: 10 }}>
            <div className="msg user"><Photos srcs={liveImages} /><Docs docs={liveDocs} />{liveUser}</div>
            <div className="msg assistant">
              <Reasoning text={live.reasoning} live={!live.text && !live.done} />
              {live.tools.length > 0 && <div style={{ marginBottom: 6 }}>{live.tools.map((t) => <ToolChip key={t.id} t={t} />)}</div>}
              {live.text ? <div className="md" dangerouslySetInnerHTML={{ __html: md(live.text) }} /> : !live.done && <div className="typing"><i /><i /><i /></div>}
              {live.error && <div className="small" style={{ color: 'var(--red)' }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {live.error}</div>}
            </div>
          </div>
        )}

        {queue.map((q, i) => (
          <div key={i} className="msg user" style={{ opacity: 0.65 }}>
            <Photos srcs={q.images} /><Docs docs={q.docs} />{q.text || (q.docs.length ? 'Document' : 'Photo')}
            <div className="tiny" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
              Queued · sent together when I'm done
              <button type="button" className="doc-remove" onClick={() => unqueue(chatId!, i)} aria-label="Remove queued message"><X size={12} /></button>
            </div>
          </div>
        ))}
      </div>

      <div className="ai-input">
        {editing && (
          <div className="edit-note">
            <span className="grow">Editing: sending replaces this message and everything after it. Changes already made to your plan stay.</span>
            <button type="button" className="btn ghost sm" onClick={finishEditing}>Cancel</button>
          </div>
        )}
        <Photos srcs={photos} onRemove={(i) => { setPhotos(photos.filter((_, j) => j !== i)); setQrs(qrs.filter((_, j) => j !== i)); }} />
        {qrs.some(Boolean) && <div className="doc-strip">{qrs.map((q, i) => q && <span key={i} className="doc-chip" title={q}><QrCode size={13} /><span className="ellipsis">QR: {qrLabel(q)}</span></span>)}</div>}
        <Docs docs={docs} onRemove={(i) => setDocs(docs.filter((_, j) => j !== i))} />
        <form className="ai-compose" onSubmit={(e) => { e.preventDefault(); send(input); }}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
          onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } }}>
          <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
          <input ref={docRef} type="file" accept={DOCUMENT_ACCEPT} multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" className="btn ghost icon sm" onClick={() => docRef.current?.click()} disabled={!status?.active || docs.length >= MAX_DOCUMENTS}
            aria-label="Attach documents" title="Attach a document (PDF, Word or text file)"><Paperclip size={16} /></button>
          <button type="button" className="btn ghost icon sm" onClick={() => fileRef.current?.click()} disabled={!status?.active || photos.length >= MAX_PHOTOS}
            aria-label="Add photos" title="Take or add a photo of your supplies">{readingPhotos ? <Loader2 size={16} className="spin" /> : <Camera size={16} />}</button>
          <textarea ref={taRef} rows={1} value={input} placeholder={!status?.active ? 'Connect DeepSeek to chat' : running ? 'Type to queue a message…' : photos.length || docs.length ? 'What should I do with these? (optional)' : 'Ask, attach a document, or snap a photo…'} disabled={!status?.active}
            onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; }}
            onPaste={(e) => { const f = [...e.clipboardData.files].filter((x) => isImage(x) || isDocument(x)); if (f.length) { e.preventDefault(); addFiles(f); } }}
            onKeyDown={(e) => { if (e.key === 'Escape' && editing) { e.preventDefault(); e.stopPropagation(); finishEditing(); return; } if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }} aria-label="Message the assistant" />
          {running && <button type="button" className="btn icon sm" onClick={stop} aria-label="Stop" title="Stop"><Square size={14} fill="currentColor" /></button>}
          {(!running || input.trim() || photos.length > 0 || docs.length > 0) &&
            <button className="btn primary icon sm" disabled={(!input.trim() && !photos.length && !docs.length) || readingPhotos || !status?.active} aria-label={running ? 'Queue message' : 'Send'} title={running ? 'Queue until the assistant is done' : 'Send'}><Send size={15} /></button>}
        </form>
        <div className="tiny muted" style={{ textAlign: 'center', marginTop: 6 }}>AI can make mistakes — double-check safety-critical advice.</div>
      </div>
    </aside>
  );
}
