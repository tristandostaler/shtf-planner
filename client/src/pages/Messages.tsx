import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bell, BellOff, Copy, FileDown, KeyRound, LocateFixed, Map as MapIcon, MapPin, MapPinPlus, MessagesSquare, Paperclip, QrCode, Send, Smile, SmilePlus, Users, X } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { usePageContext } from '../App';
import { confirmDialog, Empty, Modal, PageHead, toast, toastError } from '../components/ui';
import { PhotoLink } from '../components/ZoomPhoto';
import { Qr } from '../components/Qr';
import { SuggestInput } from '../components/SuggestInput';
import { RecordForm } from '../components/RecordForm';
import { useRows, useSettings } from '../lib/store';
import { initials, myDevice, personColor, useSharing, watchMe } from '../lib/people';
import { sizeLabel } from '../lib/upload';
import { IMAGE_ACCEPT, isImage, toJpegCanvas } from '../lib/images';
import { chatOf, chooseName, conversation, FAMILY, fileUrl, isMine, loadMessages, markRead, react, renewChannel, sendFile, sendMessage, setOnScreen, unreadIn, useMessages, type Message, type Reaction } from '../lib/messages';
import { turnOff, turnOn, useNotify } from '../lib/notify';
import { directChat, familyKeyCode, personKey } from '../../../shared/messages.mjs';
import { EMOJI_GROUPS, findPositions, isReaction, oneLine, onlyEmojis, placeText, QUICK_REACTIONS, splitPlace } from '../../../shared/richmessages.mjs';
import { parsePosition } from '../../../shared/calculators.mjs';

