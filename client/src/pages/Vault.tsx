import { useEffect, useRef, useState } from 'react';
import { Vault as VaultIcon, LockKeyhole, LockKeyholeOpen, Upload, Download, Eye, Trash2, RefreshCw, Cloud, Link2, KeyRound, AlertTriangle, Loader2, FolderOpen, Plus, ExternalLink } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useRows } from '../lib/store';
import { PageHead, Empty, Bar, toast, toastError, confirmDialog, Modal, Switch, SearchBox, Check } from '../components/ui';
import { usePageContext } from '../App';
import { choiceIcon } from '../lib/choices';
import { dateStr, relDate, groupBy, PRIORITY_ORDER } from '../lib/format';
import {
  useVault, loadVault, setupVault, unlockVault, lockVault, changeVaultPassword, eraseVault, listVaultFiles, linkVaultFile, deleteVaultFile,
  uploadFiles, useUploadProgress, downloadVaultFile, viewVaultFile, connectDrive, disconnectDrive, addDriveFolder, removeDriveFolder, syncDrive, fmtBytes, type VaultFile,
} from '../lib/vault';

const viewable = (m: string) => m === 'application/pdf' || m.startsWith('image/') || m === 'text/plain';

export function PasswordForm({ mode, onDone }: { mode: 'setup' | 'unlock'; onDone?: () => void }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const setup = mode === 'setup';
  const ok = setup ? pw.length >= 8 && pw === pw2 : pw.length > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    try {
      if (setup) { await setupVault(pw); toast('Vault ready'); } else await unlockVault(pw);
      setPw(''); setPw2(''); onDone?.();
    } catch (err) { toastError(err); } finally { setBusy(false); }
  };
  return (
    <form className="col" style={{ gap: 10, maxWidth: 420 }} onSubmit={submit}>
      <input className="input" type="password" autoComplete={setup ? 'new-password' : 'current-password'} placeholder={setup ? 'Vault password (8+ characters)' : 'Vault password'} value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Vault password" autoFocus />
      {setup && <input className="input" type="password" autoComplete="new-password" placeholder="Repeat the password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-label="Repeat vault password" />}
      {setup && pw2 && pw !== pw2 && <span className="tiny" style={{ color: 'var(--red)' }}>The passwords don’t match.</span>}
      <div className="row"><button className="btn primary" disabled={!ok || busy}>{busy ? <Loader2 size={16} className="spin" /> : setup ? <KeyRound size={16} /> : <LockKeyholeOpen size={16} />} {setup ? 'Create vault' : 'Unlock'}</button></div>
    </form>
  );
}

function UploadButton({ documentId, label = 'Add files', className = 'btn' }: { documentId?: number | null; label?: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const go = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const n = await uploadFiles(Array.from(files), documentId);
      toast(`${n} file${n === 1 ? '' : 's'} encrypted and stored in the vault`);
    } catch (e) { toastError(e); } finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  };
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Loader2 size={16} className="spin" /> : <Upload size={16} />} {label}</button>
      <input ref={ref} type="file" multiple hidden onChange={(e) => go(e.target.files)} />
    </>
  );
}
export { UploadButton as VaultUploadButton };

/** Progress of the upload in flight (large files can take a while). */
export function UploadProgressBar() {
  const p = useUploadProgress();
  if (!p) return null;
  return (
    <div className="card tight col" style={{ gap: 6, marginBottom: 16 }} role="status" aria-live="polite">
      <div className="row small"><Loader2 size={14} className="spin" /><span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Encrypting and storing {p.name}{p.count > 1 ? ` (${p.index + 1} of ${p.count})` : ''}</span><b>{Math.round(p.fraction * 100)}%</b></div>
      <Bar thin value={p.fraction} />
      {p.fraction < 1 ? <span className="tiny muted">Keep this page open until it finishes.</span> : <span className="tiny muted">Finishing…</span>}
    </div>
  );
}

