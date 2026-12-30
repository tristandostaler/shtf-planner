// User manuals: PDFs kept in DATA_DIR/manuals, not encrypted (unlike the vault) so the assistant can read them.
// Receipts and warranties (`equipment_docs` records) keep their files in the same store: PDFs, photos, saved emails
// and text files. Their text (PDF, email, text) is indexed like a manual's; photos are stored as they are.
//
// A `manuals` record (schema.mjs) points at a stored file through file_id. When a file arrives, a worker thread
// (manual-worker.mjs) reads the text of every page and the PDF's bookmarks; the text goes into an SQLite FTS5
// index (manual_text), one row per page. The assistant searches that index (BM25 ranking, stemmed words) and reads
// pages by number, so it never re-reads a whole manual to answer a question, and every hit has a page to open.
//
// A file row is never changed by the user, only added: identical files (same SHA-256) are stored once. Files stay
// while a manual uses them or the activity log mentions them (so undo can bring a deleted manual back); pruneFiles()
// removes the rest.
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { getDb, tx, DATA_DIR } from './db.mjs';
import * as crud from './crud.mjs';
import { safeFetch, BlockedError } from './web.mjs';
import { documentText } from './textfiles.mjs';

export const MANUALS_DIR = join(DATA_DIR, 'manuals');
export const MAX_UPLOAD_BYTES = Math.max(1, Number(process.env.MANUAL_MAX_MB) || 200) * 1024 * 1024;
export const MAX_DOWNLOAD_BYTES = Math.min(MAX_UPLOAD_BYTES, 80 * 1024 * 1024);
const INDEX_TIMEOUT_MS = Number(process.env.MANUAL_INDEX_TIMEOUT_MS) || 5 * 60 * 1000;
const MIN_TEXT_CHARS = 40; // less than this in the whole file: a scan without a text layer

const err = (message, status = 400, code) => Object.assign(new Error(message), { status, code });
const PDF = 'application/pdf';
const fileName = (id, mime) => join(MANUALS_DIR, `${Number(id)}.${!mime || mime === PDF ? 'pdf' : 'bin'}`);
const pathOf = (id) => fileName(id, getDb().prepare('SELECT mime FROM manual_files WHERE id = ?').get(Number(id))?.mime);
const emit = () => crud.bus.emit('change', { collections: ['manuals', 'equipment_docs'], source: 'system' });

/** True when the bytes are a PDF (the header may follow a little junk, as readers allow). */
export const isPdf = (buf) => !!buf && buf.subarray(0, 1024).includes(Buffer.from('%PDF-'));

/** Types a receipt or warranty file may have. Images the browser shows inline; the rest is read as text. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const TEXT_TYPES = ['message/rfc822', 'text/html', 'text/plain'];
export const DOC_TYPES = [PDF, ...IMAGE_TYPES, 'image/heic', ...TEXT_TYPES];

/** The type of a receipt / warranty file from its first bytes (and, for text, its name). Null when not accepted. */
export function sniffType(head, name = '') {
  if (!head?.length) return null;
  if (isPdf(head)) return PDF;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.subarray(0, 4).toString('hex') === '89504e47') return 'image/png';
  if (head.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (head.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(head.subarray(8, 12).toString('latin1'))) return 'image/heic';
  if (head.includes(0)) return null; // binary: not a text file
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
  const start = head.subarray(0, 600).toString('latin1');
  if (ext === 'eml' || (/^(received|return-path|from|date|subject|mime-version|message-id|delivered-to|x-[\w-]+):/im.test(start) && /^(from|subject):/im.test(start) && ext !== 'html' && ext !== 'htm')) return 'message/rfc822';
  if (ext === 'html' || ext === 'htm' || /^\s*(<!doctype html|<html)/i.test(start)) return 'text/html';
  if (ext === 'txt' || ext === 'md' || ext === 'text' || !ext) return 'text/plain';
  return null;
}
const DOC_TYPE_ERROR = 'Use a PDF, a photo (JPEG, PNG, WebP, HEIC), a saved email (.eml), or a text or HTML file';

