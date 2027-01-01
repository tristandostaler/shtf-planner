import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-apk-'));
const { openDb } = await import('../server/db.mjs');
openDb();
const app = await import('../server/android-app.mjs');
const crud = await import('../server/crud.mjs');
const { addPhoto } = await import('../server/photos.mjs');

const APK = Buffer.concat([Buffer.from('PK'), Buffer.alloc(200_000, 7)]);
const release = (tag, data, digest = `sha256:${createHash('sha256').update(data).digest('hex')}`) => ({ tag_name: tag, assets: [{ name: 'notes.txt' }, { name: `Ready-${tag}.apk`, size: data.length, digest, browser_download_url: 'https://github.com/x.apk' }] });
let asked = 0;
const serve = (rel, data) => { app.net.latest = async () => rel; app.net.file = async () => { asked++; return { status: 200, res: Readable.from([data.subarray(0, 1000), data.subarray(1000)]) }; }; };

test('the app is fetched once, checked, and replaced only by a complete newer one', async () => {
  assert.equal(app.status().ready, false);
  assert.equal(app.apk(), null);
  serve(release('v1.69', APK), APK);
  await app.fetchLatest();
  assert.deepEqual([app.status().ready, app.status().version, app.status().size, app.status().error], [true, '1.69', APK.length, '']);
  assert.ok(readFileSync(app.apk().path).equals(APK));
  await app.fetchLatest();
  assert.equal(asked, 1, 'not again when it is the same');

  const newer = Buffer.concat([APK, Buffer.from('x')]);
  serve(release('v1.70', newer, `sha256:${'0'.repeat(64)}`), newer);
  await app.fetchLatest();
  assert.match(app.status().error, /damaged/);
  assert.equal(app.status().version, '1.69');
  assert.ok(readFileSync(app.apk().path).equals(APK));
  serve({ ...release('v1.70', newer), assets: [{ name: 'a.apk', browser_download_url: 'x' }] }, newer);
  await app.fetchLatest();
  assert.match(app.status().error, /checksum/);
  serve(release('v1.70', newer), newer);
  await app.fetchLatest();
  assert.deepEqual([app.status().version, app.status().error], ['1.70', '']);
  assert.match(app.page(app.apk(), 'http://1.2.3.4:8787"><script>'), /&#34;&#62;&#60;script/);
});

test('a server gets the app by itself, tries again after a failure, and takes a newer one', async () => {
  const until = async (ok) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok()); };
  const fast = { first: 1, every: 20, retry: [5], recent: 0 };
  rmSync(join(process.env.DATA_DIR, 'android-app'), { recursive: true });
  let looks = 0;
  app.net.latest = async () => { looks++; throw new Error('no internet'); };
  const stop = app.startRefresh(fast);
  await until(() => looks >= 2);
  assert.deepEqual([app.status().auto, app.status().ready, app.status().error], [true, false, 'no internet']);
  serve(release('v2.0', APK), APK);
  await until(() => app.status().version === '2.0');
  const newer = Buffer.concat([APK, Buffer.from('newer')]);
  serve(release('v2.1', newer), newer);
  await until(() => app.status().version === '2.1');
  assert.ok(readFileSync(app.apk().path).equals(newer));
  app.net.latest = async () => { looks++; throw new Error('no internet'); };
  await until(() => app.status().error);
  assert.equal(app.status().version, '2.1', 'the copy stays without internet');
  stop();
  await app.fetchLatest();

  serve(release('v2.1', newer), newer);
  await app.fetchLatest();
  looks = 0;
  app.net.latest = async () => { looks++; return release('v2.1', newer); };
  const stopAgain = app.startRefresh({ ...fast, recent: 60_000 });
  await new Promise((r) => setTimeout(r, 60));
  stopAgain();
  assert.equal(looks, 0, 'a restart soon after a look does not ask again');
});

test('a new record that several phones bring is created once', () => {
  const ctx = { source: 'user', batch: 'batch-from-a-phone' };
  const a = crud.createOnce('inventory', { name: 'Rope', category: 'Tools' }, ctx);
  crud.update('inventory', a.id, { qty: 9 });
  const b = crud.createOnce('inventory', { name: 'Rope, as the other phone has it', category: 'Tools' }, ctx);
  assert.deepEqual([b.id, b.name, b.qty], [a.id, 'Rope', 9]);
  assert.notEqual(crud.createOnce('tasks', { title: 'Same batch, other collection' }, ctx).id, undefined);
  crud.remove('inventory', a.id);
  assert.throws(() => crud.createOnce('inventory', { name: 'Rope', category: 'Tools' }, ctx), (e) => e.status === 410);
  assert.equal(crud.list('inventory', { search: 'Rope' }).length, 0);
});

test('the same picture is one photo', () => {
  const png = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, n)]);
  assert.equal(addPhoto(png(1)).id, addPhoto(png(1)).id);
  assert.notEqual(addPhoto(png(1)).id, addPhoto(png(2)).id);
});

test('over HTTP: the app without the passcode, everything else with it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ready-apk-http-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, DATA_DIR: dir, PORT: String(port), HOST: '127.0.0.1', APP_PASSCODE: 'open-sesame', GDRIVE_SYNC: '0', HA_SYNC: '0', ALERTS_SYNC: '0', APP_SYNC: '0' }, stdio: 'ignore' });
  after(() => p.kill());
  const at = (path, o) => fetch(`http://127.0.0.1:${port}${path}`, o);
  for (let i = 0; i < 100; i++) { try { await at('/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  assert.equal((await at('/get-app/Ready-1.apk')).headers.get('content-type')?.includes('android'), false, 'nothing until somebody fetched it');
  mkdirSync(join(dir, 'android-app'));
  writeFileSync(join(dir, 'android-app', 'Ready.apk'), APK);
  writeFileSync(join(dir, 'android-app', 'info.json'), JSON.stringify({ version: '1.69', size: APK.length, sha256: 'x', checked_at: new Date().toISOString() }));
  const page = await (await at('/get-app')).text();
  assert.match(page, /get-app\/Ready-1\.69\.apk/);
  assert.match(page, new RegExp(`http://127.0.0.1:${port}`));
  const file = await at('/get-app/Ready-1.69.apk');
  assert.match(file.headers.get('content-disposition'), /Ready-1\.69\.apk/);
  assert.ok(Buffer.from(await file.arrayBuffer()).equals(APK));
  const part = await at('/get-app/Ready-1.69.apk', { headers: { range: 'bytes=10-19' } });
  assert.deepEqual([part.status, (await part.arrayBuffer()).byteLength], [206, 10]);
  for (const path of ['/api/android-app', '/api/standin', '/api/bootstrap']) assert.equal((await at(path)).status, 401, path);

  const cookie = (await at('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"passcode":"open-sesame"}' })).headers.get('set-cookie').split(';')[0];
  const json = async (path, o = {}) => (await at(path, { ...o, headers: { cookie, 'content-type': 'application/json', ...o.headers } })).json();
  const { key } = await json('/api/standin');
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal((await json('/api/standin')).key, key);
  const boot = await json('/api/bootstrap');
  assert.ok(Math.abs(boot.at - Date.now()) < 60_000);
  assert.ok(!JSON.stringify(boot).includes(key));
  assert.ok(!(await (await at('/api/export', { headers: { cookie } })).text()).includes(key), 'not in the backup');
  const once = () => json('/api/c/tasks', { method: 'POST', headers: { 'x-batch': 'phone-batch-1', 'x-create-once': '1' }, body: '{"title":"Fill the cans"}' });
  assert.equal((await once()).id, (await once()).id);
});
