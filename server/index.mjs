import express from 'express';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDb, getDb, tx, getSecret, setSecret } from './db.mjs';
import { collections, COLLECTION_NAMES, SETTINGS, EQUIPMENT_COLLECTIONS } from './schema.mjs';
import * as crud from './crud.mjs';
import { readiness, alerts, shortfalls, scenarioReadiness, computeNeeds, KIND_DEFAULTS } from './calc.mjs';
import { templateCatalog, applyTemplate, applyScenario, applyList, BUNDLES, templateContent, saveTemplate } from './templates.mjs';
import { applyCustomizations, choicesMeta, editChoices, setDefaults, COUNTS } from './choices.mjs';
import { addShortfallsToShopping } from './shopping.mjs';
import * as ds from './deepseek/auth.mjs';
import { runTurn, chatMessagesForClient, rewindChat, replaceMessage, storeImages, storeDocuments, suggestFields } from './ai/agent.mjs';
import { saveAttachedDocument } from './ai/tools.mjs';
import * as vault from './vault.mjs';
import * as androidApp from './android-app.mjs';
import * as photos from './photos.mjs';
import * as gdrive from './gdrive.mjs';
import * as maps from './maps.mjs';
import * as tilecache from './tilecache.mjs';
import * as manuals from './manuals.mjs';
import * as library from './library.mjs';
import * as preview from './library-preview.mjs';
import * as storage from './storage.mjs';
import * as ha from './ha.mjs';
import * as officialAlerts from './official-alerts.mjs';
import * as alertReads from './alertreads.mjs';
import * as people from './people.mjs';
import * as messages from './messages.mjs';
import * as push from './push.mjs';
import { alertKey } from '../shared/alertread.mjs';
import { exportChirp, importChirp } from './chirp.mjs';
import { geocode } from './geocode.mjs';
import * as search from './search.mjs';
import { FORMATS as CONTACT_FORMATS } from './contacts-export.mjs';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const PASSCODE = process.env.APP_PASSCODE || '';
// Home Assistant ingress: a second listener that only the Supervisor proxy may reach.
// Requests on it are already authenticated by Home Assistant, so the passcode is skipped there.
const INGRESS_PORT = Number(process.env.INGRESS_PORT || 0);
const INGRESS_PROXY_IP = process.env.INGRESS_PROXY_IP || '172.30.32.2';
const normIp = (ip) => String(ip || '').replace(/^::ffff:/, '');
const viaIngress = (req) => INGRESS_PORT > 0 && req.socket.localPort === INGRESS_PORT;
const INGRESS_PATH_RE = /^\/api\/hassio_ingress\/[A-Za-z0-9_-]{1,200}$/;
function basePath(req) {
  if (!viaIngress(req)) return '';
  const p = String(req.headers['x-ingress-path'] || '');
  return INGRESS_PATH_RE.test(p) ? p : '';
}
const DIST = resolve(new URL('../dist', import.meta.url).pathname);

openDb();
applyCustomizations();
try { photos.prunePhotos(); } catch (e) { console.error('[photos] prune failed:', e.message); }
try { manuals.pruneFiles(); manuals.resumeIndexing(); } catch (e) { console.error('[manuals] startup failed:', e.message); }
try { library.resumeWork(); } catch (e) { console.error('[library] startup failed:', e.message); }

