import { ApiError, BASE } from './api';

/** URL of a photo anyone using Ready can see. */
export const photoUrl = (id: number) => `${BASE}/api/photos/${id}`;

/**
 * Re-encodes a picture as JPEG, at most `max` pixels on its long side, so photos stay small in the database and the
 * backup, and EXIF data such as GPS location is dropped. Pictures the browser cannot draw are returned unchanged.
 */
export async function shrinkImage(file: Blob, max = 1600): Promise<Blob> {
  let src: ImageBitmap | HTMLImageElement;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
  } catch {
    try {
      src = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
        img.src = url;
      });
    } catch { return file; }
  }
  const w = 'naturalWidth' in src ? src.naturalWidth : src.width;
  const h = 'naturalHeight' in src ? src.naturalHeight : src.height;
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d')!.drawImage(src, 0, 0, canvas.width, canvas.height);
  if ('close' in src) src.close();
  return (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.86))) || file;
}

/** Stores a photo anyone using Ready can see; returns its id. */
export async function uploadPhoto(file: Blob): Promise<number> {
  const res = await fetch(`${BASE}/api/photos`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream' }, body: file });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || (res.status === 413 ? 'That picture is too large' : `Upload failed (${res.status})`), res.status);
  return data.id;
}
