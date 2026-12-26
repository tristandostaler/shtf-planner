import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { BookOpen, Upload, QrCode, Sparkles, Search, Pencil, ExternalLink, Download, Loader2, AlertTriangle, RefreshCw, FileText, ChevronRight, ArrowUpRight, Receipt } from 'lucide-react';
import { useRows, useManualFiles, useStore, refresh } from '../lib/store';
import { api, BASE } from '../lib/api';
import { PageHead, Empty, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { PdfViewer } from '../components/PdfViewer';
import { decodeQr } from '../lib/qr';
import { askAssistant, setAiOpen, usePageContext } from '../App';
import { ITEM_LABEL, groupOf, groupWarranty, itemHref, useEquipmentGroups, type Group } from '../lib/equipment';
import { DocCard, DocsPanel, DocUploadButton, ItemPicker } from './EquipmentDocs';

const FIELDS = ['name', 'brand', 'model', 'item_collection', 'item_id', 'source_url', 'summary', 'notes'];
const md = (s: string) => DOMPurify.sanitize(marked.parse(s || '') as string);
const fileUrl = (id: number, download = false) => `${BASE}/api/manuals/${id}/file${download ? '?download=1' : ''}`;

/** The equipment record a manual belongs to, for a label and a link. */
function useItem(m: any) {
  const rows = useStore((s) => (m?.item_collection ? s.data[m.item_collection] : null));
  return m?.item_id && rows ? rows.find((r) => r.id === m.item_id) || null : null;
}

function StatusBadge({ f }: { f: any }) {
  if (!f) return <span className="badge">No PDF</span>;
  if (f.missing) return <span className="badge red">File missing</span>;
  if (f.status === 'pending' || f.status === 'indexing') return <span className="badge"><Loader2 size={11} className="spin" /> Reading…</span>;
  if (f.status === 'error') return <span className="badge red">Unreadable</span>;
  if (f.status === 'no_text') return <span className="badge yellow" title="A scan without a text layer: it can be viewed but not searched">Scan · not searchable</span>;
  return <span className="badge green">{f.pages} page{f.pages === 1 ? '' : 's'}</span>;
}

/** Streams one PDF to the server, which stores it, creates the manual and starts reading it. */
function uploadManual(file: File, onProgress: (f: number) => void): Promise<any> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${BASE}/api/manuals`);
    x.setRequestHeader('content-type', 'application/pdf');
    x.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => { let d: any = null; try { d = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(d) : reject(new Error(d?.error || `Upload failed (${x.status})`)); };
    x.onerror = () => reject(new Error('Upload failed: connection lost'));
    x.send(file);
  });
}

/** Picks a photo, finds the QR code in it and hands the link to the assistant. */
function useQrScan() {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const input = (
    <input ref={ref} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      setBusy(true);
      try {
        const code = await decodeQr(f);
        if (!code) { toast('No QR code found. Try again closer, with the code flat and in focus.', { kind: 'error', ms: 5000 }); return; }
        askAssistant(`I scanned a QR code on one of my pieces of equipment. It says: ${code}\n\nFind out what it leads to. If it is the product's manual or support page, find the user manual PDF and save it to my manuals, linked to the equipment if it is in my plan. Ask me if you need to know which model I have.`);
      } catch (x) { toastError(x); } finally { setBusy(false); }
    }} />
  );
  return { input, busy, open: () => ref.current?.click() };
}

function UploadButton({ label = 'Upload PDF', primary = false, onDone }: { label?: string; primary?: boolean; onDone?: (manuals: any[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const pick = async (files: FileList | null) => {
    const list = [...(files || [])];
    if (!list.length) return;
    const done: any[] = [];
    for (const [i, f] of list.entries()) {
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { toast(`${f.name} is not a PDF`, { kind: 'error' }); continue; }
      try {
        const r = await uploadManual(f, (x) => setProgress((i + x) / list.length));
        done.push(r.manual);
        toast(r.duplicate ? `${f.name} is already in your manuals` : `Added ${r.manual.name}`, { batch: r.batch });
      } catch (e) { toastError(e); }
    }
    setProgress(null);
    await refresh(['manuals']);
    if (done.length) onDone?.(done);
  };
  return (
    <>
      <input ref={ref} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <button className={`btn ${primary ? 'primary' : ''}`} onClick={() => ref.current?.click()} disabled={progress != null}>
        {progress != null ? <><Loader2 size={16} className="spin" /> {Math.round(progress * 100)}%</> : <><Upload size={16} /> {label}</>}
      </button>
    </>
  );
}

function SearchResults({ q, manualId, onPick }: { q: string; manualId?: number; onPick: (hit: any) => void }) {
  const [hits, setHits] = useState<any[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    const t = setTimeout(async () => {
      try { setHits((await api(`/manuals/search?docs=1&q=${encodeURIComponent(q)}${manualId ? `&manual_id=${manualId}` : ''}`)).hits); } catch (e) { toastError(e); }
    }, 250);
    return () => clearTimeout(t);
  }, [q, manualId]);
  if (!hits) return null;
  if (!hits.length) return <div className="small muted" style={{ padding: '8px 2px' }}>Nothing mentions that. Try other words, or ask the assistant.</div>;
  return (
    <div className="card flush">
      {hits.map((h, i) => (
        <button key={i} className="toc-row hit-row" onClick={() => onPick(h)}>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="small strong">{h.doc_id
              ? <><Receipt size={13} style={{ verticalAlign: -2 }} /> {h.doc}{h.kind === 'pdf' && ` · page ${h.page}`}</>
              : <>{manualId ? '' : `${h.manual} · `}page {h.page}</>}</div>
            <div className="tiny muted" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(h.snippet.replace(/[<>&]/g, (c: string) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!)).replace(/\*\*(.+?)\*\*/g, '<mark>$1</mark>')) }} />
          </div>
        </button>
      ))}
    </div>
  );
}