const app = express();
app.disable('x-powered-by');
// Vault uploads are streamed (below), so their bodies must not be parsed here, even when the file is JSON.
const jsonBody = express.json({ limit: '20mb' });
const rawBody = (req) => (req.method === 'POST' && (req.path === '/api/vault/files' || req.path === '/api/photos' || req.path === '/api/messages/files' || req.path === '/api/maps' || req.path === '/api/manuals' || req.path === '/api/manuals/docs' || req.path === '/api/chats/files' || req.path === '/api/snapshot/pdf')) || (req.method === 'PUT' && /^\/api\/(maps|library)\/uploads\//.test(req.path));
// A backup holds every photo, so it can be large. Only for who is signed in.
const backupBody = express.json({ limit: '500mb' });
app.use((req, res, next) => (rawBody(req) ? next() : (req.method === 'POST' && req.path === '/api/import' && authed(req) ? backupBody : jsonBody)(req, res, next)));
app.use((req, res, next) => {
  if (viaIngress(req) && normIp(req.socket.remoteAddress) !== INGRESS_PROXY_IP) return res.status(403).type('text').send('Forbidden');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // SAMEORIGIN, not DENY: Home Assistant shows ingress apps in an iframe on its own origin.
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

const wrap = (fn) => async (req, res, next) => {
  try {
    const out = await fn(req, res, next);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    if (!res.headersSent) res.status(status).json({ error: e.message, code: e.code });
  }
};

// ---------------- optional passcode ----------------
function sessionSecret() {
  let s = getSecret('session_secret');
  if (!s) { s = randomBytes(32).toString('hex'); setSecret('session_secret', s); }
  return s;
}
const sessionToken = () => createHmac('sha256', sessionSecret()).update(`ok:${PASSCODE}`).digest('hex');
function readCookie(req, name) {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  try { return m ? decodeURIComponent(m.slice(name.length + 1)) : null; } catch { return null; }
}
/** Compares secrets in constant time, whatever their length and letters. */
const sameSecret = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
function authed(req) {
  if (!PASSCODE || viaIngress(req)) return true;
  const c = readCookie(req, 'ready_session');
  return !!c && sameSecret(c, sessionToken());
}

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.get('/api/session', (req, res) => res.json({ required: !!PASSCODE && !viaIngress(req), authed: authed(req) }));
app.post('/api/session', wrap(async (req, res) => {
  const p = String(req.body?.passcode || '');
  const ok = PASSCODE && sameSecret(p, PASSCODE);
  if (!ok) { await new Promise((r) => setTimeout(r, 800)); res.status(401); return { error: 'Wrong passcode' }; }
  res.setHeader('Set-Cookie', `ready_session=${sessionToken()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 180}`);
  return { ok: true };
}));

// ---------------- the Android app, for phones without it ----------------
// Before the passcode on purpose: the app is public, and a new phone has no session yet. Only once it is here (startRefresh, or POST /api/android-app).
const androidApk = (req, res, next) => { const a = androidApp.apk(); if (!a) return next(); req.apk = a; next(); };
app.get('/get-app', androidApk, (req, res, next) => {
  if (!req.apk) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  res.type('html').send(androidApp.page(req.apk, viaIngress(req) || !req.headers.host ? '' : `${req.protocol}://${req.headers.host}`));
});
app.get('/get-app/:name', androidApk, (req, res, next) => {
  if (!req.apk || !/\.apk$/i.test(req.params.name)) return next();
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', `attachment; filename="Ready-${req.apk.version}.apk"`);
  res.sendFile(req.apk.path, { cacheControl: false }, (e) => { if (e && !res.headersSent) next(e); });
});

app.use('/api', (req, res, next) => (authed(req) ? next() : res.status(401).json({ error: 'Passcode required', code: 'PASSCODE' })));

// ---------------- data ----------------
app.get('/api/meta', wrap(() => ({ collections, settings: SETTINGS, kindDefaults: KIND_DEFAULTS, templates: templateCatalog({ includeHidden: true }), choices: choicesMeta(), counts: COUNTS })));

// Household customizations: dropdown values, pre-filled defaults (see server/choices.mjs).
app.post('/api/choices/:group', wrap((req) => { const ctx = userCtx(req); return { ...editChoices(req.params.group, req.body || {}, ctx), batch: ctx.batch }; }));
app.put('/api/defaults/:collection', wrap((req) => { const ctx = userCtx(req); return { defaults: setDefaults(req.params.collection, req.body || {}, ctx), batch: ctx.batch }; }));

app.get('/api/bootstrap', wrap(() => {
  const data = {};
  for (const n of COLLECTION_NAMES) data[n] = crud.list(n);
  // `at` lets phones without this Hub tell whose copy is newer.
  return { settings: crud.getSettings(), data, rev: crud.planRev(), at: Date.now() };
}));
// Has anything changed since `rev`? Asked by the Android app, and by browsers whose live connection is not getting through.
app.get('/api/changes', wrap(() => ({ rev: crud.planRev() })));
// The key by which phones of this Hub know each other when one of them stands in for it.
app.get('/api/standin', wrap((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let key = getSecret('standin_key');
  if (!key) { key = randomBytes(32).toString('hex'); setSecret('standin_key', key); }
  return { key };
}));
app.get('/api/android-app', wrap(() => androidApp.status()));
app.post('/api/android-app', wrap(() => { androidApp.fetchLatest(); return androidApp.status(); }));

app.get('/api/c/:collection', wrap((req) => crud.list(req.params.collection, { search: req.query.search, filter: req.query.filter ? JSON.parse(req.query.filter) : {} })));
const userCtx = (req) => ({ source: 'user', batch: /^[\w-]{8,64}$/.test(req.get('x-batch') || '') ? req.get('x-batch') : crud.newBatch() });
// `x-create-once`: several phones may bring the same new record, each with the same batch; only the first one creates it.
app.post('/api/c/:collection', wrap((req) => (req.get('x-create-once') && req.get('x-batch')
  ? crud.createOnce(req.params.collection, req.body, userCtx(req)) : crud.create(req.params.collection, req.body, userCtx(req)))));
app.patch('/api/c/:collection/:id', wrap((req) => crud.update(req.params.collection, req.params.id, req.body, userCtx(req))));
app.delete('/api/c/:collection/:id', wrap((req) => crud.remove(req.params.collection, req.params.id, userCtx(req))));
app.post('/api/c/:collection/bulk', wrap((req) => {
  const ctx = userCtx(req);
  const { create = [], update = [], delete: del = [] } = req.body || {};
  const name = req.params.collection;
  return tx(() => ({
    created: create.map((r) => crud.create(name, r, ctx)),
    updated: update.map((u) => crud.update(name, u.id, u.changes, ctx)),
    deleted: del.map((id) => crud.remove(name, id, ctx)).length,
    batch: ctx.batch,
  }));
}));

app.get('/api/settings', (req, res) => res.json(crud.getSettings()));
app.patch('/api/settings', wrap((req) => crud.setSettings(req.body, userCtx(req))));

app.get('/api/dashboard', wrap(() => ({ readiness: readiness(), alerts: alertReads.withReads(alerts()), scenarios: scenarioReadiness(), shortfalls: shortfalls() })));
app.get('/api/needs', wrap((req) => computeNeeds(req.query.days, { extraSolarW: Number(req.query.extra_solar_w) || 0 })));
app.get('/api/shortfalls', wrap(() => shortfalls()));
app.post('/api/shopping/from-shortfalls', wrap((req) => { const ctx = userCtx(req); return { ...addShortfallsToShopping(ctx, req.body?.names), batch: ctx.batch }; }));

app.get('/api/templates', (req, res) => res.json(templateCatalog({ includeHidden: true })));
app.get('/api/templates/:type/:key', wrap((req) => templateContent(req.params.type, req.params.key)));
app.post('/api/templates/save', wrap((req) => { const ctx = userCtx(req); return { template: tx(() => saveTemplate(req.body || {}, ctx)), batch: ctx.batch }; }));
app.post('/api/templates/apply', wrap((req) => {
  const ctx = userCtx(req);
  return tx(() => ({ ...applyTemplate(req.body.type, req.body.key, ctx, req.body.overrides || {}), batch: ctx.batch }));
}));

app.get('/api/history', wrap(() => crud.recentChanges(100)));
app.get('/api/history/:batch', wrap((req) => crud.batchChanges(req.params.batch)));
app.post('/api/history/:batch/undo', wrap((req) => crud.undoBatch(req.params.batch)));

app.post('/api/onboarding', wrap((req) => {
  const b = req.body || {};
  const ctx = { source: 'user', batch: crud.newBatch() };
  tx(() => {
    if (b.settings) crud.setSettings(b.settings, ctx);
    for (const m of b.members || []) if (m?.name) crud.create('members', m, ctx);
    for (const key of b.scenarios || []) applyScenario(key, ctx);
    for (const l of b.lists || []) {
      let t;
      try { t = templateContent('list', l.key); } catch { continue; }
      applyList(l.key, ctx, l.owner ? { name: `${t.name} — ${l.owner}`, owner: l.owner } : {});
    }
    for (const key of b.bundles || []) BUNDLES[key]?.apply(ctx);
    crud.setSettings({ onboarded: true }, ctx);
  });
  return { ok: true, batch: ctx.batch };
}));

// ---------------- backup ----------------
app.get('/api/export', wrap((req, res) => {
  const out = { app: 'ready-shtf-planner', version: 1, exported_at: new Date().toISOString(), settings: crud.getSettings(), data: {} };
  for (const n of COLLECTION_NAMES) out.data[n] = crud.list(n);
  out.photos = photos.exportPhotos();
  res.setHeader('Content-Disposition', `attachment; filename="ready-backup-${crud.today()}.json"`);
  return out;
}));

// Offline copy of the plan (built in the browser from the print binder). The browser posts it here and then
// downloads it from a short-lived link, because the Home Assistant phone app cannot save files made in the page
// (blob: links). The link works for a minute and may be fetched more than once (Android's download manager
// requests it again after the app hands it over).
const snapshots = new Map();
const SNAPSHOT_FORMATS = { html: { ext: 'html', type: 'text/html; charset=utf-8' }, md: { ext: 'md', type: 'text/markdown; charset=utf-8' }, txt: { ext: 'txt', type: 'text/plain; charset=utf-8' } };
app.post('/api/snapshot', wrap((req, res) => {
  noStore(res);
  // The plan as HTML (default), Markdown (md) or plain text (txt).
  const html = req.body?.html;
  const f = String(req.body?.format || 'html');
  const fmt = Object.hasOwn(SNAPSHOT_FORMATS, f) ? SNAPSHOT_FORMATS[f] : null;
  if (!fmt || typeof html !== 'string' || !html.trim() || (fmt.ext === 'html' && !html.startsWith('<!DOCTYPE html>'))) throw Object.assign(new Error('Nothing to save'), { status: 400 });
  const name = String(req.body?.name || '').replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '').slice(0, 120) || `ready-plan.${fmt.ext}`;
  for (const [t, v] of snapshots) if (v.expires < Date.now()) snapshots.delete(t);
  const ticket = randomBytes(32).toString('base64url');
  snapshots.set(ticket, { body: html, type: fmt.type, name: name.endsWith(`.${fmt.ext}`) ? name : `${name}.${fmt.ext}`, expires: Date.now() + 60_000 });
  return { ticket };
}));
// A PDF made in the browser where window.print() does nothing (the Home Assistant Android app), downloaded the same way.
app.post('/api/snapshot/pdf', express.raw({ type: 'application/pdf', limit: '80mb' }), wrap((req, res) => {
  noStore(res);
  const body = req.body;
  if (!Buffer.isBuffer(body) || body.subarray(0, 5).toString('latin1') !== '%PDF-') throw Object.assign(new Error('Nothing to save'), { status: 400 });
  let name = '';
  try { name = decodeURIComponent(String(req.get('x-filename') || '')); } catch {}
  name = name.replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '').slice(0, 120) || 'ready-plan.pdf';
  for (const [t, v] of snapshots) if (v.expires < Date.now()) snapshots.delete(t);
  const ticket = randomBytes(32).toString('base64url');
  snapshots.set(ticket, { body, type: 'application/pdf', name: name.endsWith('.pdf') ? name : `${name}.pdf`, expires: Date.now() + 60_000 });
  return { ticket };
}));
app.get('/api/snapshot/:ticket', (req, res) => {
  const v = snapshots.get(req.params.ticket);
  if (!v || v.expires < Date.now()) return res.status(410).type('text').send('This download link has expired. Save it again in Ready.');
  noStore(res);
  res.setHeader('Content-Type', v.type);
  res.setHeader('Content-Disposition', `attachment; filename="${v.name}"`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  res.send(v.body);
});

app.get('/api/export/:collection.csv', wrap((req, res) => {
  const name = req.params.collection;
  const rows = crud.list(name, { limit: 100000 });
  const fields = ['id', ...Object.keys(collections[name]?.fields || {})];
  const esc = (value) => {
    const v = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${crud.today()}.csv"`);
  res.send([fields.join(','), ...rows.map((r) => fields.map((f) => esc(r[f])).join(','))].join('\n'));
}));

app.post('/api/import', wrap((req) => {
  const b = req.body;
  if (b?.app !== 'ready-shtf-planner' || !b.data) throw Object.assign(new Error('Not a Ready backup file'), { status: 400 });
  const ctx = { source: 'import', batch: crud.newBatch(), silent: true, restore: true };
  const restore = () => tx(() => {
    for (const n of COLLECTION_NAMES) getDb().exec(`DELETE FROM ${n}`);
    getDb().exec('DELETE FROM photos');
    photos.importPhotos(b.photos);
    // settings first: the household's own dropdown values must be known before records are checked
    crud.setSettings(Object.fromEntries(Object.entries(b.settings || {}).filter(([k]) => SETTINGS[k])), ctx);
    applyCustomizations();
    // parents first so children validate
    const order = [...COLLECTION_NAMES].sort((a, b2) => (collections[a].parent ? 1 : 0) - (collections[b2].parent ? 1 : 0));
    for (const n of order) {
      const p = collections[n].parent;
      const parents = p && new Set((b.data[p.collection] || []).map((r) => Number(r.id)));
      // Items whose list (or steps whose scenario) is gone were shown nowhere: older versions could leave some behind.
      for (const r of b.data[n] || []) if (!parents || parents.has(Number(r?.[p.field]))) crud.create(n, r, ctx);
    }
    getDb().exec('DELETE FROM changelog');
  });
  // When it fails, everything is as before, so the dropdown values must be too.
  try { restore(); } catch (e) { applyCustomizations(); throw e; }
  crud.bus.emit('change', { collections: [...COLLECTION_NAMES, 'settings'], source: 'import' });
  return { ok: true };
}));

app.post('/api/reset', wrap(() => {
  tx(() => {
    for (const n of COLLECTION_NAMES) getDb().exec(`DELETE FROM ${n}`);
    getDb().exec('DELETE FROM settings; DELETE FROM changelog; DELETE FROM chats; DELETE FROM photos;');
  });
  people.clear();
  messages.clear();
  crud.bus.emit('change', { collections: [...COLLECTION_NAMES, 'settings'], source: 'reset' });
  return { ok: true };
}));

// ---------------- photos (members, supplies) ----------------
// Photos anyone using Ready may see. The body is the raw image; private photos go to the vault instead.
app.post('/api/photos', express.raw({ type: () => true, limit: photos.MAX_PHOTO_BYTES }), wrap((req) => photos.addPhoto(req.body)));
app.get('/api/photos/:id', wrap((req, res) => {
  const p = photos.getPhoto(req.params.id);
  // A photo id always means the same picture (rows are never changed or reused).
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Type', p.mime);
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.send(Buffer.from(p.data));
}));

// ---------------- document vault ----------------
// Files are sealed on arrival; reading them needs the vault password (an unlock token in x-vault-token).
const vaultToken = (req) => req.get('x-vault-token') || '';
const noStore = (res) => res.setHeader('Cache-Control', 'no-store');
app.get('/api/vault', wrap((req, res) => { noStore(res); return { ...vault.summary(vaultToken(req)), drive: gdrive.status() }; }));
app.post('/api/vault/setup', wrap((req, res) => { noStore(res); return vault.setup(req.body?.password); }));
app.post('/api/vault/unlock', wrap((req, res) => { noStore(res); return vault.unlock(req.body?.password); }));
app.post('/api/vault/lock', wrap((req) => { vault.lock(vaultToken(req)); return { ok: true }; }));
app.post('/api/vault/password', wrap((req, res) => { noStore(res); return vault.changePassword(req.body?.oldPassword, req.body?.newPassword); }));
app.delete('/api/vault', wrap((req) => {
  if (req.body?.confirm !== 'DELETE') throw Object.assign(new Error('Send {"confirm":"DELETE"} to erase the vault'), { status: 400 });
  vault.destroy();
  return { ok: true };
}));
// Streamed upload: the body is the raw file; name in x-file-name (URI-encoded), type in x-file-type.
app.post('/api/vault/files', wrap(async (req) => {
  let name = 'file';
  try { name = decodeURIComponent(req.get('x-file-name') || 'file'); } catch {}
  const declared = Number(req.get('content-length') || 0);
  vault.checkSpace(declared);
  const w = vault.createWriter({ name, mime: req.get('x-file-type') || req.get('content-type'), documentIds: req.query.document_id ? String(req.query.document_id).split(',') : null });
  try {
    for await (const chunk of req) w.write(chunk);
    if (declared && w.size !== declared) throw Object.assign(new Error('The upload was cut off. Try again.'), { status: 400 });
    return w.finish();
  } catch (e) {
    w.abort();
    req.resume();
    throw e;
  }
}));
app.get('/api/vault/files', wrap((req, res) => { noStore(res); return vault.listFiles(vault.requireKey(vaultToken(req))); }));
// Streams a decrypted file. Errors after the first byte can only cut the response short.
async function sendVaultFile(res, f, { inline = false } = {}) {
  noStore(res);
  // Only types a browser shows harmlessly are opened in the tab; the sandbox stops any script in them.
  const show = inline && /^(application\/pdf|image\/(png|jpe?g|gif|webp|heic|avif)|text\/plain)$/.test(f.mime);
  res.setHeader('Content-Type', show ? f.mime : 'application/octet-stream');
  // Chrome will not render a PDF in a sandboxed document; PDFs run no page script anyway.
  if (!(show && f.mime === 'application/pdf')) res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
  res.setHeader('Content-Disposition', `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.setHeader('Content-Length', String(f.size));
  res.setHeader('X-File-Type', f.mime);
  try {
    for (const piece of f.chunks()) {
      if (res.destroyed) return;
      if (!res.write(piece)) {
        await new Promise((r) => {
          // Remove both listeners each time: a large file waits here many times on the same response.
          const done = () => { res.off('drain', done); res.off('close', done); r(); };
          res.on('drain', done);
          res.on('close', done);
        });
      }
    }
    res.end();
  } catch (e) {
    console.error('[vault] read failed:', e.message);
    res.destroy(e);
  }
}
app.get('/api/vault/files/:id', wrap((req, res) => sendVaultFile(res, vault.openFile(req.params.id, vault.requireKey(vaultToken(req))))));
app.post('/api/vault/files/:id/ticket', wrap((req, res) => { noStore(res); return vault.createTicket(req.params.id, vault.requireKey(vaultToken(req)), { inline: !!req.body?.inline }); }));
app.get('/api/vault/download/:ticket', wrap((req, res) => {
  const { file, inline } = vault.redeemTicket(req.params.ticket);
  return sendVaultFile(res, file, { inline });
}));
app.patch('/api/vault/files/:id', wrap((req) => { vault.requireKey(vaultToken(req)); return vault.linkFile(req.params.id, req.body?.document_ids ?? req.body?.document_id ?? []); }));
app.delete('/api/vault/files/:id', wrap((req) => { vault.requireKey(vaultToken(req)); return vault.deleteFile(req.params.id); }));
app.put('/api/vault/drive', wrap((req) => gdrive.connect(req.body || {})));
app.delete('/api/vault/drive', wrap(() => gdrive.disconnect()));
app.post('/api/vault/drive/folders', wrap((req) => gdrive.addFolder(req.body?.folder)));
app.delete('/api/vault/drive/folders/:id', wrap((req) => gdrive.removeFolder(req.params.id)));
app.post('/api/vault/drive/sync', wrap(async () => ({ result: await gdrive.syncNow(), drive: gdrive.status() })));

// Address -> coordinates, for meeting points (asks OpenStreetMap's Nominatim; only when the user does).
app.post('/api/geocode', wrap((req) => geocode(req.body?.q, { lang: req.get('accept-language') })));

// ---------------- offline maps ----------------
// Upload: the body is the raw file (streamed to disk); name in x-file-name (URI-encoded).
app.get('/api/maps', wrap(() => maps.listMaps()));
app.post('/api/maps', wrap(async (req) => {
  let name = 'map';
  try { name = decodeURIComponent(req.get('x-file-name') || 'map'); } catch {}
  try {
    maps.kindFor(name);
    return await maps.saveUpload(req, { name, declared: Number(req.get('content-length') || 0) });
  } catch (e) { req.resume(); throw e; }
}));
// Chunked upload, for large files behind proxies that limit request size: POST {name, size} opens it,
// PUT /:id?offset=N with a raw piece appends (offset = bytes received so far), POST /:id/finish adds the map.
app.post('/api/maps/uploads', wrap((req) => maps.startUpload({ name: req.body?.name, size: req.body?.size })));
app.get('/api/maps/uploads/:id', wrap((req) => maps.uploadStatus(req.params.id)));
app.put('/api/maps/uploads/:id', wrap(async (req) => {
  try { return await maps.writeChunk(req.params.id, req.query.offset, req, { declared: Number(req.get('content-length') || 0) }); } catch (e) { req.resume(); throw e; }
}));
app.post('/api/maps/uploads/:id/finish', wrap((req) => maps.finishUpload(req.params.id)));
app.delete('/api/maps/uploads/:id', wrap((req) => maps.abortUpload(req.params.id)));
app.patch('/api/maps/:id', wrap((req) => maps.renameMap(req.params.id, req.body?.name)));
app.delete('/api/maps/:id', wrap((req) => maps.deleteMap(req.params.id)));
app.get('/api/maps/:id/tiles/:z/:x/:y', wrap((req, res) => {
  // ?closest=1: where the map has no tile, the closest zoomed-out one, for the browser to enlarge.
  const t = (req.query.closest ? maps.readClosestTile : maps.readTile)(req.params.id, req.params.z, req.params.x, String(req.params.y).replace(/\.\w+$/, ''));
  res.setHeader('Cache-Control', 'private, max-age=604800');
  if (!t) { res.status(204).end(); return; }
  res.setHeader('Content-Type', t.type);
  if (t.up) res.setHeader('X-Tile-Up', String(t.up));
  if (t.encoding) res.setHeader('Content-Encoding', t.encoding);
  res.end(t.body);
}));
// A Kiwix map draws itself: its style (addresses relative to /api/maps/<id>/), and the fonts and icons that asks for.
app.get('/api/maps/:id/style', wrap((req) => maps.mapStyle(req.params.id, req.query.dark === '1')));
app.get('/api/maps/:id/part/*path', wrap((req, res) => {
  const p = maps.mapPart(req.params.id, req.params.path.join('/'));
  res.set({ 'Content-Type': p.type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, max-age=604800' }).end(p.body);
}));
app.get('/api/maps/:id/file', wrap((req, res) => {
  const { path, row } = maps.mapFilePath(req.params.id);
  if (row.kind !== 'pdf') throw Object.assign(new Error('Only PDF maps can be opened as a file'), { status: 400 });
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  return new Promise((resolve, reject) => res.sendFile(path, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, max-age=86400' } }, (e) => (e && !res.headersSent ? reject(e) : resolve())));
}));

// ---------------- the online maps' tiles that browsers saved, for the phones ----------------
app.get('/api/tiles', wrap(() => tilecache.listTileMaps()));
app.put('/api/tiles/:map', express.raw({ type: 'application/octet-stream', limit: tilecache.MAX_PACK_BYTES }), wrap((req) => tilecache.addTiles(req.params.map, req.body)));
app.delete('/api/tiles/:map', wrap((req) => tilecache.clearTiles(req.params.map)));
const packed = (res, body) => { res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body); };
app.get('/api/tiles/:map/index', wrap((req, res) => packed(res, tilecache.tileIndex(req.params.map))));
app.post('/api/tiles/:map/get', wrap((req, res) => packed(res, tilecache.packedTiles(req.params.map, req.body?.tiles))));
app.get('/api/tiles/:map/:z/:x/:y', wrap((req, res) => {
  const t = tilecache.readTile(req.params.map, req.params.z, req.params.x, req.params.y);
  if (!t) throw Object.assign(new Error('Not saved here'), { status: 404 });
  if (!t.data.length) { res.status(204).end(); return; } // the map has no picture there
  res.set({ 'Content-Type': t.data[0] === 0x89 ? 'image/png' : t.data[0] === 0xff ? 'image/jpeg' : 'image/webp', 'Cache-Control': 'no-store' }).end(t.data);
}));

// ---------------- receipts & warranties ----------------
// Upload: the raw file in the body (PDF, photo, .eml, text), name in x-file-name. Creates an equipment_docs record linked
// to the equipment / manual named in the query, or (doc_id) attaches the file to an existing record.
app.post('/api/manuals/docs', wrap(async (req) => {
  let name = 'document';
  try { name = decodeURIComponent(req.get('x-file-name') || name); } catch {}
  const q = req.query;
  let existingDoc = null;
  if (q.doc_id) { try { existingDoc = crud.get('equipment_docs', Number(q.doc_id)); } catch (e) { req.resume(); throw e; } }
  let saved;
  try { saved = await manuals.saveStream(req, { name, declared: Number(req.get('content-length') || 0), doc: true }); } catch (e) { req.resume(); throw e; }
  const ctx = userCtx(req);
  if (existingDoc) return { doc: crud.update('equipment_docs', existingDoc.id, { file_id: saved.file.id }, ctx), file: saved.file, batch: ctx.batch };
  const link = {};
  if (EQUIPMENT_COLLECTIONS.includes(q.item_collection) && Number(q.item_id)) { link.item_collection = q.item_collection; link.item_id = Number(q.item_id); }
  if (Number(q.manual_id)) link.manual_id = Number(q.manual_id);
  const kind = collections.equipment_docs.fields.kind.values.find((k) => k === q.kind) || 'Receipt';
  let about = '';
  try { about = link.item_collection ? crud.get(link.item_collection, link.item_id).name : link.manual_id ? crud.get('manuals', link.manual_id).name : ''; } catch {}
  const title = about ? `${kind}: ${about}` : `${kind}: ${name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_]+/g, ' ').trim() || 'document'}`;
  const doc = crud.create('equipment_docs', { name: title.slice(0, 160), kind, ...link, file_id: saved.file.id }, ctx);
  return { doc, file: saved.file, batch: ctx.batch };
}));
const docFile = (id) => {
  const d = crud.get('equipment_docs', Number(id));
  if (!d.file_id) throw Object.assign(new Error('No file is attached'), { status: 404 });
  return { doc: d, ...manuals.filePath(d.file_id) };
};
app.get('/api/manuals/docs/:id/text', wrap((req) => manuals.docText(req.params.id)));
app.post('/api/manuals/docs/:id/reindex', wrap(async (req) => { manuals.queueIndex(docFile(req.params.id).file.id); return { ok: true }; }));
app.get('/api/manuals/docs/:id/file', wrap((req, res) => {
  const { doc, path, file } = docFile(req.params.id);
  const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'message/rfc822': 'eml', 'text/html': 'html', 'text/plain': 'txt' }[file.mime] || 'bin';
  const fname = `${doc.name.replace(/[^\w .()-]+/g, '').trim().slice(0, 100) || 'document'}.${ext}`;
  // PDFs and photos open in the browser; anything else (emails, HTML) is only ever downloaded, never rendered on this origin.
  const inline = req.query.download !== '1' && (file.mime === 'application/pdf' || manuals.IMAGE_TYPES.includes(file.mime));
  if (file.mime !== 'application/pdf' || !inline) res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return new Promise((resolve, reject) => res.sendFile(path, { headers: {
    'Content-Type': inline ? file.mime : 'application/octet-stream',
    'Cache-Control': 'private, max-age=3600',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(fname)}`,
  } }, (e) => (e && !res.headersSent ? reject(e) : resolve())));
}));

