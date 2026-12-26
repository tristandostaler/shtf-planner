// Looking inside a library item before downloading it. The file stays on its site: only the pieces a page needs are
// fetched (HTTP ranges), so the front page of a 100 GB archive costs a few hundred kilobytes. Nothing is stored.
//
// The readers (zim.mjs, epub.mjs) are synchronous. A read of bytes that are not here yet throws `pending`; run() fetches
// them and starts the same read again, which then gets as far as the next missing piece.
//
// Requests go through safeStream, like downloads: never to the local network.
import http from 'node:http';
import https from 'node:https';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { safeStream } from './web.mjs';
import { Zim } from './zim.mjs';
import { Epub } from './epub.mjs';
import { cleanName } from './manuals.mjs';
import { documentText } from './textfiles.mjs';
import { LOCAL_SOURCE, checkKind, contentOf, describe, expectedKind, local, preparePage, sniff, suggested, titleOf, titlesOf } from './library.mjs';

const BLOCK = 64 * 1024;
const MAX_AHEAD = 16; // blocks fetched at once when reading on
const CACHE = 512; // blocks: 32 MB
const MAX_READ = 24 * 1024 * 1024;
const MAX_WHOLE = 50 * 1024 * 1024;
const MAX_TEXT = 1024 * 1024;
const MAX_OPEN = 3;
const IDLE_MS = 15 * 60_000;

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const tooLarge = () => err('This part is too large to preview. Download the item to open it.', 413);

/** A file on a web site, read in pieces that are kept for a while. */
class RemoteFile {
  constructor(url) {
    this.url = this.home = url;
    this.abort = new AbortController();
    const options = { keepAlive: true, maxSockets: 6 };
    this.agents = { 'http:': new http.Agent(options), 'https:': new https.Agent(options) };
    this.blocks = new Map(); // number -> Buffer, the most recently used last
    this.coming = new Map(); // number -> promise
    this.ahead = new Map(); // block where a fetch ended -> how many to take if reading goes on there
  }

  close() { this.abort.abort(); for (const a of Object.values(this.agents)) a.destroy(); this.blocks.clear(); this.whole = null; }

  request(url, from, to) {
    return safeStream(url, { headers: { range: `bytes=${from}-${to}` }, signal: this.abort.signal, trustedOrigin: LOCAL_SOURCE, agents: this.agents });
  }

  async body(a, max) {
    const parts = [];
    let n = 0;
    try { for await (const c of a.res) { n += c.length; if (n > max) throw tooLarge(); parts.push(c); } } finally { a.res.destroyed || a.res.complete || a.res.destroy(); }
    return Buffer.concat(parts);
  }

