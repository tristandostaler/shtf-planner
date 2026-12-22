import { ApiError, BASE } from './api';
import { toJpegCanvas } from './images';

/** URL of a photo anyone using Ready can see. */
export const photoUrl = (id: number) => `${BASE}/api/photos/${id}`;

/**
 * Re-encodes a picture as JPEG, at most `max` pixels on its long side, so photos stay small in the database and the
 * backup, and EXIF data such as GPS location is dropped. Pictures that cannot be read are returned unchanged.
 */
export async function shrinkImage(file: Blob, max = 1600): Promise<Blob> {
  let canvas: HTMLCanvasElement;
  try { canvas = await toJpegCanvas(file, max); } catch { return file; }
  return (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.86))) || file;
}

/** Stores a photo anyone using Ready can see; returns its id. */
export async function uploadPhoto(file: Blob): Promise<number> {
  const res = await fetch(`${BASE}/api/photos`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream' }, body: file });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || (res.status === 413 ? 'That picture is too large' : `Upload failed (${res.status})`), res.status);
  return data.id;
}