function DriveCard() {
  const v = useVault();
  const d = v?.drive;
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState('');
  const [folder, setFolder] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const keyFile = useRef<HTMLInputElement>(null);
  useEffect(() => { if (d?.connected) setHours(d.intervalHours); }, [d?.connected, d?.intervalHours]);
  useEffect(() => {
    if (!d?.running) return;
    const t = setInterval(loadVault, 2000);
    return () => clearInterval(t);
  }, [d?.running]);

  const runSync = async (quietStart = false) => {
    const p = syncDrive();
    setTimeout(loadVault, 300);
    try {
      const r = await p;
      toast(`Drive sync: ${r.result.added} new, ${r.result.updated} updated${quietStart ? '' : `, ${r.result.unchanged} unchanged`}${r.result.failed?.length ? ` · ${r.result.failed.length} folder${r.result.failed.length === 1 ? '' : 's'} failed` : ''}`);
    } catch (e) { toastError(e); } finally { loadVault(); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const wasConnected = d?.connected;
      await connectDrive({ ...(key ? { key } : {}), ...(folder ? { folder } : {}), intervalHours: hours });
      setKey(''); setFolder(''); setEditing(false);
      await loadVault();
      if (!wasConnected) { toast('Google Drive connected. Syncing now…'); runSync(true); }
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolder) return;
    setBusy(true);
    try {
      await addDriveFolder(newFolder);
      setNewFolder('');
      await loadVault();
      toast('Folder added. Syncing now…');
      runSync(true);
    } catch (err) { toastError(err); } finally { setBusy(false); }
  };
  const remove = async (f: any) => {
    if (!(await confirmDialog(`Stop syncing “${f.name}”?`, { detail: `The ${f.files} file${f.files === 1 ? '' : 's'} already copied from it stay in the vault, marked “No longer in Drive”.`, ok: 'Stop syncing' }))) return;
    try { await removeDriveFolder(f.id); await loadVault(); } catch (e) { toastError(e); }
  };
  const sync = async () => { setBusy(true); try { await runSync(); } finally { setBusy(false); } };
  const disconnect = async () => {
    if (!(await confirmDialog('Disconnect Google Drive?', { detail: 'All folders stop syncing. Files already copied into the vault are kept. The service account key is removed from Ready.' }))) return;
    try { await disconnectDrive(); await loadVault(); } catch (e) { toastError(e); }
  };
  const toggle = async (enabled: boolean) => { try { await connectDrive({ enabled }); await loadVault(); } catch (e) { toastError(e); } };
  const when = (iso: string) => `${relDate(dateStr(new Date(iso)))} ${new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  const account = (
    <div className="col" style={{ gap: 12 }}>
      {!d?.connected && (
        <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>In <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>Google Cloud Console</a>, create a project and enable the <b>Google Drive API</b>.</li>
          <li>Under <b>IAM &amp; Admin → Service accounts</b>, create a service account, open it, then <b>Keys → Add key → JSON</b>. A key file downloads.</li>
          <li>In Google Drive, share each folder you want backed up with the service account’s email (…@….iam.gserviceaccount.com) as <b>Viewer</b>.</li>
          <li>Choose the key file and paste the first folder’s link below. You can add more folders afterwards.</li>
        </ol>
      )}
      <div className="field">
        <label>Service account key (JSON){d?.connected && <span className="muted"> — leave empty to keep {d.serviceAccount}</span>}</label>
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => keyFile.current?.click()}><KeyRound size={16} /> {key ? 'Key file loaded' : 'Choose key file'}</button>
          <input ref={keyFile} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setKey(await f.text()); e.target.value = ''; }} />
          {key && <button type="button" className="btn ghost sm" onClick={() => setKey('')}>Clear</button>}
        </div>
      </div>
      {!d?.connected && (
        <div className="field">
          <label>Folder link</label>
          <input className="input" placeholder="https://drive.google.com/drive/folders/…" value={folder} onChange={(e) => setFolder(e.target.value)} />
        </div>
      )}
      <div className="field" style={{ maxWidth: 220 }}>
        <label>Sync every</label>
        <div className="row"><input className="input" type="number" min={1} max={720} value={hours} onChange={(e) => setHours(Number(e.target.value) || 24)} /><span className="small muted">hours</span></div>
      </div>
      <div className="row">
        <button className="btn primary" disabled={busy || (!d?.connected && (!key || !folder))} onClick={save}>{busy ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />} {d?.connected ? 'Save' : 'Connect'}</button>
        {d?.connected && <button className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>}
      </div>
    </div>
  );

  return (
    <div className="card col" style={{ gap: 14 }}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2><Cloud size={18} style={{ verticalAlign: -3 }} /> Google Drive sync</h2>
        {d?.connected && <Switch on={d.enabled} onChange={toggle} label="Automatic sync" />}
      </div>
      <p className="small muted">Keep an offline copy of one or more Google Drive folders. Ready downloads every file in them (and their subfolders) on a schedule and encrypts it into the vault; Google Docs, Sheets and Slides are saved as PDF or Excel. Files you delete from Drive stay in the vault. Syncing does not need the vault password.</p>
      {!v?.configured ? <p className="small">Create the vault first.</p> : !d?.connected || editing ? account : (
        <>
          <div className="row wrap small muted" style={{ gap: 14 }}>
            <span>As {d.serviceAccount}</span>
            <span>{d.running ? 'Syncing now…' : d.lastSuccessAt ? `Last synced ${when(d.lastSuccessAt)}` : 'Not synced yet'}</span>
            <span>{d.enabled ? `Every ${d.intervalHours} h` : 'Automatic sync off'}</span>
          </div>
          {d.lastError && <div className="card tight small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} color="var(--red)" /> Last sync: {d.lastError}</div>}

          <div className="card flush">
            {d.folders.length === 0 && <div className="item-row small muted">No folders yet. Add one below.</div>}
            {d.folders.map((f: any) => (
              <div key={f.id} className="item-row" style={{ flexWrap: 'wrap' }}>
                <FolderOpen size={18} className="muted" />
                <div className="grow" style={{ minWidth: 200 }}>
                  <div className="title">{f.name}</div>
                  <div className="meta">
                    <span>{f.files} file{f.files === 1 ? '' : 's'}</span>
                    {f.missing > 0 && <span>{f.missing} no longer in Drive</span>}
                    <span>{f.syncedAt ? `Synced ${when(f.syncedAt)}` : 'Not synced yet'}</span>
                  </div>
                  {f.error && <div className="tiny" style={{ color: 'var(--red)', marginTop: 4 }}><AlertTriangle size={12} style={{ verticalAlign: -2 }} /> {f.error}</div>}
                </div>
                <a className="btn icon sm ghost" href={`https://drive.google.com/drive/folders/${f.id}`} target="_blank" rel="noreferrer" title="Open in Google Drive" aria-label={`Open ${f.name} in Google Drive`}><ExternalLink size={15} /></a>
                <button className="btn icon sm ghost danger" title="Stop syncing" aria-label={`Stop syncing ${f.name}`} onClick={() => remove(f)}><Trash2 size={15} /></button>
              </div>
            ))}
            <form className="item-row" onSubmit={add}>
              <input className="input grow" placeholder={`Add a folder: share it with ${d.serviceAccount}, then paste its link`} value={newFolder} onChange={(e) => setNewFolder(e.target.value)} aria-label="Folder link to add" />
              <button className="btn" disabled={busy || !newFolder}><Plus size={16} /> Add</button>
            </form>
          </div>

          {d.lastResult?.skipped?.length > 0 && (
            <details className="small"><summary className="muted">{d.lastResult.skipped.length} file{d.lastResult.skipped.length === 1 ? '' : 's'} skipped</summary>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{d.lastResult.skipped.map((s: any, i: number) => <li key={i}>{s.name} — {s.reason}</li>)}</ul>
            </details>
          )}
          <div className="row wrap">
            <button className="btn" disabled={busy || d.running || !d.folders.length} onClick={sync}>{busy || d.running ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />} Sync now</button>
            <button className="btn ghost" onClick={() => setEditing(true)}>Key &amp; schedule</button>
            <span className="spacer" />
            <button className="btn ghost danger" onClick={disconnect}>Disconnect</button>
          </div>
        </>
      )}
    </div>
  );
}

