// Document vault: files stored encrypted in the database, readable only with the vault password.
//
// Design (sealed boxes, so files can be added without the password but only read with it):
// - The vault has an X25519 key pair. The public key is stored in the clear; the private key is
//   encrypted (AES-256-GCM) with a key derived from the password by scrypt.
// - Each file and its metadata (name, type) are sealed to the public key: a fresh ephemeral X25519 key,
//   ECDH + HKDF-SHA256 -> AES-256-GCM. Uploads and the background Google Drive sync only need the public key.
// - Reading needs the private key: POST /api/vault/unlock with the password returns a short-lived token
//   (kept in memory only, gone on restart). Wrong passwords are slowed down and locked out after a few tries.
// What stays readable without the password: how many files there are, their sizes, dates, which checklist
// document each is linked to, and Google Drive file ids (to know what is already synced).
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { statfsSync } from 'node:fs';
import { getDb, tx, getSecret, setSecret, DATA_DIR } from './db.mjs';
import { bus } from './crud.mjs';

// Largest file the vault accepts (VAULT_MAX_FILE_MB, default 4 GB) and the encryption chunk size.
export const MAX_FILE_BYTES = Math.max(1, Number(process.env.VAULT_MAX_FILE_MB) || 4096) * 1024 * 1024;
const CHUNK_BYTES = Math.max(1024, Number(process.env.VAULT_CHUNK_BYTES) || 4 * 1024 * 1024);
const MIN_PASSWORD = 8;
const SESSION_MS = 10 * 60 * 1000;
const KDF = { N: 2 ** 15, r: 8, p: 1 };
const INFO = Buffer.from('ready-vault-v1');
const SPKI_LEN = 44; // DER-encoded X25519 public key

const err = (message, status = 400, code) => Object.assign(new Error(message), { status, code });

const kdf = (password, salt, { N, r, p }) => new Promise((resolve, reject) =>
  scrypt(String(password).normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))));

function gcmEncrypt(key, plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return { iv, tag: c.getAuthTag(), ct };
}
function gcmDecrypt(key, iv, tag, ct) {
  const d = createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

// ---------- keys ----------

const readKeys = () => { const s = getSecret('vault_keys'); return s ? JSON.parse(s) : null; };
export const isConfigured = () => !!readKeys();

let pubCache = null;
function publicKey() {
  const k = readKeys();
  if (!k) throw err('Set up the vault first', 409, 'VAULT_NOT_SET_UP');
  if (pubCache?.b64 !== k.pub) pubCache = { b64: k.pub, key: createPublicKey({ key: Buffer.from(k.pub, 'base64'), format: 'der', type: 'spki' }) };
  return pubCache.key;
}

async function wrapPrivate(pkcs8, password) {
  const salt = randomBytes(16);
  const key = await kdf(password, salt, KDF);
  const { iv, tag, ct } = gcmEncrypt(key, pkcs8);
  return { ...KDF, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: tag.toString('base64'), ct: ct.toString('base64') };
}

async function unwrapPrivate(k, password) {
  const key = await kdf(password, Buffer.from(k.salt, 'base64'), k);
  try {
    const pkcs8 = gcmDecrypt(key, Buffer.from(k.iv, 'base64'), Buffer.from(k.tag, 'base64'), Buffer.from(k.ct, 'base64'));
    return createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  } catch { return null; }
}

function checkPassword(p) {
  if (typeof p !== 'string' || p.length < MIN_PASSWORD) throw err(`Use a vault password of at least ${MIN_PASSWORD} characters`);
  if (p.length > 1024) throw err('That password is too long');
}

// ---------- sealing ----------

export function seal(plain, pub = publicKey()) {
  const eph = generateKeyPairSync('x25519');
  const ephPub = eph.publicKey.export({ format: 'der', type: 'spki' });
  const key = Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: eph.privateKey, publicKey: pub }), ephPub, INFO, 32));
  const { iv, tag, ct } = gcmEncrypt(key, plain);
  return Buffer.concat([Buffer.from([1]), ephPub, iv, tag, ct]);
}

export function unseal(blob, priv) {
  const b = Buffer.from(blob);
  if (b[0] !== 1) throw err('Unknown vault format', 500);
  const ephPub = b.subarray(1, 1 + SPKI_LEN);
  const iv = b.subarray(1 + SPKI_LEN, 13 + SPKI_LEN);
  const tag = b.subarray(13 + SPKI_LEN, 29 + SPKI_LEN);
  const key = Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: priv, publicKey: createPublicKey({ key: ephPub, format: 'der', type: 'spki' }) }), ephPub, INFO, 32));
  return gcmDecrypt(key, iv, tag, b.subarray(29 + SPKI_LEN));
}

