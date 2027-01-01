// Looking inside a library item before downloading it: only the pieces needed are fetched, and nothing is kept.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { buildZim, buildEpub, sampleZim, png } from './lib/archives.mjs';

const dir = mkdtempSync(join(tmpdir(), 'ready-preview-'));
process.env.DATA_DIR = dir;
process.env.DB_PATH = join(dir, 'ready.db');

// 8 MB of filler around a few pages, as in a real archive.
const huge = buildZim([
  { ns: 'C', path: 'Water', title: 'Water', front: true, data: '<html><head><title>Water</title></head><body><a href="Fire">Fire</a><img src="img/a.png"><script>alert(1)</script></body></html>' },
  { ns: 'C', path: 'Fire', title: 'Fire', front: true, cluster: 'late', data: '<html><head></head><body>Tinder</body></html>' },
  { ns: 'C', path: 'Flame', title: 'Flame', redirect: 'C/Fire' },
  { ns: 'C', path: 'img/a.png', mime: 'image/png', cluster: 'pics', data: png },
  { ns: 'C', path: 'movie.webm', mime: 'video/webm', cluster: 'movie', data: randomBytes(8 * 1024 * 1024) },
  { ns: 'C', path: 'n', cluster: 'far', data: '<p>Far from everything</p>' },
  { ns: 'C', path: 'pad.bin', mime: 'application/octet-stream', cluster: 'pad', data: randomBytes(1024 * 1024) },
  { ns: 'M', path: 'Title', mime: 'text/plain', cluster: 'meta', data: 'Huge wiki' },
], { main: 'C/Water', clusters: { movie: { comp: 'none' }, pad: { comp: 'none' } } });