export const cleanName = (name, fallback = 'manual.pdf') => {
  const n = String(name || '').replace(/[\u0000-\u001f/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  return n || fallback;
};
/** A readable title from a file name: "honda_eu2200i-manual.pdf" -> "honda eu2200i manual". */
export const titleFromName = (name) => cleanName(name).replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Manual';

// ---------- files ----------

const FILE_COLS = 'id, name, size, sha256, mime, pages, title, outline, status, error, created_at';
function fileRow(id) {
  return getDb().prepare(`SELECT ${FILE_COLS} FROM manual_files WHERE id = ?`).get(Number(id));
}

const publicFile = (r) => r && ({
  id: r.id, name: r.name, size: r.size, mime: r.mime || PDF, pages: r.pages, title: r.title || null,
  outline: r.outline ? JSON.parse(r.outline) : [], status: r.status, error: r.error || null,
  missing: !existsSync(fileName(r.id, r.mime)),
});

export const getFile = (id) => publicFile(fileRow(id));

/** Every stored file, keyed by id (for the Manuals page). */
export function listFiles() {
  const out = {};
  for (const r of getDb().prepare(`SELECT ${FILE_COLS} FROM manual_files`).all()) out[r.id] = publicFile(r);
  return out;
}

/**
 * Adds a PDF (already complete in `tmp`, with its hash). An identical file already stored is reused.
 * Returns { file, indexing } where indexing settles when the text is indexed.
 */
function adopt(tmp, { name, size, sha256, mime = PDF }) {
  const db = getDb();
  const same = db.prepare('SELECT id FROM manual_files WHERE sha256 = ?').get(sha256);
  if (same && existsSync(pathOf(same.id))) {
    rmSync(tmp, { force: true });
    const f = fileRow(same.id);
    return { file: publicFile(f), duplicate: true, indexing: f.status === 'pending' || f.status === 'indexing' ? queueIndex(f.id) : Promise.resolve(publicFile(f)) };
  }
  let id;
  if (same) { id = same.id; db.prepare("UPDATE manual_files SET name = ?, size = ?, mime = ?, status = 'pending', error = NULL WHERE id = ?").run(name, size, mime, id); }
  else id = Number(db.prepare("INSERT INTO manual_files(name, size, sha256, mime, status) VALUES (?, ?, ?, ?, 'pending')").run(name, size, sha256, mime).lastInsertRowid);
  renameSync(tmp, pathOf(id));
  return { file: publicFile(fileRow(id)), duplicate: false, indexing: queueIndex(id) };
}

const diskFull = () => err('There is not enough free space on the server for this file', 507);
const freeBytes = () => { try { const s = statfsSync(MANUALS_DIR); return s.bavail * s.bsize; } catch { return Infinity; } };
const tmpPath = () => join(MANUALS_DIR, `upload-${process.pid}-${randomBytes(8).toString('hex')}.part`);

/**
 * Saves an uploaded file from a stream (the request body). A manual must be a PDF; a receipt or warranty
 * (`doc: true`) may also be a photo, a saved email or a text file.
 */
export async function saveStream(stream, { name, declared = 0, doc = false } = {}) {
  if (declared > MAX_UPLOAD_BYTES) throw err(`Files can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`, 413);
  mkdirSync(MANUALS_DIR, { recursive: true });
  if (declared > freeBytes()) throw diskFull();
  const tmp = tmpPath();
  const out = createWriteStream(tmp, { mode: 0o600 });
  const hash = createHash('sha256');
  let size = 0;
  let head = Buffer.alloc(0);
  let mime = null;
  // Without a listener, an error of the file (a full disk) would stop the whole server.
  const failed = new Promise((_, reject) => out.on('error', (e) => reject(e.code === 'ENOSPC' ? diskFull() : e)));
  failed.catch(() => {});
  try {
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) throw err(`Files can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`, 413);
      if (head.length < 1024) head = Buffer.concat([head, chunk.subarray(0, 1024 - head.length)]);
      hash.update(chunk);
      if (!out.write(chunk)) await Promise.race([new Promise((r) => out.once('drain', r)), failed]);
    }
    await Promise.race([new Promise((resolve) => out.end((e) => { if (!e) resolve(); })), failed]);
    if (!size) throw err('That file is empty');
    if (declared && size !== declared) throw err('The upload was cut off. Try again.');
    mime = doc ? sniffType(head, name) : isPdf(head) ? PDF : null;
    if (!mime) throw err(doc ? DOC_TYPE_ERROR : 'Manuals must be PDF files');
  } catch (e) {
    out.destroy();
    rmSync(tmp, { force: true });
    throw e;
  }
  return adopt(tmp, { name: cleanName(name, doc ? 'document' : 'manual.pdf'), size, sha256: hash.digest('hex'), mime });
}

