import { useEffect, useRef, useState } from 'react';
import { Vault as VaultIcon, LockKeyhole, LockKeyholeOpen, Upload, Download, Eye, Trash2, RefreshCw, Cloud, Link2, KeyRound, AlertTriangle, Loader2, FolderOpen } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useRows } from '../lib/store';
import { PageHead, Empty, Bar, toast, toastError, confirmDialog, Modal, Switch } from '../components/ui';
import { usePageContext } from '../App';
import { relDate } from '../lib/format';
import {
  useVault, loadVault, setupVault, unlockVault, lockVault, changeVaultPassword, eraseVault, listVaultFiles, linkVaultFile, deleteVaultFile,
  uploadToVault, downloadVaultFile, viewVaultFile, connectDrive, disconnectDrive, syncDrive, fmtBytes, type VaultFile,
} from '../lib/vault';

const viewable = (m: string) => m === 'application/pdf' || m.startsWith('image/') || m === 'text/plain';

function PasswordForm({ mode, onDone }: { mode: 'setup' | 'unlock'; onDone?: () => void }) {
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
    let n = 0;
    try {
      for (const f of Array.from(files)) { await uploadToVault(f, documentId); n++; }
      toast(`${n} file${n === 1 ? '' : 's'} encrypted and stored in the vault`);
    } catch (e) { toastError(e); } finally { setBusy(false); if (ref.current) ref.current.value = ''; loadVault(); }
  };
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Loader2 size={16} className="spin" /> : <Upload size={16} />} {label}</button>
      <input ref={ref} type="file" multiple hidden onChange={(e) => go(e.target.files)} />
    </>
  );
}
export { UploadButton as VaultUploadButton };