// ---------- sessions & brute-force protection ----------

const sessions = new Map(); // token -> { priv, expires }
const attempts = { fails: 0, until: 0 };

function newSession(priv) {
  const token = randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_MS;
  sessions.set(token, { priv, expires });
  return { token, expiresAt: new Date(expires).toISOString() };
}

/** The private key for a valid token (sliding expiry), or null. */
export function sessionKey(token) {
  if (!token || typeof token !== 'string') return null;
  for (const [t, s] of sessions) if (s.expires < Date.now()) sessions.delete(t);
  for (const [t, s] of sessions) {
    if (t.length === token.length && timingSafeEqual(Buffer.from(t), Buffer.from(token))) {
      s.expires = Date.now() + SESSION_MS;
      return s.priv;
    }
  }
  return null;
}
export function requireKey(token) {
  const k = sessionKey(token);
  if (!k) throw err('Unlock the vault with its password first', 401, 'VAULT_LOCKED');
  return k;
}
export const lock = (token) => { if (token) sessions.delete(token); };
const lockAll = () => sessions.clear();

// ---------- setup / unlock / password ----------

export async function setup(password) {
  checkPassword(password);
  if (isConfigured()) throw err('The vault is already set up', 409);
  const { publicKey: pub, privateKey: priv } = generateKeyPairSync('x25519');
  const wrapped = await wrapPrivate(priv.export({ format: 'der', type: 'pkcs8' }), password);
  setSecret('vault_keys', JSON.stringify({ v: 1, pub: pub.export({ format: 'der', type: 'spki' }).toString('base64'), ...wrapped, created_at: new Date().toISOString() }));
  emit();
  return newSession(priv);
}

// One at a time: tries sent together would all pass the check before the first is counted.
let checking = Promise.resolve();

async function verify(password) {
  const p = checking.then(() => checkOnce(password));
  checking = p.catch(() => {});
  try { return await p; } catch (e) {
    if (e.code === 'VAULT_PASSWORD') await new Promise((r) => setTimeout(r, 700));
    throw e;
  }
}

async function checkOnce(password) {
  const k = readKeys();
  if (!k) throw err('Set up the vault first', 409, 'VAULT_NOT_SET_UP');
  const now = Date.now();
  if (attempts.until > now) throw err(`Too many wrong passwords. Try again in ${Math.ceil((attempts.until - now) / 1000)} s.`, 429, 'VAULT_THROTTLED');
  const priv = typeof password === 'string' && password.length <= 1024 ? await unwrapPrivate(k, password) : null;
  if (!priv) {
    attempts.fails++;
    if (attempts.fails >= 5) attempts.until = Date.now() + Math.min(15 * 60_000, 30_000 * 2 ** (attempts.fails - 5));
    throw err('Wrong vault password', 401, 'VAULT_PASSWORD');
  }
  attempts.fails = 0; attempts.until = 0;
  return { k, priv };
}

export async function unlock(password) {
  const { priv } = await verify(password);
  return newSession(priv);
}

export async function changePassword(oldPassword, newPassword) {
  checkPassword(newPassword);
  const { k, priv } = await verify(oldPassword);
  const wrapped = await wrapPrivate(priv.export({ format: 'der', type: 'pkcs8' }), newPassword);
  setSecret('vault_keys', JSON.stringify({ ...k, ...wrapped, changed_at: new Date().toISOString() }));
  lockAll();
  return newSession(priv);
}

/** Deletes every file and the keys. Used when the password is lost. */
export function destroy() {
  tx(() => {
    getDb().exec('DELETE FROM vault_chunks; DELETE FROM vault_links; DELETE FROM vault_files;');
    setSecret('vault_keys', null);
  });
  lockAll();
  emit();
}

// ---------- files ----------

const emit = () => bus.emit('change', { collections: ['vault', 'documents'], source: 'vault' });

const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 300) || 'file';
const cleanMime = (m) => (/^[\w.+-]+\/[\w.+-]+$/.test(String(m || '')) ? String(m).toLowerCase() : 'application/octet-stream');

/** Validates a list of checklist document ids (a single id or null also works). */
function checkDocuments(ids) {
  const list = ids == null || ids === '' ? [] : Array.isArray(ids) ? ids : [ids];
  if (list.length > 200) throw err('Link a file to at most 200 documents');
  const out = [...new Set(list.map(Number))];
  for (const n of out) if (!Number.isInteger(n) || !getDb().prepare('SELECT 1 FROM documents WHERE id = ?').get(n)) throw err(`Document ${n} does not exist`);
  return out;
}