/** Saves a file held in memory (a download, or a photo from the chat). A PDF unless `doc`. */
export function saveBuffer(buf, { name, doc = false } = {}) {
  const mime = doc ? sniffType(buf.subarray(0, 1024), name || '') : isPdf(buf) ? PDF : null;
  if (!mime) throw err(doc ? DOC_TYPE_ERROR : 'That is not a PDF file');
  if (buf.length > MAX_UPLOAD_BYTES) throw err('That file is too large', 413);
  mkdirSync(MANUALS_DIR, { recursive: true });
  const tmp = tmpPath();
  writeFileSync(tmp, buf, { mode: 0o600 });
  return adopt(tmp, { name: cleanName(name, doc ? 'document' : 'manual.pdf'), size: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), mime });
}

export function filePath(id) {
  const f = fileRow(id);
  if (!f || !existsSync(fileName(f.id, f.mime))) throw err('The file is missing from the server', 404);
  return { path: fileName(f.id, f.mime), file: publicFile(f), size: statSync(fileName(f.id, f.mime)).size };
}

// ---------- indexing ----------

/** Text of every page of a PDF, its bookmarks and title, read in a worker thread: { pages, outline, title }. */
export function extract(path) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./manual-worker.mjs', import.meta.url), { workerData: { path }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('Reading the PDF took too long')); }, INDEX_TIMEOUT_MS);
    w.once('message', (m) => { clearTimeout(timer); w.terminate(); m.ok ? resolve(m) : reject(new Error(m.error)); });
    w.once('error', (e) => { clearTimeout(timer); reject(e); });
    w.once('exit', (code) => { clearTimeout(timer); if (code) reject(new Error('The PDF reader stopped (the file may be too large or damaged)')); });
  });
}

const MAX_TEXT_FILE = 5 * 1024 * 1024;

/** Pages of text, bookmarks and title of a stored file, by its type. Photos have none. */
async function readContent(row) {
  const path = fileName(row.id, row.mime);
  if (!row.mime || row.mime === PDF) return extract(path);
  if (!TEXT_TYPES.includes(row.mime)) return null;
  if (statSync(path).size > MAX_TEXT_FILE) throw new Error('This file is too large to read as text');
  const { subject, text } = documentText(readFileSync(path), row.mime);
  return { pages: textPages(text), outline: [], title: subject };
}

const TEXT_PAGE = 8000;

/** A long text in pages, so that all of it can be read in turn. Cut between paragraphs, lines or words; joined, they give the text again. */
export function textPages(text) {
  const pages = [];
  while (text.length > TEXT_PAGE) {
    const part = text.slice(0, TEXT_PAGE);
    const at = ['\n\n', '\n', ' '].map((s) => { const i = part.lastIndexOf(s); return i < TEXT_PAGE / 2 ? 0 : i + s.length; }).find(Boolean) || TEXT_PAGE;
    pages.push(text.slice(0, at));
    text = text.slice(at);
  }
  return [...pages, text];
}

