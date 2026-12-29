// Small ZIM archives and EPUB books made in memory, for tests of the readers.
import * as zlib from 'node:zlib';

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

/**
 * entries: [{ ns, path, title?, mime?, data?, redirect?: "C/Path", front?: bool, cluster?: string }]. Entries with the same
 * `cluster` name share one; `clusters` gives each name its { comp: 'none'|'zstd'|'zlib'|'xz', wide }.
 */
export function buildZim(entries, { main = null, clusters = {}, old = false } = {}) {
  let list = entries.map((e) => ({ mime: 'text/html', title: '', cluster: 'main', ...e, data: e.data == null ? undefined : Buffer.from(e.data) }));
  const order = (a, b) => (a.ns < b.ns ? -1 : a.ns > b.ns ? 1 : Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  if (!old) list.push({ ns: 'X', path: 'listing/titleOrdered/v1', title: '', mime: 'application/octet-stream+zimlisting', cluster: 'listing', listing: true, data: Buffer.alloc(0) });
  list.sort(order);
  const nameOf = (e) => e.title || e.path;
  const byTitle = (ids) => ids.sort((a, b) => (list[a].ns < list[b].ns ? -1 : list[a].ns > list[b].ns ? 1 : Buffer.compare(Buffer.from(nameOf(list[a])), Buffer.from(nameOf(list[b])))));
  const listing = list.find((e) => e.listing);
  if (listing) listing.data = Buffer.concat(byTitle(list.map((e, i) => i).filter((i) => list[i].front)).map(u32));
  const mimes = [...new Set(list.filter((e) => !e.redirect).map((e) => e.mime))];
  const groups = [...new Set(list.filter((e) => !e.redirect).map((e) => e.cluster))];
  const blobs = groups.map(() => []);
  for (const e of list) if (!e.redirect) { e.c = groups.indexOf(e.cluster); e.b = blobs[e.c].push(e.data) - 1; }
  const packed = groups.map((g, i) => {
    const { comp = g === 'listing' ? 'none' : 'zstd', wide = false } = clusters[g] || {};
    const w = wide ? u64 : u32, size = wide ? 8 : 4;
    let at = (blobs[i].length + 1) * size;
    const offs = [w(at)];
    for (const b of blobs[i]) { at += b.length; offs.push(w(at)); }
    const raw = Buffer.concat([...offs, ...blobs[i]]);
    const code = { none: 1, zlib: 2, xz: 4, zstd: 5 }[comp] | (wide ? 16 : 0);
    const body = comp === 'zstd' ? zlib.zstdCompressSync(raw) : comp === 'zlib' ? zlib.deflateSync(raw) : raw;
    return Buffer.concat([Buffer.from([code]), body]);
  });
  const indexOf = (full) => list.findIndex((e) => `${e.ns}/${e.path}` === full);
  const dirents = list.map((e) => Buffer.concat(e.redirect
    ? [u16(0xffff), Buffer.from([0]), Buffer.from(e.ns), u32(0), u32(indexOf(e.redirect)), Buffer.from(`${e.path}\0${e.title}\0`)]
    : [u16(mimes.indexOf(e.mime)), Buffer.from([0]), Buffer.from(e.ns), u32(0), u32(e.c), u32(e.b), Buffer.from(`${e.path}\0${e.title}\0`)]));
  const mimeList = Buffer.from(`${mimes.join('\0')}\0\0`);
  const mimePtr = 80, pathPtr = mimePtr + mimeList.length, titlePtr = pathPtr + list.length * 8, clusterPtr = titlePtr + list.length * 4;
  let at = clusterPtr + packed.length * 8;
  const place = (bufs) => bufs.map((b) => { const p = at; at += b.length; return u64(p); });
  const paths = place(dirents), clusterAt = place(packed);
  const head = Buffer.concat([u32(0x044d495a), u16(old ? 5 : 6), u16(old ? 0 : 1), Buffer.alloc(16, 7), u32(list.length), u32(packed.length), u64(pathPtr), u64(titlePtr), u64(clusterPtr), u64(mimePtr),
    u32(main ? indexOf(main) : 0xffffffff), u32(0xffffffff), u64(at)]);
  return Buffer.concat([head, mimeList, ...paths, ...byTitle(list.map((_, i) => i)).map(u32), ...clusterAt, ...dirents, ...packed, Buffer.alloc(16)]);
}

export function buildZip(files) {
  const local = [], dir = [];
  let at = 0;
  for (const [name, content, store] of files) {
    const raw = Buffer.from(content), data = store ? raw : zlib.deflateRawSync(raw), n = Buffer.from(name);
    const common = Buffer.concat([u16(20), u16(0), u16(store ? 0 : 8), u32(0), u32(zlib.crc32(raw)), u32(data.length), u32(raw.length), u16(n.length), u16(0)]);
    const h = Buffer.concat([u32(0x04034b50), common, n, data]);
    dir.push(Buffer.concat([u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(at), n]));
    local.push(h);
    at += h.length;
  }
  const d = Buffer.concat(dir);
  return Buffer.concat([...local, d, u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(d.length), u32(at), u16(0)]);
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const png = PNG;

export function buildEpub({ ncx = false } = {}) {
  const page = (t, body) => `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title/><link rel="stylesheet" href="../s.css"/></head><body><h1>${t}</h1><a id="x"/>${body}</body></html>`;
  return buildZip([
    ['mimetype', 'application/epub+zip', true],
    ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['OEBPS/book.opf', `<package><metadata><dc:title>Knots &amp; Ropes</dc:title><dc:creator>Ana Diaz</dc:creator><dc:language>en</dc:language><meta name="cover" content="cov"/></metadata><manifest>
      <item id="a" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="b" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/><item id="cov" href="c.png" media-type="image/png"/><item id="css" href="s.css" media-type="text/css"/>
      ${ncx ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'}</manifest><spine${ncx ? ' toc="ncx"' : ''}><itemref idref="a"/><itemref idref="b"/></spine></package>`],
    ncx ? ['OEBPS/toc.ncx', '<ncx><navMap><navPoint><navLabel><text>Bowline</text></navLabel><content src="text/one.xhtml"/><navPoint><navLabel><text>Clove hitch</text></navLabel><content src="text/two%20b.xhtml#x"/></navPoint></navPoint></navMap></ncx>']
      : ['OEBPS/nav.xhtml', '<html><body><nav epub:type="toc"><ol><li><a href="text/one.xhtml">Bowline</a><ol><li><a href="text/two%20b.xhtml#x">Clove hitch</a></li></ol></li></ol></nav></body></html>'],
    ['OEBPS/text/one.xhtml', page('Bowline', '<p>The bowline makes a fixed loop at the end of a rope that will not slip.</p>')],
    ['OEBPS/text/two b.xhtml', page('Clove hitch', '<p>A clove hitch ties a rope to a post quickly. See <a href="https://example.org/k">more</a>.</p>')],
    ['OEBPS/c.png', PNG], ['OEBPS/s.css', 'h1{color:red}'],
  ]);
}

export const sampleZim = (opts = {}) => buildZim([
  { ns: 'C', path: 'Water', title: 'Water purification', front: true, data: '<html><head><title>W</title></head><body><p>Boiling kills germs. <a href="Salt">Salt</a> <a href="https://example.org/">out</a></p><script>alert(1)</script></body></html>' },
  { ns: 'C', path: 'Salt', title: 'Salt', front: true, data: '<p>Preserving meat with salt and smoke.</p>' },
  { ns: 'C', path: 'Eau/ç?a', title: 'Éclair', front: true, data: '<p>Accents and slashes.</p>' },
  { ns: 'C', path: 'H2O', title: 'H2O', front: true, redirect: 'C/Water' },
  { ns: 'C', path: 'img/a.png', mime: 'image/png', data: PNG, cluster: 'raw' },
  { ns: 'C', path: 'v.mp4', mime: 'video/mp4', data: Buffer.from('0123456789'), cluster: 'raw' },
  { ns: 'C', path: 'doc.pdf', title: 'Doc', mime: 'application/pdf', data: '%PDF-1.4' },
  { ns: 'M', path: 'Title', mime: 'text/plain', data: 'Survival wiki' }, { ns: 'M', path: 'Creator', mime: 'text/plain', data: 'Volunteers' },
  { ns: 'M', path: 'Language', mime: 'text/plain', data: 'eng' }, { ns: 'M', path: 'Illustration_48x48@1', mime: 'image/png', data: PNG },
  { ns: 'W', path: 'mainPage', redirect: 'C/Water' },
], { main: 'W/mainPage', clusters: { raw: { comp: 'none', wide: true } }, ...opts });

const SHELL = (noscript) => `<!doctype html><html><head><title>Shell</title><script type="module" src="./assets/a.js"></script></head><body><div id="app"></div><noscript>${noscript}</noscript></body></html>`;
const stub = (title, to) => `<html><head><title>${title}</title><meta http-equiv="refresh" content="0;URL='../index.html#/${to}'" /></head><body></body></html>`;
const filler = (n, to) => Array.from({ length: n }, (_, i) => ({ ns: 'C', path: `index/x${i}`, title: `Extra ${i}`, front: true, data: stub(`Extra ${i}`, `${to}/x${i}`) }));

/** Archives whose front page is only a script, as Kiwix makes them: 'videos' (a channel), 'books' (with a plain version), 'app' or 'textbook' (LibreTexts). */
export function scriptZim(kind) {
  const main = { ns: 'C', path: 'index.html', title: 'Shell', front: true, data: SHELL(kind === 'books' ? '<p>JavaScript is off</p><a href="./plain/books.html">Plain version</a>' : '<p>Please enable JavaScript to view this ZIM.</p>') };
  const parts = {
    videos: [
      { ns: 'C', path: 'channel.json', mime: 'application/json', data: '{}' },
      ...[['how_to_store_water-ab-1', 'ab-12345678', 'How to store water'], ['make_a_fire-Zz_9', 'Zz_9aaaaaaa', 'Make a fire'], ['make_a_bigger_fire-Zz_9', 'Zz_9bbbbbbb', 'Make a BIGGER fire'], ['no_page_here-Qq11', 'Qq11ccccccc', null]].flatMap(([slug, id, title]) => [
        { ns: 'C', path: `videos/${slug}.json`, mime: 'application/json', data: JSON.stringify({ id }, null, 2) },
        { ns: 'C', path: `videos/${id}/video.webm`, mime: 'video/webm', data: `video ${id}`, cluster: 'raw' },
        { ns: 'C', path: `videos/${id}/video.webp`, mime: 'image/webp', data: 'x' },
        ...(title ? [{ ns: 'C', path: `index/${slug}`, title, front: true, data: stub(title, `watch/${slug}`) }] : []),
      ]),
      ...filler(9, 'watch'),
    ],
    books: [
      { ns: 'C', path: 'index/book_7', title: 'The Art of Fire', front: true, data: stub('The Art of Fire', 'book/7') },
      ...filler(10, 'book'),
      { ns: 'C', path: 'plain/books.html', data: '<html><head></head><body><a href="book_the-art-of-fire.html">The Art of Fire</a></body></html>' },
      { ns: 'C', path: 'plain/book_the-art-of-fire.html', data: '<html><head></head><body><h1>The Art of Fire</h1><a href="../7.html">Read</a></body></html>' },
      { ns: 'C', path: '7.html', data: '<html><head></head><body>Gather dry tinder.</body></html>' },
    ],
    app: [
      ...filler(11, 'page'),
      { ns: 'C', path: 'sim.html', data: '<html><head><title>Sim</title></head><body style="background:black"><script src="s.js"></script></body></html>' },
      { ns: 'C', path: 'about.html', data: '<html><head></head><body><p>About these simulations</p></body></html>' },
    ],
    textbook: [
      { ns: 'C', path: 'content/shared.json', mime: 'application/json', data: JSON.stringify({ rootPagePath: '', libraryOnlineUrl: 'https://med.example.org', pages: [
        ['1', 'Home', ''], ['2', 'Bookshelves', 'Bookshelves'], ['3', 'First Aid &amp; Care', 'Bookshelves/First_Aid'], ['4', '1: Burns', "Bookshelves/First_Aid/01:_Burns_(it's_hot)"], ['5', '2: Area \\(m^2\\)', 'Bookshelves/First_Aid/02:_Area'], ['6', 'Gone', 'Bookshelves/Gone'],
      ].map(([id, title, path]) => ({ id, title, path })) }) },
      ...Object.entries({
        1: '<p>Welcome</p><a target="_blank" href="#/Bookshelves" rel="internal">Shelves</a>',
        2: '', 3: '<p>Contents of the book</p>',
        4: '<p>Cool the burn with water.</p><img src="content/pics/a%2520b.png"/><img src="content/data:image/png;base64,AAAA"/><a href="#/Bookshelves/First_Aid/02%3A_Area?anchor=skin">Area</a> <a href="#/Bookshelves/Gone">Gone</a> <a href="#note">Note</a><script>alert(1)</script>',
        5: '<p id="skin">About \\(\\frac{9}{100}\\) of the skin</p>\\[A = \\sqrt{\\frac{h w}{3600}}\\]',
      }).flatMap(([id, htmlBody]) => [
        { ns: 'C', path: `content/page_content_${id}.json`, mime: 'application/json', data: JSON.stringify({ htmlBody }) },
        { ns: 'C', path: `index/page_${id}`, title: `Page ${id}`, front: true, data: stub(`Page ${id}`, 'x') },
      ]),
      { ns: 'C', path: 'content/pics/a%20b.png', mime: 'image/png', data: PNG, cluster: 'raw' },
      ...filler(9, 'y'),
    ],
  }[kind];
  return buildZim([main, ...parts, { ns: 'M', path: 'Title', mime: 'text/plain', data: `Script ${kind}` }, { ns: 'W', path: 'mainPage', redirect: 'C/index.html' }], { main: 'W/mainPage', clusters: { raw: { comp: 'none' } } });
}

/** A map of the Kiwix catalog (maps2zim), as small as can be: two vector tiles, its style, a font, icons and a place. */
export function mapZim({ zero = 'tile zero', one = 'tile one' } = {}) {
  const file = (path, mime, data) => ({ ns: 'C', path, mime, data });
  const style = (name, extra = []) => JSON.stringify({
    version: 8, name, glyphs: './fonts/{fontstack}/{range}.pbf', sprite: './sprites/ofm/ofm',
    sources: { shaded: { type: 'raster', tiles: ['./natural_earth/{z}/{x}/{y}.webp'], maxzoom: 6, tileSize: 256 }, openmaptiles: { type: 'vector', url: './planet' }, spy: { type: 'raster', tiles: ['https://example.org/{z}/{x}/{y}.png'] } },
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': name } }, { id: 'relief', type: 'raster', source: 'shaded' }, { id: 'spy', type: 'raster', source: 'spy' },
      { id: 'road', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation' }, ...extra],
  });
  return buildZim([
    { ns: 'C', path: 'index.html', title: 'Maps', front: true, data: SHELL('Please enable JavaScript') },
    { ns: 'C', path: 'search/Atafu', title: 'Atafu', front: true, data: '<html><head><title>Atafu</title><meta http-equiv="refresh" content="0;URL=\'../index.html#lat=-8.558&lon=-172.497&zoom=6\'" /></head><body></body></html>' },
    ...filler(9, 'none'),
    file('tiles/0/0/0.pbf', 'application/x-protobuf', zero), file('tiles/1/0/1.pbf', 'application/x-protobuf', one),
    file('planet', 'application/json', JSON.stringify({ vector_layers: [{ id: 'transportation', fields: { name: 'String' } }, { id: 'water' }] })),
    file('content/config.json', 'application/json', JSON.stringify({ zimName: 'maps_en_tokelau', boundingBox: [[-176.8, -11], [-167.4, -6.6]] })),
    file('assets/kiwix-light', 'application/json', style('white')), file('assets/kiwix-dark', 'application/json', style('black')),
    file('fonts/Noto Sans Regular/0-255.pbf', 'application/octet-stream', 'font'), file('sprites/ofm/ofm.json', 'application/json', '{}'), file('sprites/ofm/ofm.png', 'image/png', png),
    { ns: 'M', path: 'Title', mime: 'text/plain', data: 'Maps of Tokelau' }, { ns: 'M', path: 'Scraper', mime: 'text/plain', data: 'maps2zim v0.2.1' },
    { ns: 'W', path: 'mainPage', redirect: 'C/index.html' },
  ], { main: 'W/mainPage' });
}

/**
 * A vector tile (MVT): layers { name: [{ type: 1 point | 2 line | 3 polygon, at: [[x, y], …] (of 4096), tags }] }.
 * The Android app's resources/library/map.zim is mapZim() with such tiles: see vectorMapZim().
 */
export function vectorTile(layers) {
  const varint = (n) => { const out = []; while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } out.push(n); return Buffer.from(out); };
  const part = (field, data) => Buffer.concat([varint(field << 3 | 2), varint(data.length), data]);
  const ints = (list) => Buffer.concat(list.map(varint));
  const zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
  return Buffer.concat(Object.entries(layers).map(([name, features]) => {
    const keys = []; const values = [];
    const index = (list, v) => { if (!list.includes(v)) list.push(v); return list.indexOf(v); };
    const drawn = features.map(({ type, at, tags = {} }) => {
      let x = 0; let y = 0;
      const steps = at.map(([a, b]) => { const d = [zig(a - x), zig(b - y)]; x = a; y = b; return d; });
      const shape = [9, ...steps[0], ...(steps.length > 1 ? [(steps.length - 1) << 3 | 2, ...steps.slice(1).flat()] : []), ...(type === 3 ? [15] : [])];
      return part(2, Buffer.concat([part(2, ints(Object.entries(tags).flatMap(([k, v]) => [index(keys, k), index(values, v)]))), Buffer.from([0x18, type]), part(4, ints(shape))]));
    });
    return part(3, Buffer.concat([part(1, Buffer.from(name)), ...drawn, ...keys.map((k) => part(3, Buffer.from(k))),
      ...values.map((v) => part(4, typeof v === 'string' ? part(1, Buffer.from(v)) : Buffer.concat([Buffer.from([0x28]), varint(v)]))), Buffer.from([0x28]), varint(4096)]));
  }));
}

/** A map whose tiles can be drawn: water in the left half, a main road across the middle, and a town. */
export const vectorMapZim = () => mapZim({
  zero: vectorTile({
    water: [{ type: 3, at: [[0, 0], [2048, 0], [2048, 4096], [0, 4096]], tags: { class: 'ocean' } }],
    transportation: [{ type: 2, at: [[0, 2048], [4096, 2048]], tags: { class: 'primary' } }],
    place: [{ type: 1, at: [[3072, 1000]], tags: { class: 'town', name: 'Atafu', rank: 3 } }],
  }),
  one: vectorTile({ water: [{ type: 3, at: [[0, 0], [4096, 0], [4096, 4096], [0, 4096]] }] }),
});
