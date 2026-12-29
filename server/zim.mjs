// Reader for ZIM archives, the format of Kiwix (offline Wikipedia, WikiMed, iFixit…). Reads straight from the file, a
// few kilobytes at a time, so a 100 GB archive opens as fast as a small one. Written from the public format
// description (https://wiki.openzim.org/wiki/ZIM_file_format); no Kiwix code or server is involved.
// Ported to the Android app as ZimFile.kt: change both.
//
// A ZIM holds entries (pages, images, styles) sorted by namespace + path, and their contents packed in compressed
// clusters. Archives since 2021 keep pages in namespace C, metadata in M, the main page in W and lists in X; older
// ones use A (articles), I (images), - (layout) and M. Paths here always start with the namespace: "C/Water".
import { Textbook, formulas } from './textbooks.mjs';
import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import * as zlib from 'node:zlib';

export const ZIM_MAGIC = 0x044d495a;
const NONE = 0xffffffff;
const REDIRECT = 0xffff;
const MAX_CLUSTER = 512 * 1024 * 1024; // decompressed
const CACHE_BYTES = 64 * 1024 * 1024;
const CHUNK = 64 * 1024 * 1024; // read size limit in one go

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const big = (b, o) => Number(b.readBigUInt64LE(o));

export const isZim = (head) => head?.length >= 4 && head.readUInt32LE(0) === ZIM_MAGIC;

/**
 * Bytes a zstd frame takes, from its block headers: clusters are not always stored in order, so the start of the
 * next one does not say where this one ends. `read(offset, length)` returns bytes from the start of the frame.
 */
export function zstdFrameSize(read) {
  const h = read(0, 18);
  if (h.length < 6 || h.readUInt32LE(0) !== 0xfd2fb528) throw err('This archive is damaged (a compressed block does not start as it should)', 500);
  const d = h[4];
  const single = (d >> 5) & 1;
  const fcs = [single ? 1 : 0, 2, 4, 8][d >> 6];
  let pos = 5 + (single ? 0 : 1) + [0, 1, 2, 4][d & 3] + fcs;
  for (;;) {
    const b = read(pos, 3);
    if (b.length < 3) throw err('This archive is damaged (a compressed block is cut off)', 500);
    const v = b[0] | (b[1] << 8) | (b[2] << 16);
    const type = (v >> 1) & 3;
    pos += 3 + (type === 1 ? 1 : v >> 3);
    if (type === 3 || pos > MAX_CLUSTER) throw err('This archive is damaged (unknown block type)', 500);
    if (v & 1) break;
  }
  return pos + ((d >> 2) & 1 ? 4 : 0);
}

export class Zim {
  /** `from`: the path of a file, or { size, read(offset, length) } for one that is elsewhere (library-preview.mjs). */
  constructor(from) {
    if (typeof from === 'string') this.fd = openSync(from, 'r'); else this.source = from;
    try {
      this.size = this.source ? this.source.size : fstatSync(this.fd).size;
      const h = this.read(0, 80);
      if (h.length < 80 || !isZim(h)) throw err('That is not a ZIM file');
      this.major = h.readUInt16LE(4);
      this.minor = h.readUInt16LE(6);
      this.uuid = h.toString('hex', 8, 24);
      this.count = h.readUInt32LE(24);
      this.clusters = h.readUInt32LE(28);
      this.pathPtr = big(h, 32);
      this.titlePtr = big(h, 40);
      this.clusterPtr = big(h, 48);
      this.mimePtr = big(h, 56);
      this.mainIndex = h.readUInt32LE(64);
      const checksum = big(h, 72);
      if (this.clusterPtr + this.clusters * 8 > this.size || this.pathPtr + this.count * 8 > this.size || checksum + 16 > this.size) {
        throw err('This ZIM file is incomplete: the download or copy was cut off');
      }
      this.mimes = [];
      const m = this.read(this.mimePtr, 64 * 1024);
      for (let p = 0; p < m.length;) { const e = m.indexOf(0, p); if (e <= p) break; this.mimes.push(m.toString('utf8', p, e)); p = e + 1; }
      this.cache = new Map(); // cluster -> Buffer (decompressed, offsets included)
      this.cached = 0;
      // Since 2021 pages live in C; before, in A.
      const c = this.count && this.entry(0).ns === 'C' ? 0 : this.lowerBound('C', '');
      this.modern = c < this.count && this.entry(c).ns === 'C' && this.find('X', 'listing/titleOrdered/v1') !== null;
      if (!this.modern) this.modern = c < this.count && this.entry(c).ns === 'C' && this.find('M', 'Title') !== null && this.lowerBound('A', '') === this.lowerBound('B', '');
      this.ns = this.modern ? 'C' : 'A';
    } catch (e) { this.close(); throw e; }
  }