  /** Reads the start of the file, and learns its size, its name and whether the site gives it in pieces. */
  async open() {
    const first = () => this.request(this.url, 0, BLOCK - 1);
    const a = await first().catch((e) => { if (e.code === 'BLOCKED') throw e; return first(); });
    a.res.on('error', () => {});
    if (a.status >= 400) { a.res.destroy(); throw err(a.status === 404 ? 'The site no longer has this file (HTTP 404)' : `The site answered HTTP ${a.status}`, 502); }
    this.url = a.url;
    const cd = String(a.headers['content-disposition'] || '');
    let name = /filename\*=(?:UTF-8'')?"?([^";]+)/i.exec(cd)?.[1] || /filename="?([^";]+)/i.exec(cd)?.[1] || new URL(a.url).pathname.split('/').pop();
    try { name = decodeURIComponent(name); } catch {}
    this.name = cleanName(name, 'file');
    const total = Number(/^bytes 0-\d+\/(\d+)$/.exec(a.headers['content-range'] || '')?.[1]);
    if (a.status === 206 && total) {
      this.size = total;
      const b = await this.body(a, BLOCK);
      if (b.length !== Math.min(BLOCK, total)) throw err('The connection was cut', 502);
      this.blocks.set(0, b);
      return b;
    }
    if (Number(a.headers['content-length']) > MAX_WHOLE) { a.res.destroy(); throw err('This site does not let Ready look inside the file before downloading it.'); }
    this.whole = await this.body(a, MAX_WHOLE);
    this.size = this.whole.length;
    if (!this.size) throw err('The site sent an empty file', 502);
    return this.whole.subarray(0, BLOCK);
  }

  /** The bytes, when they are here. Otherwise throws what load() needs to get them. */
  read(offset, length) {
    if (this.whole) return this.whole.subarray(offset, offset + length);
    if (length <= 0) return Buffer.alloc(0);
    if (length > MAX_READ) throw tooLarge();
    const first = Math.floor(offset / BLOCK), last = Math.floor((offset + length - 1) / BLOCK);
    const parts = [];
    for (let n = first; n <= last; n++) {
      const b = this.blocks.get(n);
      if (!b) throw Object.assign(new Error('Not fetched yet'), { pending: { first: n, last } });
      this.blocks.delete(n);
      this.blocks.set(n, b);
      parts.push(b);
    }
    const from = offset - first * BLOCK;
    return (parts.length === 1 ? parts[0] : Buffer.concat(parts)).subarray(from, from + length);
  }

  async load({ first, last }) {
    const end = Math.ceil(this.size / BLOCK);
    const waits = [];
    for (let n = first; n <= last; n++) {
      if (this.blocks.has(n)) continue;
      if (this.coming.has(n)) { waits.push(this.coming.get(n)); continue; }
      const ahead = this.ahead.get(n) || 1;
      this.ahead.delete(n);
      let to = n + 1;
      while (to < end && (to <= last || to < n + ahead) && !this.blocks.has(to) && !this.coming.has(to)) to++;
      if (this.ahead.size > 200) this.ahead.clear();
      this.ahead.set(to, Math.min(MAX_AHEAD, (to - n) * 2));
      const p = this.fetch(n, to).finally(() => { for (let k = n; k < to; k++) this.coming.delete(k); });
      for (let k = n; k < to; k++) this.coming.set(k, p);
      waits.push(p);
      n = to - 1;
    }
    await Promise.all(waits);
  }

  async fetch(first, to) {
    const from = first * BLOCK, until = Math.min(this.size, to * BLOCK) - 1;
    // Mirrors come and go: the last try asks the first address again, which may lead to another one.
    for (const url of [this.url, this.url, this.home]) {
      try {
        const a = await this.request(url, from, until);
        const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(a.headers['content-range'] || '');
        if (a.status !== 206 || Number(range?.[1]) !== from || Number(range[2]) !== this.size) { a.res.on('error', () => {}); a.res.destroy(); throw err(`The site answered HTTP ${a.status}`, 502); }
        const b = await this.body(a, until - from + 1);
        if (b.length !== until - from + 1) throw err('The connection was cut', 502);
        this.url = a.url;
        for (let n = first; n < to; n++) this.blocks.set(n, b.subarray((n - first) * BLOCK, (n - first + 1) * BLOCK));
        for (const n of this.blocks.keys()) { if (this.blocks.size <= CACHE) break; this.blocks.delete(n); }
        return;
      } catch (e) {
        if (this.abort.signal.aborted) throw err('This preview was closed', 410);
        if (e.code === 'BLOCKED') throw e;
        this.failed = e;
      }
    }
    throw err(`The site stopped answering: ${local(this.failed)}`, 502);
  }

  /** A part as a stream that is not kept: a video, a PDF. */
  async stream(from, to) {
    if (this.whole) return Readable.from([this.whole.subarray(from, to + 1)]);
    const a = await this.request(this.url, from, to).catch((e) => { throw this.abort.signal.aborted ? err('This preview was closed', 410) : err(local(e), 502); });
    if (a.status !== 206 || !String(a.headers['content-range'] || '').startsWith(`bytes ${from}-${to}/`)) { a.res.on('error', () => {}); a.res.destroy(); throw err(`The site answered HTTP ${a.status}`, 502); }
    return a.res;
  }
}

const previews = new Map(); // id -> { file, kind, mime, doc, timer }, the most recently used last