// ---------------- library ----------------

app.get('/api/library', wrap(() => library.list()));
app.post('/api/library/uploads', wrap((req) => library.startUpload({ name: req.body?.name, size: req.body?.size })));
app.get('/api/library/uploads/:id', wrap((req) => library.uploadStatus(req.params.id)));
app.put('/api/library/uploads/:id', wrap(async (req) => {
  try { return await library.writeChunk(req.params.id, req.query.offset, req, { declared: Number(req.get('content-length') || 0) }); } catch (e) { req.resume(); throw e; }
}));
app.post('/api/library/uploads/:id/finish', wrap((req) => library.finishUpload(req.params.id)));
app.delete('/api/library/uploads/:id', wrap((req) => library.abortUpload(req.params.id)));
app.get('/api/library/search', wrap((req) => library.search(req.query.q, { id: req.query.id || null, limit: req.query.limit })));
app.get('/api/library/kiwix', wrap((req) => library.kiwixCatalog({ q: req.query.q, lang: req.query.lang, start: req.query.start })));
app.post('/api/library/download', wrap((req) => (req.body?.suggestion ? library.downloadSuggestion(req.body.suggestion) : library.startDownload(req.body))));
// Looking inside an item before it is downloaded: { suggestion } or { url, title }, as for a download.
app.post('/api/library/preview', wrap((req) => preview.open(req.body)));
app.delete('/api/library/preview/:pid', wrap((req) => preview.close(req.params.pid)));
app.get('/api/library/preview/:pid/titles', wrap((req) => preview.titles(req.params.pid, req.query)));
app.get('/api/library/:id', wrap((req) => library.get(req.params.id)));
app.patch('/api/library/:id', wrap((req) => library.update(req.params.id, req.body)));
app.delete('/api/library/:id', wrap((req) => library.remove(req.params.id)));
app.post('/api/library/:id/pause', wrap((req) => library.pause(req.params.id)));
app.post('/api/library/:id/resume', wrap((req) => library.resume(req.params.id)));
app.post('/api/library/:id/fulltext', wrap((req) => library.setFullText(req.params.id, req.body?.on !== false)));
app.get('/api/library/:id/titles', wrap((req) => library.titles(req.params.id, req.query)));
app.get('/api/library/:id/text', wrap((req) => library.text(req.params.id, req.query.from, req.query.to)));
app.get('/api/library/:id/cover', wrap((req, res) => {
  const c = library.cover(req.params.id);
  res.set({ 'Content-Type': c.mime, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(c.data);
}));
app.get('/api/library/:id/file', wrap((req, res) => {
  const f = library.filePath(req.params.id);
  const inline = f.inline && req.query.download !== '1';
  return new Promise((resolve, reject) => res.sendFile(f.path, { headers: {
    'Content-Type': inline ? f.mime : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    'Cache-Control': 'private, no-cache',
  } }, (e) => (e && !res.headersSent ? reject(e) : resolve())));
}));
// Pages inside a book or archive. They come from the internet, so they are shown without scripts and cannot reach
// anything but their own archive: the policy holds even when such a page is opened outside the reader's frame.
const LIBRARY_CSP = "sandbox allow-same-origin allow-popups allow-popups-to-escape-sandbox; default-src 'self' data: blob:; script-src 'none'; style-src 'self' 'unsafe-inline' data:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'self'; object-src 'none'";
const sendPart = async (req, res, c, open) => {
  res.set('Accept-Ranges', 'bytes');
  const range = c.size ? req.range(c.size) : undefined;
  if (range === -1) return void res.status(416).set('Content-Range', `bytes */${c.size}`).end();
  const { start, end } = Array.isArray(range) && range.type === 'bytes' && range.length === 1 ? range[0] : { start: 0, end: c.size - 1 };
  if (req.method === 'HEAD' || !c.size) return void res.set('Content-Length', String(c.size || 0)).end();
  const s = await open(c, start, end);
  if (Array.isArray(range)) res.status(206).set('Content-Range', `bytes ${start}-${end}/${c.size}`);
  res.set('Content-Length', String(Math.max(0, end - start + 1)));
  s.on('error', () => res.destroy());
  res.on('close', () => s.destroy());
  if (res.destroyed) return void s.destroy();
  s.pipe(res);
};
const libraryPages = (read, open) => wrap(async (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const parts = req.path.replace(/^\//, '').split('/');
  let path;
  try { path = parts.map(decodeURIComponent).join('/'); } catch { throw Object.assign(new Error('Bad address'), { status: 400 }); }
  const raw = req.query.raw === '1';
  const q = raw ? -1 : req.originalUrl.indexOf('?');
  let c;
  try { c = await read(req, path, { raw }); } catch (e) {
    // Some archives keep the question mark of the original address in the page's name.
    if (e.status !== 404 || q < 0) throw e;
    let tail = req.originalUrl.slice(q);
    try { tail = decodeURIComponent(tail); } catch {}
    c = await read(req, path + tail, {});
  }
  if (c.redirect != null) return res.redirect(302, '../'.repeat(parts.length - 1) + c.redirect.split('/').map(encodeURIComponent).join('/').replace(/^(?=[^/]*:)/, './'));
  res.set({ 'Content-Type': c.mime, 'Content-Security-Policy': LIBRARY_CSP, 'Cache-Control': 'private, max-age=3600' });
  // The browser's own PDF viewer does not work in a sandbox. It runs nothing of the archive.
  if (raw && c.mime === 'application/pdf') res.removeHeader('Content-Security-Policy');
  if (c.attachment) res.set('Content-Disposition', 'attachment');
  if (c.data) return void res.send(c.data);
  return sendPart(req, res, c, (part, start, end) => open(req, part, start, end));
});
app.use('/api/library/:id/content', libraryPages((req, path, o) => library.content(req.params.id, path, o), (req, c, start, end) => library.openRange(c, start, end)));
app.use('/api/library/preview/:pid/content', libraryPages((req, path, o) => preview.content(req.params.pid, path, o), (req, c, start, end) => preview.openRange(req.params.pid, c, start, end)));
app.get('/api/library/preview/:pid/file', wrap((req, res) => {
  const c = preview.file(req.params.pid);
  res.set({ 'Content-Type': c.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...(c.mime === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; sandbox" }) });
  return sendPart(req, res, c, (part, start, end) => preview.openRange(req.params.pid, part, start, end));
}));

// ---------------- user manuals ----------------
// Upload: the body is the raw PDF (streamed to disk); name in x-file-name (URI-encoded). Creates the manual record too.
app.get('/api/manuals/files', wrap(() => manuals.listFiles()));
app.post('/api/manuals', wrap(async (req) => {
  let name = 'manual.pdf';
  try { name = decodeURIComponent(req.get('x-file-name') || name); } catch {}
  let saved;
  try { saved = await manuals.saveStream(req, { name, declared: Number(req.get('content-length') || 0) }); } catch (e) { req.resume(); throw e; }
  const existing = crud.list('manuals', { filter: { file_id: saved.file.id }, limit: 1 })[0];
  if (existing) return { manual: existing, file: saved.file, duplicate: true };
  const ctx = userCtx(req);
  const manual = crud.create('manuals', { name: manuals.titleFromName(name), file_id: saved.file.id }, ctx);
  return { manual, file: saved.file, batch: ctx.batch };
}));
// docs=1 adds receipts and warranties, and answers { hits } instead of a list: older apps only know manuals, and newer ones can
// tell from the answer whether this server searched both.
app.get('/api/manuals/search', wrap((req) => {
  const docs = req.query.docs === '1';
  const hits = manuals.search(String(req.query.q || ''), { manualId: req.query.manual_id, limit: Number(req.query.limit) || 25, docs });
  return docs ? { hits } : hits;
}));
app.post('/api/manuals/:id/reindex', wrap(async (req) => {
  const { manual } = manuals.manualWithFile(req.params.id);
  if (!manual.file_id) throw Object.assign(new Error('This manual has no PDF'), { status: 400 });
  manuals.queueIndex(manual.file_id);
  return { ok: true };
}));
app.get('/api/manuals/:id/file', wrap((req, res) => {
  const { manual } = manuals.manualWithFile(req.params.id);
  if (!manual.file_id) throw Object.assign(new Error('This manual has no PDF'), { status: 404 });
  const { path } = manuals.filePath(manual.file_id);
  const download = req.query.download === '1';
  const fname = `${manual.name.replace(/[^\w .()-]+/g, '').trim().slice(0, 100) || 'manual'}.pdf`;
  // Opened in a tab, the browser's own PDF viewer shows it (Chrome will not render a PDF in a sandboxed document; PDFs run no page script).
  if (download) res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  return new Promise((resolve, reject) => res.sendFile(path, { headers: {
    'Content-Type': 'application/pdf',
    'Cache-Control': 'private, max-age=3600',
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(fname)}`,
  } }, (e) => (e && !res.headersSent ? reject(e) : resolve())));
}));

// ---------------- radio (CHIRP) ----------------
app.get('/api/radio/chirp.csv', wrap((req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ready-channels-${crud.today()}.csv"`);
  res.send(exportChirp());
}));
app.post('/api/radio/chirp', wrap((req) => importChirp(String(req.body?.csv || ''), { replace: !!req.body?.replace }, userCtx(req))));

// ---------------- contacts export ----------------
app.get('/api/contacts/export/:format', wrap((req, res) => {
  const f = Object.hasOwn(CONTACT_FORMATS, req.params.format) ? CONTACT_FORMATS[req.params.format] : null;
  if (!f) throw Object.assign(new Error(`Unknown format. Use one of: ${Object.keys(CONTACT_FORMATS).join(', ')}`), { status: 400 });
  let rows = crud.list('contacts', { limit: 100000 });
  if (req.query.ice === '1') rows = rows.filter((c) => c.is_ice);
  noStore(res);
  res.setHeader('Content-Type', f.type);
  res.setHeader('Content-Disposition', `attachment; filename="ready-contacts${f.suffix || ''}-${crud.today()}.${f.ext}"`);
  res.send(f.build(rows));
}));

// ---------------- Home Assistant sensors ----------------
app.get('/api/ha', wrap(() => ha.status()));
app.get('/api/ha/entities', wrap(() => ha.entities()));
// The signed-in user's own location. Only the ingress proxy's word is taken for who that is.
app.get('/api/ha/location', wrap((req, res) => {
  if (!viaIngress(req)) throw Object.assign(new Error('Only available inside Home Assistant'), { status: 404, code: 'NOT_INGRESS' });
  noStore(res);
  return ha.userLocation(String(req.headers['x-remote-user-id'] || ''));
}));
app.put('/api/ha/connection', wrap((req) => ha.connect(req.body || {})));
app.delete('/api/ha/connection', wrap(() => ha.disconnect()));
app.put('/api/ha/links', wrap((req) => { const ctx = userCtx(req); return { links: ha.saveLinks(req.body?.links, ctx), batch: ctx.batch }; }));
app.get('/api/official-alerts', wrap(() => alertReads.officialStatus()));
app.post('/api/official-alerts/refresh', wrap(async () => { await officialAlerts.refresh(); return alertReads.officialStatus(); }));
app.post('/api/alerts/read', wrap((req) => { alertReads.mark(req.body?.key, req.body?.read); return { read: alertReads.readKeys() }; }));
app.post('/api/ha/poll', wrap(async () => { await ha.poll(); return ha.status(); }));

// ---------------- where the data is (Home Assistant app: internal storage or an SD card) ----------------
app.get('/api/storage', wrap(() => storage.ask('status')));
app.post('/api/storage/move', wrap((req) => storage.ask('move', { to: req.body?.to, replace: req.body?.replace === true })));
app.post('/api/storage/use', wrap(() => storage.ask('use', { to: 'card' })));
app.post('/api/storage/cancel', wrap(() => storage.ask('cancel')));

// ---------------- where people are ----------------
// Each device that shares its position sends it here (server/people.mjs); browsers are told of each change in /api/events.
app.get('/api/people', wrap((req, res) => { noStore(res); return { people: people.list() }; }));
app.put('/api/people/:id', wrap((req, res) => { noStore(res); return { people: people.put(req.params.id, req.body || {}) }; }));
app.delete('/api/people/:id', wrap((req, res) => { noStore(res); return { people: people.remove(req.params.id) }; }));

// ---------------- messages between people ----------------
// Kept by server/messages.mjs. /api/events and /api/alerts/stream only say that there is something new; each device then asks for its own.
app.get('/api/messages', wrap((req, res) => { noStore(res); return messages.list(req.query.device, req.query); }));
app.post('/api/messages', wrap((req) => messages.send(req.body?.device, req.body || {})));
app.post('/api/messages/read', wrap((req, res) => { noStore(res); return messages.markRead(req.body?.device, req.body?.reads); }));
app.get('/api/messages/push', wrap((req, res) => { noStore(res); return { key: push.publicKey() }; }));
app.put('/api/messages/push/:id', wrap((req) => messages.subscribe(req.params.id, req.body || {})));
app.delete('/api/messages/push/:id', wrap((req) => push.unsubscribe(req.params.id)));
app.put('/api/messages/devices/:id', wrap((req, res) => { noStore(res); return messages.register(req.params.id, req.body || {}); }));
app.delete('/api/messages/devices/:id', wrap((req) => messages.unregister(req.params.id)));
app.post('/api/messages/channel/renew', wrap((req, res) => { noStore(res); return messages.renewChannel(); }));
app.post('/api/messages/files', express.raw({ type: () => true, limit: messages.MAX_FILE_BYTES }), wrap((req) => messages.addFile(req.body, req.query.name, req.headers['content-type'])));
app.get('/api/messages/files/:id', wrap((req, res) => {
  const f = messages.getFile(req.params.id);
  const picture = f.mime.startsWith('image/');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Type', picture ? f.mime : 'application/octet-stream');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('Content-Disposition', `${picture ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
  res.send(f.data);
}));

// ---------------- live sync (SSE) ----------------
app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  // `alive` carries the current rev: the client then knows the connection works, and whether it missed anything.
  const alive = () => res.write(`event: alive\ndata: ${JSON.stringify({ rev: crud.planRev() })}\n\n`);
  res.write('retry: 3000\n\n');
  alive();
  const onChange = (e) => res.write(`event: change\ndata: ${JSON.stringify({ ...e, rev: crud.planRev() })}\n\n`);
  crud.bus.on('change', onChange);
  const onPeople = (list) => res.write(`event: people\ndata: ${JSON.stringify(list)}\n\n`);
  crud.bus.on('people', onPeople);
  const onMessages = (m) => res.write(`event: messages\ndata: ${JSON.stringify(m)}\n\n`);
  crud.bus.on('messages', onMessages);
  const ping = setInterval(alive, 25000);
  req.on('close', () => { clearInterval(ping); crud.bus.off('change', onChange); crud.bus.off('people', onPeople); crud.bus.off('messages', onMessages); });
});

/**
 * For the Android app: says when an official or sensor alert starts, ends or is marked as read, and little else, so that a phone can stay
 * connected all day. `rev` stays the same while only the figures change.
 */
const alertsRev = () => createHash('sha256').update([...officialAlerts.officialAlerts(), ...ha.haAlerts()].filter((a) => a.level !== 'info')
  .map(alertKey).concat(alertReads.readKeys().map((k) => `read ${k}`)).sort().join('\n')).digest('hex').slice(0, 16);
app.get('/api/alerts/stream', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  let sent = '';
  const tell = () => { const rev = alertsRev(); if (rev !== sent) { sent = rev; res.write(`event: alerts\ndata: ${JSON.stringify({ rev })}\n\n`); } };
  tell();
  const onChange = (e) => { if (e.collections?.some((c) => c === 'ha' || c === 'official_alerts' || c === 'alert_reads' || c === 'settings')) tell(); };
  crud.bus.on('change', onChange);
  const onMessages = (m) => res.write(`event: messages\ndata: ${JSON.stringify(m)}\n\n`);
  crud.bus.on('messages', onMessages);
  // Also catches alerts that end with time.
  const ping = setInterval(() => { tell(); res.write(': alive\n\n'); }, 55000);
  req.on('close', () => { clearInterval(ping); crud.bus.off('change', onChange); crud.bus.off('messages', onMessages); });
});

// ---------------- DeepSeek ----------------
app.get('/api/ai/status', wrap(async (req) => {
  const s = ds.status();
  if (s.account.signedIn && req.query.refresh) s.account.user = await ds.profile();
  return s;
}));
app.post('/api/ai/login/start', wrap((req) => ds.startSignIn({ callbackOrigin: req.body?.origin, locale: req.body?.locale, forcePaste: viaIngress(req) })));
app.post('/api/ai/login/complete', wrap((req) => ds.completeSignInFromUrl(req.body?.url)));
app.post('/api/ai/login/cancel', wrap(() => { ds.cancelSignIn(); return { ok: true }; }));
app.post('/api/ai/logout', wrap(async () => { await ds.signOut(); return { ok: true }; }));
app.post('/api/ai/fill', wrap((req) => suggestFields(req.body || {})));
app.put('/api/ai/api-key', wrap((req) => { ds.setApiKey(req.body?.key); return ds.status(); }));
app.delete('/api/ai/api-key', wrap(() => { ds.setApiKey(''); return ds.status(); }));
app.put('/api/ai/preference', wrap((req) => { ds.setAuthPreference(req.body?.preference); return ds.status(); }));
app.get('/api/ai/search', wrap(() => search.status()));
app.put('/api/ai/search', wrap((req) => search.setConfig(req.body || {})));
app.post('/api/ai/search/test', wrap(() => search.test()));
app.get('/api/ai/balance', wrap(() => ds.balance()));
app.get('/api/ai/models', wrap((req) => ds.discoverModels({ refresh: req.query.refresh === '1' })));

// OAuth callback lives outside /api (fixed path like the harness). Validated by state + PKCE.
app.get('/oauth/callback', wrap(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const r = await ds.handleCallback(url.searchParams);
  res.setHeader('Cache-Control', 'no-store');
  if (r.redirect) return res.redirect(302, r.redirect);
  res.status(r.status || 200).type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>DeepSeek sign-in</title>
<style>body{font-family:system-ui;background:#0e110f;color:#e8ece6;display:grid;place-items:center;min-height:100vh;margin:0}div{max-width:420px;padding:32px;border:1px solid #2a312c;border-radius:16px;background:#151a17;text-align:center}a{color:#f5a524}</style></head>
<body><div><p>${r.message.replace(/[<>&]/g, '')}</p><p><a href="/settings">Return to Ready</a></p></div></body></html>`);
}));

// ---------------- chats ----------------
app.get('/api/chats', wrap(() => getDb().prepare('SELECT * FROM chats ORDER BY updated_at DESC LIMIT 100').all()));
app.post('/api/chats', wrap(() => {
  const info = getDb().prepare('INSERT INTO chats(title) VALUES (NULL)').run();
  return getDb().prepare('SELECT * FROM chats WHERE id = ?').get(Number(info.lastInsertRowid));
}));
app.get('/api/chats/:id', wrap((req) => {
  const chat = getDb().prepare('SELECT * FROM chats WHERE id = ?').get(Number(req.params.id));
  if (!chat) throw new crud.NotFoundError('Chat not found');
  return { chat, messages: chatMessagesForClient(chat.id) };
}));
app.get('/api/chats/:id/images/:imageId', (req, res) => {
  const img = getDb().prepare('SELECT mime, data FROM chat_images WHERE id = ? AND chat_id = ?').get(Number(req.params.imageId), Number(req.params.id));
  if (!img) return res.status(404).json({ error: 'Not found' });
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.type(img.mime).send(Buffer.from(img.data));
});
app.delete('/api/chats/:id', wrap((req) => { getDb().prepare('DELETE FROM chats WHERE id = ?').run(Number(req.params.id)); return { ok: true }; }));

// A PDF attached in the chat: the browser uploads the file here before sending the message (with its text), so the
// assistant or the user can keep it as a manual or receipt later. Stored like a manual's file; pruned if never sent.
app.post('/api/chats/files', wrap(async (req) => {
  let name = 'document.pdf';
  try { name = decodeURIComponent(req.get('x-file-name') || name); } catch {}
  try { const { file } = await manuals.saveStream(req, { name, declared: Number(req.get('content-length') || 0) }); return { file_id: file.id }; } catch (e) { req.resume(); throw e; }
}));
// "Add to manuals" on a PDF in the chat.
app.post('/api/chats/:id/documents/:docId/manual', wrap(async (req) => {
  const ctx = { ...userCtx(req), chatId: Number(req.params.id) };
  const r = await saveAttachedDocument({ id: req.params.docId, as: 'manual' }, ctx, { wait: false });
  if (r.result.error) throw Object.assign(new Error(r.result.error), { status: 400 });
  return { manual: r.row, duplicate: !!r.duplicate, ...(r.duplicate ? {} : { batch: ctx.batch }) };
}));

const running = new Map();
/** Waits (5 s at most) for a turn that was just stopped to wind down. False if the chat is still busy. */
async function chatIdle(chatId) {
  for (let i = 0; running.has(chatId) && i < 50; i++) await new Promise((r) => setTimeout(r, 100));
  return !running.has(chatId);
}
// With `replaces` (edit or retry), the message takes the place of that user message and all that followed it;
// keep_images / keep_documents are the ids of its attachments to carry over.
app.post('/api/chats/:id/messages', async (req, res) => {
  const chatId = Number(req.params.id);
  const chat = getDb().prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
  const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
  const rawDocs = Array.isArray(req.body?.documents) ? req.body.documents : [];
  const replaces = Number(req.body?.replaces) || null;
  const ids = (v) => (replaces && Array.isArray(v) ? v.map(Number) : []);
  const [keepImages, keepDocuments] = [ids(req.body?.keep_images), ids(req.body?.keep_documents)];
  const text = String(req.body?.text || '').trim()
    || (rawDocs.length || keepDocuments.length ? 'Here is a document. Read it, tell me what matters, and update my plan where it helps.' : rawImages.length || keepImages.length ? 'Here is a photo of what I have. Identify it and update my plan.' : '');
  if (!chat) return res.status(404).json({ error: 'Chat not found' });
  if (!text) return res.status(400).json({ error: 'Empty message' });
  if (replaces) await chatIdle(chatId);
  if (res.destroyed) return;
  if (running.has(chatId)) return res.status(409).json({ error: 'The assistant is still working on this chat' });
  let images, documents;
  try {
    if (replaces) ({ images, documents } = replaceMessage(chatId, replaces, { images: rawImages, documents: rawDocs, keepImages, keepDocuments }));
    else { images = storeImages(chatId, rawImages); documents = storeDocuments(chatId, rawDocs); }
  } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const controller = new AbortController();
  running.set(chatId, controller);
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  const emit = (event, data) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  try {
    await runTurn({ chatId, text, images, documents, pageContext: req.body?.context ? String(req.body.context).slice(0, 2000) : null, emit, signal: controller.signal });
  } catch (e) {
    if (!controller.signal.aborted) {
      console.error('[assistant]', e.message);
      emit('error', { message: e.message, code: e.code });
      getDb().prepare('INSERT INTO chat_messages(chat_id, role, content, meta) VALUES (?,?,?,?)').run(chatId, 'assistant', '', JSON.stringify({ error: e.message, code: e.code }));
    }
  } finally {
    running.delete(chatId);
    res.end();
  }
});
// Edit or retry (the Android app): forget a user message and all that followed, so it can be sent again.
app.delete('/api/chats/:id/messages/:messageId', wrap(async (req) => {
  const chatId = Number(req.params.id);
  running.get(chatId)?.abort();
  if (!(await chatIdle(chatId))) throw Object.assign(new Error('The assistant is still working on this chat'), { status: 409 });
  if (!rewindChat(chatId, Number(req.params.messageId))) throw new crud.NotFoundError('Message not found');
  return { ok: true };
}));
app.post('/api/chats/:id/stop', (req, res) => { running.get(Number(req.params.id))?.abort(); res.json({ ok: true }); });

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
// Errors from body parsers (e.g. an upload over the size limit) as JSON.
app.use('/api', (e, req, res, next) => (res.headersSent ? next(e) : res.status(e.status || 500).json({ error: e.type === 'entity.too.large' ? 'That file is too large' : e.message })));

// ---------------- static client ----------------
if (existsSync(DIST)) {
  app.use(express.static(DIST, {
    index: false,
    setHeaders: (res, path) => {
      if (path.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  const indexHtml = readFileSync(resolve(DIST, 'index.html'), 'utf8');
  // Under ingress the app lives below /api/hassio_ingress/<token>/: point <base> and the client there.
  app.get(/.*/, (req, res) => {
    const base = basePath(req);
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(indexHtml.replace('<base href="/" />', `<base href="${base}/" /><script>window.__BASE__=${JSON.stringify(base)}</script>`));
  });
} else {
  app.get('/', (req, res) => res.type('text').send('Client not built. Run `npm run build` (or `npm run dev` for development).'));
}

// Node ends any request that takes over 5 minutes to arrive; a multi-gigabyte vault upload can take longer.
function allowLongUploads(server) { server.requestTimeout = 6 * 60 * 60 * 1000; return server; }
if (INGRESS_PORT > 0 && INGRESS_PORT !== PORT) {
  allowLongUploads(app.listen(INGRESS_PORT, '0.0.0.0', () => { console.log(`  ▲ Home Assistant ingress listener on :${INGRESS_PORT} (only ${INGRESS_PROXY_IP} allowed)`); storage.started(); }));
}
if (process.env.DIRECT_ACCESS === '0') {
  console.log(`  ▲ Ready — direct access is off; open it from the Home Assistant sidebar.`);
} else allowLongUploads(app.listen(PORT, HOST, () => {
  const loop = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
  console.log(`\n  ▲ Ready — SHTF planner running at http://${loop ? 'localhost' : HOST}:${PORT}\n`);
  if (!loop && !PASSCODE) console.warn('  ⚠  Listening on the network without APP_PASSCODE. Anyone on your network can read your plan and use your DeepSeek credits.\n');
}));
if (process.env.APP_SYNC !== '0') androidApp.startRefresh();
if (process.env.GDRIVE_SYNC !== '0') gdrive.startScheduler();
alertReads.watch();
if (process.env.HA_SYNC !== '0') ha.startPolling();
if (process.env.ALERTS_SYNC !== '0') officialAlerts.startPolling();
if (process.env.DEEPSEEK_PLATFORM_ORIGIN) console.log(`  DeepSeek platform: ${ds.config.platformOrigin} · API: ${ds.config.apiOrigin}\n`);
