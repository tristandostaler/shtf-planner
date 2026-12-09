import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { X, Plus, Send, Square, Sparkles, Undo2, Check, Loader2, AlertTriangle, ChevronDown, History, Trash2, Brain, Camera, Paperclip, FileText, Globe } from 'lucide-react';
import { api, streamPost, BASE } from '../lib/api';
import { photosToDataUrls, MAX_PHOTOS } from '../lib/photos';
import { fileToDoc, isDocument, isImage, DOCUMENT_ACCEPT, MAX_DOCUMENTS, type Doc } from '../lib/documents';
import { undo, refresh, useSettings } from '../lib/store';
import { toast, toastError } from './ui';
import { DeepSeekCard, useAiStatus } from '../pages/Settings';
import { getPageContext, usePendingPrompt, takePendingPrompt, takePendingImages } from '../App';

marked.setOptions({ gfm: true, breaks: true });
const md = (s: string) => DOMPurify.sanitize(marked.parse(s || '') as string);

type Msg = { id: number; role: string; content: string; reasoning?: string; batch?: string; meta?: any; tool_calls?: any[] };
type Turn = { user: Msg; parts: Msg[] };
type Live = { text: string; reasoning: string; tools: { id: string; label: string; status: string; error?: string; summary?: string }[]; error?: string; done?: boolean; batch?: string; changes?: number };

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
};

function Photos({ srcs, onRemove }: { srcs: string[]; onRemove?: (i: number) => void }) {
  if (!srcs.length) return null;
  return (
    <div className="photo-strip">
      {srcs.map((src, i) => (
        <div key={i} className="photo-thumb">
          <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={`Photo ${i + 1}`} /></a>
          {onRemove && <button type="button" className="photo-remove" onClick={() => onRemove(i)} aria-label={`Remove photo ${i + 1}`}><X size={12} /></button>}
        </div>
      ))}
    </div>
  );
}

