// Receipts & warranties (equipment_docs): kept with the manuals, grouped by the equipment they belong to.
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Receipt, ShieldCheck, Mail, Image as ImageIcon, FileText, Upload, Loader2, Pencil, Sparkles, ExternalLink, Download, Link2, AlertTriangle, RefreshCw, Paperclip, BookOpen } from 'lucide-react';
import { useRows, useManualFiles, useStore, useSettings, refresh } from '../lib/store';
import { api, BASE } from '../lib/api';
import { Empty, PageHead, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { PdfViewer } from '../components/PdfViewer';
import { photoToDataUrl } from '../lib/photos';
import { fmtMoney } from '../lib/format';
import { ITEM_LABEL, groupOf, itemHref, useEquipmentGroups, warrantyBadge, type Link as DocLink } from '../lib/equipment';
import { askAssistant, usePageContext } from '../App';

const FIELDS = ['name', 'kind', 'item_collection', 'item_id', 'manual_id', 'purchase_date', 'store', 'price', 'order_number', 'serial_number', 'warranty_provider', 'warranty_until', 'coverage', 'claim_contact', 'details', 'notes'];
const ACCEPT = '.pdf,application/pdf,image/*,.heic,.heif,.eml,message/rfc822,.txt,text/plain,.html,.htm';
export const docFileUrl = (id: number, download = false) => `${BASE}/api/manuals/docs/${id}/file${download ? '?download=1' : ''}`;
const SHOWN_IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const fileKind = (f: any) => (!f ? null : f.mime === 'application/pdf' ? 'PDF' : String(f.mime).startsWith('image/') ? 'Photo' : f.mime === 'message/rfc822' ? 'Email' : 'Text');

export function DocIcon({ d, f, size = 18 }: { d: any; f?: any; size?: number }) {
  if (/warranty/i.test(d.kind || '')) return <ShieldCheck size={size} />;
  if (f?.mime === 'message/rfc822') return <Mail size={size} />;
  if (d.kind === 'Receipt') return <Receipt size={size} />;
  return String(f?.mime || '').startsWith('image/') ? <ImageIcon size={size} /> : <FileText size={size} />;
}

/** Streams one file to the server, which stores it and creates the record (or attaches it to `doc_id`). */
function uploadDoc(file: File, params: Record<string, any>, onProgress: (f: number) => void): Promise<any> {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${BASE}/api/manuals/docs${q ? `?${q}` : ''}`);
    x.setRequestHeader('content-type', file.type || 'application/octet-stream');
    x.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => { let d: any = null; try { d = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(d) : reject(new Error(d?.error || `Upload failed (${x.status})`)); };
    x.onerror = () => reject(new Error('Upload failed: connection lost'));
    x.send(file);
  });
}

/** Adds receipts / warranties from files (photos, PDFs, saved emails), linked to `link`. With `docId`, replaces that record's file. */
export function DocUploadButton({ link = {}, docId, label = 'Add receipt or warranty', primary = false, small = false, onDone }: {
  link?: DocLink; docId?: number; label?: string; primary?: boolean; small?: boolean; onDone?: (docs: any[]) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const pick = async (files: FileList | null) => {
    const list = [...(files || [])].slice(0, docId ? 1 : 20);
    if (!list.length) return;
    const done: any[] = [];
    for (const [i, f] of list.entries()) {
      try {
        const r = await uploadDoc(f, docId ? { doc_id: docId } : { ...link, kind: /warrant/i.test(f.name) ? 'Warranty' : undefined }, (x) => setProgress((i + x) / list.length));
        done.push(r.doc);
        toast(docId ? `Attached ${f.name}` : `Added ${r.doc.name}`, { batch: r.batch });
      } catch (e) { toastError(e); }
    }
    setProgress(null);
    await refresh(['equipment_docs']);
    if (done.length) onDone?.(done);
  };
  return (
    <>
      <input ref={ref} type="file" accept={ACCEPT} multiple={!docId} hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <button className={`btn ${primary ? 'primary' : ''} ${small ? 'sm' : ''}`} onClick={() => ref.current?.click()} disabled={progress != null} title="A photo, PDF, saved email (.eml) or text file">
        {progress != null ? <><Loader2 size={small ? 13 : 16} className="spin" /> {Math.round(progress * 100)}%</> : <>{docId ? <Paperclip size={small ? 13 : 16} /> : <Upload size={small ? 13 : 16} />} {label}</>}
      </button>
    </>
  );
}

function docLine(d: any, currency: string) {
  return [d.kind, d.purchase_date, d.store, d.price != null ? fmtMoney(d.price, currency) : ''].filter(Boolean).join(' · ');
}

/** A receipt / warranty as a card among the equipment's manuals. */
export function DocCard({ d }: { d: any }) {
  const files = useManualFiles();
  const settings = useSettings();
  const f = d.file_id ? files[d.file_id] : null;
  const w = warrantyBadge(d);
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <div className="icon-tile" style={{ width: 38, height: 38, flexShrink: 0 }}><DocIcon d={d} f={f} /></div>
        <div className="grow" style={{ minWidth: 0 }}>
          <Link to={`/manuals/doc/${d.id}`} className="strong" style={{ color: 'inherit' }}>{d.name}</Link>
          <div className="tiny muted ellipsis">{docLine(d, settings.currency)}</div>
        </div>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {w && <span className={`badge ${w.cls}`}>{w.text}</span>}
        <span className="badge">{f ? fileKind(f) : d.details ? 'Text only' : 'No file'}</span>
      </div>
    </div>
  );
}

/** Receipts and warranties of one piece of equipment, compact, for the manual's page. */
export function DocsPanel({ docs, link }: { docs: any[]; link: DocLink }) {
  const files = useManualFiles();
  return (
    <div className="card flush">
      <div className="row" style={{ padding: '10px 14px 6px', gap: 8 }}>
        <div className="small strong grow">Receipts & warranties</div>
        <DocUploadButton link={link} label="Add" small />
      </div>
      {!docs.length && <div className="tiny muted" style={{ padding: '0 14px 12px' }}>Keep the receipt, warranty card or extended-warranty email for this equipment here: a photo, a PDF or a saved email.</div>}
      {docs.map((d) => {
        const w = warrantyBadge(d);
        return (
          <Link key={d.id} to={`/manuals/doc/${d.id}`} className="toc-row" style={{ color: 'inherit', gap: 8 }}>
            <DocIcon d={d} f={d.file_id ? files[d.file_id] : null} size={15} />
            <span className="grow ellipsis small">{d.name}</span>
            {w && <span className={`badge ${w.cls}`}>{w.text.replace('Under warranty until', 'until')}</span>}
          </Link>
        );
      })}
    </div>
  );
}

/** Shared empty list: a store selector must not return a new array on every call, or React re-renders forever. */
const NO_ROWS: any[] = [];

/**
 * Manuals, receipts and warranties of one piece of equipment, as links, for its edit form (Supplies): each opens the
 * manual or document; receipts can be added from here.
 */
export function EquipmentLinksPanel({ groups, link, name }: { groups?: { manuals: any[]; docs: any[] }[]; link: DocLink; name: string }) {
  const files = useManualFiles();
  const manuals = (groups || []).flatMap((g) => g.manuals);
  const docs = (groups || []).flatMap((g) => g.docs);
  return (
    <div className="card flush mt-16">
      <div className="row" style={{ padding: '10px 14px 6px', gap: 8 }}>
        <div className="small strong grow">Manuals & warranties</div>
        <DocUploadButton link={link} label="Add receipt or warranty" small />
      </div>
      {!manuals.length && !docs.length && (
        <div className="tiny muted" style={{ padding: '0 14px 12px' }}>
          No manual, receipt or warranty for this item yet. Add a receipt or warranty here, or <button type="button" className="linkish" onClick={() => askAssistant(`Find the user manual for my "${name}" (${link.item_collection} id ${link.item_id}) and save it to my manuals, linked to it. Ask me if you need the exact model.`)}>ask the assistant to find its manual</button>.
        </div>
      )}
      {manuals.map((m) => (
        <Link key={`m${m.id}`} to={`/manuals/${m.id}`} className="toc-row" style={{ color: 'inherit', gap: 8 }}>
          <BookOpen size={15} />
          <span className="grow ellipsis small">{m.name}</span>
          <span className="badge blue">Manual</span>
        </Link>
      ))}
      {docs.map((d) => {
        const w = warrantyBadge(d);
        return (
          <Link key={`d${d.id}`} to={`/manuals/doc/${d.id}`} className="toc-row" style={{ color: 'inherit', gap: 8 }}>
            <DocIcon d={d} f={d.file_id ? files[d.file_id] : null} size={15} />
            <span className="grow ellipsis small">{d.name}</span>
            {w ? <span className={`badge ${w.cls}`}>{w.text.replace('Under warranty until', 'until')}</span> : <span className="badge">{d.kind || 'Receipt'}</span>}
          </Link>
        );
      })}
    </div>
  );
}

/** Choose the equipment record from the collection picked above. */
export function ItemPicker({ draft, set }: { draft: any; set: (k: string, v: any) => void }) {
  const rows = useStore((s) => (draft.item_collection ? s.data[draft.item_collection] : null)) || NO_ROWS;
  if (!draft.item_collection) return <div className="small muted">Pick what kind of equipment it is first.</div>;
  return (
    <select className="select" value={draft.item_id ?? ''} onChange={(e) => set('item_id', e.target.value ? Number(e.target.value) : null)}>
      <option value="">—</option>
      {rows.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select>
  );
}

function ManualPicker({ draft, set }: { draft: any; set: (k: string, v: any) => void }) {
  const manuals = useRows('manuals');
  return (
    <select className="select" value={draft.manual_id ?? ''} onChange={(e) => set('manual_id', e.target.value ? Number(e.target.value) : null)}>
      <option value="">—</option>
      {manuals.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
  );
}

export function DocForm({ record, onClose, onSaved }: { record: any; onClose: () => void; onSaved?: (row: any) => void }) {
  return (
    <RecordForm collection="equipment_docs" record={record} fields={FIELDS} onClose={onClose} onSaved={onSaved}
      title={record?.id ? undefined : 'New receipt or warranty'}
      hints={{
        item_collection: 'What kind of equipment this is for', item_id: 'The piece of equipment in your plan: its manuals show next to this',
        manual_id: 'Only needed when the equipment is not in your plan', warranty_until: 'Last day of cover; you get a reminder a month before',
        details: 'Paste the text of a confirmation email here if you have no file',
      }}
      custom={{ item_id: (draft, set) => <ItemPicker draft={draft} set={set} />, manual_id: (draft, set) => <ManualPicker draft={draft} set={set} /> }} />
  );
}

/** Shows the file: PDF pages, the photo, or the text of an email. */
function Preview({ d, f }: { d: any; f: any }) {
  const [params] = useSearchParams();
  const [page, setPage] = useState(Math.max(1, Number(params.get('page')) || 1)); // ?page= from a search result
  const [text, setText] = useState<string | null>(null);
  const textual = f && f.status === 'ready' && f.mime !== 'application/pdf';
  useEffect(() => {
    setText(null);
    if (!textual) return;
    api(`/manuals/docs/${d.id}/text`).then((r: any) => setText(r.text || '')).catch(() => setText(''));
  }, [d.id, d.file_id, textual]);
  if (!f) return d.details ? <div className="card"><div className="small strong" style={{ marginBottom: 6 }}>Text</div><pre className="doc-text">{d.details}</pre></div> : null;
  if (f.missing) return <div className="card small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} /> The file is missing from the server (restored from a backup without its files?).</div>;
  if (f.mime === 'application/pdf') return <PdfViewer url={docFileUrl(d.id)} page={page} onPage={setPage} />;
  if (SHOWN_IMAGES.includes(f.mime)) return <a href={docFileUrl(d.id)} target="_blank" rel="noreferrer" className="card flush doc-photo"><img src={docFileUrl(d.id)} alt={d.name} /></a>;
  if (String(f.mime).startsWith('image/')) return <div className="card small">This photo format (HEIC) cannot be shown in every browser. <a href={docFileUrl(d.id, true)} download>Download it</a> to view it.</div>;
  if (f.status === 'pending' || f.status === 'indexing') return <div className="card small"><Loader2 size={14} className="spin" /> Reading the file…</div>;
  return <div className="card"><div className="small strong" style={{ marginBottom: 6 }}>{f.mime === 'message/rfc822' ? 'Email' : 'Text'}</div>{text == null ? <Loader2 size={14} className="spin" /> : <pre className="doc-text">{text || '(no text)'}</pre>}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  if (children == null || children === '' || children === false) return null;
  return <div className="row" style={{ gap: 10, alignItems: 'baseline' }}><div className="tiny muted" style={{ width: 120, flexShrink: 0 }}>{label}</div><div className="small grow" style={{ minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{children}</div></div>;
}

export function EquipmentDocDetail() {
  const { id } = useParams();
  const d = useRows('equipment_docs').find((r) => r.id === Number(id));
  const files = useManualFiles();
  const settings = useSettings();
  const groups = useEquipmentGroups();
  const loaded = useStore((s) => s.loaded);
  const [edit, setEdit] = useState(false);
  const [asking, setAsking] = useState(false);
  usePageContext(d ? `Receipt or warranty "${d.name}" (equipment_docs id ${d.id})` : 'Manuals');
  if (!d) return <div className="page">{loaded && <Empty icon={<Receipt size={22} />} title="Receipt or warranty not found" action={<Link className="btn" to="/manuals">Manuals & warranties</Link>} />}</div>;

  const f = d.file_id ? files[d.file_id] : null;
  const g = groupOf(groups, 'equipment_docs', d.id);
  const w = warrantyBadge(d);
  const photo = f && String(f.mime).startsWith('image/') && !f.missing;
  const readable = photo || (f && f.status === 'ready') || (!f && d.details);
  const empty = !d.purchase_date && !d.warranty_until && !d.store;
  const about = g?.item ? ` for my ${g.item.name}` : g && g.key !== 'none' ? ` for ${g.title}` : '';
  const prompt = `This is my ${d.kind?.toLowerCase() || 'document'} "${d.name}" (equipment_docs id ${d.id})${about}. Read it and fill in its record: a clear name, kind, the equipment in my plan it belongs to (if not linked yet), purchase date, store, price, order and serial numbers, warranty provider, the last day of the warranty, what it covers and how to make a claim. Leave out anything it does not say.`;
  const ask = async () => {
    if (!photo) { askAssistant(prompt); return; }
    setAsking(true);
    try {
      const blob = await (await fetch(docFileUrl(d.id))).blob();
      const image = await photoToDataUrl(new File([blob], f.name || 'photo.jpg', { type: blob.type || f.mime }));
      askAssistant(`${prompt} The photo is attached.`, [image]);
    } catch (e) { toastError(e); } finally { setAsking(false); }
  };
  const reindex = async () => { try { await api(`/manuals/docs/${d.id}/reindex`, { body: {} }); refresh(['equipment_docs']); } catch (e) { toastError(e); } };

  return (
    <div className="page">
      <PageHead back={{ to: '/manuals', label: 'Manuals & warranties' }} title={d.name}
        sub={<>{d.kind}{g && g.key !== 'none' && <> · for <strong>{g.title}</strong>{g.kind ? ` (${g.kind})` : ''}</>}</>}
        actions={<>
          <button className="btn" onClick={ask} disabled={!readable || asking} title={readable ? 'Let the assistant read it and fill in the details' : 'Attach a file first'}>{asking ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />} Read with the assistant</button>
          <button className="btn" onClick={() => setEdit(true)}><Pencil size={16} /> Edit</button>
          {f && !f.missing && (f.mime === 'application/pdf' || SHOWN_IMAGES.includes(f.mime)) && <a className="btn" href={docFileUrl(d.id)} target="_blank" rel="noreferrer"><ExternalLink size={16} /><span className="btn-label">Open</span></a>}
          {f && !f.missing && <a className="btn" href={docFileUrl(d.id, true)} download><Download size={16} /><span className="btn-label">Download</span></a>}
        </>} />

      <div className="manual-layout doc-layout">
        <div className="col" style={{ gap: 12, minWidth: 0 }}>
          {readable && empty && (
            <div className="card col" style={{ gap: 8, borderColor: 'var(--accent)' }}>
              <div className="small"><Sparkles size={14} color="var(--accent)" style={{ verticalAlign: -2 }} /> Let the assistant read it: it fills in the purchase date, store, price, serial number and how long the warranty lasts, and you get a reminder before it ends.</div>
              <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={ask} disabled={asking}>Read and fill in</button>
            </div>
          )}
          {f?.status === 'error' && <div className="card small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} /> The file could not be read: {f.error} <button className="btn sm" onClick={reindex}><RefreshCw size={13} /> Try again</button></div>}
          {f?.status === 'no_text' && <div className="card small"><AlertTriangle size={14} /> This PDF is a scan without text: the assistant cannot read it. Attach a photo of it in the chat instead.</div>}

          <div className="card col" style={{ gap: 6 }}>
            {w && <div><span className={`badge ${w.cls}`}>{w.text}</span></div>}
            <Field label="Equipment">{g?.item ? <>{(() => { const go = itemHref(g); return go ? <Link to={go.to} style={{ color: 'var(--accent)' }} title={`Open in ${go.label}`}>{g.item.name}</Link> : g.item.name; })()} <span className="muted">({ITEM_LABEL[d.item_collection] || g.kind})</span></> : g && g.key !== 'none' ? g.title : <span className="muted">Not linked: edit to choose it, so it shows with its manual</span>}</Field>
            <Field label="Purchased">{[d.purchase_date, d.store].filter(Boolean).join(' · ')}</Field>
            <Field label="Price">{d.price != null ? fmtMoney(d.price, settings.currency) : null}</Field>
            <Field label="Order number">{d.order_number}</Field>
            <Field label="Serial number">{d.serial_number}</Field>
            <Field label="Warranty by">{d.warranty_provider}</Field>
            <Field label="Covered until">{d.warranty_until}</Field>
            <Field label="Coverage">{d.coverage}</Field>
            <Field label="To claim">{d.claim_contact}</Field>
            <Field label="Notes">{d.notes}</Field>
          </div>

          {g && g.manuals.length > 0 && (
            <div className="card flush">
              <div className="small strong" style={{ padding: '10px 14px 6px' }}>Manuals</div>
              {g.manuals.map((m) => <Link key={m.id} to={`/manuals/${m.id}`} className="toc-row" style={{ color: 'inherit', gap: 8 }}><BookOpen size={15} /><span className="grow ellipsis small">{m.name}</span></Link>)}
            </div>
          )}
          {g && g.docs.length > 1 && (
            <div className="card flush">
              <div className="small strong" style={{ padding: '10px 14px 6px' }}><Link2 size={13} style={{ verticalAlign: -2 }} /> Same equipment</div>
              {g.docs.filter((x) => x.id !== d.id).map((x) => <Link key={x.id} to={`/manuals/doc/${x.id}`} className="toc-row" style={{ color: 'inherit', gap: 8 }}><DocIcon d={x} f={x.file_id ? files[x.file_id] : null} size={15} /><span className="grow ellipsis small">{x.name}</span></Link>)}
            </div>
          )}
          <div className="row wrap" style={{ gap: 8 }}>
            <DocUploadButton docId={d.id} label={f ? 'Replace the file' : 'Attach a file'} small />
            {!f && <span className="tiny muted">A photo, PDF or saved email (.eml)</span>}
          </div>
        </div>
        <div style={{ minWidth: 0 }}>
          <Preview key={d.id} d={d} f={f} />
        </div>
      </div>
      {edit && <DocForm record={d} onClose={() => setEdit(false)} />}
    </div>
  );
}