function setLinks(fileId, docIds) {
  const db = getDb();
  db.prepare('DELETE FROM vault_links WHERE file_id = ?').run(fileId);
  const ins = db.prepare('INSERT INTO vault_links(file_id, document_id) VALUES (?, ?)');
  for (const d of docIds) ins.run(fileId, d);
}

// Format 2 (current): each file gets a random content key K and nonce prefix P, sealed to the vault
// (content_key). The content is split into CHUNK_BYTES pieces, each AES-256-GCM encrypted with K and
// IV = P || index. The index and an is-last flag are authenticated, so chunks cannot be reordered,
// swapped between positions or cut off at the end without decryption failing.
// Format 1 (files added by 1.3.0–1.5.0): the whole file sealed in vault_files.data. Still readable.

const chunkIv = (prefix, i) => { const iv = Buffer.alloc(12); prefix.copy(iv, 0); iv.writeUInt32BE(i, 8); return iv; };
const chunkAad = (i, last) => { const a = Buffer.alloc(5); a.writeUInt32BE(i, 0); a[4] = last ? 1 : 0; return a; };

function encryptChunk(key, prefix, i, last, plain) {
  const c = createCipheriv('aes-256-gcm', key, chunkIv(prefix, i));
  c.setAAD(chunkAad(i, last));
  return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
}
function decryptChunk(key, prefix, i, last, blob) {
  const b = Buffer.from(blob);
  const d = createDecipheriv('aes-256-gcm', key, chunkIv(prefix, i));
  d.setAAD(chunkAad(i, last));
  d.setAuthTag(b.subarray(b.length - 16));
  return Buffer.concat([d.update(b.subarray(0, b.length - 16)), d.final()]);
}

const tooBig = () => err(`Files can be at most ${fmtLimit()}`, 413);
const fmtLimit = () => (MAX_FILE_BYTES >= 1024 ** 3 ? `${+(MAX_FILE_BYTES / 1024 ** 3).toFixed(1)} GB` : `${Math.round(MAX_FILE_BYTES / 1024 ** 2)} MB`);

/** Free bytes on the disk holding the database, or Infinity when it cannot be read. */
export function freeBytes() {
  try { const s = statfsSync(DATA_DIR); return s.bavail * s.bsize; } catch { return Infinity; }
}
/** Refuses a file that would not fit, keeping some room for the database itself. */
export function checkSpace(bytes) {
  if (bytes > MAX_FILE_BYTES) throw tooBig();
  if (bytes && bytes + 200 * 1024 * 1024 > freeBytes()) throw err('Not enough free disk space for that file', 507);
}

/**
 * Starts adding a file. Feed it with write(buffer) (any sizes), then finish(); abort() on failure.
 * Only the vault's public key is needed. For Drive files, finish() replaces an existing copy with the
 * same drive_id in place (same id, so its document links stay).
 */
