// Offline maps: MBTiles and PMTiles tile archives, and map PDFs (GeoPDF georeference read on upload).
// Files live in DATA_DIR/maps/<id>.<ext>; their details in the map_files table. Tiles are served from the
// archive itself: an .mbtiles file is a SQLite database (node:sqlite), a .pmtiles file is read by byte range.
// Maps in the library (Kiwix maps, and map files downloaded there) are listed here too and read where they are.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, openSync, readSync, closeSync, fstatSync, createWriteStream, renameSync, rmSync, statfsSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, inflateSync, brotliDecompressSync, constants as zc } from 'node:zlib';
import * as zlib from 'node:zlib';
import { getDb, DATA_DIR } from './db.mjs';
import { bus } from './crud.mjs';
import { chunkedUploads, MAX_CHUNK_BYTES } from './uploads.mjs';
import { Zim } from './zim.mjs';
import { zimPart, zimStyle, zimTile } from './zim-map.mjs';

export const MAPS_DIR = join(DATA_DIR, 'maps');
export const MAX_MAP_BYTES = Math.max(1, Number(process.env.MAPS_MAX_FILE_MB) || 16384) * 1024 * 1024;
const KINDS = { mbtiles: 'mbtiles', pmtiles: 'pmtiles', pdf: 'pdf' };

const err = (message, status = 400) => Object.assign(new Error(message), { status });

function table() {
  getDb().exec(`CREATE TABLE IF NOT EXISTS map_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    meta TEXT,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`);
}

/**
 * A map in the library has this number plus its library id as its id, so that browsers, settings and phones treat it like
 * any other. library.mjs provides them: { rows(), row(id), rename(id, name), remove(id) }.
 */
export const LIBRARY_MAPS = 1_000_000_000;
let shelf = null;
export const setShelf = (s) => { shelf = s; };
const onShelf = (id) => Number(id) > LIBRARY_MAPS;

const fileOf = (row) => row.file || join(MAPS_DIR, `${row.id}.${row.kind}`);
const out = (r) => ({ id: r.id, name: r.name, kind: r.kind, size: r.size, created_at: r.created_at, ...(r.library_id ? { library_id: r.library_id } : {}), ...JSON.parse(r.meta || '{}') });

export function listMaps() {
  table();
  return [...getDb().prepare('SELECT * FROM map_files').all(), ...(shelf?.rows() || [])]
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id - b.id).map(out);
}

export function getMap(id) {
  table();
  const r = onShelf(id) ? shelf?.row(Number(id) - LIBRARY_MAPS) : getDb().prepare('SELECT * FROM map_files WHERE id = ?').get(Number(id));
  if (!r) throw err('Map not found', 404);
  return r;
}

const changed = () => bus.emit('change', { collections: ['maps'], source: 'user' });

export function renameMap(id, name) {
  const r = getMap(id);
  const n = String(name || '').trim().slice(0, 200);
  if (!n) throw err('Give the map a name');
  if (r.library_id) { shelf.rename(r.library_id, n); return out(getMap(r.id)); }
  getDb().prepare('UPDATE map_files SET name = ? WHERE id = ?').run(n, r.id);
  changed();
  return out(getMap(r.id));
}

export function deleteMap(id) {
  const r = getMap(id);
  if (r.library_id) return shelf.remove(r.library_id);
  closeHandle(r.id);
  getDb().prepare('DELETE FROM map_files WHERE id = ?').run(r.id);
  rmSync(fileOf(r), { force: true });
  changed();
  return { ok: true };
}

function freeBytes() {
  try { const s = statfsSync(DATA_DIR); return s.bavail * s.bsize; } catch { return Infinity; }
}

export function kindFor(name) {
  const ext = String(name).toLowerCase().split('.').pop();
  const k = KINDS[ext];
  if (!k) throw err('Choose an .mbtiles, .pmtiles or .pdf file');
  return k;
}

function checkDeclared(declared) {
  if (declared > MAX_MAP_BYTES) throw err(`Maps up to ${Math.round(MAX_MAP_BYTES / 1024 ** 3)} GB are accepted (MAPS_MAX_FILE_MB)`, 413);
  if (declared && declared + 200 * 1024 * 1024 > freeBytes()) throw err('Not enough free disk space for that map', 507);
}

