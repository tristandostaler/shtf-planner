// Google Drive folder sync into the document vault.
//
// Uses a Google Cloud service account (JSON key) with read-only Drive access: the user shares a Drive
// folder with the service account's email address, and Ready copies every file in it (and its subfolders)
// into the vault on a schedule. No browser sign-in or redirect is needed, so it works under Home Assistant.
// Files are sealed with the vault's public key as they arrive: syncing never needs the vault password.
// Files deleted from Drive are kept in the vault (it is a backup) and flagged as "no longer in Drive".
import { createSign } from 'node:crypto';
import { getDb, getSecret, setSecret } from './db.mjs';
import * as vault from './vault.mjs';

// Fixed hosts. Overridable for tests only; the token_uri inside a pasted key file is ignored on purpose.
const OAUTH_ORIGIN = (process.env.GOOGLE_OAUTH_ORIGIN || 'https://oauth2.googleapis.com').replace(/\/$/, '');
const API_ORIGIN = (process.env.GOOGLE_API_ORIGIN || 'https://www.googleapis.com').replace(/\/$/, '');
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const MAX_FILES = 1000;
const MAX_DEPTH = 6;
const FOLDER = 'application/vnd.google-apps.folder';
// Google Docs/Sheets/Slides/Drawings have no file to download: export them.
const EXPORTS = {
  'application/vnd.google-apps.document': ['application/pdf', '.pdf'],
  'application/vnd.google-apps.presentation': ['application/pdf', '.pdf'],
  'application/vnd.google-apps.drawing': ['application/pdf', '.pdf'],
  'application/vnd.google-apps.spreadsheet': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
};

const err = (message, status = 400) => Object.assign(new Error(message), { status });

const readJson = (k) => { try { return JSON.parse(getSecret(k) || 'null'); } catch { return null; } };
const config = () => readJson('gdrive_config');
const state = () => readJson('gdrive_state') || {};
const saveState = (patch) => setSecret('gdrive_state', JSON.stringify({ ...state(), ...patch }));

/** Accepts a folder link (…/folders/<id>, ?id=<id>) or a bare id. */
export function parseFolderId(input) {
  const s = String(input || '').trim();
  const m = s.match(/\/folders\/([A-Za-z0-9_-]+)/) || s.match(/[?&]id=([A-Za-z0-9_-]+)/);
  const id = m ? m[1] : s;
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) throw err('Paste the link of a Google Drive folder (it contains /folders/…)');
  return id;
}

function parseKey(input) {
  let k = input;
  if (typeof k === 'string') { try { k = JSON.parse(k); } catch { throw err('The service account key must be the JSON file Google gave you'); } }
  if (k?.type !== 'service_account' || !/^[^@\s]+@[^@\s]+$/.test(k.client_email || '') || !/BEGIN PRIVATE KEY/.test(k.private_key || '')) {
    throw err('That is not a service account key: create a JSON key for a service account in Google Cloud');
  }
  return { client_email: k.client_email, private_key: k.private_key };
}

// ---------- auth ----------

let token = null; // { value, exp, email }
const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

async function accessToken(cfg) {
  if (token && token.email === cfg.client_email && token.exp > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64u({ alg: 'RS256', typ: 'JWT' })}.${b64u({ iss: cfg.client_email, scope: SCOPE, aud: `${OAUTH_ORIGIN}/token`, iat: now, exp: now + 3600 })}`;
  let sig;
  try { sig = createSign('RSA-SHA256').update(unsigned).sign(cfg.private_key, 'base64url'); } catch { throw err('The service account private key could not be read'); }
  const res = await fetch(`${OAUTH_ORIGIN}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(20_000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw err(`Google refused the service account key: ${j.error_description || j.error || res.status}`, 502);
  token = { value: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000, email: cfg.client_email };
  return token.value;
}

async function drive(cfg, path, params = {}, { raw = false } = {}) {
  const url = new URL(`${API_ORIGIN}/drive/v3/${path}`);
  for (const [k, v] of Object.entries({ supportsAllDrives: 'true', ...params })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: AbortSignal.timeout(raw ? 300_000 : 30_000) });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const msg = j.error?.message || `HTTP ${res.status}`;
    if (res.status === 404) throw err(`Google Drive: not found. Share the folder with ${cfg.client_email} (Viewer is enough).`, 404);
    throw err(`Google Drive: ${msg}`, res.status === 403 ? 403 : 502);
  }
  return raw ? res : res.json();
}