export function createWriter({ name, mime, documentId = null, documentIds = null, source = 'upload', driveId = null, driveVersion = null, driveFolder = null, path = null }) {
  const pub = publicKey();
  const docs = checkDocuments(documentIds ?? documentId);
  const db = getDb();
  const key = randomBytes(32);
  const prefix = randomBytes(8);
  const meta = seal(Buffer.from(JSON.stringify({ name: cleanName(name), mime: cleanMime(mime), ...(path ? { path: String(path).slice(0, 1000) } : {}) })), pub);
  const id = Number(db.prepare('INSERT INTO vault_files(source, size, meta, data, format, content_key, complete) VALUES (?, 0, ?, ?, 2, ?, 0)')
    .run(source, meta, Buffer.alloc(0), seal(Buffer.concat([key, prefix]), pub)).lastInsertRowid);
  const insChunk = db.prepare('INSERT INTO vault_chunks(file_id, idx, data) VALUES (?, ?, ?)');
  let pending = [];
  let pendingLen = 0;
  let idx = 0;
  let size = 0;
  let state = 'open';

  const take = (n) => {
    const all = pending.length === 1 ? pending[0] : Buffer.concat(pending, pendingLen);
    const out = all.subarray(0, n);
    const rest = all.subarray(n);
    pending = rest.length ? [Buffer.from(rest)] : [];
    pendingLen = rest.length;
    return out;
  };
  const flush = (plain, last) => { insChunk.run(id, idx, encryptChunk(key, prefix, idx, last, plain)); idx++; };
  const abort = () => {
    if (state === 'done' || state === 'aborted') return;
    state = 'aborted';
    db.prepare('DELETE FROM vault_files WHERE id = ?').run(id);
  };

  return {
    id,
    get size() { return size; },
    write(buf) {
      if (state !== 'open') throw err('This upload was closed', 500);
      if (!buf?.length) return;
      size += buf.length;
      if (size > MAX_FILE_BYTES) { abort(); throw tooBig(); }
      pending.push(Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
      pendingLen += buf.length;
      // Keep at least one byte back: the last chunk is only known when the stream ends.
      while (pendingLen > CHUNK_BYTES) flush(take(CHUNK_BYTES), false);
    },
    finish({ quiet = false } = {}) {
      if (state !== 'open') throw err('This upload was closed', 500);
      if (!size) { abort(); throw err('That file is empty'); }
      flush(take(pendingLen), true);
      state = 'done';
      let finalId = id;
      tx(() => {
        const existing = driveId ? db.prepare('SELECT id FROM vault_files WHERE drive_id = ? AND complete = 1').get(driveId) : null;
        if (existing) {
          // Swap the new content into the existing row.
          db.prepare('DELETE FROM vault_chunks WHERE file_id = ?').run(existing.id);
          db.prepare('UPDATE vault_chunks SET file_id = ? WHERE file_id = ?').run(existing.id, id);
          db.prepare(`UPDATE vault_files SET size = ?, meta = ?, data = ?, format = 2, content_key = (SELECT content_key FROM vault_files WHERE id = ?), drive_version = ?,
            drive_folder = COALESCE(?, drive_folder), drive_missing = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
            .run(size, meta, Buffer.alloc(0), id, driveVersion, driveFolder, existing.id);
          db.prepare('DELETE FROM vault_files WHERE id = ?').run(id);
          finalId = existing.id;
        } else {
          db.prepare('UPDATE vault_files SET size = ?, complete = 1, drive_id = ?, drive_version = ?, drive_folder = ? WHERE id = ?').run(size, driveId, driveVersion, driveFolder, id);
          if (docs.length) setLinks(id, docs);
        }
      });
      if (!quiet) emit();
      return { id: finalId, size };
    },
    abort,
  };
}

/** The name and place of a Drive file whose content did not change. Sealed again each time: without the password nothing tells whether they are new. */
export function describeDriveFile(driveId, { name, mime, path, driveFolder }) {
  const meta = seal(Buffer.from(JSON.stringify({ name: cleanName(name), mime: cleanMime(mime), ...(path ? { path: String(path).slice(0, 1000) } : {}) })), publicKey());
  getDb().prepare('UPDATE vault_files SET meta = ?, drive_missing = 0, drive_folder = ? WHERE drive_id = ? AND complete = 1').run(meta, driveFolder, driveId);
}

/** Adds a file that is already in memory. */
export function addFile(opts, { quiet = false } = {}) {
  const buf = Buffer.isBuffer(opts.data) ? opts.data : Buffer.from(opts.data || '');
  if (!buf.length) throw err('That file is empty');
  if (buf.length > MAX_FILE_BYTES) throw tooBig();
  const w = createWriter(opts);
  try { w.write(buf); return w.finish({ quiet }); } catch (e) { w.abort(); throw e; }
}

/** { [fileId]: [documentId, …] } for documents that still exist. */
function linksByFile() {
  const out = {};
  for (const r of getDb().prepare('SELECT file_id f, document_id d FROM vault_links WHERE document_id IN (SELECT id FROM documents) ORDER BY document_id').all()) (out[r.f] ||= []).push(r.d);
  return out;
}

/** File list with names: needs an unlocked key. */
export function listFiles(priv) {
  const links = linksByFile();
  return getDb().prepare(`SELECT id, source, size, meta, drive_id, drive_folder, drive_missing, created_at, updated_at FROM vault_files WHERE complete = 1 ORDER BY id DESC`).all().map((r) => {
    let m = {};
    try { m = JSON.parse(unseal(r.meta, priv).toString('utf8')); } catch { m = { name: '(unreadable)', mime: 'application/octet-stream' }; }
    return { id: r.id, document_ids: links[r.id] || [], source: r.source, size: r.size, name: m.name, mime: m.mime, path: m.path || null, from_drive: !!r.drive_id, drive_folder: r.drive_folder || null, drive_missing: !!r.drive_missing, created_at: r.created_at, updated_at: r.updated_at };
  });
}

/**
 * Opens a file for reading: { name, mime, size, chunks() } where chunks() yields the decrypted content
 * piece by piece and throws if anything was tampered with or is missing.
 */
export function openFile(id, priv) {
  const db = getDb();
  const r = db.prepare('SELECT id, meta, size, format, content_key FROM vault_files WHERE id = ? AND complete = 1').get(Number(id));
  if (!r) throw err('File not found', 404);
  const m = JSON.parse(unseal(r.meta, priv).toString('utf8'));
  function* chunks() {
    if (r.format !== 2) { yield unseal(db.prepare('SELECT data FROM vault_files WHERE id = ?').get(r.id).data, priv); return; }
    const kp = unseal(r.content_key, priv);
    const key = kp.subarray(0, 32);
    const prefix = kp.subarray(32, 40);
    const n = db.prepare('SELECT COUNT(*) n, MAX(idx) m FROM vault_chunks WHERE file_id = ?').get(r.id);
    if (!n.n || n.m !== n.n - 1) throw err('This file is damaged: parts of it are missing', 500);
    const get = db.prepare('SELECT data FROM vault_chunks WHERE file_id = ? AND idx = ?');
    for (let i = 0; i < n.n; i++) {
      try { yield decryptChunk(key, prefix, i, i === n.n - 1, get.get(r.id, i).data); } catch (e) {
        if (e.status) throw e;
        throw err('This file is damaged and cannot be decrypted', 500);
      }
    }
  }
  return { name: m.name, mime: m.mime, size: r.size, chunks };
}

/** The whole file in memory (small files and tests). */
export function readFile(id, priv) {
  const f = openFile(id, priv);
  return { name: f.name, mime: f.mime, data: Buffer.concat([...f.chunks()]) };
}

// ---------- download tickets ----------
// A browser can only stream a big download to disk when it navigates to a URL, which cannot carry the
// x-vault-token header. So an unlocked client asks for a one-time ticket that is valid for one minute.

const tickets = new Map(); // ticket -> { fileId, priv, inline, expires }
export function createTicket(fileId, priv, { inline = false } = {}) {
  const r = getDb().prepare('SELECT 1 FROM vault_files WHERE id = ? AND complete = 1').get(Number(fileId));
  if (!r) throw err('File not found', 404);
  for (const [t, v] of tickets) if (v.expires < Date.now()) tickets.delete(t);
  const ticket = randomBytes(32).toString('base64url');
  tickets.set(ticket, { fileId: Number(fileId), priv, inline: !!inline, expires: Date.now() + 60_000 });
  return { ticket };
}
/** Uses up a ticket: { file, inline } or throws. */
export function redeemTicket(ticket) {
  const v = typeof ticket === 'string' ? tickets.get(ticket) : null;
  if (v) tickets.delete(ticket);
  if (!v || v.expires < Date.now()) throw err('This download link has expired. Try again.', 410);
  return { file: openFile(v.fileId, v.priv), inline: v.inline };
}

/** Sets the checklist documents a file backs up (replaces the previous list; [] unlinks). */
export function linkFile(id, documentIds) {
  const docs = checkDocuments(documentIds);
  const fileId = Number(id);
  if (!getDb().prepare('SELECT 1 FROM vault_files WHERE id = ? AND complete = 1').get(fileId)) throw err('File not found', 404);
  tx(() => setLinks(fileId, docs));
  emit();
  return { ok: true };
}

export function deleteFile(id) {
  const info = getDb().prepare('DELETE FROM vault_files WHERE id = ? AND complete = 1').run(Number(id));
  if (!info.changes) throw err('File not found', 404);
  emit();
  return { ok: true };
}

/** { [documentId]: number of vault files }, only for documents that still exist. Needs no password. */
export function filesByDocument() {
  const out = {};
  for (const r of getDb().prepare('SELECT document_id d, COUNT(*) n FROM vault_links WHERE document_id IN (SELECT id FROM documents) GROUP BY document_id').all()) out[r.d] = r.n;
  return out;
}

export function summary(token) {
  const t = getDb().prepare('SELECT COUNT(*) n, COALESCE(SUM(size), 0) bytes, SUM(source = \'gdrive\') drive FROM vault_files WHERE complete = 1').get();
  return { configured: isConfigured(), unlocked: !!sessionKey(token), files: t.n, bytes: t.bytes, driveFiles: t.drive || 0, byDocument: filesByDocument(), maxFileBytes: MAX_FILE_BYTES, freeBytes: Number.isFinite(freeBytes()) ? freeBytes() : null };
}

export { emit as notifyChange };
