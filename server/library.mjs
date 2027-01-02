// The Library: books, guides and offline sites a household keeps for reading without internet. Unlike the manuals
// (which belong to equipment the household owns), items here stand alone. Files live in DATA_DIR/library; their details in
// library_items, and the text of PDFs, EPUBs and text files in library_text (FTS5, one row per page or chapter).
//
// Kiwix archives (.zim) are read in place by zim.mjs: titles are searchable at once, and the full text gets its own
// index file next to the archive (library-worker.mjs), automatically for small archives and on request for big ones.
//
// Files arrive by upload (in pieces, uploads.mjs) or by download on the server: from the suggestions in
// shared/library-catalog.mjs, from the public Kiwix catalog, or from any public web address. Downloads resume.
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statfsSync, statSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { getDb, tx, DATA_DIR } from './db.mjs';
import * as crud from './crud.mjs';
import { chunkedUploads } from './uploads.mjs';
import { cleanName, extract, ftsQuery, isPdf, sniffType } from './manuals.mjs';
import { LIBRARY_MAPS, closeHandle as closeMap, geoPdf, inspect as inspectMap, setShelf } from './maps.mjs';
import { zimMap, isZimMap, zimPlace } from './zim-map.mjs';
import { htmlToText, quickText, documentText } from './textfiles.mjs';
import { safeFetch, safeStream } from './web.mjs';
import { Zim, isZim, isPage, needsScript } from './zim.mjs';
import { Epub } from './epub.mjs';
import { SUGGESTIONS, parseKiwixFeed } from '../shared/library-catalog.mjs';

export const LIBRARY_DIR = join(DATA_DIR, 'library');
export const MAX_BYTES = Math.max(1, Number(process.env.LIBRARY_MAX_FILE_MB) || 200 * 1024) * 1024 * 1024;
const CATALOG = (process.env.LIBRARY_CATALOG_URL || 'https://opds.library.kiwix.org').replace(/\/+$/, '');
/** An address on the home network the owner lets downloads come from (their own mirror), set only in the environment. */
export const LOCAL_SOURCE = process.env.LIBRARY_LOCAL_SOURCE || undefined;
const AUTO_INDEX_PAGES = Number(process.env.LIBRARY_AUTO_INDEX_PAGES) || 500_000;
const AUTO_INDEX_BYTES = 4 * 1024 ** 3;
const MAX_PDF_INDEX = 300 * 1024 * 1024;
const MAX_TEXT = 20 * 1024 * 1024;
const PARALLEL = 2;
const RETRY_MS = (process.env.LIBRARY_RETRY_MS || '2000,5000,15000,30000,60000,120000').split(',').map(Number);
const SPARE = 200 * 1024 * 1024;

const err = (message, status = 400) => Object.assign(new Error(message), { status });
/** `maps`: a map came, went or changed its name, so Offline maps changes too. */
const changed = (maps = false) => crud.bus.emit('change', { collections: maps ? ['library', 'maps'] : ['library'], source: 'library' });

const ready = new WeakSet();
function db() {
  const d = getDb();
  if (!ready.has(d)) {
    d.exec(`CREATE TABLE IF NOT EXISTS library_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, author TEXT, kind TEXT, mime TEXT, name TEXT,
        category TEXT, language TEXT, description TEXT, notes TEXT, favorite INTEGER NOT NULL DEFAULT 0,
        source_url TEXT, etag TEXT, size INTEGER, received INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL, error TEXT, pages INTEGER, meta TEXT, fulltext TEXT,
        created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE VIRTUAL TABLE IF NOT EXISTS library_text USING fts5(text, item_id UNINDEXED, page UNINDEXED, tokenize = 'porter unicode61 remove_diacritics 2');`);
    ready.add(d);
  }
  return d;
}

const EXT = { zim: 'zim', pdf: 'pdf', epub: 'epub', text: 'txt', html: 'html', mbtiles: 'mbtiles', pmtiles: 'pmtiles' };
const fileOf = (r) => join(LIBRARY_DIR, `${r.id}.${EXT[r.kind] || 'bin'}`);
/** Every name the file of an item can have, for one whose kind is not known. */
const filesOf = (id) => [...Object.values(EXT), 'bin'].map((ext) => join(LIBRARY_DIR, `${Number(id)}.${ext}`));
const partOf = (id) => join(LIBRARY_DIR, `download-${Number(id)}.part`);
const indexOf = (id) => join(LIBRARY_DIR, `${Number(id)}.idx`);

