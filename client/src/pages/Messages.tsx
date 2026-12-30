import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bell, BellOff, Copy, FileDown, KeyRound, MapPin, MessagesSquare, Paperclip, QrCode, Send, Users } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { usePageContext } from '../App';
import { confirmDialog, Empty, Modal, PageHead, toast, toastError } from '../components/ui';
import { Qr } from '../components/Qr';
import { SuggestInput } from '../components/SuggestInput';
import { useRows, useSettings } from '../lib/store';
import { initials, myDevice, personColor, useSharing } from '../lib/people';
import { sizeLabel } from '../lib/upload';
import { IMAGE_ACCEPT, isImage, toJpegCanvas } from '../lib/images';
import { chatOf, chooseName, FAMILY, fileUrl, isMine, loadMessages, markRead, placeOf, renewChannel, sendFile, sendMessage, setOnScreen, summary, unreadIn, useMessages, type Message } from '../lib/messages';
import { turnOff, turnOn, useNotify } from '../lib/notify';
import { directChat, familyKeyCode, personKey } from '../../../shared/messages.mjs';

const PETS = ['dog', 'cat', 'other_pet'];
const day = (t: number) => new Date(t * 1000).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
const hour = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function Messages() {
  // Only the page: what people write to each other is not for the assistant.
  usePageContext('Messages page (messages between people; the assistant cannot read or send them)');
  const s = useMessages();
  // The dashboard and notifications link to one conversation.
  const [params] = useSearchParams(), { key } = useLocation();
  const [open, setOpen] = useState<string | null>(params.get('chat'));
  useEffect(() => { const c = params.get('chat'); if (c) setOpen(c); }, [key]);
  const [mesh, setMesh] = useState(false);
  const [code, setCode] = useState(false);
  const [renaming, setRenaming] = useState(false);
  useEffect(() => { loadMessages(); }, []);
  const chats = useMemo(() => {
    const last = new Map<string, Message>(), names = new Map<string, string>();
    for (const m of s.messages) {
      const c = chatOf(m, s);
      if (!last.has(c) || m.time >= last.get(c)!.time) last.set(c, m);
      if (m.to) names.set(c, isMine(m, s) ? m.to : m.from);
    }
    for (const p of s.people) if (personKey(p.name) !== personKey(s.name)) names.set(directChat(p.name), p.name);
    const direct = [...names].map(([id, name]) => ({ id, name, last: last.get(id) })).sort((a, b) => (b.last?.time || 0) - (a.last?.time || 0) || a.name.localeCompare(b.name));
    return [{ id: FAMILY, name: 'Family', last: last.get(FAMILY) }, ...direct];
  }, [s]);
  const chat = chats.find((c) => c.id === open);
  const radios = s.people.filter((p) => p.radio);
  return (
    <div className={`page ${chat && !renaming ? 'msg-reading' : ''}`}>
      <PageHead eyebrow={<><MessagesSquare size={14} /> Plan</>} title="Messages" sub="Write to the whole family or to one person, in a browser or the Android app. Phones with a MeshCore radio also get messages without internet."
        actions={s.name ? <button className="btn" onClick={() => { setCode(false); setMesh(true); }}><KeyRound size={16} /> Family key</button> : undefined} />
      {!s.name || renaming ? <NameForm onDone={() => { setRenaming(false); setOpen(null); }} /> : (
        <div className={`msg-page ${chat ? 'reading' : ''}`}>
          <div className="card flush msg-chats">
            <div className="rows">{chats.map((c) => {
              const n = unreadIn(s, c.id);
              return (
                <button key={c.id} type="button" className={`item-row person-row ${c.id === open ? 'on' : ''}`} aria-current={c.id === open} onClick={() => setOpen(c.id)}>
                  <span className="person-dot" style={{ background: c.id === FAMILY ? 'var(--accent)' : personColor(personKey(c.name)) }}>{c.id === FAMILY ? <Users size={16} /> : initials(c.name)}</span>
                  <span className="grow" style={{ minWidth: 0 }}><span className="title">{c.name}</span><span className="meta"><span className="ellipsis">{summary(c.last) || (c.id === FAMILY ? 'Everyone' : 'No messages yet')}</span></span></span>
                  {n > 0 && <span className="badge red">{n}</span>}
                </button>
              );
            })}</div>
            <p className="small muted" style={{ padding: '10px 16px 14px', margin: 0 }}>You are {s.name}. <button type="button" className="btn ghost sm" onClick={() => setRenaming(true)}>Change</button></p>
            <Notifications />
          </div>
          {chat ? <Chat key={chat.id} id={chat.id} name={chat.name} onBack={() => setOpen(null)} /> : <div className="card msg-none"><Empty icon={<MessagesSquare size={26} />} title="Choose a conversation" text="Family goes to everyone." /></div>}
        </div>
      )}
      {s.error && <p className="small" role="alert" style={{ color: 'var(--red)' }}>{s.error}</p>}
      {mesh && s.channel && <Modal title="Family key" onClose={() => setMesh(false)}>
        <div className="col" style={{ gap: 12 }}>
          <p className="small" style={{ margin: 0 }}>Phones with the Ready app that reach this server get the key by themselves. They use it for the family's MeshCore channel and between nearby phones. Whoever has it can read what the family says there.</p>
          {code ? <div className="col" style={{ gap: 8, alignItems: 'center', textAlign: 'center' }}>
            <Qr text={familyKeyCode(s.channel.key)} label="Code with the family's key" />
            <span className="small">In the Android app (1.70 or later): <b>Messages → Nearby phones → Scan the key</b>. Show this code only to your family.</span>
            <button className="btn ghost sm" onClick={() => setCode(false)}>Hide the QR code</button>
          </div> : <div className="row wrap" style={{ gap: 10 }}>
            <button className="btn" onClick={() => setCode(true)}><QrCode size={16} /> Show the QR code</button>
            <span className="small muted grow" style={{ minWidth: 180 }}>For a phone that cannot reach this server.</span>
          </div>}
          <p className="small" style={{ margin: 0 }}>For another MeshCore app or device, add a private channel with this name and key:</p>
          {[['Name', s.channel.name], ['Key', s.channel.key]].map(([l, v]) => (
            <div key={l} className="row"><span className="muted small" style={{ width: 48 }}>{l}</span><code className="grow" style={{ wordBreak: 'break-all' }}>{v}</code>
              <button className="icon-btn" aria-label={`Copy the ${l.toLowerCase()}`} onClick={() => navigator.clipboard?.writeText(v).then(() => toast('Copied'), toastError)}><Copy size={16} /></button></div>
          ))}
          <div className="small muted">{radios.length ? `Radios: ${radios.map((p) => `${p.name} (${p.radio_name || 'unnamed'})`).join(', ')}` : 'No phone has connected a radio yet: in the Android app, open Messages, then Radio.'}</div>
          <div><button className="btn sm" onClick={async () => {
            if (!await confirmDialog('Make a new key?', { detail: 'Do this when a phone or radio was lost. The radios of the family can talk to each other again once each phone has reached this server.', ok: 'New key', danger: true })) return;
            try { await renewChannel(); toast('New key made'); } catch (e) { toastError(e); }
          }}>Make a new key</button></div>
        </div>
      </Modal>}
    </div>
  );
}