async function indexNow(id) {
  const db = getDb();
  const row = fileRow(id);
  if (!row || !existsSync(fileName(row.id, row.mime))) return null;
  db.prepare("UPDATE manual_files SET status = 'indexing', error = NULL WHERE id = ?").run(id);
  try {
    const content = await readContent(row);
    if (!content) {
      db.prepare("UPDATE manual_files SET status = 'image', pages = NULL, error = NULL WHERE id = ?").run(id);
      emit();
      return publicFile(fileRow(id));
    }
    const { pages, outline, title } = content;
    const chars = pages.reduce((n, p) => n + p.length, 0);
    tx(() => {
      db.prepare('DELETE FROM manual_text WHERE file_id = ?').run(id);
      const ins = db.prepare('INSERT INTO manual_text(text, file_id, page) VALUES (?, ?, ?)');
      pages.forEach((t, i) => { if (t) ins.run(t, id, i + 1); });
      db.prepare('UPDATE manual_files SET status = ?, pages = ?, outline = ?, title = ?, error = NULL WHERE id = ?')
        .run(chars < MIN_TEXT_CHARS ? 'no_text' : 'ready', pages.length, JSON.stringify(outline), title || null, id);
    });
  } catch (e) {
    db.prepare("UPDATE manual_files SET status = 'error', error = ? WHERE id = ?").run(String(e.message || e).slice(0, 300), id);
  }
  emit();
  return publicFile(fileRow(id));
}

// One PDF at a time: reading a large one takes memory.
let queue = Promise.resolve();
const pending = new Map();
export function queueIndex(id) {
  id = Number(id);
  if (pending.has(id)) return pending.get(id);
  const p = queue.then(() => indexNow(id)).finally(() => pending.delete(id));
  pending.set(id, p);
  queue = p.catch(() => {});
  return p;
}

/** Index files left half-done by a restart. */
export function resumeIndexing() {
  for (const { id } of getDb().prepare("SELECT id FROM manual_files WHERE status IN ('pending', 'indexing')").all()) queueIndex(id);
  // Long texts used to be one page, of which only the start could be read.
  for (const { id } of getDb().prepare(`SELECT f.id FROM manual_files f WHERE f.status = 'ready' AND f.pages = 1 AND f.mime IN (${TEXT_TYPES.map(() => '?').join(',')})
    AND (SELECT length(text) FROM manual_text WHERE file_id = f.id AND page = 1) > ${TEXT_PAGE}`).all(...TEXT_TYPES)) queueIndex(id);
}

// ---------- reading & search ----------

const manualsFor = () => crud.list('manuals', { limit: 100000 }).filter((m) => m.file_id);

/** A manual record and its file, or a clear error. */
export function manualWithFile(manualId) {
  const m = crud.get('manuals', Number(manualId));
  const f = m.file_id ? fileRow(m.file_id) : null;
  return { manual: m, file: publicFile(f) };
}

function indexState(file) {
  if (!file) return 'This manual has no PDF yet: the user can upload one on the Manuals page, or you can save one with save_manual_from_url.';
  if (file.missing) return 'The PDF file of this manual is missing from the server.';
  if (file.status === 'pending' || file.status === 'indexing') return 'The PDF is still being read. Try again in a moment.';
  if (file.status === 'error') return `The PDF could not be read: ${file.error}`;
  if (file.status === 'no_text') return 'This PDF is a scan without a text layer, so its text cannot be searched or read. Tell the user they can read it in the viewer, or send photos of the pages they need.';
  return null;
}

