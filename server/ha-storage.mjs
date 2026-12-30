// Where the Home Assistant app keeps its data: the app's config folder ("internal") or an SD card / USB drive ("card").
// Runs in ready/ha-start.mjs, the parent of the server, because the server must be stopped to move its database.
// The big files are copied while the server runs; then it stops for the files that changed meanwhile and the database.
// Nothing is deleted at the old place until the server has started from the new one.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, statSync, statfsSync, readdirSync, lstatSync, accessSync, constants, copyFileSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { open, rename, utimes, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

/** Folders under DATA_DIR that hold files. A new one must be added here, or it is left behind by a move. */
export const DATA_DIRS = ['maps', 'manuals', 'library', 'android-app', 'tiles'];
const DB = 'ready.db';
const DB_FILES = [DB, `${DB}-wal`, `${DB}-shm`];
export const CARD_FOLDER = 'ready-planner';
/** Internal folder with a daily copy of the database while the data is on the card: in Home Assistant backups, and the way back if the card dies. */
export const COPY_FOLDER = 'card-copy';
const ID_FILE = 'storage-id';
const SPARE = 200 * 1024 * 1024;
const FAT_MAX = 4 * 1024 ** 3 - 1;
const FILESYSTEMS = ['ext4', 'exfat', 'vfat', 'btrfs', 'xfs', 'f2fs', 'ntfs3'];

const err = (message, code, detail) => Object.assign(new Error(message), { code, detail });
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');

export function space(dir) {
  try { const s = statfsSync(dir); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return { free: null, total: null }; }
}
export const hasData = (dir) => existsSync(join(dir, DB));
export function cardId(dir) { try { return readFileSync(join(dir, ID_FILE), 'utf8').trim() || null; } catch { return null; } }
export function ensureCardId(dir) {
  mkdirSync(dir, { recursive: true });
  const id = cardId(dir) || randomUUID();
  writeSafe(join(dir, ID_FILE), id);
  return id;
}

/** Written beside the target, flushed, then renamed: a power cut leaves the old or the new file, never half of one. */
export function writeSafe(file, text) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  syncPath(tmp);
  renameSync(tmp, file);
  syncPath(dirname(file));
}
function syncPath(p) {
  try { const fd = openSync(p, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); } } catch { /* not every file system can flush a folder */ }
}

export function readState(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { location: 'internal' };
    throw e;
  }
  return { location: 'internal', ...JSON.parse(text) };
}

// ---------------------------------------------------------------- the card

/** Mounts the partition. Returns { fstype }, or throws an error written for the user. */
export function mountCard(device, mountPoint, internalDir) {
  if (!existsSync(device)) throw err('The card chosen in the app’s Configuration tab is not connected.', 'MISSING');
  mkdirSync(mountPoint, { recursive: true });
  const problems = [];
  let fstype = null;
  for (const t of FILESYSTEMS) {
    const fat = t === 'exfat' || t === 'vfat';
    const r = spawnSync('mount', ['-t', t, '-o', `noatime,nosuid,nodev,noexec${fat ? ',umask=0077' : ''}`, device, mountPoint], { encoding: 'utf8' });
    if (r.status === 0) { fstype = t; break; }
    problems.push(`${t}: ${String(r.stderr || r.error?.message || '').trim().split('\n')[0]}`);
  }
  if (!fstype) {
    const detail = `could not mount ${device}: ${problems.join('; ')}`;
    if (problems.some((p) => /permission denied|not permitted/i.test(p))) throw err('Home Assistant did not give Ready access to this device. The disk Home Assistant itself runs on cannot be used.', 'DENIED', detail);
    throw err('Ready could not read this card. In the app’s Configuration tab, choose the partition (its name usually ends in “part1” or “p1”), not the whole card. If that does not help, format the card as ext4 or exFAT on a computer.', 'UNREADABLE', detail);
  }
  try {
    if (statSync(mountPoint).dev === statSync(internalDir).dev) throw err('That is the disk Home Assistant already uses, so moving there would not free any space. Choose another card.', 'SAME_DISK');
    try {
      accessSync(mountPoint, constants.W_OK);
      const probe = join(mountPoint, `.ready-test-${process.pid}`);
      writeFileSync(probe, 'ok');
      rmSync(probe, { force: true });
    } catch { throw err('The card cannot be written to. Check its lock switch, and that it is not full or damaged.', 'READ_ONLY'); }
  } catch (e) { unmountCard(mountPoint); throw e; }
  return { fstype };
}
export function unmountCard(mountPoint) {
  if (spawnSync('umount', [mountPoint], { stdio: 'ignore' }).status !== 0) spawnSync('umount', ['-l', mountPoint], { stdio: 'ignore' });
}
/** Changes when the card is taken out, even if it is put back (its device file is then a new one). */
export function deviceMark(device) { try { const s = statSync(device); return `${s.rdev}:${s.ino}`; } catch { return null; } }