export function close(id) {
  const p = previews.get(id);
  if (p) { previews.delete(id); clearTimeout(p.timer); p.file.close(); }
  return { ok: true };
}
function find(id) {
  const p = previews.get(id);
  if (!p) throw err('This preview was closed. Open it again.', 410);
  previews.delete(id);
  previews.set(id, p);
  clearTimeout(p.timer);
  p.timer = setTimeout(() => close(id), IDLE_MS);
  p.timer.unref();
  return p;
}

async function run(file, read) {
  // What one read needs has to fit in the cache together, or it would never end.
  for (let left = CACHE; ;) {
    try { return read(); } catch (e) {
      if (!e.pending) throw e;
      left -= e.pending.last - e.pending.first + 1;
      if (left < 0) throw tooLarge();
      await file.load(e.pending);
    }
  }
}

/** Opens an item of the web without downloading it: { suggestion } or { url, title }. Returns its details and an id for the rest. */
export async function open({ suggestion, url, title } = {}) {
  const about = suggestion ? await suggested(suggestion) : { url, title };
  let u;
  try { u = new URL(String(about.url || '').trim()); } catch { throw err('Give the full web address of the file, starting with https://'); }
  if (!/^https?:$/.test(u.protocol)) throw err('Only http and https addresses can be opened');
  const file = new RemoteFile(u.href);
  try {
    const head = await file.open();
    const { kind, mime } = sniff(head.subarray(0, 4096), file.name);
    checkKind(kind, file.name, expectedKind(u.href));
    if (kind === 'other') throw err('Ready cannot show this kind of file. You can still download it, to open it in another app.');
    let doc = null, own = { meta: {} };
    if (kind === 'zim' || kind === 'epub') {
      doc = await run(file, () => (kind === 'zim' ? new Zim(file) : new Epub(file)));
      own = await run(file, () => describe(kind, doc, { quick: true }));
    }
    const id = randomUUID();
    previews.set(id, { file, kind, mime, doc });
    find(id);
    while (previews.size > MAX_OPEN) close(previews.keys().next().value);
    const { toc = [], spine = null, main = null, docs = null, date = null } = own.meta;
    return { id, kind, mime, title: String(about.title || own.title || titleOf(file.name)).slice(0, 300), author: own.author || null, description: own.description?.slice(0, 4000) || about.description || null, language: own.language || null, size: file.size, pages: own.pages ?? null, main, docs, date, toc, spine };
  } catch (e) {
    file.close();
    throw e.status ? e : err(`The file could not be opened: ${local(e)}`, 502);
  }
}

/** A page inside the item, like content() of library.mjs. */
export async function content(id, path, options) {
  const { file, kind, mime, doc } = find(id);
  if (doc) return run(file, () => contentOf(kind, doc, path, options));
  if (kind !== 'html' && kind !== 'text') throw err('That kind of file cannot be opened this way');
  const cut = file.size > MAX_TEXT;
  const data = await run(file, () => file.read(0, Math.min(file.size, MAX_TEXT)));
  if (kind === 'html') return { mime: 'text/html; charset=utf-8', data: Buffer.from(preparePage(data.toString('utf8'))) };
  const text = documentText(data, mime).text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  return { mime: 'text/html; charset=utf-8', data: Buffer.from(preparePage(`<html><head></head><body><pre style="white-space:pre-wrap;font:inherit">${text}</pre>${cut ? '<p><i>The preview ends here. Download the file to read the rest.</i></p>' : ''}</body></html>`, { book: true })) };
}

export async function titles(id, options) {
  const { file, kind, doc } = find(id);
  if (kind !== 'zim') throw err('That kind of file cannot be opened this way');
  return run(file, () => titlesOf(doc, options));
}

/** The file itself, for the viewers that show it whole: PDFs, pictures, audio and video. */
export function file(id) {
  const { file: f, kind, mime } = find(id);
  if (!['pdf', 'image', 'media'].includes(kind)) throw err('That kind of file cannot be opened this way');
  return { mime, at: 0, size: f.size };
}
export const openRange = (id, c, from, to) => find(id).file.stream(c.at + from, c.at + to);
