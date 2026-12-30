// Google Drive folder sync into the document vault (one or more folders).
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
/** The Drive connection; a 1.3.0 config with a single folder_id becomes a one-folder list. */
function config() {
  const c = readJson('gdrive_config');
  if (!c || Array.isArray(c.folders)) return c;
  const { folder_id, folder_name, ...rest } = c;
  const migrated = { ...rest, folders: folder_id ? [{ id: folder_id, name: folder_name || 'Google Drive' }] : [] };
  if (folder_id) getDb().prepare('UPDATE vault_files SET drive_folder = ? WHERE drive_id IS NOT NULL AND drive_folder IS NULL').run(folder_id);
  setSecret('gdrive_config', JSON.stringify(migrated));
  return migrated;
}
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
  const res = await fetch(url, { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: AbortSignal.timeout(raw ? 3 * 60 * 60_000 : 30_000) });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const msg = j.error?.message || `HTTP ${res.status}`;
    if (res.status === 404) throw err(`Google Drive: not found. Share the folder with ${cfg.client_email} (Viewer is enough).`, 404);
    throw err(`Google Drive: ${msg}`, res.status === 403 ? 403 : 502);
  }
  return raw ? res : res.json();
}

/** Streams a Drive file into a vault writer (never whole in memory). */
async function download(cfg, f, exportMime, writer) {
  const res = exportMime
    ? await drive(cfg, `files/${encodeURIComponent(f.id)}/export`, { mimeType: exportMime }, { raw: true })
    : await drive(cfg, `files/${encodeURIComponent(f.id)}`, { alt: 'media' }, { raw: true });
  const len = Number(res.headers.get('content-length') || 0);
  if (len > vault.MAX_FILE_BYTES) { await res.body?.cancel(); throw err('too large'); }
  for await (const c of res.body) writer.write(Buffer.from(c));
}

const limitText = () => `larger than ${vault.MAX_FILE_BYTES >= 1024 ** 3 ? `${+(vault.MAX_FILE_BYTES / 1024 ** 3).toFixed(1)} GB` : `${Math.round(vault.MAX_FILE_BYTES / 1024 ** 2)} MB`}`;

// ---------- config ----------
// gdrive_config: { client_email, private_key, interval_hours, enabled, folders: [{ id, name }] }
// gdrive_state:  { last_sync_at, last_success_at, last_result, last_error, folders: { [id]: { error, synced_at } } }

const MAX_FOLDERS = 20;

export function status() {
  const c = config();
  const s = state();
  const counts = Object.fromEntries(getDb().prepare('SELECT drive_folder f, COUNT(*) n, SUM(drive_missing) m FROM vault_files WHERE drive_id IS NOT NULL GROUP BY drive_folder').all().map((r) => [r.f, r]));
  return {
    connected: !!c,
    serviceAccount: c?.client_email || null,
    folders: (c?.folders || []).map((f) => ({
      id: f.id, name: f.name,
      files: counts[f.id]?.n || 0,
      missing: counts[f.id]?.m || 0,
      syncedAt: s.folders?.[f.id]?.synced_at || null,
      error: s.folders?.[f.id]?.error || null,
    })),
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

const saveConfig = (c) => { setSecret('gdrive_config', JSON.stringify(c)); vault.notifyChange(); };

async function checkFolder(cfg, input) {
  const id = parseFolderId(input);
  const meta = await drive(cfg, `files/${encodeURIComponent(id)}`, { fields: 'id,name,mimeType' });
  if (meta.mimeType !== FOLDER) throw err('That link is a file, not a folder');
  return { id, name: meta.name };
}

/**
 * Saves the service account and schedule. The key is optional when already connected; a new key is checked
 * with Google. `folder` (optional) is added to the list, as addFolder does.
 */
export async function connect({ key, folder, intervalHours, enabled } = {}) {
  const prev = config();
  const creds = key ? parseKey(key) : prev ? { client_email: prev.client_email, private_key: prev.private_key } : null;
  if (!creds) throw err('Choose the service account key (JSON)');
  const hours = intervalHours == null ? prev?.interval_hours ?? 24 : Number(intervalHours);
  if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 30) throw err('Sync every 1 to 720 hours');
  if (key) await accessToken(creds);
  let folders = prev?.folders || [];
  if (folder) {
    const f = await checkFolder(creds, folder);
    if (!folders.some((x) => x.id === f.id)) folders = [...folders, f];
  }
  saveConfig({ ...creds, folders, interval_hours: hours, enabled: enabled ?? prev?.enabled ?? true });
  return status();
}

export async function addFolder(input) {
  const c = config();
  if (!c) throw err('Connect a service account first', 409);
  const f = await checkFolder(c, input);
  if (c.folders.some((x) => x.id === f.id)) throw err(`“${f.name}” is already synced`);
  if (c.folders.length >= MAX_FOLDERS) throw err(`Sync at most ${MAX_FOLDERS} folders`);
  saveConfig({ ...c, folders: [...c.folders, f] });
  return status();
}

/** Stops syncing a folder. Its files stay in the vault, marked as no longer in Drive. */
export function removeFolder(id) {
  const c = config();
  if (!c?.folders.some((f) => f.id === id)) throw err('That folder is not synced', 404);
  getDb().prepare('UPDATE vault_files SET drive_missing = 1 WHERE drive_folder = ?').run(id);
  const s = state();
  if (s.folders) { delete s.folders[id]; saveState({ folders: s.folders }); }
  saveConfig({ ...c, folders: c.folders.filter((f) => f.id !== id) });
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

/** Every file below a folder; `complete` is false when the file cap cut the listing short. */
async function listTree(cfg, rootId) {
  const out = [];
  let complete = true;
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
        else complete = false;
      }
      pageToken = r.nextPageToken;
    } while (pageToken && out.length < MAX_FILES);
    if (pageToken) complete = false;
  };
  await walk(rootId, '', 0);
  return { files: out, complete };
}

