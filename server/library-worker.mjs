// Builds the full-text index of a ZIM archive in a worker thread, into its own SQLite file next to the archive. The index
// holds only words (contentless FTS5; rowid = entry number + 1), so it stays far smaller than the archive. For a collection
// of PDFs (Zim.documents()) it holds their text by page instead, in table d.
import { parentPort, workerData, Worker } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
import { Zim } from './zim.mjs';
import { quickText } from './textfiles.mjs';

const { path, index } = workerData;
const MAX_CHARS = 200_000;
let zim;

/** Text of the pages of a PDF, read in a thread of its own (pdf.js may stop on a damaged file). Empty when it cannot be read. */
const pdfPages = (data) => new Promise((resolve) => {
  const w = new Worker(new URL('./manual-worker.mjs', import.meta.url), { workerData: { data }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
  const done = (v) => { clearTimeout(t); resolve(v); w.terminate(); };
  const t = setTimeout(() => done([]), 5 * 60 * 1000);
  w.once('message', (m) => done(m.ok ? m.pages : []));
  w.once('error', () => done([]));
  w.once('exit', () => done([]));
});

async function indexDocuments(docs) {
  const db = new DatabaseSync(index);
  db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; CREATE VIRTUAL TABLE d USING fts5(title, text, doc UNINDEXED, page UNINDEXED, tokenize = 'porter unicode61 remove_diacritics 2');");
  const ins = db.prepare('INSERT INTO d(title, text, doc, page) VALUES (?, ?, ?, ?)');
  for (const [i, d] of docs.entries()) {
    ins.run(`${d.title} ${d.author}`, d.about, i, 0);
    if (d.mime === 'application/pdf') {
      let pages = [];
      try { pages = await pdfPages(zim.content(zim.lookup(d.path), 200 * 1024 * 1024)); } catch {}
      db.exec('BEGIN');
      pages.forEach((t, p) => { if (t) ins.run('', t, i, p + 1); });
      db.exec('COMMIT');
    }
    parentPort.postMessage({ progress: (i + 1) / docs.length });
  }
  db.close();
}

try {
  for (const s of ['', '-wal', '-shm', '-journal']) rmSync(index + s, { force: true });
  zim = new Zim(path);
  const docs = zim.documents();
  if (docs) await indexDocuments(docs); else indexPages();
  parentPort.postMessage({ ok: true });
} catch (e) {
  parentPort.postMessage({ ok: false, error: String(e?.message || e) });
} finally { try { zim?.close(); } catch {} }

function indexPages() {
  const t = zim.titles();
  // In the order the contents are stored, so every cluster is unpacked once.
  const n = t.n;
  let where = new Float64Array(n), k = 0;
  const TWO32 = 4294967296;
  for (let i = 0; i < n; i++) {
    const e = t.at(i);
    if (e.redirect == null && /^text\/(html|plain)/.test(e.mime)) where[k++] = e.cluster * TWO32 + e.index;
    if (i % 20000 === 0) parentPort.postMessage({ progress: 0.05 * (i / n) });
  }
  where = where.subarray(0, k).sort();
  const db = new DatabaseSync(index);
  db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; CREATE VIRTUAL TABLE t USING fts5(title, body, content='', tokenize = 'porter unicode61 remove_diacritics 2');");
  const ins = db.prepare('INSERT INTO t(rowid, title, body) VALUES (?, ?, ?)');
  db.exec('BEGIN');
  let last = -1, done = 0;
  for (let i = 0; i < k; i++) {
    const idx = where[i] % TWO32;
    if (idx === last) continue;
    last = idx;
    const e = zim.entry(idx);
    let body = '';
    try { body = quickText(zim.content(e, 20 * 1024 * 1024).toString('utf8')).slice(0, MAX_CHARS); } catch {}
    ins.run(idx + 1, e.title, body);
    if (++done % 500 === 0) parentPort.postMessage({ progress: 0.05 + 0.93 * (i / k) });
    if (done % 5000 === 0) db.exec('COMMIT; BEGIN');
  }
  db.exec("COMMIT; INSERT INTO t(t) VALUES('optimize');");
  db.close();
}