let site, origin, hits = [], child;
const state = { ranges: true, fail: 0 };
const files = {
  '/huge.zim': huge, '/book.epub': buildEpub({}), '/guide.pdf': Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(200_000)]),
  '/notes.txt': Buffer.from('Prime the <b>pump</b>\n'.repeat(80_000)), '/xz.zim': sampleZim({ clusters: { main: { comp: 'xz' } } }), '/cut.zim': huge.subarray(0, 900_000),
  '/tool.exe': Buffer.from([77, 90, 0, 0, 1, 2, 3, 0]), '/moved.pdf': Buffer.from('<html><body>Gone fishing</body></html>'), '/pic.png': png,
};
before(async () => {
  site = http.createServer((req, res) => {
    if (req.url === '/latest.zim') { res.writeHead(302, { location: '/huge.zim' }); return res.end(); }
    if (req.url === '/away.zim') { res.writeHead(302, { location: 'http://127.0.0.1:1/x.zim' }); return res.end(); }
    const body = files[req.url];
    if (!body) { res.writeHead(404); return res.end(); }
    const m = state.ranges && /bytes=(\d+)-(\d+)/.exec(req.headers.range || '');
    const part = m ? body.subarray(Number(m[1]), Number(m[2]) + 1) : body;
    hits.push({ url: req.url, bytes: part.length });
    if (state.fail > 0) { state.fail--; return res.destroy(); }
    res.writeHead(m ? 206 : 200, { 'content-length': part.length, ...(m ? { 'content-range': `bytes ${m[1]}-${Number(m[1]) + part.length - 1}/${body.length}` } : {}) });
    res.end(part);
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${site.address().port}`;
  process.env.LIBRARY_LOCAL_SOURCE = origin;
  const { openDb } = await import('../server/db.mjs');
  openDb();
});
after(() => { site.closeAllConnections(); site.close(); child?.kill(); });
const lib = () => import('../server/library-preview.mjs');
const fetched = () => hits.reduce((n, h) => n + h.bytes, 0);

test('an archive is read where it is, a few pieces at a time', async () => {
  const P = await lib();
  hits = [];
  const p = await P.open({ url: `${origin}/latest.zim` });
  assert.deepEqual([p.kind, p.title, p.main, p.pages, p.size], ['zim', 'Huge wiki', 'C/Water', 2, huge.length]);
  const page = await P.content(p.id, 'C/Water');
  assert.match(page.data.toString(), /<img src="img\/a.png">/);
  assert.deepEqual(await P.content(p.id, 'C/Flame'), { redirect: 'C/Fire' });
  // Several things of a page at once, as a browser asks for them.
  const [fire, pic, list] = await Promise.all([P.content(p.id, 'C/Fire'), P.content(p.id, 'C/img/a.png'), P.titles(p.id, {})]);
  assert.match(fire.data.toString(), /Tinder/);
  assert.deepEqual(pic.data, png);
  assert.deepEqual(list.items.map((x) => x.title), ['Fire', 'Water']);
  await assert.rejects(P.content(p.id, 'C/Nope'), (e) => e.status === 404);
  assert.ok(fetched() < huge.length / 4, `${fetched()} of ${huge.length} bytes`);
  const before = hits.length;
  await P.content(p.id, 'C/Water');
  assert.equal(hits.length, before, 'what was fetched is not fetched again');
  assert.ok(!existsSync(join(dir, 'library')) || !readdirSync(join(dir, 'library')).length, 'nothing is stored');
  const L = await import('../server/library.mjs');
  assert.equal(L.list().items.length, 0);
  P.close(p.id);
  await assert.rejects(P.content(p.id, 'C/Water'), (e) => e.status === 410);
});

test('a dropped connection is tried again, and a site without ranges still works for small files', async () => {
  const P = await lib();
  state.fail = 1;
  const p = await P.open({ url: `${origin}/huge.zim` });
  assert.equal(state.fail, 0);
  state.fail = 2;
  assert.match((await P.content(p.id, 'C/n')).data.toString(), /Far from/);
  assert.equal(state.fail, 0);
  state.ranges = false;
  try {
    const b = await P.open({ url: `${origin}/book.epub`, title: 'My knots' });
    assert.deepEqual([b.kind, b.title, b.main, b.spine.length > 1, b.toc.length], ['epub', 'My knots', b.spine[0], true, 2]);
    assert.match((await P.content(b.id, b.main)).data.toString(), /<!doctype html>/);
  } finally { state.ranges = true; }
});

test('text is shown as text, and only its start', async () => {
  const P = await lib();
  const p = await P.open({ url: `${origin}/notes.txt` });
  const html = (await P.content(p.id, 'page')).data.toString();
  assert.match(html, /Prime the &#60;b&#62;pump/);
  assert.match(html, /The preview ends here/);
});

test('what could not be read after the download is said before it', async () => {
  const P = await lib();
  await assert.rejects(P.open({ url: `${origin}/xz.zim` }), /xz compression/);
  await assert.rejects(P.open({ url: `${origin}/cut.zim` }), /incomplete/);
  await assert.rejects(P.open({ url: `${origin}/moved.pdf` }), /web page instead/);
  await assert.rejects(P.open({ url: `${origin}/tool.exe` }), /cannot show this kind/);
  await assert.rejects(P.open({ url: `${origin}/nope.pdf` }), /HTTP 404/);
  await assert.rejects(P.open({ url: `${origin}/away.zim` }), /only downloads from the internet|not allowed/);
  await assert.rejects(P.open({ url: 'http://192.168.1.10/x.pdf' }), /only downloads from the internet/);
  await assert.rejects(P.open({ url: 'file:///etc/passwd' }), /Only http/);
  await assert.rejects(P.open({}), /full web address/);
});

test('only a few previews stay open', async () => {
  const P = await lib();
  const ids = [];
  for (let n = 0; n < 4; n++) ids.push((await P.open({ url: `${origin}/pic.png` })).id);
  assert.throws(() => P.file(ids[0]), (e) => e.status === 410);
  assert.equal(P.file(ids[3]).mime, 'image/png');
});

test('previews are served like stored pages: no scripts, ranges, redirects inside the archive', async () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  child = spawn(process.execPath, ['--no-warnings', 'server/index.mjs'], { env: { ...process.env, PORT: String(port), DB_PATH: join(dir, 'web.db'), APP_SYNC: '0' }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}/api/library/preview`;
  for (let n = 0; ; n++) { try { await fetch(base.replace('/preview', '')); break; } catch { if (n > 200) throw new Error('no server'); await new Promise((r) => setTimeout(r, 25)); } }
  const open = async (body) => { const r = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  const p = await open({ url: `${origin}/huge.zim` });
  const page = await fetch(`${base}/${p.id}/content/C/Water`);
  assert.match(page.headers.get('content-security-policy'), /^sandbox .*script-src 'none'.*connect-src 'none'/);
  assert.match(await page.text(), /Water/);
  const moved = await fetch(`${base}/${p.id}/content/C/Flame`, { redirect: 'manual' });
  assert.deepEqual([moved.status, moved.headers.get('location')], [302, '../C/Fire']);
  const film = await fetch(`${base}/${p.id}/content/C/movie.webm`, { headers: { range: 'bytes=100-199' } });
  assert.deepEqual([film.status, film.headers.get('content-range'), (await film.arrayBuffer()).byteLength], [206, `bytes 100-199/${8 * 1024 * 1024}`, 100]);
  assert.equal((await (await fetch(`${base}/${p.id}/titles?from=W`)).json()).items[0].title, 'Water');

  const g = await open({ url: `${origin}/guide.pdf` });
  assert.equal(g.kind, 'pdf');
  const whole = await fetch(`${base}/${g.id}/file`);
  assert.deepEqual([whole.headers.get('content-type'), whole.headers.get('accept-ranges')], ['application/pdf', 'bytes']);
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), files['/guide.pdf']);
  assert.equal((await fetch(`${base}/${p.id}/file`)).status, 400);
  assert.equal((await open({ url: `${origin}/xz.zim` })).status, 400);
  assert.equal((await fetch(`${base}/${p.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/${p.id}/content/C/Water`)).status, 410);
});
