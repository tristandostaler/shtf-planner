import { toDrawable } from './images';

/**
 * Finds a QR code in a photo, in the browser (the photo never leaves the device for this).
 * Uses the built-in BarcodeDetector where there is one (Chrome, Android), else jsQR, at a few sizes:
 * small codes need detail, large blurry ones decode better scaled down.
 */
export async function decodeQr(file: Blob): Promise<string | null> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(await toDrawable(file), { imageOrientation: 'from-image' } as any); } catch { return null; }
  try {
    const BD = (window as any).BarcodeDetector;
    if (BD) {
      try {
        const formats: string[] = await BD.getSupportedFormats?.() || [];
        if (formats.includes('qr_code')) {
          const found = await new BD({ formats: ['qr_code'] }).detect(bitmap);
          if (found?.[0]?.rawValue) return String(found[0].rawValue);
        }
      } catch { /* fall back to jsQR */ }
    }
    const { default: jsQR } = await import('jsqr');
    const long = Math.max(bitmap.width, bitmap.height);
    for (const side of [1000, 1800, 600]) {
      const scale = Math.min(1, side / long);
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
      if (code?.data) return code.data;
      if (scale === 1) break;
    }
    return null;
  } finally { bitmap.close(); }
}

/** A short label for a decoded code: the host of a link, else the start of the text. */
export const qrLabel = (s: string) => { try { const u = new URL(s); return u.host + (u.pathname.length > 1 ? u.pathname.slice(0, 24) : ''); } catch { return s.slice(0, 40); } };