  close() { if (this.fd != null) { closeSync(this.fd); this.fd = null; } this.cache?.clear(); }

  read(offset, length) {
    const n = Math.max(0, Math.min(length, this.size - offset));
    if (this.source) return this.source.read(offset, n);
    const b = Buffer.allocUnsafe(n);
    let got = 0;
    while (got < n) {
      const r = readSync(this.fd, b, got, n - got, offset + got);
      if (!r) break;
      got += r;
    }
    return got === n ? b : b.subarray(0, got);
  }

  /** Directory entry number i (in path order). */
  entry(i) {
    if (!(i >= 0 && i < this.count)) throw err('That page is not in this archive', 404);
    const at = big(this.read(this.pathPtr + i * 8, 8), 0);
    let b = this.read(at, 512);
    const redirect = b.readUInt16LE(0) === REDIRECT;
    const start = redirect ? 12 : 16;
    let e1 = b.indexOf(0, start), e2 = e1 < 0 ? -1 : b.indexOf(0, e1 + 1);
    if (e2 < 0) { b = this.read(at, 70000); e1 = b.indexOf(0, start); e2 = b.indexOf(0, e1 + 1); if (e1 < 0 || e2 < 0) throw err('This archive is damaged (bad entry)', 500); }
    const path = b.toString('utf8', start, e1);
    const out = { index: i, ns: String.fromCharCode(b[3]), path, rawPath: b.subarray(start, e1), title: b.toString('utf8', e1 + 1, e2) || path };
    if (redirect) out.redirect = b.readUInt32LE(8);
    else { out.mime = this.mimes[b.readUInt16LE(0)] || 'application/octet-stream'; out.cluster = b.readUInt32LE(8); out.blob = b.readUInt32LE(12); }
    return out;
  }

