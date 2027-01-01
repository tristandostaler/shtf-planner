import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Contrast, Download, Eye, Home, Info, Library as LibraryIcon, Link2, Loader2, Map as MapIcon, Maximize2, Minimize2, Pause, Pencil, Play, Plus, Search, Sparkles, Star, Trash2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { loadLibrary, useLibrary } from '../lib/store';
import { api, BASE } from '../lib/api';
import { sizeLabel, uploadInPieces } from '../lib/upload';
import { Bar, Empty, Modal, PageHead, Seg, confirmDialog, toast, toastError } from '../components/ui';
import { PdfViewer } from '../components/PdfViewer';
import { PhotoLink, ZoomText } from '../components/ZoomPhoto';
import { LIBRARY_CATEGORIES, SUGGESTIONS } from '../../../shared/library-catalog.mjs';
import { setAiOpen, usePageContext } from '../App';
import { SuggestInput } from '../components/SuggestInput';

const KIND: Record<string, { label: string; icon: string }> = {
  zim: { label: 'Kiwix archive', icon: '🌐' }, pdf: { label: 'PDF', icon: '📄' }, epub: { label: 'Book', icon: '📖' }, text: { label: 'Text', icon: '📝' },
  html: { label: 'Web page', icon: '🔖' }, image: { label: 'Picture', icon: '🖼️' }, media: { label: 'Audio / video', icon: '🎬' }, other: { label: 'File', icon: '📦' },
};
const kindOf = (i: any) => (i.map ? { label: 'Map', icon: '🗺️' } : null) || KIND[i.kind] || { label: 'Download', icon: '⬇️' };
const busy = (i: any) => i.status === 'queued' || i.status === 'downloading';
const working = (i: any) => busy(i) || i.status === 'indexing' || i.fulltext === 'queued' || i.fulltext === 'building';
const fileUrl = (id: number, download = false) => `${BASE}/api/library/${id}/file${download ? '?download=1' : ''}`;
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');
const mark = (s: string) => ({ __html: DOMPurify.sanitize(String(s || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!)).replace(/\*\*(.+?)\*\*/g, '<mark>$1</mark>')) });
/** Maps open on Offline maps, at a place when one was searched for. */
const mapUrl = (map: number, at?: { lat: number; lon: number; zoom: number | null }) => `/maps?map=${map}${at ? `&lat=${at.lat}&lon=${at.lon}&z=${Math.max(12, at.zoom || 0)}` : ''}`;
const hitUrl = (h: any) => (h.map && (h.whole || h.place) ? mapUrl(h.map, h.place) : h.whole ? `/library/${h.item_id}` : `/library/${h.item_id}?${h.path ? `path=${encodeURIComponent(h.path)}${h.kind === 'zim' && h.page ? `&page=${h.page}` : ''}` : `page=${h.page}`}`);

/** Loads the shelf, and keeps it fresh while something is downloading or being read. */
function useShelf() {
  const lib = useLibrary();
  const active = !!lib?.items.some(working);
  useEffect(() => { loadLibrary(); }, []);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => { if (!document.hidden) loadLibrary(); }, 2000);
    return () => clearInterval(t);
  }, [active]);
  return lib;
}

const act = async (path: string, body: any = {}) => { try { await api(path, { body }); await loadLibrary(); return true; } catch (e) { toastError(e); return false; } };

async function removeItem(i: any) {
  const partial = !i.kind;
  if (!(await confirmDialog(partial ? `Stop downloading “${i.title}”?` : `Delete “${i.title}”?`, { danger: true, ok: partial ? 'Stop and delete' : 'Delete', detail: `${i.received ? `The ${sizeLabel(i.received)} file is` : 'It is'} removed from the server for everyone${i.map ? ', and from Offline maps' : ''}. This cannot be undone.` }))) return false;
  try { await api(`/library/${i.id}`, { method: 'DELETE' }); await loadLibrary(); toast(partial ? 'Download removed' : 'Deleted'); return true; } catch (e) { toastError(e); return false; }
}

function Cover({ i }: { i: any }) {
  const [bad, setBad] = useState(false);
  return (
    <div className={`lib-cover ${i.kind === 'zim' ? 'square' : ''}`} aria-hidden="true">
      {i.cover && !bad ? <img src={`${BASE}/api/library/${i.id}/cover`} alt="" loading="lazy" onError={() => setBad(true)} /> : kindOf(i).icon}
    </div>
  );
}

function Hits({ hits, one, onPick }: { hits: any[] | null; one?: boolean; onPick: (h: any) => void }) {
  if (!hits) return null;
  if (!hits.length) return <div className="small muted" style={{ padding: '8px 2px' }}>Nothing matches. Try other or fewer words.</div>;
  return (
    <div className="card flush">
      {hits.map((h, k) => (
        <button key={k} className="toc-row hit-row" onClick={() => onPick(h)}>
          {!one && <span aria-hidden="true">{kindOf(h).icon}</span>}
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="small strong">{h.title}</div>
            {!one && !h.whole && <div className="tiny muted">{h.item}</div>}
            {h.snippet && <div className="tiny muted lib-about" dangerouslySetInnerHTML={mark(h.snippet)} />}
          </div>
        </button>
      ))}
    </div>
  );
}

function useSearch(q: string, id?: number) {
  const [hits, setHits] = useState<any[] | null>(null);
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); setLooking(false); return; }
    let dead = false;
    setLooking(true);
    const t = setTimeout(async () => {
      try { const r = await api(`/library/search?q=${encodeURIComponent(q)}${id ? `&id=${id}` : ''}`); if (!dead) setHits(r); } catch (e) { if (!dead) toastError(e); } finally { if (!dead) setLooking(false); }
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [q, id]);
  return { hits, looking };
}

