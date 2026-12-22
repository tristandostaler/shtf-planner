import { useEffect, useRef, useState } from 'react';
import { Camera, LockKeyhole, Eye, Trash2, Loader2, ImageOff, Vault as VaultIcon, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Modal, toast, toastError, confirmDialog } from './ui';
import { updateRow, useRows } from '../lib/store';
import { useVault, loadVault, listVaultFiles, uploadToVault, vaultFileUrl, type VaultFile } from '../lib/vault';
import { IMAGE_ACCEPT, toDrawable } from '../lib/images';
import { photoUrl, shrinkImage, uploadPhoto } from '../lib/memberPhotos';
import { KIND_EMOJI } from '../lib/format';
import { PasswordForm } from '../pages/Vault';

type Place = 'vault' | 'open';

const setPhoto = async (member: any, change: { photo_id?: number | null; photo_vault_id?: number | null }, msg: string) => {
  const { row, batch } = await updateRow('members', member.id, { photo_id: null, photo_vault_id: null, ...change });
  toast(msg, { batch });
  return row;
};

/** Shows a vault file as a picture while the vault is unlocked; asks for the password otherwise. */
function VaultPhoto({ fileId, name, onUrl }: { fileId: number; name: string; onUrl?: (url: string | null) => void }) {
  const v = useVault();
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setSrc(null); setError(''); onUrl?.(null);
    if (!v?.unlocked) return;
    let url = '';
    let gone = false;
    vaultFileUrl(fileId).then((r) => {
      url = r.url;
      if (gone) return URL.revokeObjectURL(url);
      if (!r.mime.startsWith('image/')) { setError('This vault file is not a picture.'); return; }
      setSrc(url); onUrl?.(url);
    }).catch((e) => !gone && setError(e.status === 404 ? 'This photo is no longer in the vault.' : e.message));
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [fileId, v?.unlocked]);

  if (v && !v.configured) return <div className="photo-box"><ImageOff size={28} /><div className="small muted">The vault was erased, so this photo is gone.</div></div>;
  if (!v?.unlocked) return (
    <div className="photo-box">
      <LockKeyhole size={28} />
      <div className="small strong">This photo is in the encrypted vault</div>
      <div className="tiny muted">Enter the vault password to see it. The vault locks again after 10 idle minutes.</div>
      <PasswordForm mode="unlock" />
    </div>
  );
  if (error) return <div className="photo-box"><ImageOff size={28} /><div className="small muted">{error}</div></div>;
  if (!src) return <div className="photo-box"><Loader2 size={24} className="spin" /></div>;
  return <img className="member-photo" src={src} alt={`Photo of ${name}`} />;
}

/** Where a photo is kept: the household picks, the vault is preselected when it is set up. */
function PlaceChoice({ value, onChange }: { value: Place; onChange: (p: Place) => void }) {
  const v = useVault();
  const opts: { k: Place; icon: React.ReactNode; title: string; text: string; off?: boolean }[] = [
    { k: 'vault', icon: <LockKeyhole size={18} />, title: 'In the encrypted vault', text: 'Hidden until someone enters the vault password.', off: !v?.configured },
    { k: 'open', icon: <Eye size={18} />, title: 'Visible without a password', text: 'Anyone who can open Ready sees it.' },
  ];
  return (
    <div className="col" style={{ gap: 8 }}>
      {opts.map((o) => (
        <label key={o.k} className={`place-opt ${value === o.k ? 'on' : ''} ${o.off ? 'off' : ''}`}>
          <input type="radio" name="photo-place" checked={value === o.k} disabled={o.off} onChange={() => onChange(o.k)} />
          {o.icon}
          <div className="grow">
            <div className="small strong">{o.title}</div>
            <div className="tiny muted">{o.off ? <>Set up the vault on the <Link to="/vault" style={{ color: 'var(--accent)' }}>Vault</Link> page first.</> : o.text}</div>
          </div>
        </label>
      ))}
    </div>
  );
}