  /** First entry at or after namespace + path. */
  lowerBound(ns, path) {
    const key = Buffer.from(path);
    const before = (i) => { const e = this.entry(i); return (e.ns < ns ? -1 : e.ns > ns ? 1 : Buffer.compare(e.rawPath, key)) < 0; };
    let lo = 0, hi = this.count;
    // Details and lists are a handful of entries at the very end: looking from there reads one place instead of twenty,
    // which matters when the archive is on a web site.
    if (ns === 'M' || ns === 'W' || ns === 'X') {
      for (let step = 1; hi > 0; step *= 2) {
        const i = Math.max(0, hi - step);
        if (before(i)) { lo = i + 1; break; }
        hi = i;
      }
    }
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (before(mid)) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  find(ns, path) {
    const i = this.lowerBound(ns, path);
    if (i >= this.count) return null;
    const e = this.entry(i);
    return e.ns === ns && e.path === path ? e : null;
  }

  /** Follows redirects to the entry that holds the content. */
  resolve(e) {
    for (let hop = 0; e && e.redirect != null; hop++) {
      if (hop > 20) throw err('This page redirects in a circle', 500);
      e = this.entry(e.redirect);
    }
    return e;
  }

  /** Entry for a content path "C/Water" (redirects followed), or null. A path without its namespace is tried in the page namespace. */
  lookup(full) {
    const m = /^([\x21-\x7e])\/([\s\S]*)$/.exec(full);
    const e = (m && this.find(m[1], m[2])) || this.find(this.ns, full);
    return e ? this.resolve(e) : null;
  }

  clusterInfo(n) {
    if (!(n < this.clusters)) throw err('This archive is damaged (bad cluster)', 500);
    const at = big(this.read(this.clusterPtr + n * 8, 8), 0);
    const info = this.read(at, 1)[0];
    return { at: at + 1, comp: info & 15, wide: !!(info & 16) };
  }

  /** Decompressed bytes of a compressed cluster, from a small cache. */
  inflate(n, c) {
    const hit = this.cache.get(n);
    if (hit) { this.cache.delete(n); this.cache.set(n, hit); return hit; }
    let out;
    if (c.comp === 5) {
      if (typeof zlib.zstdDecompressSync !== 'function') throw err('Reading this archive needs Node.js 22.15 or later on the server', 500);
      let win = this.read(c.at, 64 * 1024), base = 0; // a sliding window, so most headers cost no extra read
      const len = zstdFrameSize((o, l) => {
        if (o < base || o + l > base + win.length) { win = this.read(c.at + o, 64 * 1024); base = o; }
        return win.subarray(o - base, o - base + l);
      });
      out = zlib.zstdDecompressSync(this.read(c.at, len), { maxOutputLength: MAX_CLUSTER });
    } else if (c.comp === 2) {
      // Old zlib clusters: zlib stops by itself at the end of its stream.
      out = zlib.inflateSync(this.read(c.at, this.source ? CHUNK / 16 : CHUNK), { maxOutputLength: MAX_CLUSTER });
    } else throw err(unsupported(c.comp));
    this.cache.set(n, out);
    this.cached += out.length;
    for (const [k, v] of this.cache) { if (this.cached <= CACHE_BYTES || k === n) break; this.cache.delete(k); this.cached -= v.length; }
    return out;
  }

  /** Where a blob is: { file: true, at, size } to read from the archive itself, or { data }. */
  blob(cluster, blob) {
    const c = this.clusterInfo(cluster);
    const w = c.wide ? 8 : 4;
    const off = (b, o) => (c.wide ? big(b, o) : b.readUInt32LE(o));
    if (c.comp === 0 || c.comp === 1) {
      const n = off(this.read(c.at, w), 0) / w - 1;
      if (!(blob < n)) throw err('This archive is damaged (bad blob)', 500);
      const p = this.read(c.at + blob * w, w * 2);
      const a = off(p, 0), b = off(p, w);
      return { file: true, at: c.at + a, size: b - a };
    }
    const data = this.inflate(cluster, c);
    const n = off(data, 0) / w - 1;
    if (!(blob < n)) throw err('This archive is damaged (bad blob)', 500);
    return { data: data.subarray(off(data, blob * w), off(data, (blob + 1) * w)) };
  }

  /** Content of an entry in memory. */
  content(e, max = 256 * 1024 * 1024) {
    const b = this.blob(e.cluster, e.blob);
    if (!b.file) return b.data;
    if (b.size > max) throw err('That file is too large to read at once', 413);
    return this.read(b.at, b.size);
  }

  meta(name) {
    const e = this.find('M', name);
    if (!e) return null;
    try { return this.content(this.resolve(e), 1024 * 1024).toString('utf8').trim() || null; } catch (x) { if (x.pending) throw x; return null; }
  }

  /** The page an archive opens on. */
  main() {
    let e = this.mainIndex !== NONE && this.mainIndex < this.count ? this.entry(this.mainIndex) : null;
    e = e || this.find('W', 'mainPage');
    return e ? this.resolve(e) : null;
  }

  /** Picture for the shelf: { mime, data } or null. */
  icon() {
    const i = this.lowerBound('M', 'Illustration_');
    let e = i < this.count ? this.entry(i) : null;
    if (!(e && e.ns === 'M' && e.path.startsWith('Illustration_'))) e = this.find('-', 'favicon') || this.find('I', 'favicon.png');
    e = e && this.resolve(e);
    if (!e) return null;
    const data = this.content(e, 4 * 1024 * 1024);
    return data.length ? { mime: 'image/png', data } : null;
  }

  // ---------- titles ----------

  /** The list of pages in title order: { n, at(i) -> entry }. Only real pages where the archive says which those are. */
  titles() {
    if (this._titles) return this._titles;
    const e = this.modern ? this.find('X', 'listing/titleOrdered/v1') : null;
    if (e) {
      const b = this.blob(e.cluster, e.blob);
      const size = b.file ? b.size : b.data.length;
      const num = (i) => (b.file ? this.read(b.at + i * 4, 4) : b.data.subarray(i * 4)).readUInt32LE(0);
      return (this._titles = { n: Math.floor(size / 4), num, at: (i) => this.entry(num(i)) });
    }
    // Older archives: the header's list, over every namespace. Pages are the ones in A (or C).
    const num0 = (i) => this.read(this.titlePtr + i * 4, 4).readUInt32LE(0);
    if (this.titlePtr <= 0 || this.titlePtr + this.count * 4 > this.size) return (this._titles = { n: 0, num: num0, at: () => null });
    const bound = (ns) => { let lo = 0, hi = this.count; while (lo < hi) { const m = (lo + hi) >>> 1; if (this.entry(num0(m)).ns < ns) lo = m + 1; else hi = m; } return lo; };
    const from = bound(this.ns), to = bound(String.fromCharCode(this.ns.charCodeAt(0) + 1));
    const num = (i) => num0(from + i);
    return (this._titles = { n: to - from, num, at: (i) => this.entry(num(i)) });
  }

  /** Position of the first title at or after `text`. */
  titlePosition(text) {
    const t = this.titles();
    const key = Buffer.from(text);
    let lo = 0, hi = t.n;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (Buffer.compare(Buffer.from(t.at(m).title), key) < 0) lo = m + 1; else hi = m;
    }
    return lo;
  }

