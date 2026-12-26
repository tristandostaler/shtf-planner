// Reader for EPUB books: a zip archive of web pages. Own small zip reader (stored and deflated entries, enough for
// EPUB), then the book's package file: title, author, reading order and contents.
// Ported to the Android app as EpubBook.kt: change both.
import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const MAX_ENTRY = 100 * 1024 * 1024;

export class Zip {
  /** `from`: the path of a file, or { size, read(offset, length) } for one that is elsewhere (library-preview.mjs). */
  constructor(from) {
    if (typeof from === 'string') this.fd = openSync(from, 'r'); else this.source = from;
    try {
      this.size = this.source ? this.source.size : fstatSync(this.fd).size;
      const tail = this.read(Math.max(0, this.size - 65557), 65557);
      const at = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
      if (at < 0) throw err('That file is not a complete zip archive');
      const n = tail.readUInt16LE(at + 10), len = tail.readUInt32LE(at + 12), off = tail.readUInt32LE(at + 16);
      if (off + len > this.size) throw err('That file is not a complete zip archive');
      const dir = this.read(off, len);
      this.entries = new Map();
      for (let p = 0, i = 0; i < n && p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50; i++) {
        const nl = dir.readUInt16LE(p + 28), xl = dir.readUInt16LE(p + 30), cl = dir.readUInt16LE(p + 32);
        const name = dir.toString('utf8', p + 46, p + 46 + nl);
        this.entries.set(name, { method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), at: dir.readUInt32LE(p + 42) });
        p += 46 + nl + xl + cl;
      }
    } catch (e) { this.close(); throw e; }
  }
  close() { if (this.fd != null) { closeSync(this.fd); this.fd = null; } }
  read(offset, length) {
    const n = Math.max(0, Math.min(length, this.size - offset));
    if (this.source) return this.source.read(offset, n);
    const b = Buffer.alloc(n);
    let got = 0;
    while (got < b.length) { const r = readSync(this.fd, b, got, b.length - got, offset + got); if (!r) break; got += r; }
    return b.subarray(0, got);
  }
  has(name) { return this.entries.has(name); }
  get(name) {
    const e = this.entries.get(name);
    if (!e) return null;
    if (e.size > MAX_ENTRY) throw err('A file in this book is too large', 413);
    const h = this.read(e.at, 30);
    if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw err('This book is damaged', 500);
    const raw = this.read(e.at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), e.packed);
    if (e.method === 0) return raw;
    if (e.method === 8) return inflateRawSync(raw, { maxOutputLength: MAX_ENTRY });
    throw err('This book uses a compression Ready cannot read');
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const unxml = (s) => String(s || '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return NAMED[e] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});
const plain = (s) => unxml(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => { const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? unxml(m[2] ?? m[3]) : null; };
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b([^>]*)>`, 'gi'))].map((m) => m[1]);
const text1 = (xml, name) => { const m = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(xml); return m ? plain(m[1]) : ''; };

/** Joins a link to the folder of the file it is in: ("OEBPS/text/a.xhtml", "../img/b.png") -> "OEBPS/img/b.png". */
export function joinPath(base, href) {
  let h = String(href || '').split('#')[0];
  try { h = decodeURIComponent(h); } catch {}
  const out = h.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const p of h.split('/')) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}
const hash = (href) => { const i = String(href || '').indexOf('#'); return i < 0 ? '' : href.slice(i); };

export class Epub {
  constructor(path) {
    this.zip = new Zip(path);
    try {
      const c = this.zip.get('META-INF/container.xml')?.toString('utf8');
      this.opf = c && attr(tags(c, 'rootfile')[0] || '', 'full-path');
      const opf = this.opf && this.zip.get(this.opf)?.toString('utf8');
      if (!opf) throw err('That is not an EPUB book');
      const enc = this.zip.get('META-INF/encryption.xml')?.toString('utf8') || '';
      if (/<(?:[\w-]+:)?EncryptedData/i.test(enc) && this.zip.has('META-INF/rights.xml')) throw err('This book is copy-protected (DRM): only the store\'s own app can open it');
      this.title = text1(opf, 'title');
      this.author = [...opf.matchAll(/<(?:[\w-]+:)?creator\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?creator>/gi)].map((m) => plain(m[1])).filter(Boolean).join(', ');
      this.language = text1(opf, 'language');
      this.description = text1(opf, 'description').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      this.items = new Map();
      for (const t of tags(opf, 'item')) this.items.set(attr(t, 'id'), { path: joinPath(this.opf, attr(t, 'href')), mime: attr(t, 'media-type') || '', props: attr(t, 'properties') || '' });
      this.byPath = new Map([...this.items.values()].map((i) => [i.path, i]));
      this.spine = tags(opf, 'itemref').map((t) => this.items.get(attr(t, 'idref'))).filter((i) => i && this.zip.has(i.path)).map((i) => i.path);
      if (!this.spine.length) throw err('This book has no pages');
      const cover = [...this.items.values()].find((i) => /\bcover-image\b/.test(i.props))
        || this.items.get(attr(tags(opf, 'meta').find((t) => attr(t, 'name') === 'cover') || '', 'content'));
      this.coverPath = cover && /^image\/(jpeg|png|gif|webp)$/.test(cover.mime) && this.zip.has(cover.path) ? cover.path : null;
      this.toc = this.contents(opf);
    } catch (e) { this.zip.close(); throw e; }
  }
  close() { this.zip.close(); }

  /** Contents as [{ title, path, hash, level }], from the EPUB 3 nav or the EPUB 2 ncx. */
  contents(opf) {
    const out = [];
    const nav = [...this.items.values()].find((i) => /\bnav\b/.test(i.props));
    const navXml = nav && this.zip.get(nav.path)?.toString('utf8');
    if (navXml) {
      const body = /<nav\b[^>]*(?:epub:)?type\s*=\s*["'][^"']*\btoc\b[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i.exec(navXml)?.[1] || /<nav\b[^>]*>([\s\S]*?)<\/nav>/i.exec(navXml)?.[1] || '';
      let level = 0;
      for (const m of body.matchAll(/<(\/?)ol\b[^>]*>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
        if (m[2] == null) level += m[1] ? -1 : 1;
        else { const href = attr(m[2], 'href'); if (href) out.push({ title: plain(m[3]), path: joinPath(nav.path, href), hash: hash(href), level: Math.max(1, level) }); }
      }
    }
    if (!out.length) {
      const ncx = this.items.get(attr(tags(opf, 'spine')[0] || '', 'toc')) || [...this.items.values()].find((i) => i.mime === 'application/x-dtbncx+xml');
      const xml = ncx && this.zip.get(ncx.path)?.toString('utf8');
      let level = 0, title = '';
      for (const m of (xml || '').matchAll(/<(\/?)(?:[\w-]+:)?navPoint\b[^>]*>|<(?:[\w-]+:)?text\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?text>|<(?:[\w-]+:)?content\b([^>]*)>/gi)) {
        if (m[2] != null) title = plain(m[2]);
        else if (m[3] != null) { const src = attr(m[3], 'src'); if (src && level > 0) out.push({ title, path: joinPath(ncx.path, src), hash: hash(src), level }); } else level += m[1] ? -1 : 1;
      }
    }
    return out.filter((t) => t.title && this.zip.has(t.path)).slice(0, 2000);
  }

  /** A file of the book: { mime, data } or null. */
  file(path) {
    const data = this.zip.get(path);
    if (!data) return null;
    return { data, mime: this.byPath.get(path)?.mime || 'application/octet-stream' };
  }
}