function DriveCard() {
  const v = useVault();
  const d = v?.drive;
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [folder, setFolder] = useState('');
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const keyFile = useRef<HTMLInputElement>(null);
  useEffect(() => { if (d?.connected) setHours(d.intervalHours); }, [d?.connected, d?.intervalHours]);
  useEffect(() => {
    if (!d?.running) return;
    const t = setInterval(loadVault, 2000);
    return () => clearInterval(t);
  }, [d?.running]);

  const save = async () => {
    setBusy(true);
    try {
      await connectDrive({ ...(key ? { key } : {}), ...(folder ? { folder } : {}), intervalHours: hours });
      setKey(''); setFolder(''); setOpen(false);
      toast('Google Drive folder connected. Syncing now…');
      await loadVault();
      syncDrive().then((r) => toast(`Drive sync: ${r.result.added} new, ${r.result.updated} updated`)).catch(toastError).finally(loadVault);
      loadVault();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const sync = async () => {
    setBusy(true);
    const p = syncDrive();
    setTimeout(loadVault, 300);
    try { const r = await p; toast(`Drive sync: ${r.result.added} new, ${r.result.updated} updated, ${r.result.unchanged} unchanged`); } catch (e) { toastError(e); } finally { setBusy(false); loadVault(); }
  };
  const disconnect = async () => {
    if (!(await confirmDialog('Disconnect Google Drive?', { detail: 'Files already copied into the vault are kept. The service account key is removed from Ready.' }))) return;
    try { await disconnectDrive(); await loadVault(); } catch (e) { toastError(e); }
  };
  const toggle = async (enabled: boolean) => { try { await connectDrive({ enabled }); await loadVault(); } catch (e) { toastError(e); } };

  const form = (
    <div className="col" style={{ gap: 12 }}>
      {!d?.connected && (
        <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>In <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>Google Cloud Console</a>, create a project and enable the <b>Google Drive API</b>.</li>
          <li>Under <b>IAM &amp; Admin → Service accounts</b>, create a service account, open it, then <b>Keys → Add key → JSON</b>. A key file downloads.</li>
          <li>In Google Drive, share the folder you want backed up with the service account’s email (…@….iam.gserviceaccount.com) as <b>Viewer</b>.</li>
          <li>Choose the key file and paste the folder’s link below.</li>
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
      <div className="field">
        <label>Folder link</label>
        <input className="input" placeholder={d?.folderId ? `https://drive.google.com/drive/folders/${d.folderId}` : 'https://drive.google.com/drive/folders/…'} value={folder} onChange={(e) => setFolder(e.target.value)} />
      </div>
      <div className="field" style={{ maxWidth: 220 }}>
        <label>Sync every</label>
        <div className="row"><input className="input" type="number" min={1} max={720} value={hours} onChange={(e) => setHours(Number(e.target.value) || 24)} /><span className="small muted">hours</span></div>
      </div>
      <div className="row">
        <button className="btn primary" disabled={busy || (!d?.connected && (!key || !folder))} onClick={save}>{busy ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />} {d?.connected ? 'Save' : 'Connect folder'}</button>
        {d?.connected && <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>}
      </div>
    </div>
  );

  return (
    <div className="card col" style={{ gap: 14 }}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2><Cloud size={18} style={{ verticalAlign: -3 }} /> Google Drive sync</h2>
        {d?.connected && <Switch on={d.enabled} onChange={toggle} label="Automatic sync" />}
      </div>
      <p className="small muted">Keep an offline copy of a Google Drive folder. Ready downloads every file in it (and its subfolders) on a schedule and encrypts it into the vault; Google Docs, Sheets and Slides are saved as PDF or Excel. Files you delete from Drive stay in the vault. Syncing does not need the vault password.</p>
      {!v?.configured ? <p className="small">Create the vault first.</p> : !d?.connected ? form : (
        <>
          <div className="row wrap small" style={{ gap: 14 }}>
            <span><FolderOpen size={14} style={{ verticalAlign: -2 }} /> <b>{d.folderName}</b></span>
            <span className="muted">as {d.serviceAccount}</span>
          </div>
          <div className="row wrap small muted" style={{ gap: 14 }}>
            <span>{d.running ? 'Syncing now…' : d.lastSuccessAt ? `Last synced ${relDate(d.lastSuccessAt.slice(0, 10))} (${new Date(d.lastSuccessAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : 'Not synced yet'}</span>
            <span>{d.enabled ? `Every ${d.intervalHours} h` : 'Automatic sync off'}</span>
            {d.lastResult && <span>{v.driveFiles} files from Drive{d.lastResult.missing ? ` · ${d.lastResult.missing} no longer in Drive` : ''}</span>}
          </div>
          {d.lastError && <div className="card tight small" style={{ borderColor: 'var(--red)' }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} color="var(--red)" /> Last sync failed: {d.lastError}</div>}
          {d.lastResult?.skipped?.length > 0 && (
            <details className="small"><summary className="muted">{d.lastResult.skipped.length} file{d.lastResult.skipped.length === 1 ? '' : 's'} skipped</summary>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{d.lastResult.skipped.map((s: any, i: number) => <li key={i}>{s.name} — {s.reason}</li>)}</ul>
            </details>
          )}
          {open ? form : (
            <div className="row wrap">
              <button className="btn" disabled={busy || d.running} onClick={sync}>{busy || d.running ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />} Sync now</button>
              <button className="btn ghost" onClick={() => setOpen(true)}>Change</button>
              <span className="spacer" />
              <button className="btn ghost danger" onClick={disconnect}>Disconnect</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function FileList({ docFilter }: { docFilter: number | null }) {
  const v = useVault();
  const docs = useRows('documents');
  const [files, setFiles] = useState<VaultFile[] | null>(null);
  const load = () => listVaultFiles().then(setFiles).catch((e) => { setFiles(null); if (e.code !== 'VAULT_LOCKED') toastError(e); });
  // Reload when the vault changes (uploads, Drive sync, other devices).
  useEffect(() => { if (v?.unlocked) load(); }, [v?.unlocked, v?.files, v?.bytes, JSON.stringify(v?.byDocument), v?.drive?.lastSuccessAt]);
  if (!files) return <div className="card"><Loader2 size={16} className="spin" /> Decrypting…</div>;
  const docName = (id: number | null) => docs.find((d: any) => d.id === id)?.name;
  const shown = docFilter ? files.filter((f) => f.document_id === docFilter) : files;
  const act = (fn: () => Promise<any>) => fn().catch(toastError);
  const remove = async (f: VaultFile) => {
    if (!(await confirmDialog(`Delete “${f.name}” from the vault?`, { danger: true, ok: 'Delete', detail: f.from_drive && !f.drive_missing ? 'It is still in Google Drive, so the next sync brings it back. Remove it from the Drive folder to keep it out.' : 'This copy cannot be recovered.' }))) return;
    await act(async () => { await deleteVaultFile(f.id); await loadVault(); });
  };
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
              <span>{relDate(f.updated_at.slice(0, 10))}</span>
            </div>
          </div>
          <select className="select sm" style={{ width: 210, height: 32 }} aria-label="Checklist document" value={f.document_id ?? ''}
            onChange={(e) => act(async () => { await linkVaultFile(f.id, e.target.value ? Number(e.target.value) : null); await loadVault(); })}>
            <option value="">Not linked to a document</option>
            {docs.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <div className="row" style={{ gap: 6 }}>
            {viewable(f.mime) && <button className="btn icon sm" title="Open" aria-label={`Open ${f.name}`} onClick={() => act(() => viewVaultFile(f))}><Eye size={15} /></button>}
            <button className="btn icon sm" title="Download" aria-label={`Download ${f.name}`} onClick={() => act(() => downloadVaultFile(f))}><Download size={15} /></button>
            <button className="btn icon sm danger" title="Delete" aria-label={`Delete ${f.name}`} onClick={() => remove(f)}><Trash2 size={15} /></button>
          </div>
          {docFilter == null && f.document_id && <div className="tiny muted" style={{ width: '100%' }}>Backs up: {docName(f.document_id)}</div>}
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

  return (
    <div className="page">
      <PageHead eyebrow={<><VaultIcon size={14} /> Stock</>} title="Document vault"
        sub="Encrypted digital copies of your important documents, stored on this server and readable only with your vault password. A document with a file here counts as backed up digitally."
        actions={v?.configured && <>
          <UploadButton documentId={docFilter} />
          {v.unlocked && <button className="btn" onClick={() => lockVault()}><LockKeyhole size={16} /> Lock</button>}
        </>} />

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
            <div className="card stat"><div className="k"><Link2 size={14} /> Documents backed up</div><div className="v">{linkedDocs}<small>/ {docs.length}</small></div><Bar thin value={docs.length ? linkedDocs / docs.length : 0} cls={docs.length && linkedDocs === docs.length ? 'green' : ''} /></div>
            <div className="card stat"><div className="k"><Cloud size={14} /> From Google Drive</div><div className="v">{v.driveFiles}</div><div className="tiny muted">{v.drive?.connected ? (v.drive.lastSuccessAt ? `Synced ${relDate(v.drive.lastSuccessAt.slice(0, 10))}` : 'Not synced yet') : 'Not connected'}</div></div>
          </div>

          {filterDoc && (
            <div className="row wrap card tight">
              <span className="grow small">Showing files for <b>{filterDoc.name}</b></span>
              <button className="btn sm ghost" onClick={() => setParams({})}>Show all</button>
            </div>
          )}

          {v.unlocked ? <FileList docFilter={docFilter} /> : (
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