  /** Pages whose title starts with the words typed, whatever their capitals: [{ path, title }]. */
  suggest(query, limit = 10) {
    const q = String(query || '').replace(/\s+/g, ' ').trim();
    if (!q) return [];
    const cap = (s) => s.replace(/^./u, (c) => c.toUpperCase());
    const low = q.toLowerCase();
    const variants = [...new Set([q, cap(q), cap(low), low.split(' ').map(cap).join(' '), low, q.toUpperCase()])];
    const t = this.titles();
    const seen = new Set(), out = [];
    for (const v of variants) {
      for (let i = this.titlePosition(v), n = 0; i < t.n && n < limit; i++, n++) {
        const e = t.at(i);
        if (!e.title.startsWith(v)) break;
        const r = this.resolve(e);
        if (!r || !isPage(r) || seen.has(r.index)) continue;
        seen.add(r.index);
        out.push({ path: `${r.ns}/${r.path}`, title: e.title });
      }
    }
    return out.sort((a, b) => a.title.length - b.title.length || a.title.localeCompare(b.title)).slice(0, limit);
  }

  /** Part of the alphabetical list, from a letter or a position. */
  browse({ from = '', offset = null, limit = 100 } = {}) {
    const t = this.titles();
    let i = offset != null ? Math.max(0, offset) : from ? this.titlePosition(from) : 0;
    const start = i;
    const items = [];
    for (; i < t.n && items.length < limit; i++) { const e = t.at(i); items.push({ path: `${e.ns}/${e.path}`, title: e.title }); }
    return { total: t.n, offset: start, next: i < t.n ? i : null, items };
  }

  /**
   * The documents of an archive that is a collection of files (PDFs, videos) behind a front page made by a script, which
   * Ready does not run: [{ title, about, author, path, mime }]. Null for ordinary archives.
   */
  documents() {
    if (this._docs !== undefined) return this._docs;
    if (!this.modern) return (this._docs = null);
    const videos = this.channel();
    if (videos.length) return (this._docs = videos);
    if (this.titles().n > 10) return (this._docs = null);
    const list = [];
    const add = (e, title, about = '', author = '') => { const r = e && this.resolve(e); if (r) list.push({ title, about, author, path: `${r.ns}/${r.path}`, mime: r.mime }); };
    // Collections made with Kiwix's nautilus keep their list in database.js.
    const db = this.find('C', 'database.js');
    if (db) {
      for (const d of parseDatabase(this.content(this.resolve(db), 20 * 1024 * 1024).toString('utf8'))) {
        const files = Array.isArray(d.fp) ? d.fp : [];
        files.forEach((f, i) => add(this.find('C', `files/${f}`), `${d.ti || f}${files.length > 1 ? ` (${i + 1})` : ''}`, d.dsc || '', d.aut || ''));
      }
    }
    if (!list.length && this.count < 300_000) {
      for (let i = this.lowerBound('C', ''); i < this.count && list.length < 5000; i++) {
        const e = this.entry(i);
        if (e.ns !== 'C') break;
        if (e.redirect != null || !/^(application\/(pdf|epub)|video\/(mp4|webm|ogg)|audio\/)/.test(e.mime)) continue;
        // "videos/how-to-can-food/video.webm" is best named by its folder.
        const parts = e.path.split('/'), file = parts.pop();
        const name = e.title !== e.path ? e.title : /^(video|audio|index|file)\./i.test(file) && parts.length ? parts.pop() : file.replace(/\.\w{2,5}$/, '');
        add(e, name.replace(/[-_]+/g, ' ').trim());
      }
    }
    // Without a list, only an archive that is mostly files is a collection: a small wiki with one PDF keeps its pages.
    if (!db && list.length < this.titles().n) list.length = 0;
    return (this._docs = list.length ? list : null);
  }

