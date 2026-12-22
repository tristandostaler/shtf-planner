import { isImage, toJpegCanvas } from './images';

/** Most photos the assistant takes per message (the server enforces the same limit). */
export const MAX_PHOTOS = 4;
const MAX_SIDE = 1600;

/**
 * Turns a picked or captured photo, in any format lib/images can read, into a JPEG data URL no larger than MAX_SIDE on
 * its long side. Phone photos are 3–12 MB; this keeps each one around 200–500 KB, which is plenty for the model to
 * read labels and dates, and also strips EXIF data such as GPS location.
 */
export async function photoToDataUrl(file: File): Promise<string> {
  try {
    return (await toJpegCanvas(file, MAX_SIDE)).toDataURL('image/jpeg', 0.85);
  } catch (e: any) {
    if (/dynamically imported|Importing a module/i.test(e?.message || '')) throw new Error('Could not load the photo converter. Check your connection and try again.');
    throw new Error(isImage(file) ? `Could not read ${file.name}. The file may be damaged, or in a format this browser cannot open.` : `${file.name} is not a photo`);
  }
}

export async function photosToDataUrls(files: FileList | File[]): Promise<string[]> {
  return Promise.all([...files].slice(0, MAX_PHOTOS).map(photoToDataUrl));
}