function Notifications() {
  const n = useNotify();
  const [busy, setBusy] = useState(false);
  const run = async (what: (device: string) => Promise<void>) => { setBusy(true); try { await what(myDevice()); } catch (e) { toastError(e); } finally { setBusy(false); } };
  const on = n.on && n.permission === 'granted';
  const text = n.permission === 'none' ? (window.isSecureContext ? 'This browser cannot show notifications here.' : 'Notifications need a secure address: open Ready with https.')
    : n.permission === 'denied' ? 'Notifications are blocked. Allow them for this site in the browser’s settings, then reload.'
    : on ? (n.closed ? 'Notifications are on, also when Ready is closed.' : 'Notifications are on while Ready is open, also in the background.') : 'Get a notification when somebody writes.';
  return (
    <div className="small muted" style={{ padding: '0 16px 14px' }}>
      <div>{text}</div>
      {(n.permission === 'default' || n.permission === 'granted') && <button type="button" className="btn sm" style={{ marginTop: 8 }} disabled={busy} onClick={() => run(on ? turnOff : turnOn)}>{on ? <><BellOff size={15} /> Turn off</> : <><Bell size={15} /> Turn on notifications</>}</button>}
    </div>
  );
}

function NameForm({ onDone }: { onDone: () => void }) {
  const sharing = useSharing(), now = useMessages().name;
  const members = useRows('members').filter((m: any) => !PETS.includes(m.kind));
  const [name, setName] = useState(now || sharing.name);
  const [busy, setBusy] = useState(false);
  return (
    <form className="card col" style={{ gap: 12, maxWidth: 520 }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await chooseName(name); onDone(); } catch (x) { toastError(x); } finally { setBusy(false); } }}>
      <h2>Who are you?</h2>
      <SuggestInput aria-label="Your name" placeholder="Your name" maxLength={60} value={name} onValue={setName} options={members.map((m: any) => ({ value: m.name }))} />
      <span className="small muted">Use the same name on all your devices to get your messages on each. Ready has no accounts: anyone who can open this Ready can also use your name and read your direct messages.</span>
      <div><button className="btn primary" disabled={!name.trim() || busy}>Start</button></div>
    </form>
  );
}