const PETS = ['dog', 'cat', 'other_pet'];
const day = (t: number) => new Date(t * 1000).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
const hour = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
type Place = { lat: number; lon: number; label: string };
const coords = (p: { lat: number; lon: number }) => `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
/** What is being written, by conversation: kept while a place is chosen on the map. */
const drafts = new Map<string, string>();

export default function Messages() {
  // Only the page: what people write to each other is not for the assistant.
  usePageContext('Messages page (messages between people; the assistant cannot read or send them)');
  const s = useMessages();
  const [sp, setSp] = useSearchParams();
  const [open, setOpen] = useState<string | null>(sp.get('chat'));
  const [place, setPlace] = useState<Place | null>(null);
  // The dashboard and notifications link to one conversation; the map sends a place, perhaps with the conversation it was chosen for.
  useEffect(() => {
    if (![...sp.keys()].length) return;
    const lat = Number(sp.get('lat')), lon = Number(sp.get('lon'));
    if (sp.get('lat') && sp.get('lon') && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) setPlace({ lat, lon, label: sp.get('label') || '' });
    if (sp.get('chat') || sp.get('lat')) setOpen(sp.get('chat'));
    setSp({}, { replace: true });
  }, [sp]);
  const [mesh, setMesh] = useState(false);
  const [code, setCode] = useState(false);
  const [renaming, setRenaming] = useState(false);
  useEffect(() => { loadMessages(); }, []);
  const chats = useMemo(() => {
    const last = new Map<string, Message>(), names = new Map<string, string>();
    for (const m of s.messages) {
      if (isReaction(m)) continue;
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
        <>
        {place && !chat && <div className="card tight row" role="status" style={{ marginBottom: 12, gap: 8 }}><MapPin size={16} /><span className="grow">Choose who to send <b>{place.label || coords(place)}</b> to.</span><button className="btn sm ghost" onClick={() => setPlace(null)}>Cancel</button></div>}
        <div className={`msg-page ${chat ? 'reading' : ''}`}>
          <div className="card flush msg-chats">
            <div className="rows">{chats.map((c) => {
              const n = unreadIn(s, c.id);
              return (
                <button key={c.id} type="button" className={`item-row person-row ${c.id === open ? 'on' : ''}`} aria-current={c.id === open} onClick={() => setOpen(c.id)}>
                  <span className="person-dot" style={{ background: c.id === FAMILY ? 'var(--accent)' : personColor(personKey(c.name)) }}>{c.id === FAMILY ? <Users size={16} /> : initials(c.name)}</span>
                  <span className="grow" style={{ minWidth: 0 }}><span className="title">{c.name}</span><span className="meta"><span className="ellipsis">{(c.last && oneLine(c.last)) || (c.id === FAMILY ? 'Everyone' : 'No messages yet')}</span></span></span>
                  {n > 0 && <span className="badge red">{n}</span>}
                </button>
              );
            })}</div>
            <p className="small muted" style={{ padding: '10px 16px 14px', margin: 0 }}>You are {s.name}. <button type="button" className="btn ghost sm" onClick={() => setRenaming(true)}>Change</button></p>
            <Notifications />
          </div>
          {chat ? <Chat key={chat.id} id={chat.id} name={chat.name} place={place} setPlace={setPlace} onBack={() => setOpen(null)} /> : <div className="card msg-none"><Empty icon={<MessagesSquare size={26} />} title="Choose a conversation" text="Family goes to everyone." /></div>}
        </div>
        </>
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

/** Emojis to choose from. `quick`: starts with a row of the usual ones. */
function EmojiPanel({ onPick, quick, chosen }: { onPick: (emoji: string) => void; quick?: boolean; chosen?: string }) {
  const [all, setAll] = useState(!quick);
  const one = (e: string) => <button key={e} type="button" aria-pressed={e === chosen} onClick={() => onPick(e)}>{e}</button>;
  return (
    <div className={`emoji-panel ${all ? 'all' : ''}`} role="group" aria-label="Emojis">
      {!all ? <>{QUICK_REACTIONS.map(one)}<button type="button" aria-label="More emojis" onClick={() => setAll(true)}>…</button></>
        : EMOJI_GROUPS.slice(1).map((g) => <div key={g.name} role="group" aria-label={g.name}>{g.emojis.map(one)}</div>)}
    </div>
  );
}

/** The household's places that have a position. A waypoint linked to a meeting point is that meeting point. */
function usePlaces() {
  const points = useRows('meeting_points'), wps = useRows('waypoints'), home = useSettings();
  return useMemo(() => {
    const linked = new Set(points.map((p: any) => p.waypoint_id));
    return [
      ...wps.filter((w: any) => !linked.has(w.id)).map((w: any) => ({ key: `wp${w.id}`, name: w.name, about: 'Waypoint', lat: w.lat, lon: w.lon })),
      ...points.map((p: any) => ({ key: `mp${p.id}`, name: p.name, about: 'Meeting point', lat: p.lat, lon: p.lon })),
      { key: 'home', name: 'Home', about: 'Home', lat: home.home_lat, lon: home.home_lon },
    ].filter((p) => p.lat != null && p.lon != null) as { key: string; name: string; about: string; lat: number; lon: number }[];
  }, [points, wps, home.home_lat, home.home_lon]);
}

/** Chooses what place goes with a message. */
function PlacePicker({ chat, onPick, onClose }: { chat: string; onPick: (p: Place) => void; onClose: () => void }) {
  const places = usePlaces(), me = useMessages().name, go = useNavigate();
  const [q, setQ] = useState('');
  const [locating, setLocating] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const typed = parsePosition(q);
  const found = places.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const here = () => {
    setLocating(true);
    stop.current = watchMe({
      onFix: (f) => { stop.current?.(); onPick({ lat: f.lat, lon: f.lon, label: `${me}'s position` }); },
      onWaiting: (r) => toast(r), onFail: (r) => { setLocating(false); toastError(new Error(r)); },
    });
  };
  return (
    <Modal title="Send a place" size="narrow" onClose={onClose}>
      <div className="col" style={{ gap: 10 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn sm" onClick={here} disabled={locating}><LocateFixed size={15} /> {locating ? 'Locating…' : 'Where I am'}</button>
          <button className="btn sm" onClick={() => go(`/maps?chat=${encodeURIComponent(chat)}`)}><MapIcon size={15} /> Choose on the map</button>
        </div>
        <input className="input" autoFocus aria-label="Name of a place, or coordinates" placeholder="Name of a place, or coordinates" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="rows msg-places">
          {typed && <button type="button" className="item-row" onClick={() => onPick({ ...typed, label: '' })}><MapPin size={16} /><span className="grow"><span className="title">This position</span><span className="meta num">{coords(typed)}</span></span></button>}
          {found.map((p) => <button key={p.key} type="button" className="item-row" onClick={() => onPick({ lat: p.lat, lon: p.lon, label: p.name })}><MapPin size={16} /><span className="grow"><span className="title">{p.name}</span><span className="meta">{p.about}</span></span></button>)}
        </div>
        {!typed && !found.length && <p className="small muted" style={{ margin: 0 }}>{places.length ? 'No place of that name.' : 'No places yet: type coordinates (45.5017, -73.5673 or MGRS), or choose on the map.'}</p>}
      </div>
    </Modal>
  );
}

/** A place in a message: see it on the map, keep it. */
function PlaceCard({ place, from }: { place: Place; from: string }) {
  const known = usePlaces().find((p) => Math.abs(p.lat - place.lat) < 1e-4 && Math.abs(p.lon - place.lon) < 1e-4 && (!place.label || personKey(p.name) === personKey(place.label)));
  const [saving, setSaving] = useState(false);
  const name = place.label || `From ${from}`;
  return (
    <div className="msg-place">
      <div className="row" style={{ gap: 8 }}><MapPin size={18} /><div className="grow" style={{ minWidth: 0 }}><div className="strong">{place.label || 'A place'}</div><div className="tiny num">{coords(place)}</div></div></div>
      <div className="row wrap" style={{ gap: 6 }}>
        <Link className="btn sm" to={`/maps?lat=${place.lat}&lon=${place.lon}&${known ? `place=${known.key}` : `label=${encodeURIComponent(name)}`}`}><MapIcon size={14} /> Open map</Link>
        {!known && <button className="btn sm ghost" onClick={() => setSaving(true)}><MapPinPlus size={14} /> Save waypoint</button>}
        <button className="btn sm ghost" aria-label="Copy the coordinates" title="Copy the coordinates" onClick={() => navigator.clipboard?.writeText(`${place.lat.toFixed(6)}, ${place.lon.toFixed(6)}`).then(() => toast('Copied'), toastError)}><Copy size={14} /></button>
      </div>
      {saving && <RecordForm collection="waypoints" defaults={{ name, lat: place.lat, lon: place.lon }} onClose={() => setSaving(false)} onSaved={() => {}} />}
    </div>
  );
}

/** Text in which positions open on the map. */
const RichText = ({ text }: { text: string }) => (
  <div className={`msg-text ${onlyEmojis(text) ? 'big' : ''}`}>{findPositions(text).map((p: any, i: number) => (p.lat == null ? p.text : <Link key={i} to={`/maps?lat=${p.lat}&lon=${p.lon}`} title="Open on the map">{p.text}</Link>))}</div>
);

function Chat({ id, name, place, setPlace, onBack }: { id: string; name: string; place: Place | null; setPlace: (p: Place | null) => void; onBack: () => void }) {
  const s = useMessages();
  const [text, setText] = useState(drafts.get(id) || '');
  useEffect(() => { drafts.set(id, text); }, [text]);
  const [panel, setPanel] = useState<'emoji' | 'place' | null>(null);
  const [reacting, setReacting] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null), pick = useRef<HTMLInputElement>(null);
  const { messages, reactions } = useMemo(() => conversation(s, id), [s.messages, s.people, s.name, id]);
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
  const say = () => {
    const t = [text.trim(), place && placeText(place)].filter(Boolean).join('\n');
    if (t && !busy) run(async () => { await sendMessage(to, { text: t }); setText((now) => (now === text ? '' : now)); setPlace(null); setPanel(null); });
  };
  const insert = (e: string) => {
    const f = field.current, a = f?.selectionStart ?? text.length, b = f?.selectionEnd ?? a;
    setText(text.slice(0, a) + e + text.slice(b));
    // The next one goes after it.
    requestAnimationFrame(() => f?.setSelectionRange(a + e.length, a + e.length));
  };
  const reactTo = (m: Message, emoji: string) => {
    setReacting('');
    if (!busy) run(() => react(to, m, reactions.get(m)?.get(personKey(s.name))?.emoji === emoji ? null : emoji));
  };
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
          const said = splitPlace(m.text) as { text: string; place: Place | null };
          const key = `${m.uid}${m.to}`, given = [...(reactions.get(m)?.values() || [])] as Reaction[];
          const own = given.find((r) => personKey(r.from) === personKey(s.name))?.emoji;
          // Between two people, one reacts to what the other wrote.
          const can = id === FAMILY || !mine;
          return (
            <div key={key} style={{ display: 'contents' }}>
              {head && <div className="msg-day">{d}</div>}
              <div className={`msg ${mine ? 'mine' : ''}`}>
                {!mine && id === FAMILY && <div className="msg-from">{m.from}</div>}
                {m.file ? (m.file.mime.startsWith('image/')
                  ? <PhotoLink src={fileUrl(m.file.id)} alt={`Picture from ${m.from}`}><img src={fileUrl(m.file.id)} alt={`Picture from ${m.from}`} loading="lazy" onLoad={() => { const l = list.current; if (l && l.scrollHeight - l.scrollTop - l.clientHeight < 500) l.scrollTo(0, l.scrollHeight); }} /></PhotoLink>
                  : <a className="btn sm" href={fileUrl(m.file.id)} download={m.file.name}><FileDown size={15} /> {m.file.name} ({sizeLabel(m.file.size)})</a>)
                  : <>{said.text && <RichText text={said.text} />}{said.place && <PlaceCard place={said.place} from={m.from} />}</>}
                <div className="msg-time">{hour(m.time)}{m.via === 'mesh' ? ' · MeshCore' : ''}{can && <button type="button" className="msg-react" aria-label="React" title="React" aria-expanded={reacting === key} onClick={() => setReacting(reacting === key ? '' : key)}><SmilePlus size={14} /></button>}</div>
                {given.length > 0 && <div className="msg-reactions">{[...new Set(given.map((r) => r.emoji))].map((e) => {
                  const who = given.filter((r) => r.emoji === e).map((r) => r.from);
                  return <button key={e} type="button" disabled={!can} aria-pressed={own === e} title={who.join(', ')} aria-label={`${e} ${who.join(', ')}`} onClick={() => reactTo(m, e)}>{e}{who.length > 1 && <span>{who.length}</span>}</button>;
                })}</div>}
                {reacting === key && <EmojiPanel quick chosen={own} onPick={(e) => reactTo(m, e)} />}
              </div>
            </div>
          );
        })}
      </div>
      {place && <div className="msg-draft"><MapPin size={16} /><input className="input grow" aria-label="Name of the place" placeholder={`Name (${coords(place)})`} maxLength={80} value={place.label} onChange={(e) => setPlace({ ...place, label: e.target.value })} /><button type="button" className="icon-btn" aria-label="Do not send this place" onClick={() => setPlace(null)}><X size={16} /></button></div>}
      {panel === 'emoji' && <EmojiPanel onPick={insert} />}
      {panel === 'place' && <PlacePicker chat={id} onClose={() => setPanel(null)} onPick={(p) => { setPlace(p); setPanel(null); field.current?.focus(); }} />}
      <form className="ai-compose msg-compose" onSubmit={(e) => { e.preventDefault(); say(); }}>
        <button type="button" className="icon-btn" aria-label="Attach a picture or file" disabled={busy} onClick={() => pick.current?.click()}><Paperclip size={18} /></button>
        <input ref={pick} type="file" hidden accept={`${IMAGE_ACCEPT},*/*`} onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className="icon-btn" aria-label="Send a place" title="Send a place" onClick={() => setPanel('place')}><MapPin size={18} /></button>
        <button type="button" className="icon-btn" aria-label="Emojis" title="Emojis" aria-expanded={panel === 'emoji'} onClick={() => setPanel(panel === 'emoji' ? null : 'emoji')}><Smile size={18} /></button>
        <textarea ref={field} rows={1} aria-label="Message" placeholder="Message" maxLength={3800} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say(); } }} />
        <button className="btn primary sm" aria-label="Send" disabled={busy || !text.trim() && !place}><Send size={16} /></button>
      </form>
    </div>
  );
}
