// Chunked uploads, shared by the maps and the library. Large files are sent in pieces, so a proxy in front of Ready
// (Home Assistant ingress, nginx, Cloudflare…) never sees one huge request body: those often refuse anything over
// ~100 MB with "413 Content Too Large".
import { createWriteStream, mkdirSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

export const MAX_CHUNK_BYTES = 64 * 1024 * 1024;
const STALE_MS = 6 * 60 * 60 * 1000;
const err = (message, status = 400) => Object.assign(new Error(message), { status });

/**
 * Uploads into `dir`. `open({ name, size })` checks a new upload and may return details to keep (it throws to refuse);
 * `done({ tmp, name, size, info })` takes the complete file over and returns what the client gets.
 */
export function chunkedUploads({ dir, open, done }) {
  const uploads = new Map(); // id -> { tmp, name, info, size, received, touched, busy }

  function dropStale() {
    const now = Date.now();
    for (const [id, u] of uploads) if (!u.busy && now - u.touched > STALE_MS) { rmSync(u.tmp, { force: true }); uploads.delete(id); }
    // Pieces left behind by a restart
    try {
      const live = new Set([...uploads.values()].map((u) => u.tmp));
      for (const f of readdirSync(dir)) {
        if (!/^upload-.*\.part$/.test(f)) continue;
        const p = join(dir, f);
        try { if (!live.has(p) && now - statSync(p).mtimeMs > STALE_MS) rmSync(p, { force: true }); } catch {}
      }
    } catch {}
  }

  function upload(id) {
    const u = uploads.get(String(id));
    if (!u) throw err('That upload is no longer open. Start it again.', 404);
    return u;
  }

  return {
    /** Opens a chunked upload of a file of `size` bytes. Returns { id, received, size }. */
    startUpload({ name, size }) {
      const declared = Number(size);
      if (!Number.isInteger(declared) || declared <= 0) throw err('Give the file size in bytes');
      const info = open({ name: String(name), size: declared });
      mkdirSync(dir, { recursive: true });
      dropStale();
      const id = randomBytes(12).toString('hex');
      const tmp = join(dir, `upload-${id}.part`);
      writeFileSync(tmp, '', { mode: 0o600 });
      uploads.set(id, { tmp, name: String(name), info, size: declared, received: 0, touched: Date.now(), busy: false });
      return { id, received: 0, size: declared };
    },

    uploadStatus(id) {
      const u = upload(id);
      return { id: String(id), received: u.received, size: u.size };
    },

    /** Appends one piece. offset must equal the bytes received so far; a failed piece is rolled back. */
    async writeChunk(id, offset, stream, { declared = 0 } = {}) {
      const u = upload(id);
      if (u.busy) throw err('A piece of this upload is still arriving', 409);
      if (Number(offset) !== u.received) throw err(`Expected the piece at byte ${u.received}`, 409);
      if (declared > MAX_CHUNK_BYTES) throw err('That piece is too large', 413);
      u.busy = true;
      const w = createWriteStream(u.tmp, { flags: 'a' });
      let n = 0;
      try {
        for await (const c of stream) {
          n += c.length;
          if (n > MAX_CHUNK_BYTES) throw err('That piece is too large', 413);
          if (u.received + n > u.size) throw err('More data than the file size given', 400);
          if (!w.write(c)) await once(w, 'drain');
        }
        if (declared && n !== declared) throw err('The piece was cut off. Try again.');
        await new Promise((resolve, reject) => w.end((e) => (e ? reject(e) : resolve())));
        u.received += n;
        return { id: String(id), received: u.received, size: u.size };
      } catch (e) {
        await new Promise((r) => { if (w.closed) r(); else { w.once('close', r); w.destroy(); } });
        try { truncateSync(u.tmp, u.received); } catch {}
        throw e;
      } finally {
        u.busy = false;
        u.touched = Date.now();
      }
    },

    /** Hands the complete file over. */
    finishUpload(id) {
      const u = upload(id);
      if (u.busy) throw err('A piece of this upload is still arriving', 409);
      if (u.received !== u.size) throw err(`The upload is incomplete (${u.received} of ${u.size} bytes)`);
      uploads.delete(String(id));
      return done({ tmp: u.tmp, name: u.name, size: u.size, info: u.info });
    },

    abortUpload(id) {
      const u = uploads.get(String(id));
      if (u) { uploads.delete(String(id)); if (!u.busy) rmSync(u.tmp, { force: true }); }
      return { ok: true };
    },
  };
}