export default function Library() {
  const lib = useShelf();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [add, setAdd] = useState<null | Tab>(null);
  const { hits, looking } = useSearch(q);
  const items = lib?.items || [];
  const loading = items.filter((i) => !i.kind);
  const shelf = items.filter((i) => i.kind);
  const cats = [...new Set(shelf.map((i) => i.category || 'Other'))].sort();
  const shown = shelf.filter((i) => !cat || (cat === '*' ? i.favorite : (i.category || 'Other') === cat)).sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title));
  const used = items.reduce((n, i) => n + (i.received || 0), 0);
  usePageContext(`Library (${shelf.length} items: ${shelf.slice(0, 20).map((i) => i.title).join(', ')})`);
  return (
    <div className="page">
      <PageHead title="Library" sub="Books, guides and offline encyclopedias, stored on your server and readable without internet. Manuals of the things you own have their own page."
        actions={<>
          <button className="btn primary" onClick={() => setAdd('ideas')}><Plus size={16} /> Add</button>
          <button className="btn" onClick={() => setAdd('upload')}><Upload size={16} /> Upload</button>
        </>} />

      {loading.length > 0 && (
        <div className="card flush" style={{ marginBottom: 16 }}>
          {loading.map((i) => <DownloadRow key={i.id} i={i} />)}
        </div>
      )}

      {shelf.length > 0 && (
        <div className="col" style={{ gap: 10, marginBottom: 16 }}>
          <div className="search" style={{ maxWidth: 560 }}>
            {looking ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in everything (e.g. water purification)" aria-label="Search the library" />
          </div>
          <Hits hits={hits} onPick={(h) => nav(hitUrl(h))} />
          {!hits && (cats.length > 1 || shelf.some((i) => i.favorite)) && (
            <div className="chips">
              <button className={`chip ${!cat ? 'on' : ''}`} onClick={() => setCat('')}>All <span className="n">{shelf.length}</span></button>
              {shelf.some((i) => i.favorite) && <button className={`chip ${cat === '*' ? 'on' : ''}`} onClick={() => setCat('*')}><Star size={13} /> Favorites</button>}
              {cats.map((c) => <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c} <span className="n">{shelf.filter((i) => (i.category || 'Other') === c).length}</span></button>)}
            </div>
          )}
        </div>
      )}

      {!hits && shelf.length > 0 && <div className="lib-grid">{shown.map((i) => <ItemCard key={i.id} i={i} />)}</div>}
      {lib && !items.length && (
        <Empty icon={<LibraryIcon size={22} />} title="Your library is empty"
          text="Download a medical encyclopedia, repair guides, a few good books or all of Wikipedia while you have internet, or upload your own PDF, EPUB and Kiwix (.zim) files."
          action={<button className="btn primary" onClick={() => setAdd('ideas')}><Plus size={16} /> See suggestions</button>} />
      )}
      {items.length > 0 && <p className="tiny muted mt-16">{sizeLabel(used)} used{lib?.free != null ? ` · ${sizeLabel(lib.free)} free on the server` : ''}</p>}
      {add && <AddModal tab={add} items={items} free={lib?.free ?? null} onClose={() => setAdd(null)} />}
    </div>
  );
}

function DownloadRow({ i }: { i: any }) {
  const pct = i.size ? i.received / i.size : 0;
  return (
    <div className="item-row" style={{ alignItems: 'center', gap: 10 }}>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="small strong ellipsis">{i.title}</div>
        <div className="tiny muted">
          {i.status === 'queued' ? 'Waiting for its turn' : i.status === 'paused' ? 'Paused' : i.status === 'error' ? <span style={{ color: 'var(--red)' }}>{i.error || 'Stopped'}</span> : 'Downloading'}
          {i.received > 0 && ` · ${sizeLabel(i.received)}`}{i.size ? `${i.received ? ' of' : ' ·'} ${sizeLabel(i.size)}` : ''}{i.size && i.received ? ` · ${Math.floor(pct * 100)}%` : ''}
        </div>
        {i.size > 0 && i.received > 0 && <div style={{ marginTop: 6 }}><Bar value={pct} thin /></div>}
      </div>
      {busy(i)
        ? <button className="icon-btn" onClick={() => act(`/library/${i.id}/pause`)} aria-label={`Pause ${i.title}`} title="Pause"><Pause size={16} /></button>
        : i.source_url && <button className="icon-btn" onClick={() => act(`/library/${i.id}/resume`)} aria-label={`Resume ${i.title}`} title="Resume"><Play size={16} /></button>}
      <button className="icon-btn danger" onClick={() => removeItem(i)} aria-label={`Delete ${i.title}`} title="Stop and delete"><Trash2 size={16} /></button>
    </div>
  );
}

