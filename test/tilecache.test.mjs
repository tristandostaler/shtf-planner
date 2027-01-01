// The online maps' tiles that browsers saved, kept on the server for the phones.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packTiles, unpackTiles, readTileHead, TILE_HEAD } from '../shared/maptiles.mjs';

const PORT = 18_000 + Math.floor(Math.random() * 2000);
const url = `http://127.0.0.1:${PORT}/api/tiles`;
const picture = (n, size = 40) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(size, n)]);
const none = Buffer.alloc(0);
let server;
before(async () => {
  server = spawn(process.execPath, ['server/index.mjs'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(join(tmpdir(), 'ready-tiles-')), APP_PASSCODE: '', APP_SYNC: '0' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('The server did not start');
});
after(() => server?.kill());

const put = (map, tiles) => fetch(`${url}/${map}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.isBuffer(tiles) ? tiles : packTiles(tiles) });
const of = async (map) => (await (await fetch(url)).json()).find((m) => m.id === map);
const get = async (map, tiles) => unpackTiles(new Uint8Array(await (await fetch(`${url}/${map}/get`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tiles }) })).arrayBuffer()));

test('the packed form, byte by byte (the Android app has the same case)', () => {
  const b = packTiles([{ z: 13, x: 2421, y: 2930, at: 1_700_000_000_000, data: Uint8Array.of(1, 2, 3) }]);
  assert.equal(Buffer.from(b).toString('hex'), '0000000d0000097500000b720000018bcfe5680000000003010203');
  assert.deepEqual(unpackTiles(b).map((t) => [t.z, t.x, t.y, t.at, [...t.data]]), [[13, 2421, 2930, 1_700_000_000_000, [1, 2, 3]]]);
  assert.throws(() => unpackTiles(b.subarray(0, 25)));
  assert.throws(() => unpackTiles(b.subarray(0, 10)));
});

test('what a browser saved is there for the phones', async () => {
  assert.deepEqual(await of('online'), { id: 'online', name: 'Street map', count: 0, bytes: 0, rev: 0, cleared: 0 });
  const r = await put('online', [{ z: 1, x: 0, y: 1, at: 1000, data: picture(1) }, { z: 2, x: 3, y: 3, at: 2000, data: none }]);
  assert.deepEqual(await r.json(), { added: 2 });
  const m = await of('online');
  assert.deepEqual([m.count, m.bytes, (await of('esri-satellite')).count], [2, 44, 0]);
  const index = new DataView(await (await fetch(`${url}/online/index`)).arrayBuffer());
  assert.equal(index.byteLength, 2 * TILE_HEAD);
  assert.deepEqual(readTileHead(index, TILE_HEAD), { z: 2, x: 3, y: 3, at: 2000 });
  const one = await fetch(`${url}/online/1/0/1`);
  assert.equal(one.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await one.arrayBuffer()), picture(1));
  assert.equal((await fetch(`${url}/online/2/3/3`)).status, 204);
  assert.equal((await fetch(`${url}/online/2/0/0`)).status, 404);
  assert.deepEqual((await get('online', [[1, 0, 1], [2, 0, 0], [2, 3, 3]])).map((t) => [t.z, t.at, t.data.length]), [[1, 1000, 44], [2, 2000, 0]]);
});

test('the newest tile stays, and "no picture" never replaces one', async () => {
  const before = (await of('online')).rev;
  assert.deepEqual(await (await put('online', [{ z: 1, x: 0, y: 1, at: 500, data: picture(2) }, { z: 1, x: 0, y: 1, at: 9000, data: none }])).json(), { added: 0 });
  assert.equal((await of('online')).rev, before);
  await put('online', [{ z: 1, x: 0, y: 1, at: 3000, data: picture(3) }]);
  assert.ok((await of('online')).rev > before);
  assert.equal((await get('online', [[1, 0, 1]]))[0].data[10], 3);
  // A browser whose clock is ahead cannot keep a tile from ever being replaced.
  await put('online', [{ z: 0, x: 0, y: 0, at: Date.now() + 1e10, data: picture(1) }]);
  assert.ok((await get('online', [[0, 0, 0]]))[0].at <= Date.now());
});

test('anything else is refused', async () => {
  const good = { z: 1, x: 0, y: 0, at: 1, data: picture(1) };
  assert.equal((await put('nowhere', [good])).status, 404);
  assert.equal((await put('..%2fready', [good])).status, 404);
  for (const bad of [{ ...good, x: 2 }, { ...good, z: 20 }, { ...good, y: -1 }, { ...good, data: Buffer.from('<script>') }]) assert.equal((await put('online', [bad])).status, 400);
  assert.equal((await put('online', Buffer.from('short'))).status, 400);
  assert.equal((await fetch(`${url}/online/get`, { method: 'POST' })).status, 400);
  assert.equal((await of('online')).count, 3);
});

test('a full answer leaves the rest for the next one', async () => {
  const big = (x) => ({ z: 5, x, y: 0, at: 5, data: picture(x, 900_000) });
  for (let i = 0; i < 12; i += 4) assert.equal((await put('opentopo', [0, 1, 2, 3].map((k) => big(i + k)))).status, 200);
  const all = Array.from({ length: 12 }, (_, x) => [5, x, 0]);
  const first = await get('opentopo', all);
  assert.ok(first.length > 0 && first.length < 12);
  assert.equal((await get('opentopo', all.slice(first.length))).length, 12 - first.length);
});

test('clearing frees the space, and older tiles do not come back', async () => {
  const { rev } = await of('online');
  assert.equal((await fetch(`${url}/online`, { method: 'DELETE' })).status, 200);
  const m = await of('online');
  assert.ok(m.count === 0 && m.rev > rev && m.cleared > 0);
  assert.deepEqual(await (await put('online', [{ z: 1, x: 0, y: 1, at: m.cleared - 1, data: picture(1) }])).json(), { added: 0 });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(await (await put('online', [{ z: 1, x: 0, y: 1, at: Date.now(), data: picture(1) }])).json(), { added: 1 });
});