/** Checks a complete file at tmp, records it and moves it into place. Removes tmp on failure. */
function finalize(tmp, name, kind, size) {
  try {
    const meta = inspect(tmp, kind);
    const info = getDb().prepare('INSERT INTO map_files(name, kind, size, meta) VALUES (?,?,?,?)')
      .run(String(name).replace(/\.(mbtiles|pmtiles|pdf)$/i, '').slice(0, 200) || 'Map', kind, size, JSON.stringify(meta));
    const row = getMap(Number(info.lastInsertRowid));
    renameSync(tmp, fileOf(row));
    changed();
    return out(row);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Streams an upload to disk in one request, then checks it and reads its details. Returns the new map. */
export async function saveUpload(stream, { name, declared = 0 }) {
  table();
  const kind = kindFor(name);
  checkDeclared(declared);
  mkdirSync(MAPS_DIR, { recursive: true });
  const tmp = join(MAPS_DIR, `upload-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.part`);
  let size = 0;
  try {
    await new Promise((resolve, reject) => {
      const w = createWriteStream(tmp, { mode: 0o600 });
      stream.on('data', (c) => {
        size += c.length;
        if (size > MAX_MAP_BYTES) { stream.destroy(); w.destroy(); reject(err('That map is too large', 413)); return; }
        if (!w.write(c)) { stream.pause(); w.once('drain', () => stream.resume()); }
      });
      stream.on('end', () => w.end());
      stream.on('error', reject);
      w.on('finish', resolve);
      w.on('error', reject);
    });
    if (declared && size !== declared) throw err('The upload was cut off. Try again.');
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  return finalize(tmp, name, kind, size);
}

// ---------------------------------------------------------------- chunked uploads (server/uploads.mjs)

export { MAX_CHUNK_BYTES };
export const { startUpload, uploadStatus, writeChunk, finishUpload, abortUpload } = chunkedUploads({
  dir: MAPS_DIR,
  open({ name, size }) {
    table();
    const kind = kindFor(name);
    checkDeclared(size);
    return kind;
  },
  done: ({ tmp, name, size, info }) => finalize(tmp, name, info, size),
});

/** Details of a map file. Throws a clear message when it is not one. */
export function inspect(path, kind) {
  if (kind === 'mbtiles') return mbtilesMeta(path);
  if (kind === 'pmtiles') return pmtilesMeta(path);
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(5);
    readSync(fd, head, 0, 5, 0);
    if (head.toString('latin1') !== '%PDF-') throw err('That is not a PDF file');
  } finally { closeSync(fd); }
  let georef = null;
  try { georef = geoPdf(readFileSync(path)); } catch (e) { georef = null; }
  return { format: 'pdf', georef };
}

// ---------------------------------------------------------------- MBTiles

const handles = new Map();
function handle(row) {
  let h = handles.get(row.id);
  if (!h) {
    if (handles.size > 16) { const [k] = handles.keys(); closeHandle(k); }
    h = row.kind === 'mbtiles' ? { db: new DatabaseSync(fileOf(row), { readOnly: true }) } : row.kind === 'zim' ? { zim: new Zim(fileOf(row)) } : { fd: openSync(fileOf(row), 'r') };
    if (row.kind === 'pmtiles') h.pm = readPmHeader(h.fd);
    handles.set(row.id, h);
  }
  return h;
}
export function closeHandle(id) {
  const h = handles.get(id);
  if (!h) return;
  try { h.db?.close(); } catch {}
  try { h.zim?.close(); } catch {}
  try { if (h.fd != null) closeSync(h.fd); } catch {}
  handles.delete(id);
}
export function closeAll() { for (const id of [...handles.keys()]) closeHandle(id); }

const tile2lon = (x, z) => (x / 2 ** z) * 360 - 180;
const tile2lat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };

function sniff(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.toString('latin1', 0, 4) === 'RIFF') return 'webp';
  return 'pbf';
}

