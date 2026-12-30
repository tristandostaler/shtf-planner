// Photos of household members and of supplies that anyone using Ready may see (unencrypted). Member photos the
// household wants kept private go into the vault instead (members.photo_vault_id) and are handled by vault.mjs.
//
// A photo row is never changed, only added: a record's photo_id points at one. A photo stays while a record uses it
// or the activity log mentions it (so undo can bring it back); prunePhotos() removes the rest.
import { getDb } from './db.mjs';

/** Collections whose records can have a photo_id. */
export const PHOTO_COLLECTIONS = ['members', 'inventory'];
const usedIds = () => PHOTO_COLLECTIONS.map((c) => `SELECT photo_id FROM ${c} WHERE photo_id IS NOT NULL`).join(' UNION ');

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const err = (message, status = 400) => Object.assign(new Error(message), { status });

/** The image type from the file's first bytes, or null. The type the browser sends is not trusted. */
export function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 0, 6) === 'GIF87a' || buf.toString('latin1', 0, 6) === 'GIF89a') return 'image/gif';
  return null;
}

export function addPhoto(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw err('That file is empty');
  if (buf.length > MAX_PHOTO_BYTES) throw err(`Photos can be at most ${MAX_PHOTO_BYTES / 1024 / 1024} MB`, 413);
  const mime = sniffImage(buf);
  if (!mime) throw err('Use a JPEG, PNG, WebP or GIF picture');
  // The same picture, from another phone or sent again: one photo. Counts as new, so that it is not pruned before its record says that it uses it.
  const same = getDb().prepare('SELECT id FROM photos WHERE length(data) = ? AND data = ? LIMIT 1').get(buf.length, buf);
  if (same) { getDb().prepare("UPDATE photos SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(same.id); return { id: same.id, mime, size: buf.length }; }
  const id = Number(getDb().prepare('INSERT INTO photos(mime, data) VALUES (?, ?)').run(mime, buf).lastInsertRowid);
  return { id, mime, size: buf.length };
}

export function getPhoto(id) {
  const r = getDb().prepare('SELECT id, mime, data FROM photos WHERE id = ?').get(Number(id));
  if (!r) throw err('Photo not found', 404);
  return r;
}

/** Removes photos no record uses and the activity log does not mention, once they are a day old. */
export function prunePhotos() {
  const db = getDb();
  const used = new Set(db.prepare(usedIds()).all().map((r) => r.photo_id));
  for (const r of db.prepare(`SELECT "before" b, "after" a FROM changelog WHERE collection IN (${PHOTO_COLLECTIONS.map(() => '?').join(', ')})`).all(...PHOTO_COLLECTIONS)) {
    for (const j of [r.b, r.a]) { const m = j && /"photo_id":(\d+)/.exec(j); if (m) used.add(Number(m[1])); }
  }
  const old = db.prepare(`SELECT id FROM photos WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')`).all();
  const del = db.prepare('DELETE FROM photos WHERE id = ?');
  let n = 0;
  for (const { id } of old) if (!used.has(id)) { del.run(id); n++; }
  return n;
}

/** Photos in use, for the backup file: [{ id, mime, data (base64) }]. */
export function exportPhotos() {
  return getDb().prepare(`SELECT p.id, p.mime, p.data FROM photos p WHERE p.id IN (${usedIds()})`).all()
    .map((r) => ({ id: r.id, mime: r.mime, data: Buffer.from(r.data).toString('base64') }));
}

/** Puts photos from a backup back under their own ids. Call inside the import transaction, after clearing. */
export function importPhotos(list) {
  const ins = getDb().prepare('INSERT INTO photos(id, mime, data) VALUES (?, ?, ?)');
  for (const p of Array.isArray(list) ? list : []) {
    const buf = typeof p?.data === 'string' ? Buffer.from(p.data, 'base64') : null;
    const mime = sniffImage(buf);
    if (!mime || !Number.isInteger(p.id) || buf.length > MAX_PHOTO_BYTES) continue;
    ins.run(p.id, mime, buf);
  }
}