export default function Manuals() {
  const rows = useRows('manuals');
  const docs = useRows('equipment_docs');
  const groups = useEquipmentGroups();
  const files = useManualFiles();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const [params] = useSearchParams();
  const target = params.get('open');
  // Groups start folded; a link from elsewhere (?open=<group key>) unfolds its group, and a lone group is always open.
  const [open, setOpen] = useState<Set<string>>(() => new Set(target ? [target] : []));
  const toggle = (k: string) => setOpen((o) => { const n = new Set(o); n.has(k) ? n.delete(k) : n.add(k); return n; });
  useEffect(() => {
    if (!target) return;
    setOpen((o) => new Set(o).add(target));
    requestAnimationFrame(() => document.getElementById(`group-${target}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [target, groups.length > 0]);
  const qr = useQrScan();
  usePageContext(`Manuals (${rows.length} manuals, ${docs.length} receipts & warranties)`);
  const openDoc = (d: any[]) => { if (d.length === 1) nav(`/manuals/doc/${d[0].id}`); };
  return (
    <div className="page">
      {qr.input}
      <PageHead title="Manuals & warranties" sub="User manuals, receipts and warranties for your equipment, kept together: readable offline, searchable, and the assistant can answer from them."
        actions={<>
          <UploadButton primary onDone={(m) => { if (m.length === 1) nav(`/manuals/${m[0].id}`); }} />
          <DocUploadButton onDone={openDoc} />
          <button className="btn" onClick={qr.open} disabled={qr.busy}>{qr.busy ? <Loader2 size={16} className="spin" /> : <QrCode size={16} />} Scan QR code</button>
          <button className="btn" onClick={() => askAssistant('Find the user manuals for the equipment in my plan (generators, power stations, battery devices, vehicles and gear in my supplies) that have none yet, and save them to my manuals. Ask me when you are not sure which model I have.')}><Sparkles size={16} /> Find manuals</button>
        </>} />

      {rows.length + docs.length > 0 && (
        <div className="col" style={{ gap: 8, marginBottom: 16 }}>
          <div className="search" style={{ maxWidth: 520 }}>
            <Search size={16} />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search manuals, receipts and warranties (e.g. oil capacity)" aria-label="Search inside manuals, receipts and warranties" />
          </div>
          <SearchResults q={q} onPick={(h) => nav(h.doc_id ? `/manuals/doc/${h.doc_id}${h.page > 1 ? `?page=${h.page}` : ''}` : `/manuals/${h.manual_id}?page=${h.page}`)} />
        </div>
      )}

      {groups.length === 0 ? (
        <Empty icon={<BookOpen size={22} />} title="No manuals yet"
          text="Upload the PDF manuals of your generator, power station, radios, water filter or stove, scan the QR code on the device, or let the assistant find them online for the equipment in your plan. Keep their receipts and warranty papers here too: a photo, a PDF or a saved email."
          action={<UploadButton primary label="Upload a manual" onDone={(m) => { if (m.length === 1) nav(`/manuals/${m[0].id}`); }} />} />
      ) : (
        <div className="card flush equip-list">
          {groups.map((g) => <GroupSection key={g.key} g={g} files={files} open={groups.length === 1 || open.has(g.key)} onToggle={() => toggle(g.key)} onEdit={setEdit} onDoc={openDoc} />)}
        </div>
      )}
      {edit && <ManualForm record={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** One piece of equipment: a one-line summary that unfolds to its manuals, receipts and warranties. */
function GroupSection({ g, files, open, onToggle, onEdit, onDoc }: { g: Group; files: Record<number, any>; open: boolean; onToggle: () => void; onEdit: (m: any) => void; onDoc: (d: any[]) => void }) {
  const w = groupWarranty(g);
  const go = itemHref(g);
  const counts = [g.manuals.length && `${g.manuals.length} manual${g.manuals.length === 1 ? '' : 's'}`, g.docs.length && `${g.docs.length} receipt${g.docs.length === 1 ? '' : 's'} & warrant${g.docs.length === 1 ? 'y' : 'ies'}`].filter(Boolean).join(' · ');
  return (
    <section id={`group-${g.key}`} className={`equip-group ${open ? 'open' : ''}`}>
      <div className="equip-head">
        <button className="equip-toggle" onClick={onToggle} aria-expanded={open}>
          <ChevronRight size={16} className="chev" />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="strong ellipsis" style={{ display: 'block' }}>{g.title}</span>
            <span className="tiny muted">{[g.kind, counts].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
        {w && <span className={`badge ${w.cls} hide-mobile`}>{w.text}</span>}
        {go && <Link className="btn sm ghost" to={go.to} title={`Open ${g.title} in ${go.label}`}><ArrowUpRight size={14} /><span className="btn-label">{go.label}</span></Link>}
        {open && <DocUploadButton link={g.link} label={g.key === 'none' ? 'Add' : 'Add receipt or warranty'} small onDone={onDoc} />}
      </div>
      {open && (
        <div className="grid auto equip-body">
          {g.manuals.map((m) => <ManualCard key={m.id} m={m} f={m.file_id ? files[m.file_id] : null} onEdit={() => onEdit(m)} />)}
          {g.docs.map((d) => <DocCard key={d.id} d={d} />)}
        </div>
      )}
    </section>
  );
}

function ManualCard({ m, f, onEdit }: { m: any; f: any; onEdit: () => void }) {
  const first = String(m.summary || '').replace(/[#*_`>[\]]/g, '').split('\n').find((l) => l.trim()) || '';
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <div className="icon-tile" style={{ width: 38, height: 38, flexShrink: 0 }}><FileText size={18} /></div>
        <div className="grow" style={{ minWidth: 0 }}>
          <Link to={`/manuals/${m.id}`} className="strong" style={{ color: 'inherit' }}>{m.name}</Link>
          <div className="tiny muted ellipsis">{[m.brand, m.model].filter(Boolean).join(' · ') || 'Brand and model not set'}</div>
        </div>
        <button className="icon-btn" onClick={onEdit} aria-label={`Edit ${m.name}`}><Pencil size={15} /></button>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        <StatusBadge f={f} />
        {!m.summary && f?.status === 'ready' && <span className="badge">No summary yet</span>}
      </div>
      {first && <div className="small muted" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{first}</div>}
    </div>
  );
}

function ManualForm({ record, onClose }: { record: any; onClose: () => void }) {
  return (
    <RecordForm collection="manuals" record={record} fields={FIELDS} onClose={onClose}
      hints={{ item_collection: 'What kind of equipment this manual is for', item_id: 'The piece of equipment in your plan', summary: 'Markdown. The assistant can write this after reading the manual.' }}
      custom={{ item_id: (draft, set) => <ItemPicker draft={draft} set={set} /> }} />
  );
}

/** The manual's own contents: the household's table of contents if there is one, else the PDF's bookmarks. */
function Contents({ m, f, page, go }: { m: any; f: any; page: number; go: (p: number) => void }) {
  const toc: any[] = Array.isArray(m.toc) && m.toc.length ? m.toc : f?.outline || [];
  if (!toc.length) return null;
  const current = toc.reduce((best: any, t: any) => (t.page && t.page <= page && (!best || t.page >= best.page) ? t : best), null);
  return (
    <div className="card flush manual-toc">
      <div className="small strong" style={{ padding: '10px 14px 6px' }}>Contents</div>
      {toc.map((t, i) => (
        <button key={i} className={`toc-row ${t === current ? 'on' : ''}`} disabled={!t.page} onClick={() => t.page && go(t.page)}
          style={{ paddingLeft: 14 + (Math.min(4, t.level || 1) - 1) * 14 }}>
          <span className="grow ellipsis">{t.title}</span>
          {t.page && <span className="tiny muted">{t.page}</span>}
        </button>
      ))}
    </div>
  );
}

export function ManualDetail() {
  const { id } = useParams();
  const m = useRows('manuals').find((r) => r.id === Number(id));
  const files = useManualFiles();
  const f = m?.file_id ? files[m.file_id] : null;
  const item = useItem(m);
  const groups = useEquipmentGroups();
  const group = m ? groupOf(groups, 'manuals', m.id) : null;
  const itemLink = group ? itemHref(group) : null;
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const go = (p: number) => setParams(p > 1 ? { page: String(p) } : {}, { replace: true });
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(false);
  const loaded = useStore((s) => s.loaded);
  usePageContext(m ? `Manual "${m.name}" (manual id ${m.id}), looking at PDF page ${page}${f?.pages ? ` of ${f.pages}` : ''}` : 'Manuals');
  const summary = useMemo(() => (m?.summary ? md(m.summary) : ''), [m?.summary]);

  if (!m) return <div className="page">{loaded && <Empty icon={<BookOpen size={22} />} title="Manual not found" action={<Link className="btn" to="/manuals">All manuals</Link>} />}</div>;
  const ready = f?.status === 'ready';
  const reading = f && (f.status === 'pending' || f.status === 'indexing');
  const reindex = async () => { try { await api(`/manuals/${m.id}/reindex`, { body: {} }); refresh(['manuals']); } catch (e) { toastError(e); } };
  return (
    <div className="page">
      <PageHead back={{ to: '/manuals', label: 'Manuals & warranties' }} title={m.name}
        sub={<>{[m.brand, m.model].filter(Boolean).join(' · ')}{item && <>{m.brand || m.model ? ' · ' : ''}for {itemLink ? <Link to={itemLink.to} className="strong" style={{ color: 'var(--accent)' }} title={`Open in ${itemLink.label}`}>{item.name}</Link> : <strong>{item.name}</strong>} ({ITEM_LABEL[m.item_collection] || m.item_collection})</>}</>}
        actions={<>
          <button className="btn" onClick={() => setAiOpen(true)} disabled={!ready} title="Ask the assistant about this manual"><Sparkles size={16} /> Ask</button>
          <button className="btn" onClick={() => setEdit(true)}><Pencil size={16} /> Edit</button>
          {f && !f.missing && <a className="btn" href={fileUrl(m.id)} target="_blank" rel="noreferrer" title="Open in the browser's own PDF viewer"><ExternalLink size={16} /><span className="btn-label">Open</span></a>}
          {f && !f.missing && <a className="btn" href={fileUrl(m.id, true)} download title="Download the PDF"><Download size={16} /><span className="btn-label">Download</span></a>}
        </>} />

      <div className="manual-layout">
        <div className="col" style={{ gap: 12, minWidth: 0 }}>
          {!f && <div className="card small"><AlertTriangle size={14} /> This manual has no PDF yet. <UploadButton label="Upload a PDF" /></div>}
          {f?.missing && <div className="card small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} /> The PDF file is missing from the server (restored from a backup without its files?).</div>}
          {reading && <div className="card small"><Loader2 size={14} className="spin" /> Reading the PDF so it can be searched…</div>}
          {f?.status === 'error' && <div className="card small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} /> The PDF could not be read: {f.error} <button className="btn sm" onClick={reindex}><RefreshCw size={13} /> Try again</button></div>}
          {f?.status === 'no_text' && <div className="card small"><AlertTriangle size={14} /> This PDF is a scan without text, so it can be viewed but not searched or read by the assistant.</div>}

          {ready && !m.summary && (
            <div className="card col" style={{ gap: 8, borderColor: 'var(--accent)' }}>
              <div className="small"><Sparkles size={14} color="var(--accent)" style={{ verticalAlign: -2 }} /> Let the assistant read this manual: it fills in brand and model, links it to your equipment, and writes a summary{f.outline?.length ? '' : ' and a table of contents'}.</div>
              <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={() => askAssistant(`I added the manual "${m.name}" (manual id ${m.id}). Read it and complete its record: brand, model, the equipment in my plan it belongs to, a summary (key specs, maintenance schedule, safety warnings, troubleshooting, with page numbers)${f.outline?.length ? '' : ' and a table of contents'}. Ask me if anything is unclear.`)}>Read and summarize</button>
            </div>
          )}

          {ready && (
            <div className="col" style={{ gap: 6 }}>
              <div className="search">
                <Search size={16} />
                <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this manual" aria-label="Search this manual" />
              </div>
              <SearchResults q={q} manualId={m.id} onPick={(h) => go(h.page)} />
            </div>
          )}
          <Contents m={m} f={f} page={page} go={go} />
          {summary && <div className="card"><div className="small strong" style={{ marginBottom: 6 }}>Summary</div><div className="md small" dangerouslySetInnerHTML={{ __html: summary }} /></div>}
          {group && <DocsPanel docs={group.docs} link={group.link} />}
          {m.source_url && /^https?:\/\//.test(m.source_url) && <a className="tiny muted ellipsis" href={m.source_url} target="_blank" rel="noreferrer noopener">Source: {m.source_url}</a>}
        </div>
        <div style={{ minWidth: 0 }}>
          {f && !f.missing && <PdfViewer url={fileUrl(m.id)} page={page} onPage={go} />}
        </div>
      </div>
      {edit && <ManualForm record={m} onClose={() => setEdit(false)} />}
    </div>
  );
}