/** Add or replace a member's photo: upload a new picture (to the vault or not), or pick a picture already in the vault. */
function PhotoPicker({ member, onClose }: { member: any; onClose: () => void }) {
  const v = useVault();
  const [tab, setTab] = useState<'upload' | 'vault'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [place, setPlace] = useState<Place>(v?.configured ? 'vault' : 'open');
  const [files, setFiles] = useState<VaultFile[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!v?.configured && place === 'vault') setPlace('open'); }, [v?.configured]);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    let u = '';
    let off = false;
    toDrawable(file).catch(() => file).then((b) => { if (!off) { u = URL.createObjectURL(b); setPreview(u); } });
    return () => { off = true; if (u) URL.revokeObjectURL(u); };
  }, [file]);
  useEffect(() => {
    if (tab !== 'vault' || !v?.unlocked) return;
    listVaultFiles().then((l) => setFiles(l.filter((f) => f.mime.startsWith('image/')))).catch(toastError);
  }, [tab, v?.unlocked]);

  const save = async () => {
    setBusy(true);
    try {
      if (tab === 'vault') {
        if (!picked) return;
        await setPhoto(member, { photo_vault_id: picked }, `Linked a vault photo to ${member.name}`);
      } else {
        if (!file) return;
        const small = await shrinkImage(file);
        if (place === 'vault') {
          const ext = small.type === 'image/jpeg' ? 'jpg' : (file.name.split('.').pop() || 'jpg');
          const { id } = await uploadToVault(new File([small], `Photo of ${member.name}.${ext}`, { type: small.type || file.type }));
          loadVault();
          await setPhoto(member, { photo_vault_id: id }, `Photo of ${member.name} encrypted and stored in the vault`);
        } else {
          await setPhoto(member, { photo_id: await uploadPhoto(small) }, `Photo of ${member.name} saved`);
        }
      }
      onClose();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };

  const ready = tab === 'vault' ? !!picked : !!file && (place === 'open' || !!v?.configured);
  return (
    <Modal title={`Photo of ${member.name}`} size="narrow" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={save} disabled={!ready || busy}>{busy && <Loader2 size={16} className="spin" />} Save</button>
    </>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="chips">
          <button type="button" className={`chip ${tab === 'upload' ? 'on' : ''}`} onClick={() => setTab('upload')}><Upload size={14} /> Upload a picture</button>
          <button type="button" className={`chip ${tab === 'vault' ? 'on' : ''}`} onClick={() => setTab('vault')} disabled={!v?.configured}
            title={v?.configured ? undefined : 'Set up the vault first'}><VaultIcon size={14} /> From the vault</button>
        </div>
        {tab === 'upload' ? (
          <>
            {preview ? <img className="member-photo" src={preview} alt="" /> : (
              <button type="button" className="photo-box clickable" onClick={() => input.current?.click()}><Camera size={28} /><span className="small">Choose or take a picture</span></button>
            )}
            {preview && <div><button type="button" className="btn sm" onClick={() => input.current?.click()}>Choose another</button></div>}
            <input ref={input} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = ''; }} />
            <div>
              <div className="small strong" style={{ marginBottom: 6 }}>Where to keep it</div>
              <PlaceChoice value={place} onChange={setPlace} />
            </div>
          </>
        ) : !v?.unlocked ? (
          <div className="col" style={{ gap: 8 }}>
            <div className="small muted">Enter the vault password to see the pictures in it.</div>
            <PasswordForm mode="unlock" />
          </div>
        ) : files == null ? <Loader2 size={20} className="spin" /> : files.length === 0 ? (
          <div className="small muted">There are no pictures in the vault yet. Use Upload a picture and keep it in the vault.</div>
        ) : (
          <>
            <div className="col" style={{ gap: 2, maxHeight: 220, overflow: 'auto' }}>
              {files.map((f) => (
                <label key={f.id} className={`place-opt ${picked === f.id ? 'on' : ''}`}>
                  <input type="radio" name="vault-photo" checked={picked === f.id} onChange={() => setPicked(f.id)} />
                  <span className="small grow" style={{ overflowWrap: 'anywhere' }}>{f.path || f.name}</span>
                </label>
              ))}
            </div>
            {picked && <VaultPhoto fileId={picked} name={member.name} />}
            <div className="tiny muted">The photo stays encrypted: it only shows after the vault password is entered.</div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** The photo on a member's detail view, with buttons to add, change, move or remove it. The small icons elsewhere stay as they are. */
export function MemberPhoto({ memberId }: { memberId: number }) {
  const member = useRows('members').find((m: any) => m.id === memberId);
  const v = useVault();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);
  const vaultUrl = useRef<string | null>(null);
  useEffect(() => setBroken(false), [member?.photo_id]);
  if (!member) return null;
  const inVault = !!member.photo_vault_id;
  const open = !!member.photo_id && !inVault;
  const has = open || inVault;

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toastError(e); } finally { setBusy(false); } };

  const toVault = () => run(async () => {
    const blob = await (await fetch(photoUrl(member.photo_id), { credentials: 'same-origin' })).blob();
    const { id } = await uploadToVault(new File([blob], `Photo of ${member.name}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type }));
    loadVault();
    await setPhoto(member, { photo_vault_id: id }, 'Photo moved to the vault: it now needs the vault password');
  });
  const toOpen = () => run(async () => {
    if (!vaultUrl.current) return;
    if (!(await confirmDialog('Show this photo without a password?', { ok: 'Make visible', detail: 'Anyone who can open Ready will see it. The encrypted copy stays in the vault.' }))) return;
    const blob = await (await fetch(vaultUrl.current)).blob();
    await setPhoto(member, { photo_id: await uploadPhoto(await shrinkImage(blob)) }, 'Photo is now visible without a password');
  });
  const remove = () => run(async () => {
    if (!(await confirmDialog(`Remove the photo of ${member.name}?`, { ok: 'Remove', danger: true, detail: inVault ? 'The file stays in the vault; delete it on the Vault page if you no longer want it.' : 'You can undo this right after.' }))) return;
    await setPhoto(member, {}, 'Photo removed');
  });

  return (
    <div className="col" style={{ gap: 8, marginBottom: 16 }}>
      {open ? (broken
        ? <div className="photo-box"><ImageOff size={28} /><div className="small muted">This photo could not be loaded.</div></div>
        : <img className="member-photo" src={photoUrl(member.photo_id)} alt={`Photo of ${member.name}`} onError={() => setBroken(true)} />)
        : inVault ? <VaultPhoto fileId={member.photo_vault_id} name={member.name} onUrl={(u) => { vaultUrl.current = u; }} />
        : <button type="button" className="photo-box clickable" onClick={() => setPicking(true)}><span style={{ fontSize: 36 }}>{KIND_EMOJI[member.kind] || '🧑'}</span><span className="small"><Camera size={14} style={{ verticalAlign: -2 }} /> Add a photo</span></button>}
      {has && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="tiny muted grow">{inVault ? <><LockKeyhole size={12} style={{ verticalAlign: -1 }} /> In the encrypted vault</> : <><Eye size={12} style={{ verticalAlign: -1 }} /> Visible without a password</>}</span>
          {busy && <Loader2 size={16} className="spin" />}
          <button type="button" className="btn sm" disabled={busy} onClick={() => setPicking(true)}><Camera size={14} /> Change</button>
          {open && v?.configured && <button type="button" className="btn sm" disabled={busy} onClick={toVault}><LockKeyhole size={14} /> Move to vault</button>}
          {inVault && v?.unlocked && <button type="button" className="btn sm" disabled={busy} onClick={toOpen}><Eye size={14} /> Make visible</button>}
          <button type="button" className="btn sm ghost danger" disabled={busy} onClick={remove} aria-label="Remove photo" title="Remove photo"><Trash2 size={14} /></button>
        </div>
      )}
      {picking && <PhotoPicker member={member} onClose={() => setPicking(false)} />}
    </div>
  );
}
