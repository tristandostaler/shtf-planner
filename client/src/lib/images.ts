/**
 * Pictures in any common format. Browsers draw JPEG, PNG, WebP, GIF, BMP, AVIF and SVG themselves; HEIC (iPhone, Samsung)
 * and TIFF only in Safari, so those are converted here, with decoders that are only downloaded when needed.
 */

/** For file inputs. Some systems do not count HEIC and the like as image/*, so those are named too. */
export const IMAGE_ACCEPT = 'image/*,.heic,.heif,.avif,.tif,.tiff';

const IMAGE_EXT = /\.(jpe?g|jfif|pjpeg|pjp|png|apng|webp|gif|bmp|avif|hei[cf]s?|hif|tiff?|svg|ico)$/i;

/** By type or name: phones and file managers often give no type, or a generic one. */
export const isImage = (f: File) => f.type.startsWith('image/') || IMAGE_EXT.test(f.name);

/** The formats that may need converting, from the first bytes: a ".jpg" from a phone can really be HEIC. */
async function needsConverting(file: Blob): Promise<'heic' | 'tiff' | null> {
  const b = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const ascii = String.fromCharCode(...b);
  if (ascii.startsWith('II*\0') || ascii.startsWith('MM\0*')) return 'tiff';
  if (ascii.slice(4, 8) !== 'ftyp') return null;
  const brands = ascii.slice(8, Math.min(b.length, new DataView(b.buffer).getUint32(0)));
  if (/avi[fs]/.test(brands)) return null;
  return /hei[cxms]|hev[cxms]|mif1|msf1/.test(brands) ? 'heic' : null;
}

async function tiffToPng(file: Blob): Promise<Blob> {
  const mod: any = await import('utif2');
  const UTIF = mod.default || mod;
  const buf = await file.arrayBuffer();
  // A TIFF can hold several pictures (pages, thumbnails): take the largest.
  const ifds: any[] = UTIF.decode(buf).filter((i: any) => i.t256 && i.t257);
  const page = ifds.sort((a, b) => b.t256[0] * b.t257[0] - a.t256[0] * a.t257[0])[0];
  if (!page) throw new Error('empty TIFF');
  UTIF.decodeImage(buf, page);
  const canvas = document.createElement('canvas');
  canvas.width = page.width; canvas.height = page.height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(page)), page.width, page.height), 0, 0);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('too large'))), 'image/png'));
}

/** The picture in a format this browser can draw: the file itself when it already can. */
export async function toDrawable(file: Blob): Promise<Blob> {
  const kind = await needsConverting(file);
  if (!kind) return file;
  try { (await createImageBitmap(file)).close(); return file; } catch { /* convert it */ }
  if (kind === 'tiff') return tiffToPng(file);
  const { heicTo } = await import('heic-to');
  return heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
}

/** Draws a picture as JPEG, at most `max` pixels on its long side. Drops EXIF data such as GPS location. */
export async function toJpegCanvas(file: Blob, max: number): Promise<HTMLCanvasElement> {
  const blob = await toDrawable(file);
  let src: ImageBitmap | HTMLImageElement;
  try {
    src = await createImageBitmap(blob, { imageOrientation: 'from-image' } as any);
  } catch {
    // SVG, and older Safari. <img> goes by the declared type, so a missing one is only fixed for SVG, which has no signature.
    const typed = !blob.type && /<svg[\s>]/i.test(await blob.slice(0, 2000).text()) ? new Blob([blob], { type: 'image/svg+xml' }) : blob;
    src = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(typed);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }
  // An SVG may have no size of its own.
  const w = ('naturalWidth' in src ? src.naturalWidth : src.width) || max;
  const h = ('naturalHeight' in src ? src.naturalHeight : src.height) || max;
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // transparent pictures would turn black as JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  if ('close' in src) src.close();
  return canvas;
}