function Chat({ id, name, onBack }: { id: string; name: string; onBack: () => void }) {
  const s = useMessages();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null), pick = useRef<HTMLInputElement>(null);
  const messages = useMemo(() => s.messages.filter((m) => chatOf(m, s) === id).sort((a, b) => a.time - b.time || a.rev - b.rev), [s, id]);
  const latest = s.messages.at(-1)?.rev;
  useEffect(() => {
    // One that came while this page was in the background is read once it is looked at.
    const look = () => { if (!document.hidden) markRead(id); };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [latest, id]);
  useEffect(() => { setOnScreen(id); return () => setOnScreen(null); }, [id]);
  useLayoutEffect(() => { list.current?.scrollTo(0, list.current.scrollHeight); }, [messages.length]);
  const to = id === FAMILY ? null : name;
  const run = async (what: () => Promise<void>) => { setBusy(true); try { await what(); } catch (e) { toastError(e); } finally { setBusy(false); } };
  const say = () => { const t = text.trim(); if (t && !busy) run(async () => { await sendMessage(to, { text: t }); setText(''); }); };
  const attach = (f?: File) => f && run(async () => {
    if (!isImage(f)) return sendFile(to, f, f.name);
    const canvas = await toJpegCanvas(f, 1600).catch(() => { throw new Error('This picture cannot be read'); });
    const jpeg = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.8));
    if (!jpeg) throw new Error('This picture cannot be read');
    return sendFile(to, jpeg, f.name.replace(/\.\w+$/, '') + '.jpg');
  });
  let before = '';
  return (
    <div className="card flush msg-chat">
      <div className="card-head" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)' }}><button className="icon-btn msg-back" aria-label="All conversations" onClick={onBack}><ArrowLeft size={18} /></button><h2 className="grow">{name}</h2></div>
      <div className="msg-list" ref={list} role="log" aria-label={`Messages: ${name}`}>
        {!messages.length && <p className="small muted" style={{ margin: 'auto' }}>{s.loaded ? 'No messages yet.' : 'Loading…'}</p>}
        {messages.map((m) => {
          const mine = isMine(m, s), d = day(m.time), head = d !== before; before = d;
          const place = placeOf(m.text);
          return (
            <div key={`${m.uid}${m.to}`} style={{ display: 'contents' }}>
              {head && <div className="msg-day">{d}</div>}
              <div className={`msg ${mine ? 'mine' : ''}`}>
                {!mine && id === FAMILY && <div className="msg-from">{m.from}</div>}
                {m.file ? (m.file.mime.startsWith('image/')
                  ? <a href={fileUrl(m.file.id)} target="_blank" rel="noreferrer"><img src={fileUrl(m.file.id)} alt={`Picture from ${m.from}`} loading="lazy" onLoad={() => { const l = list.current; if (l && l.scrollHeight - l.scrollTop - l.clientHeight < 500) l.scrollTo(0, l.scrollHeight); }} /></a>
                  : <a className="btn sm" href={fileUrl(m.file.id)} download={m.file.name}><FileDown size={15} /> {m.file.name} ({sizeLabel(m.file.size)})</a>)
                  : place ? <Link to={`/maps?lat=${place.lat}&lon=${place.lon}`} style={{ color: 'var(--accent)' }}><MapPin size={14} style={{ verticalAlign: -2 }} /> {place.label || 'A place'} ({place.lat.toFixed(5)}, {place.lon.toFixed(5)})</Link> : <span className="msg-text">{m.text}</span>}
                <div className="msg-time">{hour(m.time)}{m.via === 'mesh' ? ' · MeshCore' : ''}</div>
              </div>
            </div>
          );
        })}
      </div>
      <form className="ai-compose msg-compose" onSubmit={(e) => { e.preventDefault(); say(); }}>
        <button type="button" className="icon-btn" aria-label="Attach a picture or file" disabled={busy} onClick={() => pick.current?.click()}><Paperclip size={18} /></button>
        <input ref={pick} type="file" hidden accept={`${IMAGE_ACCEPT},*/*`} onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ''; }} />
        <textarea rows={1} aria-label="Message" placeholder={id === FAMILY ? 'Message to everyone' : `Message to ${name}`} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say(); } }} />
        <button className="btn primary sm" aria-label="Send" disabled={busy || !text.trim()}><Send size={16} /></button>
      </form>
    </div>
  );
}