async function download(cfg, f, exportMime) {
  const res = exportMime
    ? await drive(cfg, `files/${encodeURIComponent(f.id)}/export`, { mimeType: exportMime }, { raw: true })
    : await drive(cfg, `files/${encodeURIComponent(f.id)}`, { alt: 'media' }, { raw: true });
  const len = Number(res.headers.get('content-length') || 0);
  if (len > vault.MAX_FILE_BYTES) { await res.body?.cancel(); throw err('too large'); }
  const chunks = [];
  let total = 0;
  for await (const c of res.body) {
    total += c.length;
    if (total > vault.MAX_FILE_BYTES) throw err('too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

// ---------- config ----------

export function status() {
  const c = config();
  const s = state();
  return {
    connected: !!c,
    serviceAccount: c?.client_email || null,
    folderId: c?.folder_id || null,
    folderName: c?.folder_name || null,
    intervalHours: c?.interval_hours ?? 24,
    enabled: c ? c.enabled !== false : false,
    running: !!syncing,
    lastSyncAt: s.last_sync_at || null,
    lastSuccessAt: s.last_success_at || null,
    lastResult: s.last_result || null,
    lastError: s.last_error || null,
    nextSyncAt: c && c.enabled !== false && s.last_sync_at ? new Date(Date.parse(s.last_sync_at) + (c.interval_hours ?? 24) * 3600_000).toISOString() : null,
  };
}

/** Saves the connection after checking that the folder can be read. Key is optional when already connected. */
export async function connect({ key, folder, intervalHours, enabled } = {}) {
  const prev = config();
  const creds = key ? parseKey(key) : prev ? { client_email: prev.client_email, private_key: prev.private_key } : null;
  if (!creds) throw err('Paste the service account key (JSON)');
  const folder_id = folder ? parseFolderId(folder) : prev?.folder_id;
  if (!folder_id) throw err('Paste the link of the Google Drive folder to sync');
  const hours = intervalHours == null ? prev?.interval_hours ?? 24 : Number(intervalHours);
  if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 30) throw err('Sync every 1 to 720 hours');
  const cfg = { ...creds, folder_id };
  const meta = await drive(cfg, `files/${encodeURIComponent(folder_id)}`, { fields: 'id,name,mimeType' });
  if (meta.mimeType !== FOLDER) throw err('That link is a file, not a folder');
  const changedFolder = prev && prev.folder_id !== folder_id;
  setSecret('gdrive_config', JSON.stringify({ ...cfg, folder_name: meta.name, interval_hours: hours, enabled: enabled ?? prev?.enabled ?? true }));
  if (changedFolder) saveState({ last_sync_at: null });
  vault.notifyChange();
  return status();
}

export function disconnect() {
  setSecret('gdrive_config', null);
  setSecret('gdrive_state', null);
  token = null;
  vault.notifyChange();
  return status();
}

// ---------- sync ----------

let syncing = null;

async function listTree(cfg) {
  const out = [];
  const walk = async (folderId, prefix, depth) => {
    let pageToken;
    do {
      const r = await drive(cfg, 'files', {
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, md5Checksum, modifiedTime, size)',
        pageSize: '200', includeItemsFromAllDrives: 'true', ...(pageToken ? { pageToken } : {}),
      });
      for (const f of r.files || []) {
        if (f.mimeType === FOLDER) { if (depth < MAX_DEPTH) await walk(f.id, `${prefix}${f.name}/`, depth + 1); }
        else if (out.length < MAX_FILES) out.push({ ...f, path: `${prefix}${f.name}` });
      }
      pageToken = r.nextPageToken;
    } while (pageToken && out.length < MAX_FILES);
  };
  await walk(cfg.folder_id, '', 0);
  return out;
}

async function runSync() {
  const cfg = config();
  if (!cfg) throw err('Connect a Google Drive folder first', 409);
  if (!vault.isConfigured()) throw err('Set up the vault password first', 409);
  const started = new Date().toISOString();
  const result = { added: 0, updated: 0, unchanged: 0, skipped: [], missing: 0 };
  try {
    const files = await listTree(cfg);
    const db = getDb();
    const known = new Map(db.prepare('SELECT drive_id, drive_version FROM vault_files WHERE drive_id IS NOT NULL').all().map((r) => [r.drive_id, r.drive_version]));
    for (const f of files) {
      const exp = EXPORTS[f.mimeType];
      if (f.mimeType.startsWith('application/vnd.google-apps.') && !exp) { result.skipped.push({ name: f.path, reason: 'not a file that can be downloaded' }); continue; }
      if (Number(f.size) > vault.MAX_FILE_BYTES) { result.skipped.push({ name: f.path, reason: 'larger than 50 MB' }); continue; }
      const version = f.md5Checksum || f.modifiedTime || '';
      if (known.has(f.id) && known.get(f.id) === version) {
        db.prepare('UPDATE vault_files SET drive_missing = 0 WHERE drive_id = ?').run(f.id);
        result.unchanged++;
        continue;
      }
      let data;
      try { data = await download(cfg, f, exp?.[0]); } catch (e) {
        result.skipped.push({ name: f.path, reason: e.message === 'too large' ? 'larger than 50 MB' : e.message });
        continue;
      }
      const name = exp && !f.name.toLowerCase().endsWith(exp[1]) ? `${f.name}${exp[1]}` : f.name;
      vault.addFile({ name, mime: exp?.[0] || f.mimeType, data, source: 'gdrive', driveId: f.id, driveVersion: version, path: exp ? `${f.path}${exp[1]}` : f.path }, { quiet: true });
      if (known.has(f.id)) result.updated++; else result.added++;
    }
    // Only a complete listing can tell what was removed from Drive.
    if (files.length < MAX_FILES) {
      const seen = new Set(files.map((f) => f.id));
      for (const r of db.prepare('SELECT id, drive_id FROM vault_files WHERE drive_id IS NOT NULL').all()) {
        const gone = !seen.has(r.drive_id);
        db.prepare('UPDATE vault_files SET drive_missing = ? WHERE id = ?').run(gone ? 1 : 0, r.id);
        if (gone) result.missing++;
      }
    }
    result.skipped = result.skipped.slice(0, 50);
    saveState({ last_sync_at: started, last_success_at: new Date().toISOString(), last_result: result, last_error: null });
    return result;
  } catch (e) {
    saveState({ last_sync_at: started, last_error: e.message });
    throw e;
  } finally {
    vault.notifyChange();
  }
}

/** Runs one sync (or joins the one already running). */
export function syncNow() {
  if (!syncing) syncing = runSync().finally(() => { syncing = null; });
  return syncing;
}

function due() {
  const c = config();
  if (!c || c.enabled === false || !vault.isConfigured() || syncing) return false;
  const last = Date.parse(state().last_sync_at || '') || 0;
  return Date.now() - last >= (c.interval_hours ?? 24) * 3600_000;
}

let timer = null;
export function startScheduler({ everyMs = 5 * 60_000, firstMs = 30_000 } = {}) {
  if (timer) return;
  const tick = () => { if (due()) syncNow().catch((e) => console.warn('[gdrive] sync failed:', e.message)); };
  setTimeout(tick, firstMs).unref?.();
  timer = setInterval(tick, everyMs);
  timer.unref?.();
}