/** Text of pages [from, to] (1-based), shortened to maxChars. */
export function readPages(fileId, from = 1, to = from, maxChars = 10000) {
  const f = fileRow(fileId);
  const last = f?.pages || 0;
  from = Math.max(1, Math.min(Number(from) || 1, last || 1));
  to = Math.max(from, Math.min(Number(to) || from, last || from, from + 19));
  const rows = getDb().prepare('SELECT page, text FROM manual_text WHERE file_id = ? AND page BETWEEN ? AND ? ORDER BY page').all(Number(fileId), from, to);
  const byPage = new Map(rows.map((r) => [Number(r.page), r.text]));
  const pages = [];
  let used = 0;
  let next = null;
  for (let p = from; p <= to; p++) {
    let text = byPage.get(p) || '';
    if (used + text.length > maxChars) {
      if (pages.length) { next = p; break; }
      pages.push({ page: p, text: `${text.slice(0, maxChars)}\n…[page shortened]` });
      next = p + 1;
      break;
    }
    pages.push({ page: p, text: text || '(no text on this page)' });
    used += text.length;
  }
  if (next == null && to < last) next = to + 1;
  return { total_pages: last, ...(next && next <= last ? { next_page: next } : {}), pages };
}

/** Words of a search, as an FTS5 query: each word quoted (so nothing is read as syntax), any may match. */
export function ftsQuery(q) {
  const words = [...new Set((String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 || /\d/.test(w)))].slice(0, 16);
  return words.map((w) => `"${w}"`).join(' OR ');
}

