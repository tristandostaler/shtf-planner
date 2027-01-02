// The online maps' tiles that browsers saved: the household's only store of them, so that every browser and phone has them
// without internet. Browsers download and send them (client/src/lib/streetMap.ts); nothing is downloaded here.
// Each map has its own SQLite file, DATA_DIR/tiles/<map>.db, outside the plan: no undo, no export, not in backups.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './db.mjs';
import { ONLINE_MAPS, onlineMap, packTiles, unpackTiles, TILE_HEAD, writeTileHead } from '../shared/maptiles.mjs';

export const TILES_DIR = join(DATA_DIR, 'tiles');
/** One upload, and about how much one answer holds. */
export const MAX_PACK_BYTES = 8 * 1024 * 1024;
const MAX_TILE_BYTES = 1024 * 1024;
/** Tiles asked for at once. */
const MAX_ASKED = 500;
/** Space always left on the disk for the plan itself. */
const KEEP_FREE = 500 * 1024 * 1024;

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const open = new Map();

const known = (map) => { if (!onlineMap(map)) throw err('No such online map', 404); return map; };
const exists = (map) => { try { return readdirSync(TILES_DIR).includes(`${map}.db`); } catch { return false; } };

function dbOf(map) {
  let d = open.get(map);
  if (d) return d;
  mkdirSync(TILES_DIR, { recursive: true });
  d = new DatabaseSync(join(TILES_DIR, `${map}.db`));
  // TRUNCATE, not WAL: moving the data to an SD card copies the files one by one, and a leftover -wal file would damage the copy.
  d.exec(`PRAGMA journal_mode = TRUNCATE; PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS tiles (id INTEGER PRIMARY KEY, z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, at INTEGER NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, UNIQUE (z, x, y));
    CREATE INDEX IF NOT EXISTS tile_list ON tiles (z, x, y, at, size);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER);`);
  open.set(map, d);
  return d;
}
const meta = (d, key) => d.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value || 0;
const setMeta = (d, key, value) => d.prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
/** Always a new number, also after a clear: it tells phones whether the list they have is still right. */
const touch = (d) => setMeta(d, 'rev', Math.max(meta(d, 'rev') + 1, Date.now()));

/** What is here of each map. `cleared`: tiles saved before then are not taken again. */
export function listTileMaps() {
  return ONLINE_MAPS.map(({ id, name }) => {
    if (!exists(id)) return { id, name, count: 0, bytes: 0, rev: 0, cleared: 0 };
    const d = dbOf(id);
    const { count, bytes } = d.prepare('SELECT COUNT(*) count, COALESCE(SUM(size), 0) bytes FROM tiles INDEXED BY tile_list').get();
    return { id, name, count, bytes, rev: meta(d, 'rev'), cleared: meta(d, 'cleared') };
  });
}

/** Which tiles are here: the head of each (see `TILE_HEAD`), without its picture. */
export function tileIndex(map) {
  if (!exists(known(map))) return Buffer.alloc(0);
  const rows = dbOf(map).prepare('SELECT z, x, y, at FROM tiles INDEXED BY tile_list').all();
  const out = new Uint8Array(rows.length * TILE_HEAD), view = new DataView(out.buffer);
  rows.forEach((t, i) => writeTileHead(view, i * TILE_HEAD, t));
  return Buffer.from(out.buffer);
}

const isPicture = (b) => (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) || (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
  || (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45);

/** Keeps the tiles a browser saved. A newer one here stays; so does a picture when the other says there is none. */
export function addTiles(map, body, now = Date.now()) {
  const { maxzoom } = onlineMap(known(map));
  if (!Buffer.isBuffer(body) || !body.length) throw err('No map tiles');
  let list;
  try { list = unpackTiles(body); } catch { throw err('The map tiles are damaged'); }
  for (const t of list) {
    if (t.z < 0 || t.z > maxzoom || t.x < 0 || t.x >= 2 ** t.z || t.y < 0 || t.y >= 2 ** t.z || !(t.at > 0)) throw err('That is not a tile of this map');
    if (t.data.length > MAX_TILE_BYTES || (t.data.length && !isPicture(t.data))) throw err('A map tile must be a PNG, JPEG or WebP picture');
  }
  mkdirSync(TILES_DIR, { recursive: true });
  const { bavail, bsize } = statfsSync(TILES_DIR);
  if (bavail * bsize - body.length < KEEP_FREE) throw err('Not enough space left for more map tiles', 507);
  const d = dbOf(map), cleared = meta(d, 'cleared');
  const put = d.prepare(`INSERT INTO tiles (z, x, y, at, size, data) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (z, x, y) DO UPDATE SET at = excluded.at, size = excluded.size, data = excluded.data WHERE excluded.at > tiles.at AND (excluded.size > 0 OR tiles.size = 0)`);
  let added = 0;
  d.exec('BEGIN IMMEDIATE');
  try {
    for (const t of list) if (t.at > cleared) added += Number(put.run(t.z, t.x, t.y, Math.min(t.at, now), t.data.length, t.data).changes);
    if (added) touch(d);
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return { added };
}

/** One tile; `data` is empty when the map has no picture there. Null when it is not here. */
export function readTile(map, z, x, y) {
  if (!exists(known(map)) || ![z, x, y].every((n) => /^\d{1,8}$/.test(String(n)))) return null;
  const t = dbOf(map).prepare('SELECT at, data FROM tiles WHERE z = ? AND x = ? AND y = ?').get(Number(z), Number(x), Number(y));
  return t ? { at: t.at, data: Buffer.from(t.data) } : null;
}

/** Several tiles in one answer. Those not here are left out, and so are the last ones once the answer is full: ask for them again. */
export function packedTiles(map, wanted) {
  known(map);
  if (!Array.isArray(wanted) || !wanted.length || wanted.length > MAX_ASKED) throw err(`Ask for 1 to ${MAX_ASKED} tiles`);
  const out = [];
  let size = 0;
  for (const w of wanted) {
    const [z, x, y] = Array.isArray(w) ? w : [];
    const t = readTile(map, z, x, y);
    if (!t) continue;
    if (out.length && size + t.data.length > MAX_PACK_BYTES) break;
    size += t.data.length;
    out.push({ z, x, y, ...t });
  }
  return Buffer.from(packTiles(out));
}

/** Frees the space. What browsers saved until now does not come back; what they save from now on does. */
export function clearTiles(map) {
  if (!exists(known(map))) return { ok: true };
  const rev = meta(dbOf(map), 'rev');
  open.get(map).close();
  open.delete(map);
  for (const end of ['', '-journal']) rmSync(join(TILES_DIR, `${map}.db${end}`), { force: true });
  const d = dbOf(map);
  setMeta(d, 'rev', rev);
  setMeta(d, 'cleared', Date.now());
  touch(d);
  return { ok: true };
}