/** Choose every checklist document a file backs up (a combined print-out can cover many). */
function LinkPicker({ file, onClose }: { file: VaultFile; onClose: () => void }) {
  const docs = useRows('documents');
  const [sel, setSel] = useState<Set<number>>(new Set(file.document_ids));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = docs.filter((d: any) => !q || `${d.name} ${d.category}`.toLowerCase().includes(q.toLowerCase()));
  const groups = groupBy(shown, (d: any) => d.category);
  const flip = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const setMany = (ids: number[], on: boolean) => setSel((s) => { const n = new Set(s); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });
  const save = async () => {
    setBusy(true);
    try { await linkVaultFile(file.id, [...sel]); await loadVault(); toast(sel.size ? `Backs up ${sel.size} document${sel.size === 1 ? '' : 's'}` : 'Unlinked'); onClose(); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={<>What does “{file.name}” back up?</>} onClose={onClose}
      footer={<>
        <span className="small muted grow">{sel.size} selected</span>
        {sel.size > 0 && <button className="btn ghost" onClick={() => setSel(new Set())}>Clear</button>}
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? <Loader2 size={16} className="spin" /> : null} Save</button>
      </>}>
      <div className="col" style={{ gap: 12 }}>
        <p className="small muted">Tick every document this file is a copy of. Each one then counts as backed up digitally.</p>
        <div className="row"><SearchBox value={q} onChange={setQ} placeholder="Filter documents…" /></div>
        {docs.length === 0 && <p className="small">No documents on the checklist yet. Add them on the <Link to="/documents" style={{ color: 'var(--accent)' }}>Documents</Link> page.</p>}
        <div className="card flush">
          {[...groups.entries()].map(([g, rows]) => {
            const ids = rows.map((d: any) => d.id);
            const all = ids.every((id) => sel.has(id));
            return (
              <div key={g}>
                <div className="group-head">{choiceIcon(null, 'document_category', g)} {g}
                  <button type="button" className="btn sm ghost" style={{ marginLeft: 'auto', height: 24 }} onClick={() => setMany(ids, !all)}>{all ? 'None' : 'All'}</button>
                </div>
                {rows.map((d: any) => (
                  <div key={d.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => flip(d.id)}>
                    <Check on={sel.has(d.id)} onChange={() => flip(d.id)} label={d.name} />
                    <span className="grow">{d.name}</span>
                    {d.priority === 'critical' && <span className="badge red">critical</span>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

function FileList({ docFilter, driveOnly }: { docFilter: number | null; driveOnly?: boolean }) {
  const v = useVault();
  const docs = useRows('documents');
  const [files, setFiles] = useState<VaultFile[] | null>(null);
  const [picking, setPicking] = useState<VaultFile | null>(null);
  const load = () => listVaultFiles().then(setFiles).catch((e) => { setFiles(null); if (e.code !== 'VAULT_LOCKED') toastError(e); });
  // Reload when the vault changes (uploads, Drive sync, other devices).
  useEffect(() => { if (v?.unlocked) load(); }, [v?.unlocked, v?.files, v?.bytes, JSON.stringify(v?.byDocument), v?.drive?.lastSuccessAt]);
  if (!files) return <div className="card"><Loader2 size={16} className="spin" /> Decrypting…</div>;
  const docName = (id: number) => docs.find((d: any) => d.id === id)?.name;
  const shown = files.filter((f) => (!docFilter || f.document_ids.includes(docFilter)) && (!driveOnly || f.from_drive));
  const act = (fn: () => Promise<any>) => fn().catch(toastError);
  const remove = async (f: VaultFile) => {
    if (!(await confirmDialog(`Delete “${f.name}” from the vault?`, { danger: true, ok: 'Delete', detail: f.from_drive && !f.drive_missing ? 'It is still in Google Drive, so the next sync brings it back. Remove it from the Drive folder to keep it out.' : 'This copy cannot be recovered.' }))) return;
    await act(async () => { await deleteVaultFile(f.id); await loadVault(); });
  };
  if (!shown.length && driveOnly) return <div className="card"><Empty icon="☁️" title="No files from Google Drive" text="Connect a Drive folder below to copy its files into the vault." /></div>;
  if (!shown.length) return <div className="card"><Empty icon="🔐" title={docFilter ? 'No files for this document yet' : 'The vault is empty'} text="Add scans or photos of passports, insurance policies, deeds, prescriptions… or connect a Google Drive folder below." action={<UploadButton documentId={docFilter} className="btn primary" />} /></div>;
  return (
    <div className="card flush">
      {shown.map((f) => (
        <div key={f.id} className="item-row" style={{ flexWrap: 'wrap' }}>
          <div className="grow" style={{ minWidth: 220 }}>
            <div className="title">{f.name}</div>
            <div className="meta">
              <span>{fmtBytes(f.size)}</span>
              {f.path && f.path !== f.name && <span>{f.path}</span>}
              {f.from_drive ? <span><Cloud size={12} style={{ verticalAlign: -1 }} /> Google Drive</span> : <span>Uploaded</span>}
              {f.drive_missing && <span className="badge yellow">No longer in Drive</span>}
              <span>{relDate(dateStr(new Date(f.updated_at)))}</span>
            </div>
          </div>
          <button className="btn sm" style={{ maxWidth: 240 }} onClick={() => setPicking(f)} title="Choose the checklist documents this file backs up">
            <Link2 size={14} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.document_ids.length === 0 ? 'Link to documents' : f.document_ids.length === 1 ? docName(f.document_ids[0]) : `Backs up ${f.document_ids.length} documents`}</span>
          </button>
          <div className="row" style={{ gap: 6 }}>
            {viewable(f.mime) && <button className="btn icon sm" title="Open" aria-label={`Open ${f.name}`} onClick={() => act(() => viewVaultFile(f))}><Eye size={15} /></button>}
            <button className="btn icon sm" title="Download" aria-label={`Download ${f.name}`} onClick={() => act(() => downloadVaultFile(f))}><Download size={15} /></button>
            <button className="btn icon sm danger" title="Delete" aria-label={`Delete ${f.name}`} onClick={() => remove(f)}><Trash2 size={15} /></button>
          </div>
          {f.document_ids.length > 1 && <div className="tiny muted" style={{ width: '100%' }}>Backs up: {f.document_ids.map(docName).filter(Boolean).join(' · ')}</div>}
        </div>
      ))}
      {picking && <LinkPicker file={picking} onClose={() => { setPicking(null); load(); }} />}
    </div>
  );
}

/** Checklist documents with no file in the vault yet, each with a button to add one (no unlock needed). */
function UnlinkedDocs() {
  const v = useVault();
  const docs = useRows('documents');
  const rows = docs.filter((d: any) => !v?.byDocument?.[d.id]).sort((a: any, b: any) => (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2));
  if (!docs.length) return <div className="card"><Empty icon="📄" title="No documents on your checklist" text="Add the documents you want to keep copies of on the Documents page." action={<Link className="btn" to="/documents">Open Documents</Link>} /></div>;
  if (!rows.length) return <div className="card"><Empty icon="✅" title="Every document has a file in the vault" text="Nothing is missing a digital copy here." /></div>;
  return (
    <div className="card flush">
      <div className="group-head">Documents without a file in the vault<span className="n">{rows.length}</span></div>
      {rows.map((d: any) => (
        <div key={d.id} className="item-row" style={{ flexWrap: 'wrap' }}>
          <span className={`dot prio-${d.priority}`} style={{ margin: '0 6px' }} />
          <div className="grow" style={{ minWidth: 200 }}>
            <div className="title">{d.name}</div>
            <div className="meta"><span>{choiceIcon(null, 'document_category', d.category)} {d.category}</span>{d.digital_backup && <span>Backed up elsewhere</span>}</div>
          </div>
          <UploadButton documentId={d.id} label="Add scan" className="btn sm" />
        </div>
      ))}
    </div>
  );
}

function SecurityCard() {
  const [open, setOpen] = useState(false);
  const [oldPw, setOld] = useState('');
  const [newPw, setNew] = useState('');
  const [busy, setBusy] = useState(false);
  const change = async () => {
    setBusy(true);
    try { await changeVaultPassword(oldPw, newPw); toast('Vault password changed'); setOpen(false); setOld(''); setNew(''); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const erase = async () => {
    if (!(await confirmDialog('Erase the vault and every file in it?', { danger: true, ok: 'Erase vault', detail: 'Use this only if the password is lost. All stored files are deleted permanently; the checklist itself is kept.' }))) return;
    try { await eraseVault(); toast('Vault erased'); } catch (e) { toastError(e); }
  };
  return (
    <div className="card col" style={{ gap: 12 }}>
      <h2><KeyRound size={18} style={{ verticalAlign: -3 }} /> Password</h2>
      <p className="small muted">Files are encrypted with a key that only your vault password unlocks (scrypt + AES-256-GCM / X25519). Ready never stores the password, so a lost password cannot be recovered — write it down and keep it with your printed documents.</p>
      <div className="row wrap">
        <button className="btn" onClick={() => setOpen(true)}>Change password</button>
        <span className="spacer" />
        <button className="btn ghost danger" onClick={erase}><Trash2 size={16} /> Erase vault</button>
      </div>
      {open && (
        <Modal title="Change vault password" onClose={() => setOpen(false)} size="narrow"
          footer={<><button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" disabled={busy || !oldPw || newPw.length < 8} onClick={change}>Change</button></>}>
          <div className="col" style={{ gap: 10 }}>
            <input className="input" type="password" autoComplete="current-password" placeholder="Current password" value={oldPw} onChange={(e) => setOld(e.target.value)} />
            <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={newPw} onChange={(e) => setNew(e.target.value)} />
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function VaultPage() {
  const v = useVault();
  const docs = useRows('documents');
  const [params, setParams] = useSearchParams();
  const docFilter = params.get('doc') ? Number(params.get('doc')) : null;
  const filterDoc = docs.find((d: any) => d.id === docFilter);
  usePageContext(`Document vault (${v?.files ?? 0} encrypted files, ${v?.unlocked ? 'unlocked' : 'locked'}). The assistant cannot read vault files.`);
  useEffect(() => { loadVault(); }, []);
  const linkedDocs = docs.filter((d: any) => v?.byDocument?.[d.id]).length;
  const driveOnly = params.get('drive') === '1';
  const unlinked = params.get('unlinked') === '1';
  const toggle = (key: string) => setParams(params.get(key) === '1' ? {} : { [key]: '1' }, { replace: true });

  return (
    <div className="page">
      <PageHead eyebrow={<><VaultIcon size={14} /> Stock</>} title="Document vault"
        sub="Encrypted digital copies of your important documents, stored on this server and readable only with your vault password. A document with a file here counts as backed up digitally."
        actions={v?.configured && <>
          <UploadButton documentId={docFilter} />
          {v.unlocked && <button className="btn" onClick={() => lockVault()}><LockKeyhole size={16} /> Lock</button>}
        </>} />
      <UploadProgressBar />

      {!v ? <div className="card"><Loader2 size={16} className="spin" /> Loading…</div> : !v.configured ? (
        <div className="card col" style={{ gap: 14, maxWidth: 820 }}>
          <h2><KeyRound size={18} style={{ verticalAlign: -3 }} /> Create your vault</h2>
          <p className="small muted">Pick a vault password. It is separate from the app passcode and Home Assistant, and it is needed to open or download any file. Adding files does not need it. If you lose it, the files cannot be recovered.</p>
          <PasswordForm mode="setup" />
        </div>
      ) : (
        <div className="col" style={{ gap: 16 }}>
          <div className="grid c3">
            <div className="card stat"><div className="k"><VaultIcon size={14} /> Files</div><div className="v">{v.files}</div><div className="tiny muted">{fmtBytes(v.bytes)}</div></div>
            <button className={`card stat link ${unlinked ? 'on' : ''}`} style={{ textAlign: 'left' }} aria-pressed={unlinked} onClick={() => toggle('unlinked')}>
              <div className="k"><Link2 size={14} /> Documents backed up</div><div className="v">{linkedDocs}<small>/ {docs.length}</small></div><Bar thin value={docs.length ? linkedDocs / docs.length : 0} cls={docs.length && linkedDocs === docs.length ? 'green' : ''} />
              <div className="tiny muted">{unlinked ? 'Showing documents without a file · tap to clear' : linkedDocs < docs.length ? 'Tap to see what is missing' : 'All backed up'}</div>
            </button>
            <button className={`card stat link ${driveOnly ? 'on' : ''}`} style={{ textAlign: 'left' }} aria-pressed={driveOnly} onClick={() => toggle('drive')}><div className="k"><Cloud size={14} /> From Google Drive</div><div className="v">{v.driveFiles}</div><div className="tiny muted">{v.drive?.connected ? `${v.drive.folders.length} folder${v.drive.folders.length === 1 ? '' : 's'}${v.drive.lastSuccessAt ? ` · synced ${relDate(dateStr(new Date(v.drive.lastSuccessAt)))}` : ''}` : 'Not connected'}{driveOnly ? ' · tap to clear' : ''}</div></button>
          </div>

          {filterDoc && (
            <div className="row wrap card tight">
              <span className="grow small">Showing files for <b>{filterDoc.name}</b></span>
              <button className="btn sm ghost" onClick={() => setParams({})}>Show all</button>
            </div>
          )}

          {unlinked ? <UnlinkedDocs /> : v.unlocked ? <FileList docFilter={docFilter} driveOnly={driveOnly} /> : (
            <div className="card col" style={{ gap: 12 }}>
              <h2><LockKeyhole size={18} style={{ verticalAlign: -3 }} /> Locked</h2>
              <p className="small muted">{v.files ? `${v.files} encrypted file${v.files === 1 ? '' : 's'}. ` : ''}Enter the vault password to see, open or download files. It locks again after 10 idle minutes or when you reload the page. You can add files without unlocking.</p>
              <PasswordForm mode="unlock" />
            </div>
          )}

          <DriveCard />
          <SecurityCard />
          <p className="tiny muted">Tip: the vault lives in Ready’s database, so it is part of your Home Assistant backups (still encrypted). Keep a second copy elsewhere too — an encrypted USB stick in the go-bag, or with your out-of-area contact. Checklist: <Link to="/documents" style={{ color: 'var(--accent)' }}>Documents</Link>.</p>
        </div>
      )}
    </div>
  );
}