// ---------------------------------------------------------------- copying

/** Files to move, as { rel, size, mtimeMs }. Without `all`, downloads and uploads that are still arriving are left out. */
export function listFiles(dir, all = true) {
  const out = [];
  const walk = (rel) => {
    let names;
    try { names = readdirSync(join(dir, rel)); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    for (const n of names) {
      const r = join(rel, n);
      let s;
      try { s = lstatSync(join(dir, r)); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      if (s.isDirectory()) walk(r);
      else if (s.isFile() && !n.endsWith('.copying') && (all || !n.endsWith('.part') || Date.now() - s.mtimeMs > 60_000)) out.push({ rel: r, size: s.size, mtimeMs: s.mtimeMs });
    }
  };
  for (const d of DATA_DIRS) walk(d);
  return out;
}
export function dataSize(dir) {
  let n = 0;
  for (const f of listFiles(dir)) n += f.size;
  for (const f of DB_FILES) { try { n += statSync(join(dir, f)).size; } catch { /* not there */ } }
  return n;
}
// Is the file already there? `copied` knows the exact time of what this move copied; for a move that goes on after a restart
// the time on the copy has to do, and FAT keeps that to 2 seconds.
const same = (f, dst, copied) => {
  try {
    const s = statSync(join(dst, f.rel));
    if (s.size !== f.size) return false;
    return copied?.has(f.rel) ? copied.get(f.rel) === f.mtimeMs : Math.abs(s.mtimeMs - f.mtimeMs) <= 2100;
  } catch { return false; }
};

/** Copies one file through a `.copying` name, so that a file with its real name is always complete. */
async function copyFile(from, to, { mtimeMs, onBytes, signal }) {
  mkdirSync(dirname(to), { recursive: true });
  const tmp = `${to}.copying`;
  const src = await open(from, 'r');
  try {
    const out = await open(tmp, 'w', 0o600);
    let total = 0;
    try {
      const buf = Buffer.allocUnsafe(1024 * 1024);
      let unsynced = 0;
      for (;;) {
        signal?.throwIfAborted();
        const { bytesRead } = await src.read(buf, 0, buf.length, null);
        if (!bytesRead) break;
        let off = 0;
        while (off < bytesRead) off += (await out.write(buf, off, bytesRead - off)).bytesWritten;
        total += bytesRead;
        // Flushed as it goes: progress then shows what is really on the card, and memory does not fill up.
        if ((unsynced += bytesRead) >= 64 * 1024 * 1024) { await out.datasync(); unsynced = 0; }
        onBytes?.(bytesRead);
      }
      await out.sync();
    } finally { await out.close(); }
    if (statSync(tmp).size !== total) throw err('A copied file does not have the right size. The card may be damaged.');
    if (mtimeMs != null) await utimes(tmp, new Date(mtimeMs), new Date(mtimeMs));
    await rename(tmp, to);
  } finally { await src.close(); }
}

/** Throws when the data does not fit in `dst`. */
export function checkFits(src, dst, fstype) {
  const files = listFiles(src);
  const big = fstype === 'vfat' && files.find((f) => f.size > FAT_MAX);
  let dbSize = 0;
  for (const f of DB_FILES) { try { dbSize += statSync(join(src, f)).size; } catch { /* not there */ } }
  if (big || (fstype === 'vfat' && dbSize > FAT_MAX)) throw err(`The card is formatted as FAT32, which cannot hold files over 4 GB (${big ? big.rel : 'the database'}). Format it as ext4 or exFAT on a computer first.`, 'FAT32');
  const need = files.reduce((n, f) => n + (same(f, dst) ? 0 : f.size), 0) + dbSize;
  const { free } = space(dst);
  if (free != null && need + SPARE > free) throw err(`Not enough free space there: ${(need / 1e9).toFixed(1)} GB to move, ${(free / 1e9).toFixed(1)} GB free.`, 'SPACE');
}

/** Makes the folders of `dst` like those of `src`. `final`: the server is stopped, so take everything and remove what is gone. `copied` is a Map shared by the two passes. */
export async function mirror(src, dst, { final, progress, signal, copied = new Map() }) {
  const files = listFiles(src, final);
  progress.total = files.reduce((n, f) => n + f.size, 0);
  progress.copied = 0;
  for (const f of files) {
    signal?.throwIfAborted();
    if (same(f, dst, copied)) { progress.copied += f.size; continue; }
    const before = progress.copied;
    try {
      await copyFile(join(src, f.rel), join(dst, f.rel), { mtimeMs: f.mtimeMs, signal, onBytes: (n) => { progress.copied += n; } });
      copied.set(f.rel, f.mtimeMs);
    } catch (e) {
      // Deleted in Ready while it was being copied.
      if (final || e.code !== 'ENOENT' || existsSync(join(src, f.rel))) throw e;
      progress.copied = before + f.size;
    }
  }
  if (!final) return;
  const keep = new Set(files.map((f) => f.rel));
  for (const f of listFiles(dst)) if (!keep.has(f.rel)) rmSync(join(dst, f.rel), { force: true });
  for (const d of DATA_DIRS) {
    if (existsSync(join(dst, d))) for (const n of readdirSync(join(dst, d))) if (n.endsWith('.copying')) rmSync(join(dst, d, n), { force: true });
  }
}

/** With the server stopped: folds the write-ahead log into the database, copies it and checks the copy. */
export async function copyDatabase(src, dst, { progress, signal } = {}) {
  const from = join(src, DB);
  const db = new DatabaseSync(from);
  try {
    const r = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    if (r?.busy) throw err('The database is still in use');
  } finally { db.close(); }
  if (progress) { progress.total = statSync(from).size; progress.copied = 0; }
  const to = join(dst, `${DB}.new`);
  await copyFile(from, to, { signal, onBytes: (n) => { if (progress) progress.copied += n; } });
  checkDatabase(to);
  for (const f of DB_FILES.slice(1)) rmSync(join(dst, f), { force: true });
  renameSync(to, join(dst, DB));
  syncPath(dst);
}
function checkDatabase(file) {
  const db = new DatabaseSync(file);
  let ok;
  try { ok = Object.values(db.prepare('PRAGMA quick_check(1)').get())[0]; } finally { db.close(); }
  for (const s of ['-wal', '-shm']) rmSync(file + s, { force: true });
  if (ok !== 'ok') throw err('The copy of the database is damaged. The card may be faulty.');
}

/** Deletes Ready's own data (and nothing else) from a place it no longer uses. */
export async function clearData(dir) {
  for (const n of [...DB_FILES, `${DB}.new`, `${DB}.new.copying`]) await rm(join(dir, n), { force: true });
  for (const n of DATA_DIRS) await rm(join(dir, n), { recursive: true, force: true });
}

/** Puts data already at the place in a dated folder beside it instead of overwriting it. */
export function setAside(dir) {
  const to = join(dir, `set-aside-${stamp()}`);
  mkdirSync(to, { recursive: true });
  for (const n of [...DB_FILES, ...DATA_DIRS]) if (existsSync(join(dir, n))) renameSync(join(dir, n), join(to, n));
  return to;
}

// ---------------------------------------------------------------- the internal copy of the database

export const copyFileOf = (internal) => join(internal, COPY_FOLDER, DB);
export function copyTime(internal) { try { return statSync(copyFileOf(internal)).mtimeMs; } catch { return null; } }

/** After a move to the card: the old database becomes the first internal copy. */
export function keepAsCopy(internal) {
  if (!hasData(internal)) return;
  mkdirSync(join(internal, COPY_FOLDER), { recursive: true });
  renameSync(join(internal, DB), copyFileOf(internal));
  for (const f of DB_FILES.slice(1)) rmSync(join(internal, f), { force: true });
}

export const dropCopy = (internal) => rm(join(internal, COPY_FOLDER), { recursive: true, force: true });

/** Makes a fresh internal copy while the server runs. Slow for a large vault, so ha-start.mjs runs it in its own process. */
export function makeCopy(cardDir, internal) {
  const size = statSync(join(cardDir, DB)).size;
  const { free } = space(internal);
  if (free != null && size + SPARE > free) throw err('Not enough free internal space for the daily copy of your plan');
  mkdirSync(join(internal, COPY_FOLDER), { recursive: true });
  const tmp = `${copyFileOf(internal)}.new`;
  rmSync(tmp, { force: true });
  const db = new DatabaseSync(join(cardDir, DB));
  try { db.exec('PRAGMA busy_timeout = 10000'); db.prepare('VACUUM INTO ?').run(tmp); } finally { db.close(); }
  syncPath(tmp);
  renameSync(tmp, copyFileOf(internal));
}

/** The card is gone: go on from the internal copy. */
export function restoreCopy(internal) {
  if (!existsSync(copyFileOf(internal))) throw err('There is no internal copy of the plan');
  if (hasData(internal)) setAside(internal);
  const tmp = join(internal, `${DB}.new`);
  copyFileSync(copyFileOf(internal), tmp);
  checkDatabase(tmp);
  syncPath(tmp);
  renameSync(tmp, join(internal, DB));
}

// `node ha-storage.mjs copy <card folder> <internal folder>`
if (process.argv[1]?.endsWith('ha-storage.mjs') && process.argv[2] === 'copy') makeCopy(process.argv[3], process.argv[4]);