  /**
   * The videos of a channel saved with Kiwix's youtube2zim: "videos/<id>/video.webm", described by "videos/<slug>.json",
   * where the slug ends with the start of the id. "index/<slug>" has the title. Empty for other archives.
   */
  channel() {
    if (!this.find('C', 'channel.json')) return [];
    const files = [], slugs = new Map();
    for (let i = this.lowerBound('C', 'videos/'); i < this.count && files.length < 5000; i++) {
      const e = this.entry(i);
      if (e.ns !== 'C' || !e.path.startsWith('videos/')) break;
      const [, name, file] = e.path.split('/');
      if (file) { if (e.redirect == null && /^(video|audio)\//.test(e.mime)) files.push({ id: name, e }); } else if (/\.json$/.test(name)) {
        const slug = name.slice(0, -5), k = slug.slice(-4);
        slugs.set(k, [...(slugs.get(k) || []), slug]);
      }
    }
    return files.map(({ id, e }) => {
      const near = slugs.get(id.slice(0, 4)) || [];
      const slug = near.length < 2 ? near[0] : near.find((s) => this.content(this.find('C', `videos/${s}.json`), 1024 * 1024).toString('utf8').includes(`"${id}"`));
      const title = slug ? this.find('C', `index/${slug}`)?.title : null;
      return { title: title && !title.startsWith('index/') ? title : slug ? slug.slice(0, -5).replace(/[-_]+/g, ' ').trim() : id, about: '', author: '', path: `${e.ns}/${e.path}`, mime: e.mime };
    }).sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }));
  }

  /**
   * Null when the front page shows something by itself. Otherwise it is only a script, which Ready does not run:
   * { path } is the page the archive offers instead (Project Gutenberg has one), or null.
   */
  front() {
    if (this._front !== undefined) return this._front;
    const m = this.main();
    if (!m || !/^text\/html/.test(m.mime)) return (this._front = null);
    let html;
    try { html = this.content(m, 5 * 1024 * 1024).toString('utf8'); } catch (x) { if (x.pending) throw x; return (this._front = null); }
    // The maps of maps2zim have a hidden error message in their page.
    if (!needsScript(html) && !/^maps2zim/i.test(this.meta('Scraper') || '')) return (this._front = null);
    for (const [, block] of html.matchAll(/<noscript\b[^>]*>([\s\S]*?)<\/noscript\s*>/gi)) {
      for (const [, href] of block.matchAll(/<a\b[^>]*\shref\s*=\s*["']([^"'#?]+)/gi)) {
        if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(href)) continue;
        let path;
        try { path = decodeURIComponent(new URL(href, `http://x/${m.path.split('/').map(encodeURIComponent).join('/')}`).pathname.slice(1)); } catch { continue; }
        let e = this.find(m.ns, path);
        e = e && this.resolve(e);
        if (e && e.index !== m.index && /^text\/html/.test(e.mime)) return (this._front = { path: `${e.ns}/${e.path}` });
      }
    }
    return (this._front = { path: null });
  }

  /** The page list of a LibreTexts archive, whose pages a script would draw. Null for other archives. */
  book() {
    if (this._book !== undefined) return this._book;
    const e = this.find('C', 'content/shared.json');
    if (!e) return (this._book = null);
    const json = this.content(this.resolve(e), 64 * 1024 * 1024).toString('utf8');
    try { return (this._book = new Textbook(json)); } catch { return (this._book = null); }
  }

  /** The page of a LibreTexts archive an entry stands for. */
  bookPageOf(e) {
    const main = e.index === this.main()?.index, id = /^index\/page_(\d+)$/.exec(e.path)?.[1];
    const book = (main || id) && e.ns === 'C' && this.book();
    return book ? (main ? book.root : book.pages[book.byId.get(id)]) || null : null;
  }

  /** The entry that holds the text of a page: itself, or the data of a LibreTexts page. */
  textEntry(e) {
    const p = this.bookPageOf(e), data = p && this.find('C', `content/page_content_${p.id}.json`);
    return data ? this.resolve(data) : e;
  }

  /** HTML of a page with its text, for reading, indexing and searching. `whole`: with the title and links to other pages. */
  html(e, max, { whole = false } = {}) {
    const p = this.bookPageOf(e);
    if (!p) return this.content(e, max).toString('utf8');
    const data = this.textEntry(e);
    let body = null;
    if (data !== e) { const json = this.content(data, max).toString('utf8'); try { body = String(JSON.parse(json).htmlBody || ''); } catch {} }
    return whole ? this.book().page(p, body, '../'.repeat(e.path.split('/').length - 1), (id) => !!this.find('C', `index/page_${id}`)) : formulas(body || '');
  }

  /** The page to show for one that only sends the reader to the script: its plain copy where there is one. */
  plain(e) {
    const front = this.front();
    if (!front?.path || !/^index\/[^/]+$/.test(e.path)) return null;
    const dir = front.path.slice(2, front.path.lastIndexOf('/') + 1), name = e.path.slice(6);
    const slug = e.title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const p = [name, `${name.split('_')[0]}_${slug}`].map((n) => this.find('C', `${dir}${n}.html`)).find(Boolean);
    return p ? `${p.ns}/${p.path}` : null;
  }

  /** Throws when the archive's pages use a compression Ready does not read. */
  checkReadable(samples = 8) {
    const seen = new Set();
    const look = (e) => { const r = e && this.resolve(e); if (r && !seen.has(r.cluster)) { seen.add(r.cluster); const c = this.clusterInfo(r.cluster); if (![0, 1, 2, 5].includes(c.comp)) throw err(unsupported(c.comp)); } };
    look(this.main());
    const t = this.titles();
    for (let k = 0; k < samples && t.n; k++) look(t.at(Math.floor((k * (t.n - 1)) / 7)));
    if (!seen.size) throw err('This ZIM file has no pages');
  }
}

