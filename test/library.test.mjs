// The library: the ZIM and EPUB readers, uploads, resumable downloads, search, and how stored pages are served.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { buildZim, buildEpub, sampleZim, scriptZim, mapZim, png } from './lib/archives.mjs';

const dir = mkdtempSync(join(tmpdir(), 'ready-library-'));
process.env.DATA_DIR = dir;
process.env.DB_PATH = join(dir, 'ready.db');
process.env.LIBRARY_RETRY_MS = '20,20,20';

// A web site with files, on the local network: allowed only through LIBRARY_LOCAL_SOURCE.
let site, origin, hits = [];
const big = Buffer.concat([sampleZim(), Buffer.alloc(0)]);
const state = { cut: 0, etag: '"v1"', body: big };
before(async () => {
  site = http.createServer((req, res) => {
    hits.push({ url: req.url, range: req.headers.range, ifRange: req.headers['if-range'] });
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/wiki.zim') {
      const range = /bytes=(\d+)-/.exec(req.headers.range || '');
      const from = range && req.headers['if-range'] === state.etag ? Number(range[1]) : 0;
      const body = state.body.subarray(from);
      res.writeHead(from ? 206 : 200, { etag: state.etag, 'content-length': body.length, ...(from ? { 'content-range': `bytes ${from}-${state.body.length - 1}/${state.body.length}` } : {}) });
      if (state.cut > 0) { state.cut--; res.write(body.subarray(0, 200), () => setTimeout(() => res.destroy(), 20)); return; }
      return res.end(body);
    }
    if (url.pathname === '/slow.pdf') { res.writeHead(200, { 'content-length': 1e6 }); res.write('%PDF-1.4'); return; }
    if (url.pathname === '/moved.pdf') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html><body>Gone fishing</body></html>'); }
    if (url.pathname === '/away') { res.writeHead(302, { location: 'http://127.0.0.1:1/x.pdf' }); return res.end(); }
    if (url.pathname === '/catalog/v2/entries') {
      res.writeHead(200, { 'content-type': 'application/atom+xml' });
      const entry = (flavour, date, file) => `<entry><id>urn:uuid:1</id><title>WikiMed &amp; more</title><updated>${date}T00:00:00Z</updated><summary>Medicine</summary><language>eng</language><name>wikipedia_en_medicine</name><flavour>${flavour}</flavour><category>wikipedia</category><articleCount>4</articleCount><link rel="http://opds-spec.org/image/thumbnail" href="/i" type="image/png"/><link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="${origin}/${file}.zim.meta4" length="${state.body.length}" /></entry>`;
      return res.end(`<feed xmlns="http://www.w3.org/2005/Atom"><totalResults>3</totalResults>${entry('mini', '2025-01-01', 'mini')}${entry('maxi', '2024-01-01', 'old')}${entry('maxi', '2025-01-01', 'wiki')}</feed>`);
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${site.address().port}`;
  process.env.LIBRARY_LOCAL_SOURCE = origin;
  process.env.LIBRARY_CATALOG_URL = origin;
});
let child;
after(() => { site.closeAllConnections(); site.close(); child?.kill(); });

const lib = () => import('../server/library.mjs');
const start = async () => { const { openDb } = await import('../server/db.mjs'); openDb(); return lib(); };
const until = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 15)); } };
const put = async (L, name, buf) => {
  const u = L.startUpload({ name, size: buf.length });
  const half = Math.ceil(buf.length / 2);
  await L.writeChunk(u.id, 0, [buf.subarray(0, half)]);
  if (half < buf.length) await L.writeChunk(u.id, half, [buf.subarray(half)]);
  const item = L.finishUpload(u.id);
  await L.idle();
  return L.get(item.id);
};

test('the ZIM reader finds pages, follows redirects, and reads every kind of cluster', async () => {
  const { Zim } = await import('../server/zim.mjs');
  const f = join(dir, 'a.zim');
  for (const comp of ['zstd', 'zlib', 'none']) {
    writeFileSync(f, sampleZim({ clusters: { main: { comp }, raw: { comp: 'none', wide: true } } }));
    const z = new Zim(f);
    z.checkReadable();
    assert.equal(z.modern, true);
    assert.equal(z.meta('Title'), 'Survival wiki');
    assert.equal(z.main().path, 'Water');
    assert.match(z.content(z.lookup('C/H2O')).toString(), /Boiling/);
    assert.deepEqual(z.content(z.lookup('C/img/a.png')), png);
    assert.deepEqual(z.icon().data, png);
    assert.equal(z.lookup('C/Nope'), null);
    assert.equal(z.titles().n, 4);
    assert.deepEqual(z.suggest('water').map((x) => x.path), ['C/Water']);
    assert.deepEqual(z.browse({ from: 'S' }).items.map((x) => x.title), ['Salt', 'Water purification', 'Éclair']);
    z.close();
  }
  const old = buildZim([{ ns: '-', path: 'favicon', mime: 'image/png', data: png }, { ns: 'A', path: 'Fire.html', title: 'Fire', data: '<p>Tinder</p>' }, { ns: 'I', path: 'm/x.png', mime: 'image/png', data: png }, { ns: 'M', path: 'Title', mime: 'text/plain', data: 'Old' }], { main: 'A/Fire.html', old: true, clusters: { main: { comp: 'zlib' } } });
  writeFileSync(f, old);
  const z = new Zim(f);
  assert.equal(z.modern, false);
  assert.deepEqual(z.suggest('fi'), [{ path: 'A/Fire.html', title: 'Fire' }]);
  assert.equal(z.titles().n, 1);
  z.close();
});

test('damaged, cut-off and unsupported archives are refused with a reason', async () => {
  const L = await start();
  const n = L.list().items.length;
  await assert.rejects(put(L, 'cut.zim', sampleZim().subarray(0, 900)), /incomplete/);
  await assert.rejects(put(L, 'xz.zim', sampleZim({ clusters: { main: { comp: 'xz' } } })), /xz compression/);
  await assert.rejects(put(L, 'zeros.zim', Buffer.alloc(5000)), /not a valid ZIM/);
  await assert.rejects(put(L, 'wiki.zimaa', sampleZim()), /split ZIM/);
  await assert.rejects(put(L, 'bad.epub', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(200)])), /zip/);
  assert.equal(L.list().items.length, n);
  assert.deepEqual(readdirSync(L.LIBRARY_DIR), []);
});

test('an uploaded archive is searchable by title and text, and deleting it leaves nothing behind', async () => {
  const L = await start();
  const it = await put(L, 'wiki.zim', sampleZim());
  assert.equal(it.title, 'Survival wiki');
  assert.equal(it.fulltext, 'ready');
  assert.equal(it.pages, 4);
  assert.equal(it.main, 'C/Water');
  const hits = L.search('preserve');
  assert.deepEqual(hits.map((h) => h.path), ['C/Salt']);
  assert.match(hits[0].snippet, /\*\*Preserving\*\* meat/);
  assert.equal(L.search('boiling germs', { id: it.id })[0].path, 'C/Water');
  assert.equal(L.search('survival')[0].whole, true);
  L.setFullText(it.id, false);
  assert.deepEqual(L.search('preserve'), []);
  L.setFullText(it.id, true);
  await L.idle();
  assert.equal(L.search('preserve').length, 1);
  L.remove(it.id);
  assert.deepEqual(readdirSync(L.LIBRARY_DIR), []);
});

test('EPUB books: details, contents, chapters and search', async () => {
  const L = await start();
  for (const ncx of [false, true]) {
    const it = await put(L, 'knots.epub', buildEpub({ ncx }));
    assert.equal(it.title, 'Knots & Ropes');
    assert.equal(it.author, 'Ana Diaz');
    assert.deepEqual(it.toc.map((t) => [t.title, t.path, t.hash, t.level]), [['Bowline', 'OEBPS/text/one.xhtml', '', 1], ['Clove hitch', 'OEBPS/text/two b.xhtml', '#x', 2]]);
    assert.deepEqual(L.cover(it.id).data, png);
    const page = L.content(it.id, 'OEBPS/text/two b.xhtml');
    assert.match(page.mime, /^text\/html/);
    const html = page.data.toString();
    assert.match(html, /<title><\/title>/);
    assert.match(html, /<a id="x"><\/a>/);
    assert.match(html, /target="_blank" rel="noopener noreferrer"/);
    const h = L.search('post quickly')[0];
    assert.equal(h.path, 'OEBPS/text/two b.xhtml');
    assert.equal(h.title, 'Clove hitch');
    L.remove(it.id);
  }
});

test('text files and unknown files can be kept; notes and favorites are saved', async () => {
  const L = await start();
  const t = await put(L, 'first_aid_notes.txt', Buffer.from(`Tourniquet\n\n${'Keep pressure on the wound.\n'.repeat(400)}`));
  assert.equal(t.kind, 'text');
  assert.equal(t.title, 'first aid notes');
  assert.ok(t.pages > 1);
  assert.equal((L.text(t.id).pages.map((p) => p.text).join('').match(/Keep pressure/g) || []).length, 400);
  assert.equal(L.search('tourniquet')[0].item_id, t.id);
  const u = L.update(t.id, { title: 'Wounds', favorite: true, category: 'Medical' });
  assert.deepEqual([u.title, u.favorite, u.category], ['Wounds', true, 'Medical']);
  assert.throws(() => L.update(t.id, { title: ' ' }), /title/);
  const o = await put(L, 'tool.apk', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 1, 2, 3]));
  assert.equal(o.kind, 'other');
  assert.equal(L.filePath(o.id).inline, false);
  L.remove(t.id); L.remove(o.id);
});

test('a download that is cut continues where it stopped, and starts over when the file changed', async () => {
  const L = await start();
  hits = []; state.cut = 2;
  let it = L.startDownload({ url: `${origin}/wiki.zim`, title: 'My wiki', category: 'Reference' });
  await until(() => ['ready', 'error'].includes(L.get(it.id).status));
  await L.idle();
  it = L.get(it.id);
  assert.equal(it.error, null);
  assert.deepEqual([it.title, it.kind, it.size], ['My wiki', 'zim', big.length]);
  assert.deepEqual(hits.map((h) => h.range), [undefined, 'bytes=200-', 'bytes=400-']);
  assert.equal(hits[1].ifRange, '"v1"');
  assert.throws(() => L.startDownload({ url: `${origin}/wiki.zim` }), /already in the library/);
  L.remove(it.id);
  // The file changes on the site between two attempts.
  const { getDb } = await import('../server/db.mjs');
  state.cut = 1;
  const b = L.startDownload({ url: `${origin}/wiki.zim` });
  await until(() => state.cut === 0);
  state.etag = '"v2"';
  await until(() => ['ready', 'error'].includes(L.get(b.id).status));
  assert.equal(L.get(b.id).size, big.length);
  assert.equal(getDb().prepare('SELECT status FROM library_items WHERE id = ?').get(b.id).status, 'ready');
  await L.idle();
  L.remove(b.id);
});

test('downloads can be paused and removed; wrong files and local addresses are refused', async () => {
  const L = await start();
  const s = L.startDownload({ url: `${origin}/slow.pdf` });
  await until(() => L.get(s.id).received > 0);
  assert.equal(L.pause(s.id).status, 'paused');
  await until(() => existsSync(join(L.LIBRARY_DIR, `download-${s.id}.part`)));
  assert.equal(L.get(s.id).received, 8);
  L.resume(s.id);
  await until(() => L.get(s.id).status === 'downloading');
  L.remove(s.id);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(readdirSync(L.LIBRARY_DIR), []);
  const fails = async (path, re) => { const d = L.startDownload({ url: path }); await until(() => L.get(d.id).status === 'error'); assert.match(L.get(d.id).error, re); L.remove(d.id); };
  await fails(`${origin}/moved.pdf`, /web page instead/);
  await fails(`${origin}/none.pdf`, /no longer has/);
  await fails(`${origin}/away`, /not allowed|local network/);
  await fails('http://192.168.1.10/a.pdf', /local network/);
  assert.throws(() => L.startDownload({ url: 'file:///etc/passwd' }), /http/);
});

test('the Kiwix catalog is read and a suggestion gets its newest edition', async () => {
  const L = await start();
  state.etag = '"v1"';
  const c = await L.kiwixCatalog({ q: 'med' });
  assert.equal(c.total, 3);
  assert.deepEqual([c.items[0].title, c.items[0].url, c.items[0].size], ['WikiMed & more', `${origin}/mini.zim`, big.length]);
  const d = await L.downloadSuggestion('wikimed');
  assert.equal(d.source_url, `${origin}/wiki.zim`);
  await until(() => L.get(d.id).status === 'ready');
  await L.idle();
  L.remove(d.id);
});

test('collections of PDFs made for a script are listed and searched by page without running it', async () => {
  const { jsPDF } = await import('jspdf');
  const pdf = (...pages) => { const d = new jsPDF(); pages.forEach((t, i) => { if (i) d.addPage(); d.text(t, 20, 30); }); return Buffer.from(d.output('arraybuffer')); };
  const L = await start();
  const it = await put(L, 'water.zim', buildZim([
    { ns: 'C', path: 'home', title: 'Home', front: true, data: '<ul id="doc-list"></ul><script src="nautilus.js"></script>' },
    { ns: 'C', path: 'database.js', mime: 'text/javascript', data: "var DATABASE = [ {'_id': '0', 'ti': 'Filter\\'s <b>guide</b>', 'dsc': 'Sand filters', 'aut': 'Ana', 'fp': ['W (1).pdf']}, {'_id': '1', 'ti': \"Wells\", 'dsc': '', 'aut': '', 'fp': ['W 2.pdf', 'gone.pdf']}, ];" },
    { ns: 'C', path: 'files/W (1).pdf', mime: 'application/pdf', data: pdf('Introduction to filters', 'Gravel goes under the sand layer') },
    { ns: 'C', path: 'files/W 2.pdf', mime: 'application/pdf', data: pdf('Digging a well by hand') },
    { ns: 'M', path: 'Title', mime: 'text/plain', data: 'Water library' }, { ns: 'W', path: 'mainPage', redirect: 'C/home' },
  ], { main: 'W/mainPage' }));
  assert.deepEqual([it.docs, it.pages, it.fulltext], [2, 2, 'ready']);
  const front = L.content(it.id, 'C/home').data.toString();
  assert.match(front, /<a href="files\/W%20\(1\)\.pdf">/);
  assert.match(front, /Filter&#39;s|Filter's/);
  assert.doesNotMatch(front, /<b>guide<\/b>|<script/);
  const hit = L.search('gravel sand')[0];
  assert.deepEqual([hit.path, hit.page], ['C/files/W (1).pdf', 2]);
  assert.equal(L.search('wells')[0].path, 'C/files/W 2.pdf');
  assert.deepEqual(L.titles(it.id).items.map((d) => d.path), ["C/files/W (1).pdf", 'C/files/W 2.pdf']);
  assert.match(L.readForAssistant(it.id, { path: hit.path, page: 2 }).text, /Gravel/);
  assert.equal(L.readForAssistant(it.id).documents.length, 2);
  L.remove(it.id);
  const { parseDatabase } = await import('../server/zim.mjs');
  assert.deepEqual(parseDatabase('var DATABASE = [ {"ti": process.exit(1)} ]'), []);
});

test('archives whose front page is only a script show their videos, their plain version, or why they cannot be shown', async () => {
  const L = await start();
  const page = (it, path) => L.content(it.id, path).data.toString();
  const v = await put(L, 'channel.zim', scriptZim('videos'));
  assert.deepEqual([v.docs, v.fulltext], [4, 'ready']);
  assert.deepEqual(L.titles(v.id).items.map((d) => [d.title, d.path]), [
    ['How to store water', 'C/videos/ab-12345678/video.webm'], ['Make a BIGGER fire', 'C/videos/Zz_9bbbbbbb/video.webm'], ['Make a fire', 'C/videos/Zz_9aaaaaaa/video.webm'], ['no page here', 'C/videos/Qq11ccccccc/video.webm'],
  ]);
  assert.match(page(v, 'C/index.html'), /<a href="videos\/ab-12345678\/video\.webm"><b>🎬 How to store water/);
  assert.doesNotMatch(page(v, 'C/index.html'), /JavaScript|<script/);
  assert.equal(L.content(v.id, 'C/videos/ab-12345678/video.webm').mime, 'video/webm');
  assert.equal(L.search('store water')[0].path, 'C/videos/ab-12345678/video.webm');
  L.remove(v.id);

  const b = await put(L, 'books.zim', scriptZim('books'));
  assert.deepEqual(L.content(b.id, 'C/index.html'), { redirect: 'C/plain/books.html' });
  assert.deepEqual(L.content(b.id, 'C/index/book_7'), { redirect: 'C/plain/book_the-art-of-fire.html' });
  assert.match(page(b, 'C/index/x0'), /Extra 0/);
  assert.match(page(b, 'C/7.html'), /dry tinder/);
  L.remove(b.id);

  const a = await put(L, 'app.zim', scriptZim('app'));
  for (const p of ['C/index.html', 'C/sim.html']) assert.match(page(a, p), /Ready cannot show this item/);
  assert.match(page(a, 'C/about.html'), /About these simulations/);
  L.remove(a.id);
  const { needsScript } = await import('../server/zim.mjs');
  assert.equal(needsScript('<script>1</script><body><p>Short</p><a href="x">Next</a></body>'), false);
  assert.equal(needsScript('<body><p>Short</p></body>'), false);
});

test('a map in the library is one of the offline maps, and is read from there', async () => {
  const L = await start();
  const M = await import('../server/maps.mjs');
  const crud = await import('../server/crud.mjs');
  const seen = [], on = (e) => seen.push(...e.collections);
  crud.bus.on('change', on);
  const it = await put(L, 'maps_en_tokelau.zim', mapZim());
  crud.bus.off('change', on);
  assert.ok(seen.includes('maps'), 'Offline maps is told');
  assert.equal(it.map, M.LIBRARY_MAPS + it.id);
  assert.equal(it.fulltext, null);
  const m = M.listMaps().find((x) => x.id === it.map);
  assert.deepEqual([m.library_id, m.name, m.kind, m.format, m.minzoom, m.maxzoom, m.styled], [it.id, 'Maps of Tokelau', 'zim', 'pbf', 0, 1, true]);
  assert.deepEqual(m.bounds, [-176.8, -11, -167.4, -6.6]);
  assert.deepEqual(m.vector_layers, [{ id: 'transportation' }, { id: 'water' }]);
  assert.equal(m.file, undefined, 'where the file is stays on the server');
  assert.deepEqual([M.readTile(it.map, 1, 0, 1).body.toString(), M.readTile(it.map, 1, 0, 1).type], ['tile one', 'application/x-protobuf']);
  assert.equal(M.readTile(it.map, 1, 1, 1), null);

  // Its own style, with nothing that leads out of the archive.
  const style = M.mapStyle(it.map);
  assert.deepEqual(style.sources.openmaptiles, { type: 'vector', tiles: ['tiles/{z}/{x}/{y}'], minzoom: 0, maxzoom: 1, attribution: '© OpenStreetMap contributors' });
  assert.equal(style.glyphs, 'part/fonts/{fontstack}/{range}.pbf');
  assert.doesNotMatch(JSON.stringify(style), /example\.org/);
  assert.deepEqual(style.layers.map((l) => l.id), ['background', 'relief', 'road']);
  assert.equal(M.mapStyle(it.map, true).layers[0].paint['background-color'], 'black');
  assert.equal(M.mapPart(it.map, 'fonts/Noto Sans Regular/0-255.pbf').body.toString(), 'font');
  for (const p of ['index.html', 'planet', 'content/config.json', 'tiles/0/0/0.pbf', 'fonts/none.pbf']) assert.throws(() => M.mapPart(it.map, p), /not in this map/, p);

  // A place found in the search opens on the map; pages without a position are not shown.
  assert.deepEqual(L.search('atafu').map((h) => [h.title, h.map, h.place]), [['Atafu', it.map, { lat: -8.558, lon: -172.497, zoom: 6 }]]);
  assert.equal(L.search('extra').length, 0);
  assert.equal(L.search('tokelau')[0].map, it.map);

  M.renameMap(it.map, 'Atolls');
  assert.equal(L.get(it.id).title, 'Atolls');
  M.deleteMap(it.map);
  assert.equal(L.list().items.some((x) => x.id === it.id), false);
  assert.equal(M.listMaps().some((x) => x.id === it.map), false);
  assert.throws(() => M.readTile(it.map, 0, 0, 0), /not found|no longer/i);
});

test('maps downloaded before Ready could show them are found, and one whose file is gone is not offered', async () => {
  const L = await start();
  const M = await import('../server/maps.mjs');
  const { getDb } = await import('../server/db.mjs');
  const it = await put(L, 'old.zim', mapZim());
  const { map, ...meta } = JSON.parse(getDb().prepare('SELECT meta FROM library_items WHERE id = ?').get(it.id).meta);
  getDb().prepare('UPDATE library_items SET meta = ? WHERE id = ?').run(JSON.stringify(meta), it.id);
  assert.equal(L.get(it.id).map, null);
  L.resumeWork();
  await L.idle();
  assert.equal(L.get(it.id).map, M.LIBRARY_MAPS + it.id);
  M.readTile(it.map, 0, 0, 0);
  rmSync(L.filePath(it.id).path ?? L.filePath(it.id));
  L.resumeWork();
  assert.equal(L.get(it.id).map, null);
  assert.equal(M.listMaps().length, 0);
  L.remove(it.id);
});

test('map files and georeferenced PDFs in the library are offline maps too', async () => {
  const L = await start();
  const M = await import('../server/maps.mjs');
  const { DatabaseSync } = await import('node:sqlite');
  const f = join(dir, 'town.mbtiles'), d = new DatabaseSync(f);
  d.exec("CREATE TABLE metadata (name TEXT, value TEXT); CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB); INSERT INTO metadata VALUES ('name','Town'),('format','png'),('bounds','-74,45,-73,46')");
  d.prepare('INSERT INTO tiles VALUES (1, 0, 1, ?)').run(png);
  d.close();
  const t = await put(L, 'town.mbtiles', readFileSync(f));
  assert.deepEqual([t.kind, t.status, t.map, t.title], ['mbtiles', 'ready', M.LIBRARY_MAPS + t.id, 'Town']);
  assert.ok(M.readTile(t.map, 1, 0, 0).body.equals(png));
  await assert.rejects(put(L, 'x.mbtiles', sampleZim()));
  L.remove(t.id);

  // A one-page PDF with corners at lat 45–46, lon -74 to -73, and the same without them.
  const pdf = (vp) => Buffer.from(`%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ${vp} >> endobj\n5 0 obj << /Type /Measure /Subtype /GEO /GPTS [45 -74 46 -74 46 -73 45 -73] /LPTS [0 0 0 1 1 1 1 0] >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`, 'latin1');
  const g = await put(L, 'quad.pdf', pdf('/VP [<< /Type /Viewport /BBox [36 36 576 756] /Measure 5 0 R >>]'));
  assert.equal(g.map, M.LIBRARY_MAPS + g.id);
  assert.ok(M.getMap(g.map).kind === 'pdf' && M.listMaps()[0].georef.bounds);
  assert.equal((await put(L, 'plain.pdf', pdf(''))).map, null);
});

test('LibreTexts archives are shown as ordinary pages, with their text searchable', async () => {
  const L = await start();
  const it = await put(L, 'med.zim', scriptZim('textbook'));
  const page = (path) => L.content(it.id, path).data.toString();
  assert.match(page('C/index.html'), /<h1>Home<\/h1><p>Welcome<\/p><a href="index\/page_2" rel="internal">Shelves/);
  assert.match(page('C/index/page_2'), /<ul><li><a href="..\/index\/page_3">First Aid &#38; Care<\/a><\/li><\/ul>/, 'a shelf without text lists what is in it, but not what the archive lacks');
  const burns = page('C/index/page_4');
  assert.match(burns, /<p class="up"><a href="..\/index\/page_1">Home<\/a> › .*First Aid/);
  assert.match(burns, /src="..\/content\/pics\/a%2520b.png"/);
  assert.equal(L.content(it.id, 'C/content/pics/a%20b.png').mime, 'image/png');
  assert.match(burns, /src="data:image/);
  assert.match(burns, /<a href="..\/index\/page_5#skin">Area/);
  assert.match(burns, /<a href="https:\/\/med.example.org\/Bookshelves\/Gone" target="_blank"[^>]*>Gone/);
  assert.match(burns, /href="#note"/);
  assert.match(burns, /2: Area <span class="tex">m<sup>2<\/sup><\/span><\/a> →/);
  assert.doesNotMatch(burns, /<script/);
  assert.match(page('C/index/page_5'), /<span class="tex">9\/100<\/span> of the skin.*A = √\(\(h w\)\/3600\)/s);
  const hit = L.search('cool burn')[0];
  assert.equal(hit.path, 'C/index/page_4');
  assert.match(hit.snippet, /burn/);
  assert.match(L.readForAssistant(it.id, { path: 'C/index/page_4' }).text, /Cool the burn/);
  L.remove(it.id);
});

test('formulas become readable text', async () => {
  const { tex } = await import('../server/textbooks.mjs');
  for (const [from, to] of JSON.parse(readFileSync(new URL('./lib/formulas.json', import.meta.url), 'utf8'))) assert.equal(tex(from), to, from);
});

test('a video channel indexed before Ready knew its videos can still be searched', async () => {
  const L = await start();
  const v = await put(L, 'channel.zim', scriptZim('videos'));
  const { DatabaseSync } = await import('node:sqlite');
  const file = join(dir, 'library', readdirSync(join(dir, 'library')).find((f) => f.endsWith('.idx')));
  rmSync(file);
  const db = new DatabaseSync(file); db.exec("CREATE VIRTUAL TABLE t USING fts5(title, body, content='')"); db.close();
  assert.equal(L.search('store water')[0].path, 'C/videos/ab-12345678/video.webm');
  assert.match(L.readForAssistant(v.id, { path: 'C/videos/ab-12345678/video.webm' }).error, /no text/);
  L.remove(v.id);
});

test('a file missing after a restore is noticed, not shown as readable', async () => {
  const L = await start();
  const it = await put(L, 'gone.zim', sampleZim());
  rmSync(L.filePath(it.id).path ?? L.filePath(it.id));
  L.resumeWork();
  const now = L.list().items.find((x) => x.id === it.id);
  assert.equal(now.status, 'error');
  assert.match(now.error, /not on this server any more/);
  L.remove(it.id);
});

test('a file that is back after it was missing is used again, without a download', async () => {
  const L = await start();
  const buf = mapZim();
  const up = await put(L, 'map.zim', buf);
  const note = await put(L, 'note.txt', Buffer.from('Prime the hand pump in winter'));
  const files = [up, note].map((i) => { const p = L.filePath(i.id).path; return { p, data: readFileSync(p) }; });
  const { getDb } = await import('../server/db.mjs');
  getDb().prepare('UPDATE library_items SET source_url = ? WHERE id = ?').run(`${origin}/never.zim`, up.id);
  for (const f of files) rmSync(f.p);
  L.resumeWork();
  assert.equal(L.get(up.id).status, 'error');
  assert.equal(L.get(up.id).map, null);

  // Half copied: not taken, and left alone.
  writeFileSync(files[0].p, files[0].data.subarray(0, 500));
  L.resumeWork();
  assert.equal(L.get(up.id).status, 'error');
  assert.equal(existsSync(files[0].p), true);

  for (const f of files) writeFileSync(f.p, f.data);
  L.resumeWork();
  await L.idle();
  assert.equal(L.get(up.id).status, 'ready');
  assert.equal(L.get(up.id).error, null);
  assert.ok(L.get(up.id).map);
  assert.equal(L.get(note.id).status, 'ready');
  assert.equal(L.search('hand pump')[0].id ?? L.search('hand pump')[0].item_id, note.id);

  // Resume finds it too, without asking the site.
  rmSync(files[0].p);
  L.resumeWork();
  writeFileSync(files[0].p, files[0].data);
  hits = [];
  assert.equal(L.resume(up.id).status, 'ready');
  assert.equal(hits.length, 0);

  // Deleting an entry whose file came back takes the file along.
  rmSync(files[0].p);
  L.resumeWork();
  writeFileSync(files[0].p, files[0].data);
  L.remove(up.id);
  assert.equal(existsSync(files[0].p), false);
  L.remove(note.id);
});

test('what the assistant reads is marked as untrusted and comes in parts', async () => {
  const L = await start();
  const it = await put(L, 'wiki.zim', sampleZim());
  const r = L.readForAssistant(it.id, { path: 'C/Salt' });
  assert.equal(r.untrusted_library_content, true);
  assert.match(r.text, /Preserving/);
  assert.equal(L.shelf()[0].search, 'titles and full text');
  const { runTool } = await import('../server/ai/tools.mjs');
  const found = await runTool('search_library', { query: 'preserving' }, { source: 'ai', batch: 'b' });
  assert.match(JSON.stringify(found), /C\/Salt/);
  L.remove(it.id);
});

test('stored pages are served without scripts, with ranges, and redirects stay inside the archive', async () => {
  const data = mkdtempSync(join(tmpdir(), 'ready-library-http-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  child = spawn(process.execPath, ['server/index.mjs'], { env: { ...process.env, PORT: String(port), DATA_DIR: data, DB_PATH: join(data, 'r.db'), APP_PASSCODE: '', INGRESS_PORT: '', APP_SYNC: '0' }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}/api/library`;
  await until(async () => { try { return (await fetch(base)).ok; } catch { return false; } }, 15000);
  const zim = sampleZim();
  const j = async (m, p, body) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${m} ${p}: ${r.status}`); return r.json(); };
  const u = await j('POST', '/uploads', { name: 'w.zim', size: zim.length });
  assert.ok((await fetch(`${base}/uploads/${u.id}?offset=0`, { method: 'PUT', body: zim, headers: { 'content-type': 'application/octet-stream' } })).ok);
  const it = await j('POST', `/uploads/${u.id}/finish`);
  const page = await fetch(`${base}/${it.id}/content/C/Water`);
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /sandbox allow-same-origin/);
  assert.match(csp, /script-src 'none'/);
  assert.doesNotMatch(csp, /allow-scripts/);
  assert.match(await page.text(), /href="https:\/\/example.org\/" target="_blank"/);
  const red = await fetch(`${base}/${it.id}/content/C/H2O`, { redirect: 'manual' });
  assert.equal(red.headers.get('location'), '../C/Water');
  assert.match(await (await fetch(`${base}/${it.id}/content/C/Eau/%C3%A7%3Fa`)).text(), /Accents/);
  assert.match(await (await fetch(`${base}/${it.id}/content/C/Eau/%C3%A7?a`)).text(), /Accents/);
  const part = await fetch(`${base}/${it.id}/content/C/v.mp4`, { headers: { range: 'bytes=2-4' } });
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234']);
  assert.equal((await fetch(`${base}/${it.id}/content/C/..%2F..%2Fready.db`)).status, 404);
  const doc = await fetch(`${base}/${it.id}/content/C/doc.pdf`);
  assert.match(await doc.text(), /name="ready-file" content="application\/pdf"/);
  const rawPdf = await fetch(`${base}/${it.id}/content/C/doc.pdf?raw=1`);
  assert.deepEqual([rawPdf.headers.get('content-type'), rawPdf.headers.get('content-security-policy'), await rawPdf.text()], ['application/pdf', null, '%PDF-1.4']);
  const file = await fetch(`${base}/${it.id}/file`);
  assert.match(file.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''Survival%20wiki\.zim/);
  assert.equal((await file.arrayBuffer()).byteLength, zim.length);
  await j('DELETE', `/${it.id}`);
});