function mbtilesMeta(path) {
  let db;
  try { db = new DatabaseSync(path, { readOnly: true }); } catch { throw err('That .mbtiles file cannot be opened'); }
  try {
    let m = {};
    try { m = Object.fromEntries(db.prepare('SELECT name, value FROM metadata').all().map((r) => [r.name, r.value])); } catch { throw err('That .mbtiles file has no metadata table'); }
    let z;
    try { z = db.prepare('SELECT MIN(zoom_level) lo, MAX(zoom_level) hi, COUNT(*) n FROM tiles').get(); } catch { throw err('That .mbtiles file has no tiles table'); }
    if (!z.n) throw err('That .mbtiles file has no tiles');
    let format = m.format;
    if (!format) format = sniff(Buffer.from(db.prepare('SELECT tile_data FROM tiles LIMIT 1').get().tile_data));
    if (format === 'jpeg') format = 'jpg';
    // The zoom levels that really hold tiles win over metadata: a range wider than the file leaves the map blank there.
    const num = (v) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
    let minzoom = Math.max(num(m.minzoom) ?? z.lo, z.lo), maxzoom = Math.min(num(m.maxzoom) ?? z.hi, z.hi);
    if (minzoom > maxzoom) { minzoom = z.lo; maxzoom = z.hi; }
    let bounds = m.bounds ? m.bounds.split(',').map(Number) : null;
    if (!bounds || bounds.length !== 4 || bounds.some((v) => !Number.isFinite(v))) {
      const b = db.prepare('SELECT MIN(tile_column) x0, MAX(tile_column) x1, MIN(tile_row) r0, MAX(tile_row) r1 FROM tiles WHERE zoom_level = ?').get(z.lo);
      const yTop = 2 ** z.lo - 1 - b.r1, yBottom = 2 ** z.lo - 1 - b.r0;
      bounds = [tile2lon(b.x0, z.lo), tile2lat(yBottom + 1, z.lo), tile2lon(b.x1 + 1, z.lo), tile2lat(yTop, z.lo)];
    }
    let center = m.center ? m.center.split(',').map(Number) : null;
    if (!center || center.length < 2 || center.some((v) => !Number.isFinite(v))) center = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, Math.min(maxzoom, minzoom + 2)];
    let vector_layers = null;
    if (format === 'pbf' && m.json) { try { vector_layers = JSON.parse(m.json).vector_layers || null; } catch {} }
    return { format, minzoom, maxzoom, bounds, center, title: m.name || null, attribution: m.attribution || null, vector_layers };
  } finally { db.close(); }
}

// ---------------------------------------------------------------- PMTiles v3

const u64 = (b, o) => Number(b.readBigUInt64LE(o));
const PM_TYPE = { 1: 'pbf', 2: 'png', 3: 'jpg', 4: 'webp', 5: 'avif' };

function readAt(fd, offset, length) {
  const b = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = readSync(fd, b, got, length - got, offset + got);
    if (!n) break;
    got += n;
  }
  return got === length ? b : b.subarray(0, got);
}

function decompress(buf, c) {
  if (c === 0 || c === 1) return buf;
  if (c === 2) return gunzipSync(buf);
  if (c === 3) return brotliDecompressSync(buf);
  if (c === 4 && typeof zlib.zstdDecompressSync === 'function') return zlib.zstdDecompressSync(buf);
  throw err('This PMTiles file uses a compression Ready cannot read; convert it with gzip compression');
}

function readPmHeader(fd) {
  const h = readAt(fd, 0, 127);
  if (h.length < 127 || h.toString('latin1', 0, 7) !== 'PMTiles') throw err('That is not a PMTiles file');
  if (h[7] !== 3) throw err('Only PMTiles version 3 is supported');
  return {
    rootOffset: u64(h, 8), rootLength: u64(h, 16), metaOffset: u64(h, 24), metaLength: u64(h, 32),
    leafOffset: u64(h, 40), leafLength: u64(h, 48), dataOffset: u64(h, 56),
    internal: h[97], tileCompression: h[98], tileType: h[99], minzoom: h[100], maxzoom: h[101],
    bounds: [h.readInt32LE(102) / 1e7, h.readInt32LE(106) / 1e7, h.readInt32LE(110) / 1e7, h.readInt32LE(114) / 1e7],
    center: [h.readInt32LE(119) / 1e7, h.readInt32LE(123) / 1e7, h[118]],
    dirs: new Map(),
  };
}

function varint(buf, pos) {
  let v = 0, shift = 1, b;
  do {
    if (pos.p >= buf.length) throw err('Damaged PMTiles directory');
    b = buf[pos.p++];
    v += (b & 0x7f) * shift;
    shift *= 128;
  } while (b & 0x80);
  return v;
}