/** Whether a page is empty until its script has run. */
export function needsScript(html) {
  if (!/<script\b/i.test(html) || /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i.test(html)) return false;
  const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|head|title)\b[\s\S]*?<\/\1\s*>/gi, '');
  return !/<(a|img|picture|svg|video|audio|object|iframe|input|table)\b/i.test(body) && body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().length < 80;
}

/** Reads the list in a nautilus database.js (`var DATABASE = [ {'ti': 'Name', 'fp': ['a.pdf']}, ];`) as data, never as code. */
export function parseDatabase(text) {
  let i = text.indexOf('[');
  if (i < 0) return [];
  const ws = () => { while (i < text.length && /[\s,:]/.test(text[i])) i++; };
  const value = (depth = 0) => {
    ws();
    const c = text[i];
    if (depth > 6 || c === undefined) throw new Error('bad list');
    if (c === '[') { i++; const out = []; for (ws(); text[i] !== ']'; ws()) out.push(value(depth + 1)); i++; return out; }
    if (c === '{') { i++; const out = {}; for (ws(); text[i] !== '}'; ws()) { const k = value(depth + 1); out[String(k)] = value(depth + 1); } i++; return out; }
    if (c === '"' || c === "'") {
      let out = '';
      for (i++; text[i] !== c; i++) {
        if (i >= text.length) throw new Error('bad list');
        if (text[i] !== '\\') { out += text[i]; continue; }
        const e = text[++i];
        if (e === 'x' || e === 'u') { const n = e === 'x' ? 2 : 4; out += String.fromCharCode(parseInt(text.slice(i + 1, i + 1 + n), 16) || 32); i += n; } else out += { n: '\n', t: '\t', r: '' }[e] ?? e;
      }
      i++;
      return out;
    }
    const m = /^[\w.+-]+/.exec(text.slice(i, i + 40));
    if (!m) throw new Error('bad list');
    i += m[0].length;
    return /^(null|None|undefined)$/.test(m[0]) ? null : m[0];
  };
  try { return value().filter((d) => d && typeof d === 'object' && !Array.isArray(d)); } catch { return []; }
}

const unsupported = (c) => (c === 4 ? 'This archive uses the older xz compression, which Ready cannot read. Download a newer version of it (made since 2021).' : 'This archive uses a compression Ready cannot read. Download a newer version of it.');
export const isPage = (e) => /^text\/html/.test(e.mime || '') || /^(text\/plain|application\/pdf)/.test(e.mime || '');