function ItemCard({ i }: { i: any }) {
  const card = (
    <Link to={i.map ? mapUrl(i.map) : `/library/${i.id}`} className="card lib-card">
      <Cover i={i} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="strong">{i.favorite && <Star size={13} fill="currentColor" color="var(--yellow)" style={{ verticalAlign: -1, marginRight: 4 }} aria-label="Favorite" />}{i.title}</div>
        {i.author && <div className="tiny muted ellipsis">{i.author}</div>}
        {i.description && <div className="tiny muted lib-about" style={{ marginTop: 4 }}>{i.description}</div>}
        <div className="tiny muted" style={{ marginTop: 6 }}>
          {[kindOf(i).label, i.kind === 'zim' && i.pages && !i.map ? `${i.pages.toLocaleString()} ${i.docs ? 'files' : 'pages'}` : '', sizeLabel(i.size || 0), i.language].filter(Boolean).join(' · ')}
          {i.status === 'indexing' && <> · <Loader2 size={11} className="spin" /> reading</>}
        </div>
      </div>
    </Link>
  );
  if (!i.map) return card;
  return <div className="lib-map-card">{card}<Link to={`/library/${i.id}?details=1`} className="icon-btn" aria-label={`Details of ${i.title}`} title="Details: edit, download, delete"><Info size={16} /></Link></div>;
}

// ---------------------------------------------------------------- adding

type Tab = 'ideas' | 'kiwix' | 'link' | 'upload';
const LANGS = [['', 'Any language'], ['eng', 'English'], ['fra', 'Français'], ['spa', 'Español'], ['deu', 'Deutsch'], ['por', 'Português'], ['ita', 'Italiano'], ['nld', 'Nederlands'], ['pol', 'Polski'], ['rus', 'Русский'], ['ara', 'العربية'], ['zho', '中文'], ['hin', 'हिन्दी'], ['jpn', '日本語']];

function AddModal({ tab: first, items, free, onClose }: { tab: Tab; items: any[]; free: number | null; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>(first);
  return (
    <Modal title="Add to the library" onClose={onClose} size="wide">
      <div className="col" style={{ gap: 14 }}>
        <Seg<Tab> value={tab} onChange={setTab} options={[{ value: 'ideas', label: 'Suggestions' }, { value: 'kiwix', label: 'Kiwix catalog' }, { value: 'link', label: 'Web address' }, { value: 'upload', label: 'Upload' }]} />
        {tab === 'ideas' && <Ideas items={items} />}
        {tab === 'kiwix' && <KiwixSearch items={items} free={free} />}
        {tab === 'link' && <FromLink onDone={onClose} />}
        {tab === 'upload' && <UploadFiles onDone={onClose} />}
        {tab !== 'upload' && <p className="tiny muted" style={{ margin: 0 }}>The server downloads the file, so you can close this page. A download that stops continues where it was.{free != null ? ` ${sizeLabel(free)} free on the server.` : ''}</p>}
      </div>
    </Modal>
  );
}

function GetButton({ have, onGet, label }: { have: boolean; onGet: () => Promise<any>; label: string }) {
  const [wait, setWait] = useState(false);
  if (have) return <span className="badge green">In the library</span>;
  return <button className="btn sm" disabled={wait} aria-label={`Download ${label}`} onClick={async () => { setWait(true); try { await onGet(); } finally { setWait(false); } }}>{wait ? <Loader2 size={14} className="spin" /> : <Download size={14} />} Download</button>;
}

/** What to look at before downloading it: the body of POST /library/preview, and how to download it from there. */
type Look = { body: { suggestion: string } | { url: string; title?: string }; title: string; have: boolean; onGet: (title: string) => Promise<boolean> };

const PreviewButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="btn sm" aria-label={`Preview ${label}`} title="Look inside before downloading" onClick={onClick}><Eye size={14} /> Preview</button>
);

