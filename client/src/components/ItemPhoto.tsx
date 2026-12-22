import { useRef, useState } from 'react';
import { Camera, Loader2, Trash2, ImageOff } from 'lucide-react';
import { toastError } from './ui';
import { IMAGE_ACCEPT } from '../lib/images';
import { photoUrl, shrinkImage, uploadPhoto } from '../lib/memberPhotos';

/**
 * Photo field of a record form (supplies): picking a picture uploads it right away and puts its id in the draft, so it
 * is saved, and undone, with the rest of the record.
 */
export function ItemPhotoField({ value, onChange }: { value?: number | null; onChange: (id: number | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try { onChange(await uploadPhoto(await shrinkImage(f))); setBroken(false); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <div className="col" style={{ gap: 8 }}>
      <input ref={input} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      {busy ? <div className="photo-box item"><Loader2 size={24} className="spin" /></div>
        : value ? (broken
          ? <div className="photo-box item"><ImageOff size={24} /><span className="small muted">This photo could not be loaded.</span></div>
          : <img className="member-photo item" src={photoUrl(value)} alt="Photo of the item" onError={() => setBroken(true)} />)
        : <button type="button" className="photo-box item clickable" onClick={() => input.current?.click()}><Camera size={24} /><span className="small">Take or choose a picture</span></button>}
      {value && !busy && (
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" onClick={() => input.current?.click()}><Camera size={14} /> Change</button>
          <button type="button" className="btn sm ghost danger" onClick={() => onChange(null)} aria-label="Remove photo" title="Remove photo"><Trash2 size={14} /></button>
        </div>
      )}
    </div>
  );
}

/** Small square picture of a record in a list, or nothing. */
export function Thumb({ id, size = 36 }: { id?: number | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (!id || broken) return null;
  return <img className="thumb" src={photoUrl(id)} alt="" loading="lazy" width={size} height={size} onError={() => setBroken(true)} />;
}