async function runSync() {
  const cfg = config();
  if (!cfg) throw err('Connect Google Drive first', 409);
  if (!vault.isConfigured()) throw err('Set up the vault password first', 409);
  if (!cfg.folders.length) throw err('Add a Google Drive folder to sync', 409);
  const started = new Date().toISOString();
  const result = { added: 0, updated: 0, unchanged: 0, skipped: [], missing: 0, failed: [] };
  const folderState = { ...(state().folders || {}) };
  // The folders may change, or Drive be disconnected, while this runs.
  const synced = (id) => !!config()?.folders.some((f) => f.id === id);
  const save = (s) => { if (config()) saveState({ ...s, folders: Object.fromEntries(Object.entries(folderState).filter(([id]) => synced(id))) }); };
  try {
    const db = getDb();
    const known = new Map(db.prepare('SELECT drive_id, drive_version FROM vault_files WHERE drive_id IS NOT NULL').all().map((r) => [r.drive_id, r.drive_version]));
    const done = new Set(); // a file shared into two synced folders is copied once
    const renamed = {};
    for (const folder of cfg.folders) {
      if (!synced(folder.id)) continue;
      let listing;
      try {
        // Listing an unshared folder returns nothing rather than an error, so check access first.
        const meta = await drive(cfg, `files/${encodeURIComponent(folder.id)}`, { fields: 'id,name,mimeType,trashed' });
        if (meta.trashed) throw err('The folder is in the Drive trash');
        if (meta.name && meta.name !== folder.name) renamed[folder.id] = meta.name;
        listing = await listTree(cfg, folder.id);
      } catch (e) {
        folderState[folder.id] = { ...folderState[folder.id], error: e.message };
        result.failed.push({ name: folder.name, reason: e.message });
        continue;
      }
      for (const f of listing.files) {
        if (!synced(folder.id)) break;
        if (done.has(f.id)) continue;
        done.add(f.id);
        const path = `${renamed[folder.id] || folder.name}/${f.path}`;
        const exp = EXPORTS[f.mimeType];
        if (f.mimeType.startsWith('application/vnd.google-apps.') && !exp) { result.skipped.push({ name: path, reason: 'not a file that can be downloaded' }); continue; }
        if (Number(f.size) > vault.MAX_FILE_BYTES) { result.skipped.push({ name: path, reason: limitText() }); continue; }
        const name = exp && !f.name.toLowerCase().endsWith(exp[1]) ? `${f.name}${exp[1]}` : f.name;
        const about = { name, mime: exp?.[0] || f.mimeType, path: exp ? `${path}${exp[1]}` : path, driveFolder: folder.id };
        const version = f.md5Checksum || f.modifiedTime || '';
        if (known.has(f.id) && known.get(f.id) === version) {
          vault.describeDriveFile(f.id, about);
          result.unchanged++;
          continue;
        }
        let writer;
        try {
          vault.checkSpace(Number(f.size) || 0);
          writer = vault.createWriter({ ...about, source: 'gdrive', driveId: f.id, driveVersion: version });
          await download(cfg, f, exp?.[0], writer);
          writer.finish({ quiet: true });
        } catch (e) {
          writer?.abort();
          result.skipped.push({ name: path, reason: e.message === 'too large' || e.status === 413 ? limitText() : e.message });
          continue;
        }
        if (known.has(f.id)) result.updated++; else result.added++;
      }
      if (!synced(folder.id)) {
        db.prepare('UPDATE vault_files SET drive_missing = 1 WHERE drive_folder = ?').run(folder.id);
        continue;
      }
      // Only a complete listing can tell what was removed from this folder.
      if (listing.complete) {
        for (const r of db.prepare('SELECT id, drive_id FROM vault_files WHERE drive_folder = ? AND drive_id IS NOT NULL').all(folder.id)) {
          if (!done.has(r.drive_id)) db.prepare('UPDATE vault_files SET drive_missing = 1 WHERE id = ?').run(r.id);
        }
      }
      folderState[folder.id] = { synced_at: new Date().toISOString(), error: null };
    }
    if (Object.keys(renamed).length) {
      const c = config();
      if (c) saveConfig({ ...c, folders: c.folders.map((f) => (renamed[f.id] ? { ...f, name: renamed[f.id] } : f)) });
    }
    result.missing = db.prepare('SELECT COUNT(*) n FROM vault_files WHERE drive_id IS NOT NULL AND drive_missing = 1').get().n;
    result.skipped = result.skipped.slice(0, 50);
    const allFailed = result.failed.length === cfg.folders.length;
    const error = result.failed.length ? `${result.failed.length} of ${cfg.folders.length} folder${cfg.folders.length === 1 ? '' : 's'} could not be read` : null;
    save({ last_sync_at: started, ...(allFailed ? {} : { last_success_at: new Date().toISOString() }), last_result: result, last_error: error });
    if (allFailed) throw Object.assign(err(result.failed[0].reason, 502), { stateSaved: true });
    return result;
  } catch (e) {
    if (!e.stateSaved) save({ last_sync_at: started, last_error: e.message });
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
  if (!c || !c.folders.length || c.enabled === false || !vault.isConfigured() || syncing) return false;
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