function Docs({ docs, onRemove }: { docs: { name: string; shortened?: boolean }[]; onRemove?: (i: number) => void }) {
  if (!docs.length) return null;
  return (
    <div className="doc-strip">
      {docs.map((d, i) => (
        <span key={i} className="doc-chip" title={d.shortened ? `${d.name} (shortened to fit)` : d.name}>
          <FileText size={13} />
          <span className="ellipsis">{d.name}</span>
          {d.shortened && <span className="muted">· shortened</span>}
          {onRemove && <button type="button" className="doc-remove" onClick={() => onRemove(i)} aria-label={`Remove ${d.name}`}><X size={12} /></button>}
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

function TurnFoot({ batch, changed, undone, onUndo }: { batch?: string; changed: boolean; undone: boolean; onUndo: () => void }) {
  if (!batch || !changed) return null;
  return (
    <div className="turn-foot">
      {undone ? <span className="badge">Changes undone</span> : <button className="btn sm" onClick={onUndo}><Undo2 size={13} /> Undo these changes</button>}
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

export function Assistant({ onClose, onNavigate }: { onClose: () => void; onNavigate: (page: string, id?: number | null) => void }) {
  const [status, loadStatus] = useAiStatus();
  const [chatId, setChatId] = useState<number | null>(() => Number(localStorage.getItem('ready-chat')) || null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [live, setLive] = useState<Live | null>(null);
  const [liveUser, setLiveUser] = useState<string>('');
  const [liveImages, setLiveImages] = useState<string[]>([]);
  const [liveDocs, setLiveDocs] = useState<Doc[]>([]);
  /** Newest saved message id when the live turn started; history past it is that turn, shown live instead. */
  const [liveFrom, setLiveFrom] = useState<number | null>(null);
  const settings = useSettings();
  const [input, setInput] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [readingPhotos, setReadingPhotos] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const [chats, setChats] = useState<any[] | null>(null);
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const pending = usePendingPrompt();
  const running = !!live && !live.done;

  const loadChat = async (id: number) => {
    try { const r = await api(`/chats/${id}`); setMsgs(r.messages); } catch { setChatId(null); localStorage.removeItem('ready-chat'); setMsgs([]); }
  };
  useEffect(() => { if (chatId) loadChat(chatId); }, [chatId]);
  useEffect(() => { bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight }); }, [msgs, live?.text, live?.tools.length, liveUser]);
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
    try { const urls = await photosToDataUrls([...files].slice(0, room)); setPhotos((p) => [...p, ...urls].slice(0, MAX_PHOTOS)); } catch (e) { toastError(e); }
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
    for (const f of dd.slice(0, room)) { try { got.push(await fileToDoc(f)); } catch (e) { toastError(e); } }
    if (got.some((d) => d.shortened)) toast('A long document was shortened; I can only read the first part');
    setDocs((p) => [...p, ...got].slice(0, MAX_DOCUMENTS));
    setReadingPhotos(false);
    taRef.current?.focus();
  };

  const send = async (text: string, images: string[] = photos, documents: Doc[] = docs) => {
    text = text.trim();
    if ((!text && !images.length && !documents.length) || running || readingPhotos) return;
    let id = chatId;
    if (!id) {
      const c = await api('/chats', { body: {} });
      id = c.id;
      setChatId(id);
      localStorage.setItem('ready-chat', String(id));
    }
    setInput('');
    setPhotos([]);
    setDocs([]);
    setLiveUser(text || (documents.length ? 'Here is a document. Read it, tell me what matters, and update my plan where it helps.' : 'Here is a photo of what I have. Identify it and update my plan.'));
    setLiveImages(images);
    setLiveDocs(documents);
    setLiveFrom(id === chatId ? msgs.reduce((m, x) => Math.max(m, x.id), 0) : 0);
    const l: Live = { text: '', reasoning: '', tools: [] };
    setLive({ ...l });
    const ac = new AbortController();
    abortRef.current = ac;
    const touched = new Set<string>();
    try {
      await streamPost(`/chats/${id}/messages`, { text, images, documents, context: getPageContext() || location.pathname }, (ev, data) => {
        if (ev === 'text') l.text += data.delta;
        else if (ev === 'reasoning') l.reasoning += data.delta;
        else if (ev === 'tool') {
          const i = l.tools.findIndex((t) => t.id === data.id);
          if (i >= 0) l.tools[i] = data; else l.tools.push(data);
          if (data.summary) touched.add(data.name);
        } else if (ev === 'navigate') onNavigate(data.page, data.id);
        else if (ev === 'error') l.error = data.message;
        else if (ev === 'done') { l.done = true; l.batch = data.batch; l.changes = data.changes; }
        setLive({ ...l, tools: [...l.tools] });
      }, ac.signal);
    } catch (e: any) {
      if (e.name !== 'AbortError') l.error = e.message;
    }
    l.done = true;
    setLive({ ...l });
    await loadChat(id!);
    setLive(null);
    setLiveFrom(null);
    setLiveUser('');
    setLiveImages([]);
    setLiveDocs([]);
    if (l.error && /sign in|api key|expired/i.test(l.error)) loadStatus();
    if (touched.size) refresh(['templates']);
  };

  useEffect(() => {
    if (!pending) return;
    if (status?.active && !running) { const p = takePendingPrompt(); if (p) send(p, takePendingImages()); }
    else if (status && !status.active) { const p = takePendingPrompt(); if (p) { setInput(p); setPhotos(takePendingImages()); } }
  }, [pending, status?.active]);

  const stop = () => { abortRef.current?.abort(); if (chatId) api(`/chats/${chatId}/stop`, { body: {} }).catch(() => {}); };
  const newChat = () => { setChatId(null); localStorage.removeItem('ready-chat'); setMsgs([]); setChats(null); setTimeout(() => taRef.current?.focus(), 50); };
  const doUndo = async (batch: string) => {
    try { const r = await undo(batch); setUndone(new Set([...undone, batch])); toast(`Undid ${r.undone} change${r.undone === 1 ? '' : 's'}`); } catch (e) { toastError(e); }
  };
  const openHistory = async () => { if (chats) { setChats(null); return; } try { setChats(await api('/chats')); } catch (e) { toastError(e); } };

  // Creating a chat (or reopening it) reloads history mid-stream, which already holds the message being answered.
  const turns = useMemo(() => toTurns(liveFrom == null ? msgs : msgs.filter((m) => m.id <= liveFrom)), [msgs, liveFrom]);
  const ctx = getPageContext();
  const sugKey = ctx.startsWith('Supplies') ? 'Supplies' : ctx.startsWith('List "') ? 'List' : ctx.startsWith('Scenario "') ? 'Scenario' : ctx.startsWith('Documents') ? 'Documents' : 'default';

  return (
    <aside className="ai-panel no-print" aria-label="Assistant">
      <div className="ai-head">
        <div className="ai-avatar"><Sparkles size={17} /></div>
        <div className="grow"><div className="strong">Ready assistant</div><div className="tiny muted ellipsis">{status?.active ? `DeepSeek · ${status.active === 'account' ? 'your account' : 'API key'}` : 'Not connected'}</div></div>
        <button className="icon-btn" onClick={openHistory} aria-label="Chat history" title="Chat history"><History size={18} /></button>
        <button className="icon-btn" onClick={newChat} aria-label="New chat" title="New chat"><Plus size={18} /></button>
        <button className="icon-btn" onClick={onClose} aria-label="Close assistant"><X size={18} /></button>
      </div>

      {chats && (
        <div style={{ borderBottom: '1px solid var(--border)', maxHeight: '45%', overflowY: 'auto' }}>
          {chats.length === 0 && <div className="small muted" style={{ padding: 16 }}>No conversations yet.</div>}
          {chats.map((c) => (
            <div key={c.id} className="item-row" style={{ cursor: 'pointer', minHeight: 44, padding: '8px 14px', background: c.id === chatId ? 'var(--surface-2)' : undefined }} onClick={() => { setChatId(c.id); localStorage.setItem('ready-chat', String(c.id)); setChats(null); }}>
              <div className="grow"><div className="small strong ellipsis">{c.title || 'New conversation'}</div><div className="tiny muted">{new Date(c.updated_at).toLocaleString()}</div></div>
              <button className="icon-btn danger" aria-label="Delete conversation" onClick={async (e) => { e.stopPropagation(); await api(`/chats/${c.id}`, { method: 'DELETE' }); if (c.id === chatId) newChat(); setChats(chats.filter((x) => x.id !== c.id)); }}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}

      <div className="ai-body" ref={bodyRef}>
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

        {turns.map((t) => {
          const tools = t.parts.filter((p) => p.role === 'tool');
          const texts = t.parts.filter((p) => p.role === 'assistant');
          const reasoning = texts.map((p) => p.reasoning).filter(Boolean).join('\n\n');
          const batch = texts.find((p) => p.batch)?.batch;
          const changed = tools.some((p) => p.meta?.summary);
          const error = texts.find((p) => p.meta?.error)?.meta?.error;
          const content = texts.map((p) => p.content).filter(Boolean).join('\n\n');
          return (
            <div key={t.user.id} className="col" style={{ gap: 10 }}>
              <div className="msg user"><Photos srcs={(t.user.meta?.images || []).map((id: number) => `${BASE}/api/chats/${chatId}/images/${id}`)} /><Docs docs={t.user.meta?.documentInfo || []} />{t.user.content}</div>
              <div className="msg assistant">
                <Reasoning text={reasoning} />
                {tools.length > 0 && <div style={{ marginBottom: 6 }}>{tools.map((p) => <ToolChip key={p.id} t={{ label: p.meta?.label || 'Tool', status: p.meta?.error ? 'error' : 'done', error: p.meta?.error, summary: p.meta?.summary }} />)}</div>}
                {content && <div className="md" dangerouslySetInnerHTML={{ __html: md(content) }} />}
                {error && <div className="small" style={{ color: 'var(--red)' }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {error}</div>}
                <TurnFoot batch={batch} changed={changed} undone={undone.has(batch!)} onUndo={() => doUndo(batch!)} />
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
      </div>

      <div className="ai-input">
        <Photos srcs={photos} onRemove={(i) => setPhotos(photos.filter((_, j) => j !== i))} />
        <Docs docs={docs} onRemove={(i) => setDocs(docs.filter((_, j) => j !== i))} />
        <form className="ai-compose" onSubmit={(e) => { e.preventDefault(); send(input); }}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
          onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } }}>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
          <input ref={docRef} type="file" accept={DOCUMENT_ACCEPT} multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" className="btn ghost icon sm" onClick={() => docRef.current?.click()} disabled={!status?.active || running || docs.length >= MAX_DOCUMENTS}
            aria-label="Attach documents" title="Attach a document (PDF, Word or text file)"><Paperclip size={16} /></button>
          <button type="button" className="btn ghost icon sm" onClick={() => fileRef.current?.click()} disabled={!status?.active || running || photos.length >= MAX_PHOTOS}
            aria-label="Add photos" title="Take or add a photo of your supplies">{readingPhotos ? <Loader2 size={16} className="spin" /> : <Camera size={16} />}</button>
          <textarea ref={taRef} rows={1} value={input} placeholder={!status?.active ? 'Connect DeepSeek to chat' : photos.length || docs.length ? 'What should I do with these? (optional)' : 'Ask, attach a document, or snap a photo…'} disabled={!status?.active}
            onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; }}
            onPaste={(e) => { const f = [...e.clipboardData.files].filter((x) => isImage(x) || isDocument(x)); if (f.length) { e.preventDefault(); addFiles(f); } }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }} aria-label="Message the assistant" />
          {running
            ? <button type="button" className="btn icon sm" onClick={stop} aria-label="Stop"><Square size={14} fill="currentColor" /></button>
            : <button className="btn primary icon sm" disabled={(!input.trim() && !photos.length && !docs.length) || readingPhotos || !status?.active} aria-label="Send"><Send size={15} /></button>}
        </form>
        <div className="tiny muted" style={{ textAlign: 'center', marginTop: 6 }}>AI can make mistakes — double-check safety-critical advice.</div>
      </div>
    </aside>
  );
}