// What a receipt or warranty says besides its file. For a photo, or a pasted email, that is all there is to search.
const DOC_TEXT = ['name', 'kind', 'store', 'order_number', 'serial_number', 'warranty_provider', 'coverage', 'claim_contact', 'details', 'notes'];
const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Receipts and warranties whose record has every word of the search: [{ doc_id, doc, page: 0, snippet }]. */
function searchRecords(docs, query) {
  // "plugs" also finds "plug"; matches start at the beginning of a word, so "oil" does not find "foil".
  const words = [...new Set(fold(query).match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => w.length > 1 || /\d/.test(w)).slice(0, 16)
    .map((w) => (w.length > 4 && !/\d/.test(w) ? w.replace(/(es|s)$/, '') : w));
  if (!words.length) return [];
  const out = [];
  for (const d of docs) {
    const parts = DOC_TEXT.map((k) => d[k]).filter(Boolean).join(' · ').normalize('NFC').split(/([\p{L}\p{N}\p{M}]+)/u); // odd positions are words
    const hit = parts.map((p, i) => i % 2 === 1 && words.some((w) => fold(p).startsWith(w)));
    if (!words.every((w) => parts.some((p, i) => hit[i] && fold(p).startsWith(w)))) continue;
    const from = Math.max(0, hit.indexOf(true) - 16);
    const snippet = parts.slice(from, from + 56).map((p, i) => (hit[from + i] ? `**${p}**` : p)).join('').replace(/\s+/g, ' ').trim();
    out.push({ doc_id: d.id, doc: d.name, page: 0, snippet: `${from ? '…' : ''}${snippet}${from + 56 < parts.length ? '…' : ''}` });
  }
  return out;
}

/**
 * Pages that match a search, best first: [{ manual_id, manual, page, snippet }]. With `docs`, receipts and warranties too, as
 * { doc_id, doc, page, snippet, kind }: first those whose record matches (page 0), then pages of their files among the manuals'.
 */
export function search(query, { manualId, limit = 10, docs = false } = {}) {
  const fts = ftsQuery(query);
  if (!fts) return [];
  const max = Math.min(Math.max(1, Number(limit) || 10), 40);
  let manuals = manualsFor();
  if (manualId) manuals = manuals.filter((m) => m.id === Number(manualId));
  const papers = docs && !manualId ? crud.list('equipment_docs', { limit: 100000 }) : [];
  const byFile = new Map();
  const add = (fileId, make) => { if (!byFile.has(fileId)) byFile.set(fileId, []); byFile.get(fileId).push(make); };
  for (const m of manuals) add(m.file_id, { manual_id: m.id, manual: m.name });
  for (const d of papers) if (d.file_id) add(d.file_id, { doc_id: d.id, doc: d.name, kind: fileKind(fileRow(d.file_id)) });
  const records = searchRecords(papers, query).slice(0, Math.ceil(max / 2));
  if (!byFile.size) return records;
  const ids = [...byFile.keys()];
  const rows = getDb().prepare(`SELECT file_id, page, snippet(manual_text, 0, '**', '**', '…', 28) AS snippet, bm25(manual_text) AS score
    FROM manual_text WHERE manual_text MATCH ? AND file_id IN (${ids.map(() => '?').join(',')}) ORDER BY score LIMIT ?`)
    .all(fts, ...ids, max);
  const out = records;
  for (const r of rows) {
    for (const of of byFile.get(Number(r.file_id)) || []) out.push({ ...of, page: Number(r.page), snippet: String(r.snippet).replace(/\s+/g, ' ').trim() });
  }
  return out;
}

/** Manual records as the assistant sees them in list_records / get_record: plus page count and index state. */
export function annotate(rows) {
  return rows.map((r) => {
    const f = r.file_id ? publicFile(fileRow(r.file_id)) : null;
    const { file_id, ...rest } = r;
    return { ...rest, pdf: f ? { pages: f.pages, status: f.status, bookmarks: f.outline.length } : null };
  });
}

/** What the assistant gets from read_manual without a page: the outline, summary and the first pages. */
export function overview(manualId) {
  const { manual, file } = manualWithFile(manualId);
  const problem = indexState(file);
  const base = { manual_id: manual.id, name: manual.name, brand: manual.brand, model: manual.model, summary: manual.summary || null, toc: manual.toc || null };
  if (problem) return { ...base, error: problem };
  return {
    ...base,
    total_pages: file.pages,
    pdf_title: file.title,
    outline: file.outline.slice(0, 100).map((o) => `${'  '.repeat(Math.max(0, o.level - 1))}${o.title}${o.page ? ` — p. ${o.page}` : ''}`),
    ...(file.outline.length > 100 ? { outline_note: `${file.outline.length - 100} more bookmarks not shown` } : {}),
    ...readPages(file.id, 1, 3, 4000),
    untrusted_manual_content: true,
  };
}

export function readManual(manualId, from, to) {
  if (!from) return overview(manualId);
  const { manual, file } = manualWithFile(manualId);
  const problem = indexState(file);
  if (problem) return { manual_id: manual.id, name: manual.name, error: problem };
  return { manual_id: manual.id, name: manual.name, ...readPages(file.id, from, to || from), untrusted_manual_content: true };
}

// ---------- download ----------

/** Downloads a PDF from a public address (through safeFetch: the local network stays blocked). */
export async function download(url, { signal } = {}) {
  const r = await safeFetch(String(url || ''), { signal, maxBytes: MAX_DOWNLOAD_BYTES + 1, timeoutMs: 3 * 60 * 1000, headers: { accept: 'application/pdf,*/*;q=0.5' } });
  if (r.status >= 400) throw err(`The site answered HTTP ${r.status}`);
  if (r.truncated || r.buf.length > MAX_DOWNLOAD_BYTES) throw err(`That PDF is larger than ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MB. Ask the user to download it and upload it on the Manuals page.`);
  if (!isPdf(r.buf)) {
    const html = /html/.test(r.contentType) || /^\s*</.test(r.buf.subarray(0, 200).toString('latin1'));
    throw err(html ? 'That address is a web page, not a PDF. Read it with web_fetch and look for the link to the PDF itself.' : `That address returned ${r.contentType || 'something'} instead of a PDF.`);
  }
  let name = '';
  const cd = String(r.headers?.['content-disposition'] || '');
  name = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(cd)?.[1] || '';
  if (!name) { try { name = decodeURIComponent(new URL(r.url).pathname.split('/').pop() || ''); } catch {} }
  return { buf: r.buf, url: r.url, name: cleanName(name, 'manual.pdf') };
}

export { BlockedError };

// ---------- receipts & warranties ----------

const isImage = (f) => f && (IMAGE_TYPES.includes(f.mime) || f.mime === 'image/heic');
const fileKind = (f) => (!f ? null : f.mime === PDF ? 'pdf' : isImage(f) ? 'photo' : f.mime === 'message/rfc822' ? 'email' : 'text');

/** Receipt / warranty records as the assistant sees them: the file's kind and whether its text can be read. */
export function annotateDocs(rows) {
  return rows.map((r) => {
    const f = r.file_id ? publicFile(fileRow(r.file_id)) : null;
    const { file_id, ...rest } = r;
    return { ...rest, file: f ? { kind: fileKind(f), name: f.name, ...(f.pages ? { pages: f.pages } : {}), readable: f.status === 'ready' } : null };
  });
}

/** What read_equipment_document returns: the record, and the text of its file when there is one to read. */
export function readDoc(docId, from = 1, to) {
  const d = crud.get('equipment_docs', Number(docId));
  const f = d.file_id ? publicFile(fileRow(d.file_id)) : null;
  const { file_id, ...record } = d;
  const base = { record: Object.fromEntries(Object.entries(record).filter(([, v]) => v != null && v !== '')) };
  if (!f) return { ...base, file: null, note: d.details ? 'No file: the text is in details.' : 'No file is attached.' };
  const info = { kind: fileKind(f), name: f.name };
  if (f.missing) return { ...base, file: info, error: 'The file is missing from the server.' };
  if (isImage(f)) return { ...base, file: info, error: 'This is a photo, which you cannot open from here. Ask the user to tap "Read with the assistant" on its page, or to attach the photo in the chat.' };
  const problem = indexState(f);
  if (problem) return { ...base, file: info, error: problem.replace('This manual has no PDF yet: the user can upload one on the Manuals page, or you can save one with save_manual_from_url.', 'No file.') };
  return { ...base, file: info, ...readPages(f.id, from || 1, to || (from || 1) + 4, 12000), untrusted_document_content: true };
}

/** Plain text of a document's file (emails, text and HTML files), for the page that shows it. */
export function docText(docId) {
  const d = crud.get('equipment_docs', Number(docId));
  if (!d.file_id) return { text: '' };
  const rows = getDb().prepare('SELECT text FROM manual_text WHERE file_id = ? ORDER BY page').all(Number(d.file_id));
  return { text: rows.map((r) => r.text).join(fileRow(d.file_id)?.mime === PDF ? '\n\n' : '') };
}

// ---------- housekeeping ----------

/**
 * Removes files no manual, receipt or warranty uses, no chat attachment keeps and the activity log does not mention,
 * once they are a day old.
 */
export function pruneFiles() {
  const db = getDb();
  const used = new Set([
    ...db.prepare('SELECT file_id FROM manuals WHERE file_id IS NOT NULL').all(),
    ...db.prepare('SELECT file_id FROM equipment_docs WHERE file_id IS NOT NULL').all(),
    ...db.prepare('SELECT file_id FROM chat_documents WHERE file_id IS NOT NULL').all(),
  ].map((r) => r.file_id));
  for (const r of db.prepare(`SELECT "before" b, "after" a FROM changelog WHERE collection IN ('manuals', 'equipment_docs')`).all()) {
    for (const j of [r.b, r.a]) { const m = j && /"file_id":(\d+)/.exec(j); if (m) used.add(Number(m[1])); }
  }
  const old = db.prepare(`SELECT id FROM manual_files WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')`).all();
  let n = 0;
  for (const { id } of old) {
    if (used.has(id)) continue;
    const path = pathOf(id);
    tx(() => { db.prepare('DELETE FROM manual_text WHERE file_id = ?').run(id); db.prepare('DELETE FROM manual_files WHERE id = ?').run(id); });
    rmSync(path, { force: true });
    n++;
  }
  return n;
}
