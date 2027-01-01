// Moving the Home Assistant app's data to an SD card and back, through ready/ha-start.mjs. `mount` and `umount` are stand-ins
// that link a folder in place, because a real mount needs root.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, copyFileSync, renameSync, rmSync, readdirSync, chmodSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import * as st from '../server/ha-storage.mjs';

const root = new URL('..', import.meta.url).pathname;
const children = new Set();
after(() => { for (const c of children) c.kill('SIGKILL'); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
async function until(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    let v; try { v = await fn(); } catch { /* not yet */ }
    if (v) return v;
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

async function setup() {
  const base = mkdtempSync(join(tmpdir(), 'ready-ha-'));
  const p = (...x) => join(base, ...x);
  for (const d of ['app', 'bin', 'config', 'data', 'card']) mkdirSync(p(d));
  copyFileSync(join(root, 'ready/ha-start.mjs'), p('app/ha-start.mjs'));
  writeFileSync(p('app/package.json'), '{"type":"module"}');
  symlinkSync(join(root, 'server'), p('app/server'));
  // mount -t <type> -o <options> <device> <folder>: only exFAT "works"; the device file names the folder that is the card.
  writeFileSync(p('bin/mount'), '#!/bin/sh\n[ "$2" = exfat ] || { echo "Invalid argument" >&2; exit 1; }\nrmdir "$6" && ln -s "$(cat "$5")" "$6"\n');
  writeFileSync(p('bin/umount'), '#!/bin/sh\nfor f; do :; done\nrm "$f" && mkdir "$f"\n');
  for (const f of ['mount', 'umount']) chmodSync(p('bin', f), 0o755);
  writeFileSync(p('sdcard'), p('card'));
  writeFileSync(p('data/options.json'), JSON.stringify({ sd_card: p('sdcard') }));
  const [port, ingress] = [await freePort(), await freePort()];
  const url = `http://127.0.0.1:${ingress}`;
  let child, log = '';
  const h = {
    p, url,
    start() {
      child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(FAKE_DISK)}`, 'ha-start.mjs'], {
        cwd: p('app'),
        env: { ...process.env, PATH: `${p('bin')}:${process.env.PATH}`, HA_OPTIONS_FILE: p('data/options.json'), HA_CONFIG_DIR: p('config'), HA_DATA_DIR: p('data'), HA_CARD_MOUNT: p('mnt'), HA_CARD_RETRY_MS: '600',
          PORT: String(port), INGRESS_PORT: String(ingress), INGRESS_PROXY_IP: '127.0.0.1', GDRIVE_SYNC: '0', HA_SYNC: '0', ALERTS_SYNC: '0', APP_SYNC: '0', NODE_TEST_CONTEXT: '' },
      });
      children.add(child);
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; });
      return child;
    },
    async stop() { const c = child; const gone = new Promise((r) => c.once('exit', r)); c.kill('SIGTERM'); await gone; children.delete(c); if (existsSync(p('mnt'))) rmSync(p('mnt'), { recursive: true }); },
    log: () => log,
    async api(path, body) {
      const r = await fetch(`${url}/api${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
      const json = await r.json();
      if (!r.ok) throw Object.assign(new Error(json.error), { code: json.code, status: r.status });
      return json;
    },
    settled: (place) => until(async () => { const s = await h.api('/storage'); if (s.error) assert.fail(s.error); return s.location === place && !s.move && !existsSync(join(place === 'card' ? p('config') : p('card/ready-planner'), 'maps')) && s; }, `data on ${place}\n${log}`),
  };
  return h;
}
// The stand-in card is on the same disk as everything else; the app refuses that, so its device number is changed.
const FAKE_DISK = `import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';const o=fs.statSync;fs.statSync=(p,...a)=>{const s=o(p,...a);if(String(p).endsWith('/mnt'))s.dev+=1;return s};syncBuiltinESMExports();`;
const supplies = async (h) => (await h.api('/c/inventory')).map((r) => r.name);

test('moves everything to the card and back, and survives the card being taken out', async () => {
  const h = await setup();
  const { p } = h;
  h.start();
  await until(() => h.api('/health'), 'the server');
  await h.api('/c/inventory', { name: 'Water barrel' });
  for (const [f, size] of [['maps/1.mbtiles', 3e6], ['library/2.zim', 5e6], ['manuals/3.pdf', 1000]]) { mkdirSync(join(p('config', f), '..'), { recursive: true }); writeFileSync(p('config', f), Buffer.alloc(size, f)); }

  let s = await h.api('/storage');
  assert.equal(s.location, 'internal');
  assert.equal(s.card.state, 'ready');
  assert.ok(s.used > 8e6);
  await h.api('/storage/move', { to: 'card' });
  s = await h.settled('card');
  assert.deepEqual(await supplies(h), ['Water barrel']);
  assert.deepEqual(readFileSync(p('card/ready-planner/library/2.zim')), Buffer.alloc(5e6, 'library/2.zim'));
  assert.ok(!existsSync(p('config/ready.db')) && !existsSync(p('config/library')), 'internal space is free again');
  assert.ok(existsSync(p('config/card-copy/ready.db')), 'a copy of the plan stays inside');
  assert.ok(s.copyAt);

  await h.api('/c/inventory', { name: 'Rice' });
  await h.stop();
  h.start();
  await until(() => h.api('/health'), 'the server on the card');
  assert.deepEqual((await supplies(h)).sort(), ['Rice', 'Water barrel']);

  // Out: a page instead of an empty plan. In again: it goes on.
  renameSync(p('sdcard'), p('out'));
  const html = await until(async () => { const t = await (await fetch(h.url)).text(); return t.includes('cannot find its SD card') && t; }, 'the page', 15000);
  assert.match(html, /Continue with that copy/);
  await assert.rejects(h.api('/bootstrap'), { status: 503, code: 'STORAGE' });
  assert.ok(!existsSync(p('config/ready.db')));
  renameSync(p('out'), p('sdcard'));
  await until(() => h.api('/health'), 'the server again');
  assert.equal((await supplies(h)).length, 2);

  await h.api('/storage/move', { to: 'internal' });
  await h.settled('internal');
  assert.equal((await supplies(h)).length, 2);
  assert.ok(existsSync(p('config/library/2.zim')) && existsSync(p('config/ready.db')));
  assert.ok(!existsSync(p('card/ready-planner/ready.db')) && !existsSync(p('config/card-copy')));
  await h.stop();
});

test('starts from the internal copy when the card is lost, then finds the data on the card', async () => {
  const h = await setup();
  const { p } = h;
  h.start();
  await until(() => h.api('/health'), 'the server');
  await h.api('/c/inventory', { name: 'Radio' });
  await h.api('/storage/move', { to: 'card' });
  await h.settled('card');
  await h.api('/c/inventory', { name: 'Only on the card' });
  await h.stop();
  renameSync(p('sdcard'), p('out'));
  h.start();
  await until(async () => (await (await fetch(h.url)).text()).includes('Continue with that copy'), 'the page');
  assert.equal((await fetch(h.url, { method: 'POST' })).status, 200, 'without the header nothing happens');
  assert.ok(!existsSync(p('config/ready.db')));
  assert.equal((await fetch(h.url, { method: 'POST', headers: { 'x-ready-storage': 'use-copy' } })).status, 200);
  await until(() => h.api('/health'), 'the server');
  assert.deepEqual(await supplies(h), ['Radio']);

  renameSync(p('out'), p('sdcard'));
  await until(async () => (await h.api('/storage')).card.hasData, 'the card');
  await assert.rejects(h.api('/storage/move', { to: 'card' }), { code: 'HAS_DATA' });
  await h.api('/storage/use', {});
  await until(async () => (await h.api('/storage')).location === 'card', 'the card in use');
  assert.equal((await supplies(h)).length, 2);
  assert.ok(readdirSync(p('config')).some((n) => n.startsWith('set-aside-')));
  await h.stop();
});

test('goes on with a move that a restart interrupted', async () => {
  const h = await setup();
  const { p } = h;
  h.start();
  await until(() => h.api('/health'), 'the server');
  await h.stop();
  mkdirSync(p('config/library'));
  writeFileSync(p('config/library/1.zim'), 'archive');
  mkdirSync(p('card/ready-planner'));
  writeFileSync(p('card/ready-planner/storage-id'), 'abc');
  writeFileSync(p('data/storage.json'), JSON.stringify({ location: 'internal', pending: { to: 'card', cardId: 'abc' } }));
  h.start();
  await h.settled('card');
  assert.equal(readFileSync(p('card/ready-planner/library/1.zim'), 'utf8'), 'archive');
  await h.stop();
});

test('the second pass takes changed files, leaves out deleted ones, and copies nothing twice', async () => {
  const [a, b] = [0, 1].map(() => mkdtempSync(join(tmpdir(), 'ready-mirror-')));
  mkdirSync(join(a, 'library'));
  const f = (n) => join(a, 'library', n);
  for (const n of ['1.zim', '2.idx', '3.pdf']) writeFileSync(f(n), 'old');
  writeFileSync(f('download-4.part'), 'half');
  const copied = new Map();
  await st.mirror(a, b, { final: false, progress: {}, copied });
  assert.deepEqual(readdirSync(join(b, 'library')).sort(), ['1.zim', '2.idx', '3.pdf']);
  writeFileSync(f('2.idx'), 'new'); // same size, moments later
  utimesSync(f('2.idx'), new Date(), new Date(copied.get('library/2.idx') + 500));
  rmSync(f('3.pdf'));
  await st.mirror(a, b, { final: true, progress: {}, copied });
  assert.deepEqual(readdirSync(join(b, 'library')).sort(), ['1.zim', '2.idx', 'download-4.part']);
  assert.equal(readFileSync(join(b, 'library/2.idx'), 'utf8'), 'new');
});

test('refuses what cannot fit', () => {
  const [a, b] = [0, 1].map(() => mkdtempSync(join(tmpdir(), 'ready-fit-')));
  mkdirSync(join(a, 'library'));
  new DatabaseSync(join(a, 'ready.db')).close();
  writeFileSync(join(a, 'library/1.zim'), '');
  st.checkFits(a, b, 'vfat');
  // A sparse file: 5 GB without using the space.
  const { ftruncateSync, openSync, closeSync } = process.getBuiltinModule('node:fs');
  const fd = openSync(join(a, 'library/1.zim'), 'r+'); ftruncateSync(fd, 5 * 1024 ** 3); closeSync(fd);
  assert.throws(() => st.checkFits(a, b, 'vfat'), { code: 'FAT32' });
});