function row(id) {
  const r = db().prepare('SELECT * FROM library_items WHERE id = ?').get(Number(id));
  if (!r) throw err('That item is no longer in the library', 404);
  return r;
}
const set = (id, values) => {
  const keys = Object.keys(values);
  db().prepare(`UPDATE library_items SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => values[k]), Number(id));
};

const running = new Map(); // id -> { abort, received }
const indexing = new Map(); // id -> { progress, worker }

const publicItem = (r) => {
  const meta = r.meta ? JSON.parse(r.meta) : {};
  return {
    id: r.id, title: r.title, author: r.author, kind: r.kind, mime: r.mime, name: r.name, category: r.category, language: r.language,
    description: r.description, notes: r.notes, favorite: !!r.favorite, source_url: r.source_url, size: r.size,
    received: running.get(r.id)?.received ?? r.received, status: r.status, error: r.error, pages: r.pages, cover: !!meta.cover, main: meta.main || null, docs: meta.docs || null,
    created_at: r.created_at, date: meta.date || null, map: isMap(r) ? LIBRARY_MAPS + r.id : null, // its id on Offline maps
    fulltext: r.fulltext, progress: indexing.get(r.id)?.progress ?? null,
  };
};

function freeBytes() {
  try { const s = statfsSync(DATA_DIR); return s.bavail * s.bsize; } catch { return Infinity; }
}
function checkRoom(bytes) {
  if (bytes > MAX_BYTES) throw err(`Files up to ${Math.round(MAX_BYTES / 1024 ** 3)} GB are accepted (LIBRARY_MAX_FILE_MB)`, 413);
  if (bytes + SPARE > freeBytes()) throw err('Not enough free disk space for that file', 507);
}

/** Whether an archive's text is indexed without being asked: not when that takes long or the disk is nearly full. */
const autoIndex = (pages, size) => pages <= AUTO_INDEX_PAGES && size <= AUTO_INDEX_BYTES && freeBytes() > size + SPARE;

export function list() {
  const free = freeBytes();
  return { items: db().prepare('SELECT * FROM library_items ORDER BY title COLLATE NOCASE').all().map(publicItem), free: Number.isFinite(free) ? free : null };
}

/** One item with its contents list. */
export function get(id) {
  const r = row(id);
  const meta = r.meta ? JSON.parse(r.meta) : {};
  return { ...publicItem(r), toc: meta.toc || [], spine: meta.spine || null };
}

const TEXT_FIELDS = { title: 300, author: 300, category: 80, language: 40, description: 4000, notes: 10000 };
export function update(id, body = {}) {
  const r = row(id);
  const v = {};
  for (const [k, max] of Object.entries(TEXT_FIELDS)) if (k in body) v[k] = String(body[k] ?? '').trim().slice(0, max) || null;
  if ('title' in v && !v.title) throw err('Give it a title');
  if ('favorite' in body) v.favorite = body.favorite ? 1 : 0;
  if (Object.keys(v).length) { set(r.id, v); changed('title' in v && isMap(r)); }
  return get(r.id);
}

/** Deletes the item and its file. There is no undo: these files are large. */
export function remove(id) {
  const r = row(id);
  running.get(r.id)?.abort.abort();
  indexing.get(r.id)?.worker?.terminate();
  closeHandle(r.id);
  closeMap(LIBRARY_MAPS + r.id);
  tx(() => { db().prepare('DELETE FROM library_text WHERE item_id = ?').run(r.id); db().prepare('DELETE FROM library_items WHERE id = ?').run(r.id); });
  // Without a kind its file was missing, but may have come back since.
  for (const f of r.kind ? [fileOf(r)] : filesOf(r.id)) rmSync(f, { force: true });
  rmSync(partOf(r.id), { force: true });
  dropIndex(r.id);
  changed(isMap(r));
  return { ok: true };
}
const dropIndex = (id) => { for (const s of ['', '-wal', '-shm', '-journal']) rmSync(indexOf(id) + s, { force: true }); };

// ---------------------------------------------------------------- maps

/** Is it a map whose file is here? One that must be downloaded again is not on Offline maps meanwhile. */
const isMap = (r) => !!r.kind && ['ready', 'indexing'].includes(r.status) && !!r.meta && !!JSON.parse(r.meta).map;
const asMap = (r) => ({ id: LIBRARY_MAPS + r.id, library_id: r.id, name: r.title, kind: r.kind, size: r.size, created_at: r.created_at, meta: JSON.stringify(JSON.parse(r.meta).map), file: fileOf(r) });
/** The maps on the shelf show on Offline maps, read from here: nothing is copied. */
setShelf({
  rows: () => db().prepare('SELECT * FROM library_items WHERE kind IS NOT NULL AND meta IS NOT NULL').all().filter(isMap).map(asMap),
  row: (id) => { const r = db().prepare('SELECT * FROM library_items WHERE id = ?').get(id); return r && isMap(r) ? asMap(r) : null; },
  rename: (id, title) => update(id, { title }),
  remove: (id) => remove(id),
});

/** A PDF is a map when its first page is georeferenced, and it is a sheet or two: not a book with a map in it. */
const MAP_PDF_PAGES = 4;
function pdfMap(path, pages) {
  if (!pages || pages > MAP_PDF_PAGES) return null;
  try { const georef = geoPdf(readFileSync(path)); return georef && { format: 'pdf', georef }; } catch { return null; }
}

/** Finds the maps among what was in the library before Ready looked for them. */
async function findMaps() {
  for (const { id } of db().prepare("SELECT id FROM library_items WHERE status = 'ready' AND kind IN ('zim', 'pdf')").all()) {
    let r;
    try { r = row(id); } catch { continue; }
    const meta = JSON.parse(r.meta || '{}');
    if (meta.map !== undefined || !existsSync(fileOf(r)) || (r.kind === 'pdf' && r.size > MAX_PDF_INDEX)) continue;
    await new Promise((done) => setImmediate(done)); // large files: let the server answer in between
    let map = null;
    try { if (r.kind === 'pdf') map = pdfMap(fileOf(r), r.pages); else { const z = new Zim(fileOf(r)); try { map = zimMap(z); } finally { z.close(); } } } catch (e) { console.error(`[library] ${id} could not be checked for a map:`, e.message); continue; }
    set(id, { meta: JSON.stringify({ ...meta, map }) });
    if (map) changed(true);
  }
}

// ---------------------------------------------------------------- what a file is

const ascii = (b, from, to) => b.subarray(from, to).toString('latin1');

/** Kind and type of a file from its first bytes: { kind, mime }. */
export function sniff(head, name = '') {
  if (isZim(head)) return { kind: 'zim', mime: 'application/x-zim' };
  if (isPdf(head)) return { kind: 'pdf', mime: 'application/pdf' };
  if (ascii(head, 0, 4) === 'PK\x03\x04' && (ascii(head, 30, 120).includes('application/epub+zip') || /\.epub(\.|$)/i.test(name))) return { kind: 'epub', mime: 'application/epub+zip' };
  if (ascii(head, 0, 15) === 'SQLite format 3' && /\.mbtiles$/i.test(name)) return { kind: 'mbtiles', mime: 'application/vnd.sqlite3' };
  if (ascii(head, 0, 7) === 'PMTiles') return { kind: 'pmtiles', mime: 'application/vnd.pmtiles' };
  const media = ascii(head, 0, 4) === 'OggS' ? 'audio/ogg' : ascii(head, 0, 4) === 'fLaC' ? 'audio/flac'
    : head.subarray(0, 4).toString('hex') === '1a45dfa3' ? 'video/webm'
      : ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WAVE' ? 'audio/wav'
        : ascii(head, 0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe6) === 0xe2) ? 'audio/mpeg'
          : ascii(head, 4, 8) === 'ftyp' && !/^(hei|hev|mif|msf|avif)/.test(ascii(head, 8, 12)) ? (/^M4[AB]/.test(ascii(head, 8, 12)) ? 'audio/mp4' : 'video/mp4') : null;
  if (media) return { kind: 'media', mime: media };
  const mime = sniffType(head, name);
  if (mime === 'text/html') return { kind: 'html', mime };
  if (mime === 'text/plain') return { kind: 'text', mime };
  if (/^image\/(jpeg|png|webp|gif)$/.test(mime || '')) return { kind: 'image', mime };
  return { kind: 'other', mime: 'application/octet-stream' };
}

export const titleOf = (name) => cleanName(name, 'Untitled').replace(/\.(epub\.images|epub3?\.images|epub\.noimages|mbtiles|pmtiles|[a-z0-9]{2,5})$/i, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled';

function readHead(path) {
  const fd = openSync(path, 'r');
  try { const b = Buffer.alloc(4096); return b.subarray(0, readSync(fd, b, 0, 4096, 0)); } finally { closeSync(fd); }
}

/** An archive's or book's own details. Throws a clear message when it cannot be read. `quick`: without what takes many reads. */
export function describe(kind, doc, { quick = false } = {}) {
  if (kind === 'zim') {
    doc.checkReadable(quick ? 1 : 8);
    const main = doc.main();
    const docs = doc.documents();
    return {
      title: doc.meta('Title'), author: [doc.meta('Creator'), doc.meta('Publisher')].find((x) => /\p{L}/u.test(x || '')) || null, language: doc.meta('Language'), description: doc.meta('LongDescription') || doc.meta('Description'), pages: docs ? docs.length : doc.titles().n,
      meta: { ...(docs ? { docs: docs.length } : {}), main: main ? `${main.ns}/${main.path}` : null, cover: !quick && !!doc.icon(), date: doc.meta('Date'), map: quick ? undefined : zimMap(doc) },
    };
  }
  return { title: doc.title, author: doc.author, language: doc.language, description: doc.description, pages: doc.spine.length, meta: { main: doc.spine[0], cover: !!doc.coverPath, toc: doc.toc, spine: doc.spine } };
}

/** Opens a complete file to check it and read its own details. */
function inspect(path, kind) {
  if (kind === 'mbtiles' || kind === 'pmtiles') { const map = inspectMap(path, kind); return { title: map.title, meta: { map } }; }
  if (kind !== 'zim' && kind !== 'epub') return { meta: {} };
  const doc = kind === 'zim' ? new Zim(path) : new Epub(path);
  try { return describe(kind, doc); } finally { doc.close(); }
}

/** Refuses a file that is not what its address or name says. */
export function checkKind(kind, name, expected) {
  if (expected && kind === 'html' && expected !== 'html') throw err('The site answered with a web page instead of the file. The link may have moved: open it in a browser to find the new one.');
  // A file named .zim or .epub that is not one is broken or something else: better said now than when it is needed.
  const claims = ['zim', 'epub', 'pdf', 'mbtiles', 'pmtiles'].includes(expected) ? expected : /\.(zim|epub|mbtiles|pmtiles)$/i.exec(name)?.[1].toLowerCase();
  if (/\.zim[a-z]{2}$/i.test(name)) throw err('This is one part of a split ZIM file. Join the parts into one .zim file first, or download it in one piece.');
  if (claims && kind !== claims) throw err(`That is not a valid ${claims.toUpperCase()} file: it may be damaged`);
}
/** What the address of a file says it is: "pdf", "zim"… */
export const expectedKind = (url) => WANT.exec(new URL(url).pathname)?.[1]?.toLowerCase();

/** Puts a complete file in place for a row and starts reading its text. The row is left untouched when it throws. */
function settle(id, tmp, name, { expected } = {}) {
  const r = row(id);
  const { kind, mime } = sniff(readHead(tmp), name);
  checkKind(kind, name, expected);
  const about = inspect(tmp, kind);
  const target = fileOf({ id, kind });
  closeMap(LIBRARY_MAPS + id);
  renameSync(tmp, target);
  const map = !!about.meta.map;
  // The pages of a map only say where places are: their titles are all there is to search.
  const auto = kind === 'zim' && !map && autoIndex(about.pages, statSync(target).size);
  const named = r.title && r.title !== r.name; // a title was given or picked
  set(id, {
    kind, mime, name, size: statSync(target).size, received: statSync(target).size, error: null, etag: null,
    title: (named ? r.title : about.title || titleOf(name)).slice(0, 300), author: r.author || about.author || null, language: r.language || about.language || null,
    description: r.description || (about.description ? about.description.slice(0, 4000) : null), pages: about.pages ?? null, meta: JSON.stringify(about.meta),
    status: ['pdf', 'epub', 'text', 'html'].includes(kind) ? 'indexing' : 'ready',
    fulltext: kind === 'zim' && !map ? (auto ? 'queued' : 'off') : null,
  });
  if (kind === 'zim') { if (auto) queueFullText(id); } else if (['pdf', 'epub', 'text', 'html'].includes(kind)) queueIndex(id);
  changed(map);
  return get(id);
}

/**
 * Takes back the file of an item that was missing at an earlier start, for example because Ready was started before
 * everything was copied to a new card. Only a complete one: the same size as before, and it opens. True when it is back.
 */
function takeBack(r) {
  const path = !r.kind && r.size && filesOf(r.id).find((f) => existsSync(f) && statSync(f).size === r.size);
  if (!path) return false;
  try { settle(r.id, path, r.name || ''); } catch (e) { console.error(`[library] the file of ${r.id} is back but cannot be used:`, e.message); return false; }
  rmSync(partOf(r.id), { force: true });
  return true;
}

// ---------------------------------------------------------------- uploads (server/uploads.mjs)

export const { startUpload, uploadStatus, writeChunk, finishUpload, abortUpload } = chunkedUploads({
  dir: LIBRARY_DIR,
  open({ name, size }) { checkRoom(size); return { name: cleanName(name, 'file') }; },
  done({ tmp, info }) {
    const id = Number(db().prepare("INSERT INTO library_items(title, name, status) VALUES (?, ?, 'indexing')").run(info.name, info.name).lastInsertRowid);
    try { return settle(id, tmp, info.name); } catch (e) {
      rmSync(tmp, { force: true });
      db().prepare('DELETE FROM library_items WHERE id = ?').run(id);
      throw e;
    }
  },
});

// ---------------------------------------------------------------- downloads

const WANT = /\.(pdf|epub|zim|mbtiles|pmtiles|mp3|mp4|webm|ogg|jpe?g|png|zip|txt)(?:$|[.?#])/i;
export const local = (e) => String(e?.message || e).replace('which the assistant is not allowed to reach', 'and Ready only downloads from the internet').slice(0, 300);

/** Adds a download: { url, title, category, … }. */
export function startDownload({ url, title, category, description, language, author, size } = {}) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw err('Give the full web address of the file, starting with https://'); }
  if (!/^https?:$/.test(u.protocol)) throw err('Only http and https addresses can be downloaded');
  const same = db().prepare('SELECT * FROM library_items WHERE source_url = ?').get(u.href);
  if (same) {
    if (same.status === 'error' || same.status === 'paused') return resume(same.id);
    throw err(`“${same.title}” is already in the library`, 409);
  }
  if (Number(size) > 0) checkRoom(Number(size));
  let name = 'file';
  try { name = cleanName(decodeURIComponent(u.pathname.split('/').pop() || u.hostname), 'file'); } catch {}
  const t = (v, max) => (v ? String(v).trim().slice(0, max) || null : null);
  const id = Number(db().prepare("INSERT INTO library_items(title, name, category, description, language, author, source_url, size, status) VALUES (?,?,?,?,?,?,?,?,'queued')")
    .run(t(title, 300) || name, name, t(category, 80), t(description, 4000), t(language, 40), t(author, 300), u.href, Number(size) || null).lastInsertRowid);
  changed();
  pump();
  return publicItem(row(id));
}

export function pause(id) {
  const r = row(id);
  if (!['queued', 'downloading'].includes(r.status)) throw err('That item is not downloading');
  const run = running.get(r.id);
  set(r.id, { status: 'paused', received: run?.received ?? r.received });
  run?.abort.abort();
  changed();
  return publicItem(row(id));
}

export function resume(id) {
  const r = row(id);
  if (!r.source_url || !['paused', 'error'].includes(r.status) || r.kind) throw err('That item cannot be resumed');
  if (takeBack(r)) return publicItem(row(id));
  set(r.id, { status: 'queued', error: null });
  changed();
  pump();
  return publicItem(row(id));
}

function pump() {
  while (running.size < PARALLEL) {
    const skip = [...running.keys()];
    const next = db().prepare(`SELECT id FROM library_items WHERE status IN ('queued', 'downloading') ${skip.length ? `AND id NOT IN (${skip.join(',')})` : ''} ORDER BY id LIMIT 1`).get();
    if (!next) return;
    const run = { abort: new AbortController(), received: 0 };
    running.set(next.id, run);
    fetchItem(next.id, run).catch((e) => {
      if (run.abort.signal.aborted) return;
      try { set(next.id, { status: 'error', error: local(e), received: run.received }); changed(); } catch {}
    }).finally(() => { running.delete(next.id); try { pump(); } catch {} });
  }
}

const sleep = (ms, signal) => new Promise((resolve) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); signal.removeEventListener('abort', done); resolve(); } signal.addEventListener('abort', done); });

async function fetchItem(id, run) {
  mkdirSync(LIBRARY_DIR, { recursive: true });
  const part = partOf(id);
  const { signal } = run.abort;
  set(id, { status: 'downloading' });
  changed();
  let name = row(id).name;
  for (let tries = 0; ;) {
    const before = run.received = existsSync(part) ? statSync(part).size : 0;
    try {
      name = await fetchOnce(id, run, part) || name;
      break;
    } catch (e) {
      if (signal.aborted) return;
      if (run.received > before) tries = 0;
      if (e.final || e.code === 'BLOCKED' || e.code === 'ENOSPC' || tries >= RETRY_MS.length) throw e.code === 'ENOSPC' ? err('The disk is full') : e;
      set(id, { received: run.received });
      await sleep(RETRY_MS[tries++], signal);
      if (signal.aborted) return;
    }
  }
  if (signal.aborted) return;
  const url = row(id).source_url;
  try { settle(id, part, name, { expected: expectedKind(url) }); } catch (e) {
    rmSync(part, { force: true }); // the file itself is wrong: resuming would not help
    run.received = 0;
    throw e;
  }
}

/** One connection: continues the .part file where it stopped. Resolves with the file's name when it is complete. */
async function fetchOnce(id, run, part) {
  const final = (m, status) => Object.assign(err(m, status), { final: true });
  const { signal } = run.abort;
  const r = row(id);
  let at = run.received;
  const headers = at ? { range: `bytes=${at}-`, ...(r.etag ? { 'if-range': r.etag } : {}) } : {};
  const a = await safeStream(r.source_url, { headers, signal, trustedOrigin: LOCAL_SOURCE });
  const drop = () => { a.res.on('error', () => {}); a.res.destroy(); };
  try {
    if (a.status === 416) { // asked past the end: complete already, or the file changed
      const total = Number(/\/(\d+)$/.exec(a.headers['content-range'] || '')?.[1]);
      drop();
      if (total && total === at) return null;
      rmSync(part, { force: true });
      run.received = 0;
      throw err('The file changed on the site');
    }
    if (a.status >= 400) { const m = `The site answered HTTP ${a.status}`; throw a.status >= 500 || a.status === 429 || a.status === 408 ? err(m) : final(a.status === 404 ? 'The site no longer has this file (HTTP 404)' : m); }
    let total = null;
    if (a.status === 206) {
      const m = /bytes (\d+)-\d+\/(\d+|\*)/.exec(a.headers['content-range'] || '');
      if (!m || Number(m[1]) !== at) { rmSync(part, { force: true }); run.received = 0; throw err('The site did not continue where the download stopped'); }
      total = m[2] === '*' ? null : Number(m[2]);
    } else {
      if (at) { truncateSync(part, 0); at = run.received = 0; }
      total = Number(a.headers['content-length']) || null;
    }
    if (total) try { checkRoom(total - at); if (total > MAX_BYTES) checkRoom(total); } catch (e) { e.final = true; throw e; }
    const tag = a.headers.etag && !/^W\//.test(a.headers.etag) ? a.headers.etag : a.headers['last-modified'] || null;
    set(id, { size: total, etag: tag });
    const out = createWriteStream(part, { flags: 'a', mode: 0o600 });
    const failed = new Promise((_, reject) => out.on('error', reject));
    failed.catch(() => {});
    let sinceCheck = 0;
    try {
      for await (const c of a.res) {
        if (signal.aborted) throw err('Stopped');
        if (!out.write(c)) await Promise.race([new Promise((d) => out.once('drain', d)), failed]);
        run.received += c.length;
        sinceCheck += c.length;
        if (run.received > MAX_BYTES) throw final('That file is too large (LIBRARY_MAX_FILE_MB)', 413);
        if (sinceCheck > 256 * 1024 * 1024) { sinceCheck = 0; set(id, { received: run.received }); if (freeBytes() < SPARE) throw final('Not enough free disk space', 507); }
      }
    } finally {
      await new Promise((d) => { if (out.destroyed) d(); else out.end(d); out.once('error', d); });
    }
    if (total && run.received < total) throw err('The connection was cut');
    if (!run.received) throw final('The site sent an empty file');
    const cd = String(a.headers['content-disposition'] || '');
    let name = /filename\*=(?:UTF-8'')?"?([^";]+)/i.exec(cd)?.[1] || /filename="?([^";]+)/i.exec(cd)?.[1] || '';
    try { name = decodeURIComponent(name); } catch {}
    if (!name) try { name = decodeURIComponent(new URL(a.url).pathname.split('/').pop() || ''); } catch {}
    return cleanName(name, r.name);
  } catch (e) { drop(); throw e; }
}

/** Entries of the public Kiwix catalog. */
export async function kiwixCatalog({ q = '', lang = '', start = 0, count = 30, name = '' } = {}) {
  const p = new URLSearchParams({ start: String(Math.max(0, Number(start) || 0)), count: String(Math.min(100, Number(count) || 30)) });
  if (q) p.set('q', String(q).slice(0, 200));
  if (lang) p.set('lang', String(lang).slice(0, 40));
  if (name) p.set('name', name);
  let r;
  try { r = await safeFetch(`${CATALOG}/catalog/v2/entries?${p}`, { maxBytes: 8 * 1024 * 1024, headers: { accept: 'application/atom+xml,*/*;q=0.5' }, trustedOrigin: LOCAL_SOURCE }); } catch (e) { throw err(`The Kiwix catalog could not be reached: ${local(e)}`, 502); }
  if (r.status >= 400) throw err(`The Kiwix catalog answered HTTP ${r.status}`, 502);
  return parseKiwixFeed(r.buf.toString('utf8'));
}

/** What to download for a suggestion. Kiwix ones are looked up, to get the newest edition. */
export async function suggested(key) {
  const s = SUGGESTIONS.find((x) => x.key === key);
  if (!s) throw err('Unknown suggestion', 404);
  const about = { title: s.title, category: s.category, description: s.about, language: s.lang };
  if (s.url) return { ...about, url: s.url };
  const found = (await kiwixCatalog({ name: s.kiwix, count: 20 })).items.filter((i) => i.name === s.kiwix);
  const best = (s.flavour ? found.filter((i) => i.flavour === s.flavour) : found).sort((a, b) => b.updated.localeCompare(a.updated))[0];
  if (!best) throw err('The Kiwix catalog no longer lists this one. Search the catalog for it instead.', 404);
  return { ...about, url: best.url, size: best.size, language: s.lang || best.lang };
}
export const downloadSuggestion = async (key) => startDownload(await suggested(key));

// ---------------------------------------------------------------- text of PDFs, EPUBs and text files

const PAGE_CHARS = 4000;
/** Splits long text into pages at paragraph or line ends. */
export function paginate(text) {
  const out = [];
  for (let p = 0; p < text.length;) {
    let end = Math.min(text.length, p + PAGE_CHARS);
    if (end < text.length) { const cut = Math.max(text.lastIndexOf('\n\n', end), text.lastIndexOf('\n', end) - 400); if (cut > p + PAGE_CHARS / 2) end = cut; }
    out.push(text.slice(p, end));
    p = end;
  }
  return out;
}

async function textPages(r) {
  const path = fileOf(r);
  if (r.kind === 'pdf') {
    if (r.size > MAX_PDF_INDEX) return { pages: [], count: null };
    const { pages, outline, title } = await extract(path);
    return { pages, count: pages.length, toc: outline, title };
  }
  if (r.kind === 'epub') {
    const b = new Epub(path);
    try { return { pages: b.spine.map((p) => quickText(b.file(p)?.data.toString('utf8'))), count: b.spine.length }; } finally { b.close(); }
  }
  if (r.size > MAX_TEXT) return { pages: [], count: null };
  const { subject, text } = documentText(readFileSync(path), r.mime);
  const pages = r.kind === 'html' ? [text] : paginate(text);
  return { pages, count: pages.length, title: subject };
}

let chain = Promise.resolve();
function queueIndex(id) {
  const p = chain.then(async () => {
    let r, map = null;
    try { r = row(id); } catch { return; }
    try {
      const { pages, count, toc, title } = await textPages(r);
      try { r = row(id); } catch { return; } // deleted meanwhile
      if (r.kind === 'pdf') map = pdfMap(fileOf(r), count);
      const words = pages.reduce((n, t) => n + t.length, 0);
      tx(() => {
        db().prepare('DELETE FROM library_text WHERE item_id = ?').run(id);
        const ins = db().prepare('INSERT INTO library_text(text, item_id, page) VALUES (?, ?, ?)');
        pages.forEach((t, i) => { if (t) ins.run(t, id, i + 1); });
        const meta = { ...(r.meta ? JSON.parse(r.meta) : {}), ...(toc?.length ? { toc } : {}), ...(r.kind === 'pdf' ? { map } : {}) };
        set(id, { status: 'ready', error: null, pages: count, meta: JSON.stringify(meta), fulltext: words >= 40 ? 'ready' : 'none', ...(title && r.title === titleOf(r.name) ? { title: title.slice(0, 300) } : {}) });
      });
    } catch (e) {
      // It can still be opened or downloaded: only searching inside it does not work.
      try { set(id, { status: 'ready', fulltext: 'none', error: `Its text could not be read: ${String(e.message || e).slice(0, 200)}` }); } catch {}
    }
    changed(!!map);
  });
  chain = p.catch((e) => console.error('[library] indexing failed:', e.message));
  return p;
}

// ---------------------------------------------------------------- full text of ZIM archives

let zimChain = Promise.resolve();
function queueFullText(id) {
  const p = zimChain.then(() => new Promise((resolve) => {
    let r;
    try { r = row(id); } catch { return resolve(); }
    if (r.kind !== 'zim' || !['queued', 'building'].includes(r.fulltext)) return resolve();
    closeHandle(id);
    set(id, { fulltext: 'building' });
    changed();
    const run = { progress: 0, worker: new Worker(new URL('./library-worker.mjs', import.meta.url), { workerData: { path: fileOf(r), index: indexOf(id) } }) };
    indexing.set(id, run);
    let result = null;
    run.worker.on('message', (m) => { if (m.progress != null) run.progress = m.progress; else result = m; });
    run.worker.on('error', (e) => { result = { ok: false, error: e.message }; });
    run.worker.on('exit', () => {
      indexing.delete(id);
      const gone = !db().prepare('SELECT 1 FROM library_items WHERE id = ?').get(id);
      if (gone || !result?.ok) dropIndex(id);
      if (!gone) {
        if (result?.ok) set(id, { fulltext: 'ready', error: null });
        else if (row(id).fulltext === 'building') set(id, { fulltext: 'off', error: `Its text could not be indexed: ${String(result?.error || 'stopped').slice(0, 200)}` });
        changed();
      }
      resolve();
    });
  }));
  zimChain = p.catch((e) => console.error('[library] full-text index failed:', e.message));
  return p;
}

/** Builds the full-text index of an archive, or stops and removes it (`on: false`). */
export function setFullText(id, on = true) {
  const r = row(id);
  if (r.kind !== 'zim') throw err('Only Kiwix archives have a separate text index');
  if (on) {
    if (['queued', 'building'].includes(r.fulltext)) return get(id);
    checkRoom(Math.min(r.size, MAX_BYTES));
    set(id, { fulltext: 'queued', error: null });
    queueFullText(r.id);
  } else {
    set(id, { fulltext: 'off', error: null });
    if (indexing.has(r.id)) indexing.get(r.id).worker.terminate();
    else { closeHandle(r.id); dropIndex(r.id); }
  }
  changed();
  return get(id);
}

/** Continues what a restart interrupted, and notices files that are gone: Home Assistant backups leave archives out. */
export function resumeWork() {
  for (const r of db().prepare('SELECT * FROM library_items WHERE kind IS NULL').all()) takeBack(r);
  for (const r of db().prepare("SELECT * FROM library_items WHERE status = 'ready' AND kind IS NOT NULL").all()) {
    if (!existsSync(fileOf(r))) {
      dropIndex(r.id);
      set(r.id, { status: 'error', kind: null, fulltext: null, received: 0, etag: null, error: `The file is not on this server any more (Home Assistant backups leave Kiwix archives out). ${r.source_url ? 'Resume to download it again.' : 'Delete this entry and upload the file again.'} If you are still copying Ready’s files to a new card or disk, restart Ready when that is done instead: it then finds the file by itself.` });
    } else if (r.fulltext === 'ready' && !existsSync(indexOf(r.id))) set(r.id, { fulltext: 'queued' });
  }
  for (const { id } of db().prepare("SELECT id FROM library_items WHERE status = 'indexing'").all()) queueIndex(id);
  for (const { id } of db().prepare("SELECT id FROM library_items WHERE fulltext IN ('queued', 'building')").all()) queueFullText(id);
  chain = chain.then(findMaps).catch((e) => console.error('[library] looking for maps failed:', e.message));
  pump();
}
/** Resolves once every file waiting to be indexed is done (tests). */
export const idle = async () => { await chain; await zimChain; };

// ---------------------------------------------------------------- reading

const MAX_OPEN = 3;
const handles = new Map(); // id -> { doc, fts }
function closeHandle(id) {
  const h = handles.get(id);
  if (!h) return;
  handles.delete(id);
  try { h.doc.close(); } catch {}
  try { h.fts?.close(); } catch {}
}
function handle(r) {
  let h = handles.get(r.id);
  if (h) { handles.delete(r.id); handles.set(r.id, h); return h; }
  if (!existsSync(fileOf(r))) throw err('The file is missing from the server', 404);
  h = { doc: r.kind === 'zim' ? new Zim(fileOf(r)) : new Epub(fileOf(r)), fts: null };
  handles.set(r.id, h);
  while (handles.size > MAX_OPEN) closeHandle(handles.keys().next().value);
  return h;
}
const openItem = (id, ...kinds) => {
  const r = row(id);
  if (!r.kind) throw err('That item is still downloading', 409);
  if (kinds.length && !kinds.includes(r.kind)) throw err('That kind of file cannot be opened this way');
  return r;
};

/** The stored file, for downloading or showing. */
export function filePath(id) {
  const r = openItem(id);
  if (!existsSync(fileOf(r))) throw err('The file is missing from the server', 404);
  const inline = r.kind === 'pdf' || r.kind === 'image' || r.kind === 'media';
  const ext = EXT[r.kind] || /\.([a-z0-9]{1,8})$/i.exec(r.name || '')?.[1] || 'bin';
  const title = r.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'item';
  return { path: fileOf(r), item: publicItem(r), mime: r.mime, inline, name: title.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? title : `${title}.${ext}` };
}

export function cover(id) {
  const r = openItem(id, 'zim', 'epub');
  const { doc } = handle(r);
  if (r.kind === 'zim') { const i = doc.icon(); if (i) return i; } else if (doc.coverPath) return doc.file(doc.coverPath);
  throw err('No picture', 404);
}

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
const READER_CSS = 'body{max-width:46rem;margin:0 auto!important;padding:1rem 1.1rem 4rem!important;line-height:1.55;overflow-wrap:break-word}img,svg,video{max-width:100%;height:auto}';

/** A stored web page made fit to show in the reader: outside links open a new tab, nothing sends the reader elsewhere. */
export function preparePage(html, { book = false } = {}) {
  let s = html
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, (m) => (/url\s*=\s*["']?\s*(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(m) ? '' : m))
    .replace(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi, (m, attrs) => (/\bhref\s*=\s*["']?\s*(?:https?:)?\/\//i.test(attrs) ? `<a${attrs.replace(/\s(?:target|rel)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')} target="_blank" rel="noopener noreferrer">` : m));
  if (book) {
    s = s.replace(/^\s*<\?xml[^>]*\?>/, '').replace(/<!DOCTYPE[^>]*>/i, '')
      .replace(/<([a-z][\w-]*)((?:\s(?:[^>"']|"[^"]*"|'[^']*')*?)?)\/>/gi, (m, tag, attrs) => (VOID.test(tag) || /^(path|circle|rect|line|polygon|polyline|ellipse|use|image|stop)$/i.test(tag) ? m : `<${tag}${attrs}></${tag}>`));
    const extra = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${READER_CSS}</style>`;
    s = `<!doctype html>\n${/<\/head\s*>/i.test(s) ? s.replace(/<\/head\s*>/i, `${extra}</head>`) : extra + s}`;
  }
  return s;
}

/** What a page may show or load as it is. Anything else (a PDF, a book, a zip) opens through filePage(). */
const SHOWN = /^(text|image|audio|video|font)\/|^application\/(x-)?(javascript|json|ld\+json|xml|xhtml\+xml|font|font-.*|vnd\.ms-fontobject|octet-stream\+zim.*)\b/;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Stands in for a file inside an archive. The reader recognizes it by its meta tag and shows PDFs in the PDF viewer. */
const filePage = (e, title = e.title) => `<!doctype html><meta name="viewport" content="width=device-width"><meta name="ready-file" content="${esc(e.mime)}"><title>${esc(title)}</title><style>body{font:16px/1.5 system-ui;padding:2rem}</style><p>${esc(title)}</p><p><a href="?raw=1" target="_blank" rel="noopener">Open this file</a></p>`;

function listPage(z) {
  const icon = { pdf: '📄', epub: '📖', video: '🎬', audio: '🎧' };
  const up = '../'.repeat((z.main().path.match(/\//g) || []).length);
  const items = z.documents().map((d) => `<li><a href="${up}${esc(d.path.slice(2).split('/').map(encodeURIComponent).join('/'))}"><b>${icon[/pdf|epub|video|audio/.exec(d.mime)?.[0]] || ''} ${esc(d.title)}</b></a>${d.author ? ` <small>${esc(d.author)}</small>` : ''}${d.about ? `<br>${esc(d.about)}` : ''}</li>`);
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(z.meta('Title') || 'Contents')}</title><style>${READER_CSS}body{font-family:system-ui,sans-serif}ul{list-style:none;padding:0}li{padding:.7rem 0;border-top:1px solid #ddd}small{color:#666}</style><h1>${esc(z.meta('Title') || '')}</h1><p>${esc(z.meta('Description') || '')}</p><ul>${items.join('')}</ul>`;
}

const notePage = (z, text) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(z.meta('Title') || 'Cannot be shown')}</title><style>${READER_CSS}body{font-family:system-ui,sans-serif}</style><h1>${esc(z.meta('Title') || '')}</h1>${text}`;
/** Shown in place of the page of a map: before it is downloaded, that is, as opening one that is here goes to Offline maps. */
const mapPage = (z) => notePage(z, `<p>${esc(z.meta('Description') || '')}</p><p><b>🗺️ This is a map.</b></p><p>It cannot be looked at here, but once it is downloaded it opens on <b>Offline maps</b>, with your places, your position and the route planner.</p>`);
/** Shown in place of a page that is only a script. */
const scriptPage = (z) => notePage(z, `<p><b>Ready cannot show this item.</b></p><p>It is made as an app: its pages are drawn by scripts (JavaScript), and Ready never runs scripts from downloaded files, to keep your data safe. Downloading it will not change that.</p><p>To use it, open its file (.zim) in the free Kiwix app, from kiwix.org.</p>`);

/**
 * A file inside an item, for the reader: { mime, data } | { mime, path, at, size } | { redirect: "C/Other" }.
 * `path` is "C/Water" in a ZIM archive, or a file of the EPUB. An HTML file is its own single page.
 */
export function content(id, path, { raw = false } = {}) {
  const r = openItem(id, 'zim', 'epub', 'html');
  if (r.kind === 'html') return { mime: 'text/html; charset=utf-8', data: Buffer.from(preparePage(readFileSync(fileOf(r), 'utf8'))) };
  const c = contentOf(r.kind, handle(r).doc, path, { raw });
  return c.at == null ? c : { ...c, path: fileOf(r) };
}

/** The same for an open archive or book, wherever it is: { at, size } is a part of its file. */
export function contentOf(kind, doc, path, { raw = false } = {}) {
  if (kind === 'epub') {
    const f = doc.file(path);
    if (!f) throw err('That page is not in this book', 404);
    if (/xhtml|html/.test(f.mime)) return { mime: 'text/html; charset=utf-8', data: Buffer.from(preparePage(f.data.toString('utf8'), { book: true })) };
    return f;
  }
  const e = doc.lookup(path);
  if (!e) throw err('That page is not in this archive', 404);
  const real = `${e.ns}/${e.path}`;
  if (real !== path) return { redirect: real };
  // The front page of a collection is made by a script that is not run here: show the same list without it.
  if (doc.documents() && e.index === doc.main()?.index) return { mime: 'text/html; charset=utf-8', data: Buffer.from(listPage(doc)) };
  if (/^text\/html/.test(e.mime)) {
    if (doc.bookPageOf(e)) return { mime: 'text/html; charset=utf-8', data: Buffer.from(preparePage(doc.html(e, 50 * 1024 * 1024, { whole: true }), { book: true })) };
    const front = doc.documents() ? null : doc.front();
    const isMain = e.index === doc.main()?.index;
    const instead = front?.path && (isMain ? front.path : doc.plain(e));
    if (instead) return { redirect: instead };
    const html = doc.content(e, 50 * 1024 * 1024).toString('utf8');
    if (front && (isMain || needsScript(html))) return { mime: 'text/html; charset=utf-8', data: Buffer.from(isZimMap(doc) ? mapPage(doc) : scriptPage(doc)) };
    return { mime: 'text/html; charset=utf-8', data: Buffer.from(preparePage(html)) };
  }
  if (!raw && !SHOWN.test(e.mime)) return { mime: 'text/html; charset=utf-8', data: Buffer.from(filePage(e, doc.documents?.()?.find((d) => d.path === `${e.ns}/${e.path}`)?.title)) };
  const mime = /^text\//.test(e.mime) && !/charset/.test(e.mime) ? `${e.mime}; charset=utf-8` : e.mime;
  const b = doc.blob(e.cluster, e.blob);
  return { mime, attachment: !SHOWN.test(e.mime) && e.mime !== 'application/pdf', ...(b.file ? { at: b.at, size: b.size } : { data: b.data }) };
}
export const openRange = (c, from, to) => createReadStream(c.path, { start: c.at + from, end: c.at + to });

/** Text of an item: pages [from, to], for the text viewer and the assistant. */
export function text(id, from = 1, to = null) {
  const r = openItem(id);
  const rows = db().prepare('SELECT page, text FROM library_text WHERE item_id = ? AND page BETWEEN ? AND ? ORDER BY page').all(r.id, Math.max(1, Number(from) || 1), Number(to) || 1e9);
  return { pages: rows.map((x) => ({ page: Number(x.page), text: x.text })), total: r.pages };
}

/** Alphabetical list of the pages of an archive. */
export function titles(id, { from = '', offset = null, limit = 100 } = {}) {
  const r = openItem(id, 'zim');
  return titlesOf(handle(r).doc, { from, offset, limit });
}
export function titlesOf(doc, { from = '', offset = null, limit = 100 } = {}) {
  const docs = doc.documents();
  if (docs) return { total: docs.length, offset: 0, next: null, items: docs.map((d) => ({ path: d.path, title: d.title })).sort((a, b) => a.title.localeCompare(b.title)).filter((d) => !from || d.title.toLowerCase() >= String(from).toLowerCase()) };
  return doc.browse({ from: String(from || ''), offset: offset == null || offset === '' ? null : Number(offset) || 0, limit: Math.min(500, Math.max(1, Number(limit) || 100)) });
}

// ---------------------------------------------------------------- search

const words = (q) => (String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 || /\d/.test(w));

/** Part of a text around the first word found, with ** around matches like FTS5's snippet(). */
function excerpt(body, query, length = 200) {
  const flat = body.replace(/\s+/g, ' ');
  const stems = words(query).map((w) => (w.length > 4 ? w.slice(0, Math.max(4, w.length - 2)) : w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!stems.length) return flat.slice(0, length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${stems.join('|')})[\\p{L}\\p{N}]*`, 'giu');
  const at = flat.search(re);
  const from = Math.max(0, at - 60);
  return `${from ? '…' : ''}${flat.slice(from, from + length).replace(re, '**$&**')}${from + length < flat.length ? '…' : ''}`;
}

/** The same words as an FTS5 query where every one must match. */
const ftsAll = (q) => [...new Set(words(q))].slice(0, 12).map((w) => `"${w}"`).join(' ');
/** Runs a search for all the words, then for any of them when too few match: rows, the second kind marked `loose`. */
function strictFirst(q, limit, run) {
  const hits = run(ftsAll(q));
  if (hits.length >= Math.min(5, limit) || new Set(words(q)).size < 2) return hits;
  const seen = new Set(hits.map((x) => JSON.stringify([x.doc, x.item_id, x.page])));
  return [...hits, ...run(ftsQuery(q)).filter((x) => !seen.has(JSON.stringify([x.doc, x.item_id, x.page]))).map((x) => ({ ...x, loose: true }))].slice(0, limit);
}

/** Whether an index is one of documents. One made before Ready knew the archive as a collection holds its pages instead. */
const hasDocs = (fts) => !!fts.prepare("SELECT 1 FROM sqlite_master WHERE name = 'd'").get();

function searchZim(r, q, limit) {
  const h = handle(r);
  const docs = h.doc.documents();
  if (docs) {
    const terms = words(q);
    const find = r.fulltext === 'ready' && existsSync(indexOf(r.id)) && hasDocs(h.fts ||= new DatabaseSync(indexOf(r.id), { readOnly: true })) && h.fts.prepare("SELECT doc, page, snippet(d, 1, '**', '**', '…', 28) AS snippet FROM d WHERE d MATCH ? ORDER BY bm25(d, 8.0, 1.0) LIMIT ?");
    const hits = find ? strictFirst(q, limit, (m) => find.all(m, limit))
      : docs.map((d, doc) => ({ doc, page: 0, snippet: d.about })).filter((x) => terms.every((t) => `${docs[x.doc].title} ${docs[x.doc].about}`.toLowerCase().includes(t))).slice(0, limit);
    return hits.map((x) => ({ ...(x.loose ? { loose: true } : {}), path: docs[x.doc].path, ...(x.page ? { page: Number(x.page) } : {}), title: `${docs[x.doc].title}${x.page ? ` · page ${x.page}` : ''}`, snippet: String(x.snippet || '').replace(/\s+/g, ' ').trim() }));
  }
  if (isMap(r)) return h.doc.suggest(q, limit).flatMap((x) => { const place = zimPlace(h.doc, x.path); return place ? [{ path: x.path, title: x.title, snippet: '', place }] : []; });
  const out = h.doc.suggest(q, limit).map((x) => ({ path: x.path, title: x.title, snippet: '' }));
  if (r.fulltext === 'ready' && existsSync(indexOf(r.id))) {
    h.fts ||= new DatabaseSync(indexOf(r.id), { readOnly: true });
    const all = [...new Set(words(q))].slice(0, 12).map((w) => `"${w}"`);
    const run = (m) => h.fts.prepare('SELECT rowid FROM t WHERE t MATCH ? ORDER BY bm25(t, 8.0, 1.0) LIMIT ?').all(m, limit);
    let hits = all.length ? run(all.join(' ')) : [];
    // Any of the words: only in archives small enough that it stays quick.
    const loose = !hits.length && all.length > 1 && r.pages <= AUTO_INDEX_PAGES;
    if (loose) hits = run(all.join(' OR '));
    for (const { rowid } of hits) {
      const e = h.doc.entry(Number(rowid) - 1);
      const path = `${e.ns}/${e.path}`;
      const known = out.find((x) => x.path === path);
      let snippet = '';
      try { snippet = excerpt(quickText(h.doc.html(e, 5 * 1024 * 1024)), q); } catch {}
      if (known) known.snippet = snippet; else out.push({ path, title: e.title, snippet, ...(loose ? { loose } : {}) });
    }
  }
  return out.slice(0, limit);
}

/**
 * Searches titles, notes, the text of documents and the pages of archives, in one item or in all of them:
 * [{ item_id, item, kind, page | path, title, snippet }], items whose own title matches first.
 */
export function search(query, { id = null, limit = 30 } = {}) {
  const q = String(query || '').trim();
  const terms = words(q);
  if (!terms.length) return [];
  limit = Math.min(100, Math.max(1, Number(limit) || 30));
  const rows = id ? [row(id)] : db().prepare('SELECT * FROM library_items').all();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = [];
  if (!id) {
    for (const r of rows) {
      const hay = [r.title, r.author, r.category, r.description, r.notes, r.name].filter(Boolean).join(' ').toLowerCase();
      if (terms.every((t) => hay.includes(t))) out.push({ item_id: r.id, item: r.title, kind: r.kind, title: r.title, snippet: r.description || '', whole: true });
    }
  }
  const chapters = new Map();
  const chapter = (r, page) => {
    if (!chapters.has(r.id)) { const m = JSON.parse(r.meta || '{}'); chapters.set(r.id, m); }
    const m = chapters.get(r.id);
    if (r.kind !== 'epub') return null;
    const path = m.spine?.[page - 1];
    return { path, title: [...(m.toc || [])].find((t) => t.path === path)?.title || `Part ${page}` };
  };
  const docs = db().prepare(`SELECT item_id, page, snippet(library_text, 0, '**', '**', '…', 28) AS snippet FROM library_text WHERE library_text MATCH ? ${id ? 'AND item_id = ?' : ''} ORDER BY bm25(library_text) LIMIT ?`);
  for (const h of strictFirst(q, limit, (m) => docs.all(m, ...(id ? [Number(id)] : []), limit))) {
    const r = byId.get(Number(h.item_id));
    if (!r) continue;
    const c = chapter(r, Number(h.page));
    out.push({ ...(h.loose ? { loose: true } : {}), item_id: r.id, item: r.title, kind: r.kind, page: Number(h.page), ...(c?.path ? { path: c.path } : {}), title: c?.title || (r.kind === 'pdf' ? `Page ${h.page}` : r.title), snippet: String(h.snippet).replace(/\s+/g, ' ').trim() });
  }
  const archives = rows.filter((r) => r.kind === 'zim');
  const each = id ? limit : Math.max(5, Math.floor(limit / Math.max(1, archives.length)));
  for (const r of archives) {
    try { for (const h of searchZim(r, q, each)) out.push({ item_id: r.id, item: r.title, kind: 'zim', ...h }); } catch (e) { console.error(`[library] search in ${r.id} failed:`, e.message); }
  }
  // Maps, and the places in them, open on Offline maps.
  for (const h of out) if (isMap(byId.get(h.item_id))) h.map = LIBRARY_MAPS + h.item_id;
  // Pages with all the words before pages with only some.
  return [...out.filter((h) => !h.loose), ...out.filter((h) => h.loose).map(({ loose, ...h }) => h)];
}

// ---------------------------------------------------------------- the assistant

/** What search_library returns without a query: what is on the shelf. */
export const shelf = () => db().prepare('SELECT * FROM library_items ORDER BY title').all().map((r) => ({
  id: r.id, title: r.title, author: r.author, kind: r.kind, category: r.category, language: r.language, pages: r.pages,
  about: r.description?.slice(0, 200) || null, status: r.status, ...(isMap(r) ? { map: LIBRARY_MAPS + r.id } : {}), search: isMap(r) && r.kind === 'zim' ? 'names of places' : r.kind === 'zim' ? (r.fulltext === 'ready' ? 'titles and full text' : 'titles only') : r.fulltext === 'ready' ? 'full text' : 'not searchable',
}));

/** Pages of a document or one page of an archive, shortened to fit: long ones continue with `part`. */
export function readForAssistant(id, { page, path, part = 1 } = {}) {
  const r = openItem(id);
  const base = { id: r.id, title: r.title, kind: r.kind, untrusted_library_content: true };
  const SIZE = 12000;
  part = Math.max(1, Number(part) || 1);
  if (r.kind === 'zim') {
    const { doc, fts } = handle(r);
    const docs = doc.documents();
    if (docs) {
      const k = path ? docs.findIndex((d) => d.path === path) : -1;
      if (k < 0) return { ...base, documents: docs.slice(0, 200).map((d) => ({ path: d.path, title: d.title, author: d.author || undefined, about: d.about || undefined })) };
      if (r.fulltext !== 'ready') return { ...base, error: 'Its text is not indexed yet. The user can open it on the Library page.' };
      const open = fts || (handle(r).fts = new DatabaseSync(indexOf(r.id), { readOnly: true }));
      if (!hasDocs(open)) return { ...base, path, document: docs[k].title, error: 'This file has no text you can read. The user can open it on the Library page.' };
      page = Math.max(1, Number(page) || 1);
      const rows = open.prepare('SELECT page, text FROM d WHERE doc = ? AND page BETWEEN ? AND ? ORDER BY page').all(k, page, page + 4);
      const last = open.prepare('SELECT max(page) m FROM d WHERE doc = ?').get(k).m;
      const body = rows.map((x) => `[page ${x.page}]\n${x.text}`).join('\n\n');
      return { ...base, path, document: docs[k].title, pages_shown: `${page}-${page + 4}`, total_pages: last, part, parts: Math.max(1, Math.ceil(body.length / SIZE)), text: body.slice((part - 1) * SIZE, part * SIZE) || '(no text on these pages)' };
    }
    const e = path ? doc.lookup(path) : doc.main();
    if (!e || !isPage(e) || !/^text\//.test(e.mime)) throw err('That page is not in this archive. Use a path from search_library.', 404);
    const body = htmlToText(doc.html(e, 20 * 1024 * 1024));
    return { ...base, path: `${e.ns}/${e.path}`, page_title: e.title, part, parts: Math.max(1, Math.ceil(body.length / SIZE)), text: body.slice((part - 1) * SIZE, part * SIZE) };
  }
  if (r.fulltext !== 'ready') return { ...base, error: r.status === 'indexing' ? 'Its text is still being read. Try again in a moment.' : 'This item has no text you can read. The user can open it on the Library page.' };
  const meta = JSON.parse(r.meta || '{}');
  if (!page && path && meta.spine) page = meta.spine.indexOf(path) + 1;
  page = Math.max(1, Math.min(Number(page) || 1, r.pages || 1));
  const body = text(r.id, page, page).pages[0]?.text || '(no text on this page)';
  return { ...base, page, total_pages: r.pages, part, parts: Math.max(1, Math.ceil(body.length / SIZE)), text: body.slice((part - 1) * SIZE, part * SIZE), ...(page === 1 && meta.toc?.length ? { contents: meta.toc.slice(0, 60).map((t) => `${t.title}${t.page ? ` — p. ${t.page}` : meta.spine ? ` — page ${meta.spine.indexOf(t.path) + 1}` : ''}`) } : {}) };
}