export function parseDirectory(buf) {
  const pos = { p: 0 };
  const n = varint(buf, pos);
  const e = Array.from({ length: n }, () => ({ tileId: 0, offset: 0, length: 0, runLength: 0 }));
  let last = 0;
  for (let i = 0; i < n; i++) { last += varint(buf, pos); e[i].tileId = last; }
  for (let i = 0; i < n; i++) e[i].runLength = varint(buf, pos);
  for (let i = 0; i < n; i++) e[i].length = varint(buf, pos);
  for (let i = 0; i < n; i++) {
    const v = varint(buf, pos);
    e[i].offset = v === 0 && i > 0 ? e[i - 1].offset + e[i - 1].length : v - 1;
  }
  return e;
}

/** Hilbert-curve tile id used by PMTiles (exact up to zoom 26). */
export function zxyToTileId(z, x, y) {
  let acc = 0;
  for (let t = 0; t < z; t++) acc += 4 ** t;
  const n = 2 ** z;
  let d = 0;
  let px = x, py = y;
  for (let s = n / 2; s >= 1; s /= 2) {
    const rx = (px & s) > 0 ? 1 : 0, ry = (py & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) { px = s - 1 - px; py = s - 1 - py; }
      [px, py] = [py, px];
    }
  }
  return acc + d;
}

function pmDir(h, fd, offset, length) {
  const key = `${offset}:${length}`;
  let d = h.dirs.get(key);
  if (!d) {
    d = parseDirectory(decompress(readAt(fd, offset, length), h.internal));
    if (h.dirs.size > 64) h.dirs.delete(h.dirs.keys().next().value);
    h.dirs.set(key, d);
  }
  return d;
}

function findEntry(entries, id) {
  let lo = 0, hi = entries.length - 1, m = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].tileId <= id) { m = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (m < 0) return null;
  const e = entries[m];
  if (e.runLength === 0) return e; // leaf directory
  return id - e.tileId < e.runLength ? e : null;
}

function pmTile(h, fd, z, x, y) {
  if (z > 26) return null;
  const id = zxyToTileId(z, x, y);
  let off = h.rootOffset, len = h.rootLength;
  for (let depth = 0; depth < 4; depth++) {
    const e = findEntry(pmDir(h, fd, off, len), id);
    if (!e) return null;
    if (e.runLength > 0) return readAt(fd, h.dataOffset + e.offset, e.length);
    off = h.leafOffset + e.offset; len = e.length;
  }
  return null;
}

function pmtilesMeta(path) {
  const fd = openSync(path, 'r');
  try {
    const h = readPmHeader(fd);
    let meta = {};
    if (h.metaLength) { try { meta = JSON.parse(decompress(readAt(fd, h.metaOffset, h.metaLength), h.internal).toString('utf8')); } catch {} }
    const format = PM_TYPE[h.tileType] || 'pbf';
    if (format === 'avif') throw err('AVIF tiles are not supported; use PNG, JPEG, WebP or vector tiles');
    // Read the root directory now so a damaged file is refused at upload.
    parseDirectory(decompress(readAt(fd, h.rootOffset, h.rootLength), h.internal));
    return {
      format, minzoom: h.minzoom, maxzoom: h.maxzoom, bounds: h.bounds, center: h.center,
      title: meta.name || null, attribution: meta.attribution || null, vector_layers: format === 'pbf' ? meta.vector_layers || null : null,
      tile_compression: h.tileCompression,
    };
  } finally { closeSync(fd); }
}

// ---------------------------------------------------------------- tiles

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', pbf: 'application/x-protobuf' };

/** One tile as { body, type, encoding } or null when the archive has none there. y is XYZ (top origin). */
export function readTile(id, z, x, y) {
  const row = getMap(id);
  if (row.kind === 'pdf') throw err('A PDF map has no tiles');
  z = Number(z); x = Number(x); y = Number(y);
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 30 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) throw err('Bad tile address');
  const meta = JSON.parse(row.meta || '{}');
  const h = handle(row);
  let body;
  if (row.kind === 'mbtiles') {
    const r = h.db.prepare('SELECT tile_data FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?').get(z, x, 2 ** z - 1 - y);
    body = r ? Buffer.from(r.tile_data) : null;
  } else if (row.kind === 'zim') body = zimTile(h.zim, meta, z, x, y);
  else body = pmTile(h.pm, h.fd, z, x, y);
  if (!body || !body.length) return null;
  let encoding = null;
  if (meta.format === 'pbf') {
    if (body[0] === 0x1f && body[1] === 0x8b) encoding = 'gzip';
    else if (row.kind === 'pmtiles' && h.pm.tileCompression === 3) encoding = 'br';
  }
  return { body, type: MIME[meta.format] || 'application/octet-stream', encoding };
}

