/** Most photos the assistant takes per message (the server enforces the same limit). */
export const MAX_PHOTOS = 4;
const MAX_SIDE = 1600;

/**
 * Turns a picked or captured photo into a JPEG data URL no larger than MAX_SIDE on its long side.
 * Phone photos are 3–12 MB; this keeps each one around 200–500 KB, which is plenty for the model to
 * read labels and dates, and also strips EXIF data such as GPS location.
 */
export async function photoToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} is not a photo`);
  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
  } catch {
    // Older Safari, or HEIC it can display but not decode as a bitmap
    bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}. Try a JPEG or PNG.`)); };
      img.src = url;
    });
  }
  const w = 'naturalWidth' in bitmap ? bitmap.naturalWidth : bitmap.width;
  const h = 'naturalHeight' in bitmap ? bitmap.naturalHeight : bitmap.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // transparent PNGs would turn black as JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if ('close' in bitmap) bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

export async function photosToDataUrls(files: FileList | File[]): Promise<string[]> {
  return Promise.all([...files].filter((f) => f.type.startsWith('image/')).slice(0, MAX_PHOTOS).map(photoToDataUrl));
}