/** An item of the web in Ready's own reader, before it is downloaded: the server fetches only the pieces a page needs. */
function Preview({ look, onClose }: { look: Look; onClose: () => void }) {
  const [p, setP] = useState<any>(null);
  const [err, setErr] = useState('');
  const [at, setAt] = useState({ path: '', hash: '', page: 1 });
  useEffect(() => {
    let dead = false, id = '';
    const close = () => { if (id) api(`/library/preview/${id}`, { method: 'DELETE' }).catch(() => {}); };
    api('/library/preview', { body: look.body }).then((r) => {
      id = r.id;
      if (dead) return close();
      setAt({ path: r.main || 'page', hash: '', page: 1 });
      setP({ ...r, preview: true });
    }).catch((e) => { if (!dead) setErr(e.message); });
    return () => { dead = true; close(); };
  }, []);
  const go = useCallback((path: string, hash = '', page = 1) => setAt({ path, hash, page: page || 1 }), []);
  const file = p && `${BASE}/api/library/preview/${p.id}/file`;
  return (
    <Modal title={look.title || p?.title || 'Preview'} onClose={onClose} size="wide" footer={<>
      <button className="btn ghost" onClick={onClose}>Close</button>
      <GetButton have={look.have} label={look.title || 'this file'} onGet={async () => { if (await look.onGet(p?.title || '')) onClose(); }} />
    </>}>
      <div className="col lib-preview" style={{ gap: 10 }}>
        {err && <div className="card small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} /> {err}</div>}
        {!p && !err && <div className="card small"><Loader2 size={14} className="spin" /> Opening it on its site. A large archive can take a few seconds.</div>}
        {p && <>
          <p className="tiny muted" style={{ margin: 0 }}>Preview, read from the internet: nothing is saved yet. {[kindOf(p).label, p.pages ? `${p.pages.toLocaleString()} ${p.docs ? 'files' : p.kind === 'epub' ? 'chapters' : 'pages'}` : '', sizeLabel(p.size), p.date].filter(Boolean).join(' · ')}</p>
          {p.kind === 'pdf' && <PdfViewer url={file} page={at.page} onPage={(page) => setAt({ ...at, page })} />}
          {p.kind === 'image' && <PhotoLink src={file} alt={p.title} className="doc-photo"><img src={file} alt={p.title} /></PhotoLink>}
          {p.kind === 'media' && (/^audio/.test(p.mime) ? <audio controls src={file} style={{ width: '100%' }} /> : <video controls src={file} style={{ width: '100%', maxHeight: '60vh', background: '#000' }} />)}
          {['zim', 'epub', 'html', 'text'].includes(p.kind) && <Reader item={p} spine={p.spine || undefined} path={at.path} hash={at.hash} pdfPage={at.page} onPath={go} />}
          {p.kind === 'zim' && <Browse base={`/library/preview/${p.id}`} onPick={go} />}
        </>}
      </div>
    </Modal>
  );
}

function Ideas({ items }: { items: any[] }) {
  const [cat, setCat] = useState('');
  const all = SUGGESTIONS as any[];
  const cats = LIBRARY_CATEGORIES.filter((c: string) => all.some((s) => s.category === c));
  const [look, setLook] = useState<any>(null);
  const have = (s: any) => items.some((i) => i.title === s.title || (s.url && i.source_url === s.url));
  const get = async (s: any) => {
    if (s.mb > 10_000 && !(await confirmDialog(`Download “${s.title}”?`, { ok: 'Download', detail: `It takes about ${sizeLabel(s.mb * 1e6)}, and the download can last many hours.` }))) return false;
    const ok = await act('/library/download', { suggestion: s.key });
    if (ok) toast(`Downloading ${s.title}`);
    return ok;
  };
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="chips">
        <button className={`chip ${!cat ? 'on' : ''}`} onClick={() => setCat('')}>All</button>
        {cats.map((c: string) => <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="card flush">
        {all.filter((s) => !cat || s.category === cat).map((s) => (
          <div key={s.key} className="item-row" style={{ alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 22 }} aria-hidden="true">{s.icon}</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="small strong">{s.title}</div>
              <div className="tiny muted">{s.about}{s.mb ? ` About ${sizeLabel(s.mb * 1e6)}.` : ''}</div>
            </div>
            <div className="lib-actions">
              {!have(s) && <PreviewButton label={s.title} onClick={() => setLook(s)} />}
              <GetButton label={s.title} have={have(s)} onGet={() => get(s)} />
            </div>
          </div>
        ))}
      </div>
      {look && <Preview look={{ body: { suggestion: look.key }, title: look.title, have: have(look), onGet: () => get(look) }} onClose={() => setLook(null)} />}
    </div>
  );
}

function KiwixSearch({ items, free }: { items: any[]; free: number | null }) {
  const [q, setQ] = useState('');
  const [lang, setLang] = useState(() => ({ en: 'eng', fr: 'fra', es: 'spa', de: 'deu', pt: 'por', it: 'ita' } as Record<string, string>)[navigator.language.slice(0, 2)] || '');
  const [r, setR] = useState<{ total: number; items: any[] } | null>(null);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(false);
  const [look, setLook] = useState<any>(null);
  const have = (b: any) => items.some((i) => i.source_url === b.url);
  const get = async (b: any) => {
    const ok = await act('/library/download', { url: b.url, title: b.title, description: b.about, language: b.lang, size: b.size, category: 'Reference' });
    if (ok) toast(`Downloading ${b.title}`);
    return ok;
  };
  const run = useRef(0);
  const load = async (start: number) => {
    const me = ++run.current;
    setWait(true); setErr('');
    try {
      const x = await api(`/library/kiwix?q=${encodeURIComponent(q)}&lang=${lang}&start=${start}`);
      if (me === run.current) setR((old) => (start && old ? { total: x.total, items: [...old.items, ...x.items] } : x));
    } catch (e: any) { if (me === run.current) setErr(e.message); } finally { if (me === run.current) setWait(false); }
  };
  useEffect(() => { const t = setTimeout(() => load(0), 350); return () => clearTimeout(t); }, [q, lang]);
  return (
    <div className="col" style={{ gap: 10 }}>
      <p className="small muted" style={{ margin: 0 }}>Kiwix publishes whole websites as single files. Ready opens them itself: no Kiwix app or server is needed.</p>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="search grow" style={{ minWidth: 200 }}>
          {wait ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the catalog (e.g. medicine, repair)" aria-label="Search the Kiwix catalog" />
        </div>
        <select className="input" style={{ width: 'auto' }} value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      {err && <div className="card small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} /> {err}</div>}
      {r && !r.items.length && !err && <div className="small muted">Nothing in the catalog matches.</div>}
      {r && r.items.length > 0 && (
        <div className="card flush">
          {r.items.map((b) => (
            <div key={b.url} className="item-row" style={{ alignItems: 'center', gap: 12 }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="small strong">{b.title}</div>
                <div className="tiny muted">{b.about}</div>
                <div className="tiny muted">{[b.size ? sizeLabel(b.size) : '', b.articles ? `${b.articles.toLocaleString()} pages` : '', b.lang, ({ mini: 'introductions only', nopic: 'without pictures', maxi: 'complete' } as Record<string, string>)[b.flavour] || b.flavour, b.updated].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="lib-actions">
                {!have(b) && <PreviewButton label={b.title} onClick={() => setLook(b)} />}
                {free != null && b.size > free ? <span className="badge yellow">Too large for the disk</span> : <GetButton label={b.title} have={have(b)} onGet={() => get(b)} />}
              </div>
            </div>
          ))}
        </div>
      )}
      {r && r.items.length < r.total && r.items.length > 0 && <button className="btn" onClick={() => load(r.items.length)} disabled={wait}>Show more</button>}
      {look && <Preview look={{ body: { url: look.url, title: look.title }, title: look.title, have: have(look), onGet: () => get(look) }} onClose={() => setLook(null)} />}
    </div>
  );
}

const CategoryField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <label className="field"><span className="label">Category</span>
    <SuggestInput options={LIBRARY_CATEGORIES.map((c: string) => ({ value: c }))} value={value} onValue={onChange} placeholder="e.g. Medical" />
  </label>
);

function FromLink({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [look, setLook] = useState(false);
  const get = async (found = '') => { const ok = await act('/library/download', { url, title: title.trim() || found, category }); if (ok) toast('Download started'); return ok; };
  return (<>
    <form className="col" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); if (await get()) onDone(); }}>
      <label className="field"><span className="label">Address of the file</span><input className="input" type="url" required autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/guide.pdf" /></label>
      <p className="tiny muted" style={{ margin: 0 }}>The link to the file itself (PDF, EPUB, ZIM, text…), not to the page that shows it.</p>
      <label className="field"><span className="label">Title (optional)</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <CategoryField value={category} onChange={setCategory} />
      <div className="row" style={{ gap: 8 }}>
        <button className="btn primary" disabled={!url.trim()}><Link2 size={16} /> Download</button>
        <button type="button" className="btn" disabled={!url.trim()} onClick={() => setLook(true)}><Eye size={16} /> Preview</button>
      </div>
    </form>
    {look && <Preview look={{ body: { url, title }, title, have: false, onGet: async (found) => { const ok = await get(found); if (ok) onDone(); return ok; } }} onClose={() => setLook(false)} />}
  </>);
}

function UploadFiles({ onDone }: { onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState('');
  const [now, setNow] = useState<{ name: string; p: number; n: number; of: number } | null>(null);
  const send = async (list: File[]) => {
    let ok = 0;
    for (const [k, f] of list.entries()) {
      try {
        const it = await uploadInPieces('/library/uploads', f, (p) => setNow({ name: f.name, p, n: k + 1, of: list.length }));
        if (category.trim()) await api(`/library/${it.id}`, { method: 'PATCH', body: { category } });
        ok++;
      } catch (e: any) { toast(`${f.name}: ${e.message}`, { kind: 'error', ms: 7000 }); }
    }
    setNow(null);
    await loadLibrary();
    if (ok) { toast(ok === 1 ? 'Added to the library' : `${ok} files added to the library`); if (ok === list.length) onDone(); }
  };
  return (
    <div className="col" style={{ gap: 12 }}>
      <CategoryField value={category} onChange={setCategory} />
      <input ref={ref} type="file" multiple hidden onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; if (l.length) send(l); }} />
      <button className={`photo-box ${now ? '' : 'clickable'}`} disabled={!!now} onClick={() => ref.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const l = [...e.dataTransfer.files]; if (l.length && !now) send(l); }}>
        {now ? <><Loader2 size={20} className="spin" /><div className="small">{now.name}{now.of > 1 ? ` (${now.n} of ${now.of})` : ''} · {Math.round(now.p * 100)}%</div><div style={{ width: '100%' }}><Bar value={now.p} thin /></div><div className="tiny">Keep this page open until it is done.</div></>
          : <><Upload size={20} /><div className="strong">Choose files or drop them here</div><div className="tiny">PDF, EPUB, Kiwix (.zim), text, web pages, pictures, audio and video open in Ready, and maps (.mbtiles, .pmtiles, GeoPDF) on Offline maps. Other files are kept for download.</div></>}
      </button>
    </div>
  );
}

function EditModal({ item, onClose }: { item: any; onClose: () => void }) {
  const [d, setD] = useState<Record<string, string>>(() => Object.fromEntries(['title', 'author', 'category', 'language', 'description', 'notes'].map((k) => [k, item[k] || ''])));
  const f = (k: string) => ({ value: d[k], onChange: (e: any) => setD({ ...d, [k]: e.target.value }) });
  const save = async () => { try { await api(`/library/${item.id}`, { method: 'PATCH', body: d }); await loadLibrary(); onClose(); } catch (e) { toastError(e); } };
  return (
    <Modal title="Edit details" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="col" style={{ gap: 12 }}>
        <label className="field"><span className="label">Title</span><input className="input" {...f('title')} /></label>
        <label className="field"><span className="label">Author or publisher</span><input className="input" {...f('author')} /></label>
        <CategoryField value={d.category} onChange={(v) => setD({ ...d, category: v })} />
        <label className="field"><span className="label">Language</span><input className="input" {...f('language')} /></label>
        <label className="field"><span className="label">About</span><textarea className="input" rows={3} {...f('description')} /></label>
        <label className="field"><span className="label">Your notes</span><textarea className="input" rows={3} {...f('notes')} /></label>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- reading

/** Where each item was left, on this device. */
const POS = 'ready-library-pos';
const readPos = (id: number): any => { try { return JSON.parse(localStorage.getItem(POS) || '{}')[id] || null; } catch { return null; } };
const savePos = (id: number, v: any) => { try { const all = JSON.parse(localStorage.getItem(POS) || '{}'); all[id] = v; localStorage.setItem(POS, JSON.stringify(all)); } catch {} };

export function LibraryDetail() {
  const id = Number(useParams().id);
  const lib = useShelf();
  const row = lib?.items.find((i) => i.id === id);
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [detail, setDetail] = useState<any>(null);
  const [edit, setEdit] = useState(false);
  const [q, setQ] = useState('');
  const { hits, looking } = useSearch(q, id);
  useEffect(() => { setDetail(null); setQ(''); }, [id]);
  useEffect(() => { let dead = false; if (row?.kind) api(`/library/${id}`).then((d) => { if (!dead) setDetail(d); }).catch(() => {}); return () => { dead = true; }; }, [id, row?.kind, row?.status]);

  const start = useMemo(() => readPos(id), [id]);
  const page = Math.max(1, Number(params.get('page')) || start?.page || 1);
  const path = params.get('path') || start?.path || row?.main || '';
  const hash = params.get('at') || '';
  const goPage = (p: number) => { savePos(id, { page: p }); setParams({ page: String(p) }, { replace: true }); };
  const goPath = useCallback((p: string, at = '', pdfPage = 0) => { savePos(id, { path: p }); setParams({ path: p, ...(at ? { at } : {}), ...(pdfPage ? { page: String(pdfPage) } : {}) }, { replace: true }); }, [id]);
  usePageContext(row ? `Library item "${row.title}" (library id ${id}, ${kindOf(row).label}), looking at ${row.kind === 'zim' || row.kind === 'epub' ? `"${path}"` : `page ${page}`}` : 'Library');

  if (!row) return <div className="page">{lib && <Empty icon={<LibraryIcon size={22} />} title="Not in the library" action={<Link className="btn" to="/library">Library</Link>} />}</div>;
  // A map opens on Offline maps. Its details stay here, and so do the pages of a PDF.
  if (row.map && !params.get('details') && !(row.kind === 'pdf' && params.get('page'))) return <Navigate replace to={mapUrl(row.map)} />;
  const mapFile = row.map && row.kind !== 'pdf';
  const framed = row.kind === 'zim' || row.kind === 'epub';
  const searchable = row.kind === 'zim' || row.fulltext === 'ready';
  const pick = (h: any) => (h.map && h.place ? nav(hitUrl(h)) : h.path ? goPath(h.path, '', row.kind === 'zim' ? h.page : 0) : goPage(h.page || 1));
  const toc: any[] = detail?.toc || [];
  return (
    <div className="page">
      <PageHead back={{ to: '/library', label: 'Library' }} title={row.title} sub={[row.author, kindOf(row).label, row.size ? sizeLabel(row.size) : '', row.date].filter(Boolean).join(' · ')}
        actions={<>
          {row.map && <Link className="btn primary" to={mapUrl(row.map)}><MapIcon size={16} /> Open on the map</Link>}
          <button className="btn" onClick={async () => { try { await api(`/library/${id}`, { method: 'PATCH', body: { favorite: !row.favorite } }); loadLibrary(); } catch (e) { toastError(e); } }} aria-pressed={row.favorite}><Star size={16} fill={row.favorite ? 'currentColor' : 'none'} /><span className="btn-label">Favorite</span></button>
          {searchable && <button className="btn" onClick={() => setAiOpen(true)} title="Ask the assistant about it"><Sparkles size={16} /><span className="btn-label">Ask</span></button>}
          <button className="btn" onClick={() => setEdit(true)}><Pencil size={16} /><span className="btn-label">Edit</span></button>
          {row.kind && <a className="btn" href={fileUrl(id, true)} download><Download size={16} /><span className="btn-label">Download</span></a>}
          <button className="btn danger" onClick={async () => { if (await removeItem(row)) nav('/library'); }} aria-label="Delete"><Trash2 size={16} /></button>
        </>} />
      {!row.kind ? <div className="card flush"><DownloadRow i={row} /></div> : (
        <div className="manual-layout">
          <div className="col" style={{ gap: 12, minWidth: 0 }}>
            {row.error && <div className="card small"><AlertTriangle size={14} /> {row.error}</div>}
            {row.status === 'indexing' && <div className="card small"><Loader2 size={14} className="spin" /> Reading its text so it can be searched…</div>}
            {searchable && (
              <div className="col" style={{ gap: 6 }}>
                <div className="search">
                  {looking ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
                  <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={mapFile ? 'Search its places' : row.kind === 'zim' && row.fulltext !== 'ready' ? 'Search page titles' : 'Search inside'} aria-label="Search inside" />
                </div>
                <Hits one hits={hits} onPick={pick} />
              </div>
            )}
            {row.kind === 'zim' && !row.map && <FullText i={row} />}
            {toc.length > 0 && (
              <div className="card flush manual-toc">
                <div className="small strong" style={{ padding: '10px 14px 6px' }}>Contents</div>
                {toc.map((t, k) => (
                  <button key={k} className={`toc-row ${t.path ? (t.path === path && (t.hash || '') === hash ? 'on' : '') : t.page === page ? 'on' : ''}`} disabled={!t.path && !t.page} style={{ paddingLeft: 14 + (Math.min(4, t.level || 1) - 1) * 14 }}
                    onClick={() => (t.path ? goPath(t.path, t.hash) : goPage(t.page))}>
                    <span className="grow ellipsis">{t.title}</span>{t.page && <span className="tiny muted">{t.page}</span>}
                  </button>
                ))}
              </div>
            )}
            {row.kind === 'zim' && !row.map && <Browse base={`/library/${id}`} onPick={goPath} />}
            {(row.description || row.notes || row.source_url) && (
              <div className="card small col" style={{ gap: 8 }}>
                {row.description && <div className="muted">{row.description}</div>}
                {row.notes && <div style={{ whiteSpace: 'pre-wrap' }}>{row.notes}</div>}
                {row.source_url && /^https?:\/\//.test(row.source_url) && <a className="tiny muted ellipsis" href={row.source_url} target="_blank" rel="noreferrer noopener">Source: {row.source_url}</a>}
              </div>
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            {mapFile && <Empty icon={<MapIcon size={22} />} title="This is a map" text="It is on Offline maps, with your places, your position and the route planner. It works without internet." action={<Link className="btn primary" to={mapUrl(row.map)}>Open on the map</Link>} />}
            {row.kind === 'pdf' && <PdfViewer url={fileUrl(id)} page={page} onPage={goPage} />}
            {framed && !row.map && path && <Reader key={id} item={row} spine={detail?.spine} path={path} hash={hash} pdfPage={Number(params.get('page')) || 1} onPath={goPath} />}
            {row.kind === 'html' && <Reader key={id} item={row} path="index.html" hash="" onPath={() => {}} />}
            {row.kind === 'text' && <TextView id={id} ready={row.status === 'ready'} page={params.get('page') ? page : 0} />}
            {row.kind === 'image' && <PhotoLink className="doc-photo card flush" src={fileUrl(id)} alt={row.title}><img src={fileUrl(id)} alt={row.title} /></PhotoLink>}
            {row.kind === 'media' && (/^audio/.test(row.mime) ? <audio controls src={fileUrl(id)} style={{ width: '100%' }} /> : <video controls src={fileUrl(id)} style={{ width: '100%', maxHeight: '80vh', borderRadius: 12, background: '#000' }} />)}
            {row.kind === 'other' && <Empty icon={<Download size={22} />} title="Ready cannot open this kind of file" text="It is kept safe here. Download it to open it in another app." action={<a className="btn primary" href={fileUrl(id, true)} download>Download</a>} />}
          </div>
        </div>
      )}
      {edit && <EditModal item={row} onClose={() => setEdit(false)} />}
    </div>
  );
}

function FullText({ i }: { i: any }) {
  if (i.fulltext === 'ready') return null;
  if (i.fulltext === 'queued' || i.fulltext === 'building') return (
    <div className="card small col" style={{ gap: 8 }}>
      <div><Loader2 size={14} className="spin" /> {i.fulltext === 'queued' ? 'Waiting to read the pages…' : `Reading the pages so their text can be searched… ${Math.round((i.progress || 0) * 100)}%`}</div>
      <Bar value={i.progress || 0} thin />
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => act(`/library/${i.id}/fulltext`, { on: false })}>Stop</button>
    </div>
  );
  return (
    <div className="card small col" style={{ gap: 8 }}>
      <div>Search finds page titles only. Ready can also read the text of its {i.pages?.toLocaleString()} pages; this can take a while for a very large archive, and up to {sizeLabel(i.size)} more disk space.</div>
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => act(`/library/${i.id}/fulltext`, { on: true })}>Make the text searchable</button>
    </div>
  );
}

function Browse({ base, onPick }: { base: string; onPick: (p: string) => void }) {
  const [r, setR] = useState<any>(null);
  const [open, setOpen] = useState(false);
  const load = async (qs: string, more = false) => { try { const x = await api(`${base}/titles?limit=60&${qs}`); setR((o: any) => (more && o ? { ...x, items: [...o.items, ...x.items] } : x)); } catch (e) { toastError(e); } };
  return (
    <div className="card flush manual-toc">
      <button className="toc-row" style={{ borderTop: 0 }} aria-expanded={open} onClick={() => { setOpen(!open); if (!r) load(''); }}><span className="grow strong">All pages, A to Z</span><ChevronRight size={15} style={{ transform: open ? 'rotate(90deg)' : undefined }} /></button>
      {open && <>
        <div className="lib-letters">{'0ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => <button key={l} onClick={() => load(`from=${l}`)}>{l === '0' ? '0–9' : l}</button>)}</div>
        <div style={{ maxHeight: 360, overflowY: 'auto' }}>
          {r?.items.map((p: any) => <button key={p.path} className="toc-row" onClick={() => onPick(p.path)}><span className="grow ellipsis">{p.title}</span></button>)}
          {r?.next != null && <button className="toc-row" style={{ color: 'var(--accent)' }} onClick={() => load(`offset=${r.next}`, true)}>Show more</button>}
        </div>
      </>}
    </div>
  );
}

function TextView({ id, ready, page }: { id: number; ready: boolean; page: number }) {
  const [pages, setPages] = useState<any[] | null>(null);
  useEffect(() => { if (ready) api(`/library/${id}/text`).then((r) => setPages(r.pages)).catch(toastError); }, [id, ready]);
  useEffect(() => { if (page && pages) document.getElementById(`lib-page-${page}`)?.scrollIntoView({ block: 'start' }); }, [page, pages]);
  if (!pages) return <div className="card muted">Loading…</div>;
  return <div className="card"><ZoomText>{pages.length ? pages.map((p) => <span key={p.page} id={`lib-page-${p.page}`}>{p.text}</span>) : 'This file is too large to show here. Download it to read it.'}</ZoomText></div>;
}

const ZOOM = 'ready-library-zoom', DARK = 'ready-library-dark';

/**
 * Shows pages of a book or archive in a frame that cannot run scripts. The frame navigates by itself when a link is
 * tapped; this component follows it (the page is same-origin) to keep the address, the back button and the settings right.
 */
function Reader({ item, spine, path, hash, pdfPage = 1, onPath }: { item: any; spine?: string[]; path: string; hash: string; pdfPage?: number; onPath: (p: string, at?: string, pdfPage?: number) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const at = useRef(''); // the path the frame shows
  const back = useRef<string[]>([]);
  const goingBack = useRef(false);
  const [, redraw] = useState(0);
  const [title, setTitle] = useState('');
  const [full, setFull] = useState(false);
  const [pdf, setPdf] = useState('');
  const [zoom, setZoom] = useState(() => Number(localStorage.getItem(ZOOM)) || 1);
  const [dark, setDark] = useState(() => localStorage.getItem(DARK) === '1');
  const first = useRef(true);
  const prefix = `${BASE}/api/library/${item.preview ? 'preview/' : ''}${item.id}/content/`;
  const book = item.kind === 'epub';

  const look = useCallback(() => {
    const d = frame.current?.contentDocument;
    if (!d?.documentElement) return;
    if (d.body) (d.body.style as any).zoom = String(zoom);
    d.documentElement.style.filter = dark ? 'invert(1) hue-rotate(180deg)' : '';
    d.documentElement.style.background = '#fff';
    for (const el of d.querySelectorAll<HTMLElement>('img, video, svg image')) el.style.filter = dark ? 'invert(1) hue-rotate(180deg)' : '';
  }, [zoom, dark]);
  useEffect(() => { look(); localStorage.setItem(ZOOM, String(zoom)); localStorage.setItem(DARK, dark ? '1' : '0'); }, [look]);

  // The address asks for another page than the one shown: a search hit, the contents, the assistant.
  useEffect(() => {
    if (path + hash === at.current) return;
    const w = frame.current?.contentWindow;
    const url = `${location.origin}${prefix}${encodePath(path)}${hash}`;
    try { w!.location.replace(url); } catch { frame.current!.src = url; }
  }, [path, hash]);

  const onLoad = () => {
    const w = frame.current?.contentWindow, d = frame.current?.contentDocument;
    let p = '', h = '';
    try {
      if (!w || !d || !w.location.pathname.startsWith(prefix)) return;
      p = w.location.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/') + (w.location.search ? decodeURIComponent(w.location.search) : '');
      h = w.location.hash;
    } catch { return; }
    const before = at.current;
    const kind = d.querySelector('meta[name="ready-file"]')?.getAttribute('content');
    setPdf(kind === 'application/pdf' ? `${prefix}${encodePath(p)}?raw=1` : '');
    setTitle(d.title || '');
    look();
    if (first.current) { first.current = false; const s = readPos(item.id); if (s?.path === p && s.y && !h) w.scrollTo(0, s.y); }
    if (before && before !== p + h && !goingBack.current) back.current.push(before);
    goingBack.current = false;
    at.current = p + h;
    redraw((n) => n + 1);
    if (item.kind !== 'html' && p + h !== path + hash) onPath(p, h);
  };
  // Remembers how far down the page was read. Asked now and then: a frame without scripts sends no scroll events on some browsers.
  useEffect(() => {
    const t = setInterval(() => { try { const y = Math.round(frame.current!.contentWindow!.scrollY); const s = readPos(item.id); if (s?.path && at.current.startsWith(s.path) && s.y !== y) savePos(item.id, { ...s, y }); } catch {} }, 1500);
    return () => clearInterval(t);
  }, [item.id]);
  useEffect(() => { if (!full) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setFull(false); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [full]);

  const go = (p: string) => { const i = p.indexOf('#'); onPath(i < 0 ? p : p.slice(0, i), i < 0 ? '' : p.slice(i)); };
  const goBack = () => { const p = back.current.pop(); if (p) { goingBack.current = true; go(p); } };
  const k = spine ? spine.indexOf(path) : -1;
  return (
    <div className={`lib-reader ${full ? 'full' : ''}`}>
      <div className="lib-bar">
        {item.kind !== 'html' && <>
          <button className="icon-btn" onClick={goBack} disabled={!back.current.length} aria-label="Back to the previous page" title="Back"><ArrowLeft size={17} /></button>
          <button className="icon-btn" onClick={() => item.main && go(item.main)} aria-label="First page" title="First page"><Home size={17} /></button>
        </>}
        {book && <>
          <button className="icon-btn" onClick={() => go(spine![k - 1])} disabled={k < 1} aria-label="Previous chapter" title="Previous chapter"><ChevronLeft size={18} /></button>
          <button className="icon-btn" onClick={() => go(spine![k + 1])} disabled={k < 0 || k >= spine!.length - 1} aria-label="Next chapter" title="Next chapter"><ChevronRight size={18} /></button>
        </>}
        <div className="grow small ellipsis" style={{ padding: '0 6px' }}>{title}{book && k >= 0 && <span className="muted"> {title ? '· ' : ''}{k + 1} of {spine!.length}</span>}</div>
        <button className="icon-btn" onClick={() => setZoom(Math.max(0.6, +(zoom - 0.1).toFixed(1)))} aria-label="Smaller text" title="Smaller"><ZoomOut size={17} /></button>
        <button className="icon-btn" onClick={() => setZoom(Math.min(2.5, +(zoom + 0.1).toFixed(1)))} aria-label="Larger text" title="Larger"><ZoomIn size={17} /></button>
        <button className="icon-btn" onClick={() => setDark(!dark)} aria-pressed={dark} aria-label="Dark pages" title="Dark pages"><Contrast size={17} /></button>
        <button className="icon-btn" onClick={() => setFull(!full)} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen' : 'Full screen'}>{full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>
      </div>
      {pdf && <div className="lib-pdf"><PdfViewer url={pdf} page={pdfPage} onPage={(n) => onPath(path, '', n)} /></div>}
      <iframe ref={frame} title={item.title} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" onLoad={onLoad} style={pdf ? { display: 'none' } : undefined} />
    </div>
  );
}