/** The tile, or where the map has none, the closest zoomed-out one that covers it: `up` levels further out. */
export function readClosestTile(id, z, x, y) {
  z = Number(z); x = Number(x); y = Number(y);
  for (let up = 0; up === 0 || up <= z; up++) {
    const t = readTile(id, z - up, Math.floor(x / 2 ** up), Math.floor(y / 2 ** up));
    if (t) return { ...t, up };
  }
  return null;
}

/** The style a Kiwix map brings along (see zimStyle), to draw it with its own names, icons and colours. */
export function mapStyle(id, dark = false) {
  const row = getMap(id);
  const style = row.kind === 'zim' ? zimStyle(handle(row).zim, dark) : null;
  if (!style) throw err('This map has no style of its own', 404);
  const { minzoom, maxzoom, attribution } = JSON.parse(row.meta);
  for (const s of Object.values(style.sources)) if (s.type === 'vector') Object.assign(s, { minzoom, maxzoom, attribution });
  return style;
}

/** A font, icon or picture of that style. */
export function mapPart(id, path) {
  const row = getMap(id);
  const part = row.kind === 'zim' ? zimPart(handle(row).zim, path) : null;
  if (!part) throw err('That is not in this map', 404);
  return part;
}

export function mapFilePath(id) {
  const row = getMap(id);
  const p = fileOf(row);
  if (!existsSync(p)) throw err('The map file is missing', 404);
  return { path: p, row, size: fstatSafe(p) };
}
function fstatSafe(p) { const fd = openSync(p, 'r'); try { return fstatSync(fd).size; } finally { closeSync(fd); } }

// ---------------------------------------------------------------- GeoPDF (ISO 32000 geospatial: /VP, /Measure /GEO)

const numbers = (s) => (String(s).match(/-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) || []).map(Number);

/** All text that may hold PDF objects: the file itself and the contents of compressed object streams. */
function pdfCorpus(buf) {
  const raw = buf.toString('latin1');
  const parts = [raw];
  const re = /\/Type\s*\/ObjStm\b/g;
  let m;
  let budget = 512 * 1024 * 1024; // inflate at most this much in total
  while ((m = re.exec(raw)) && budget > 0) {
    const s = raw.indexOf('stream', m.index);
    if (s < 0) break;
    let start = s + 6;
    if (raw[start] === '\r') start++;
    if (raw[start] === '\n') start++;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    try {
      const data = inflateSync(buf.subarray(start, end), { finishFlush: zc.Z_SYNC_FLUSH });
      budget -= data.length;
      parts.push(data.toString('latin1'));
    } catch { /* not Flate, or damaged: skip */ }
    re.lastIndex = end;
  }
  return parts.join('\n');
}

/** Text of each "N 0 obj … endobj" object and of each object inside an object stream, by number. */
function objectsIn(text) {
  const objs = new Map();
  const re = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g;
  let m;
  while ((m = re.exec(text))) objs.set(Number(m[1]), m[2]);
  return objs;
}

/** Fits page = a·lon + b·lat + c (x) and d·lon + e·lat + f (y) by least squares. */
export function fitAffine(pairs) {
  // Normal equations for [lon lat 1]
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], tx = [0, 0, 0], ty = [0, 0, 0];
  for (const { lon, lat, x, y } of pairs) {
    const v = [lon, lat, 1];
    for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) S[i][j] += v[i] * v[j]; tx[i] += v[i] * x; ty[i] += v[i] * y; }
  }
  const solve = (A, b) => {
    const M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < 3; c++) {
      let p = c;
      for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      if (Math.abs(M[c][c]) < 1e-15) throw new Error('Points are degenerate');
      for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
    }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
  };
  return { x: solve(S, tx), y: solve(S, ty) };
}

/**
 * Georeference of page 1 of a GeoPDF, or null. Returns the map frame (BBox in page space), the control points,
 * the page MediaBox and an affine fit from longitude/latitude to page coordinates.
 */
export function geoPdf(buf) {
  const text = pdfCorpus(buf);
  if (!/\/GPTS\b/.test(text)) return null;
  const objs = objectsIn(text);
  // Measure dictionaries inside object streams have no "obj" header: find them by their keys instead.
  const measures = [];
  const mre = /\/Subtype\s*\/GEO\b/g;
  let m;
  while ((m = mre.exec(text))) {
    const from = text.lastIndexOf('<<', m.index);
    const win = text.slice(Math.max(0, from - 200), m.index + 4000);
    const g = win.match(/\/GPTS\s*\[([^\]]*)\]/), l = win.match(/\/LPTS\s*\[([^\]]*)\]/);
    if (!g) continue;
    const gpts = numbers(g[1]);
    const lpts = l ? numbers(l[1]) : [0, 0, 0, 1, 1, 1, 1, 0];
    // Which object number is this measure? Look for "N 0 obj" just before it, or in an object stream header.
    const before = text.slice(Math.max(0, m.index - 4000), m.index);
    const own = [...before.matchAll(/(\d+)\s+\d+\s+obj\b/g)].pop();
    measures.push({ at: m.index, gpts, lpts, objNum: own ? Number(own[1]) : null });
  }
  if (!measures.length) return null;
  // Viewports: a dictionary with /BBox and /Measure, inline or by reference.
  const viewports = [];
  const vre = /\/BBox\s*\[([^\]]*)\]/g;
  while ((m = vre.exec(text))) {
    const start = text.lastIndexOf('<<', m.index);
    const win = text.slice(start, Math.min(text.length, m.index + 600));
    const before = text.slice(Math.max(0, start - 300), start);
    if (!/\/Viewport|\/Measure/.test(win) && !/\/VP\s*\[\s*$/.test(before)) continue;
    const ref = win.match(/\/Measure\s+(\d+)\s+\d+\s+R/);
    const bbox = numbers(m[1]);
    if (bbox.length !== 4) continue;
    viewports.push({ bbox, measureRef: ref ? Number(ref[1]) : null, inlineAt: /\/Measure\s*<</.test(win) ? m.index : null });
  }
  let best = null;
  const area = (b) => Math.abs((b[2] - b[0]) * (b[3] - b[1]));
  for (const vp of viewports) {
    let meas = null;
    if (vp.measureRef != null) {
      meas = measures.find((x) => x.objNum === vp.measureRef);
      if (!meas && objs.has(vp.measureRef)) {
        const o = objs.get(vp.measureRef);
        const g = o.match(/\/GPTS\s*\[([^\]]*)\]/), l = o.match(/\/LPTS\s*\[([^\]]*)\]/);
        if (g) meas = { gpts: numbers(g[1]), lpts: l ? numbers(l[1]) : [0, 0, 0, 1, 1, 1, 1, 0] };
      }
    }
    if (!meas && vp.inlineAt != null) meas = measures.find((x) => x.at > vp.inlineAt && x.at - vp.inlineAt < 3000);
    if (!meas) continue;
    if (!best || area(vp.bbox) > area(best.bbox)) best = { bbox: vp.bbox, ...meas };
  }
  // A single viewport whose measure could not be matched (e.g. it sits in an object stream): pair them.
  if (!best && viewports.length && measures.length === 1) best = { bbox: [...viewports].sort((a, b) => area(b.bbox) - area(a.bbox))[0].bbox, ...measures[0] };
  if (!best) return null;
  const [x1, y1, x2, y2] = [Math.min(best.bbox[0], best.bbox[2]), Math.min(best.bbox[1], best.bbox[3]), Math.max(best.bbox[0], best.bbox[2]), Math.max(best.bbox[1], best.bbox[3])];
  const pairs = [];
  for (let i = 0; i + 1 < best.gpts.length && i + 1 < best.lpts.length; i += 2) {
    pairs.push({ lat: best.gpts[i], lon: best.gpts[i + 1], x: x1 + best.lpts[i] * (x2 - x1), y: y1 + best.lpts[i + 1] * (y2 - y1) });
  }
  if (pairs.length < 3) return null;
  if (pairs.some((p) => Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180)) return null;
  const mb = text.match(/\/MediaBox\s*\[([^\]]*)\]/);
  const affine = fitAffine(pairs);
  const lats = pairs.map((p) => p.lat), lons = pairs.map((p) => p.lon);
  return {
    page: 1, bbox: [x1, y1, x2, y2], mediabox: mb ? numbers(mb[1]) : null, points: pairs, affine,
    bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
  };
}
