// The maps of the Kiwix catalog (made by openZIM's maps2zim, one per country): an archive that holds a tile set, and the
// MapLibre style, fonts and icons to draw it with. Its own page is a script, which Ready never runs, so the map is shown
// on Offline maps instead, from the archive itself. Everything read here is data: the style is rebuilt with only
// addresses of this same archive, so a map can never make the browser ask another site for anything.
// `zimMap`, `zimTile` and `zimPlace` are ported to the Android app as ZimMap.kt: change both.

const TILE = /^tiles\/(\d+)\/\d+\/\d+\.(pbf|mvt|png|jpe?g|webp)$/;
const FORMAT = { mvt: 'pbf', jpeg: 'jpg' };
/** Layers of the OpenMapTiles schema, for an archive that does not list its own. */
const LAYERS = ['landcover', 'landuse', 'park', 'water', 'waterway', 'aeroway', 'building', 'boundary', 'transportation', 'transportation_name', 'water_name', 'place', 'poi', 'aerodrome_label'];

function json(doc, path) {
  const e = doc.find('C', path);
  if (!e) return null;
  try { return JSON.parse(doc.content(doc.resolve(e), 8 * 1024 * 1024).toString('utf8')); } catch (x) { if (x.pending) throw x; return null; }
}

export const isZimMap = (doc) => /^maps2zim/i.test(doc.meta('Scraper') || '');

/** [west, south, east, north] when it is a real box. One that crosses the date line gets the whole width. */
export function mapBounds(b) {
  if (!Array.isArray(b)) return null;
  let [w, s, e, n] = b.flat().map(Number);
  if (b.flat().length !== 4 || ![w, s, e, n].every(Number.isFinite)) return null;
  s = Math.max(-85.05, s); n = Math.min(85.05, n);
  if (!(s < n)) return null;
  if (!(w < e) || w < -180 || e > 180) { w = -180; e = 180; }
  return [w, s, e, n];
}

/** What a map archive holds, as maps.mjs describes any map, or null when it is not one. */
export function zimMap(doc) {
  if (!isZimMap(doc)) return null;
  let ext = null, minzoom = null, maxzoom = null;
  for (let z = 0; z <= 22; z++) {
    const i = doc.lowerBound('C', `tiles/${z}/`);
    const m = i < doc.count && TILE.exec(doc.entry(i).path);
    if (!m || Number(m[1]) !== z) continue;
    ext ??= m[2];
    minzoom ??= z;
    maxzoom = z;
  }
  if (!ext) return null;
  const about = json(doc, 'planet');
  const bounds = mapBounds(json(doc, 'content/config.json')?.boundingBox) || mapBounds(about?.bounds) || [-180, -85.05, 180, 85.05];
  const format = FORMAT[ext] || ext;
  const layers = (Array.isArray(about?.vector_layers) ? about.vector_layers : []).map((l) => l?.id).filter((id) => typeof id === 'string');
  return {
    format, ext, minzoom, maxzoom, bounds, center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, Math.min(maxzoom, minzoom + 4)],
    title: doc.meta('Title'), attribution: '© OpenStreetMap contributors', vector_layers: format === 'pbf' ? (layers.length ? layers : LAYERS).map((id) => ({ id })) : null,
    styled: format === 'pbf' && !!zimStyle(doc),
  };
}

export function zimTile(doc, meta, z, x, y) {
  const e = doc.find('C', `tiles/${z}/${x}/${y}.${meta.ext}`);
  return e ? doc.content(doc.resolve(e), 32 * 1024 * 1024) : null;
}

/** An address inside the archive ("./sprites/a"), or null for any other. */
const inside = (u) => (typeof u === 'string' && !/^[a-z][a-z0-9+.-]*:|^\/|\\|(^|\/)\.\.(\/|$)/i.test(u) ? u.replace(/^(\.\/)+/, '') : null);

/**
 * The archive's own style, with every address relative to /api/maps/<id>/: "tiles/{z}/{x}/{y}" and "part/<file>". Null when
 * it has none. Only what draws the map is kept.
 */
export function zimStyle(doc, dark = false) {
  const names = ['assets/kiwix-light', 'assets/kiwix-dark'];
  const raw = (dark ? names.reverse() : names).map((n) => json(doc, n)).find((s) => Array.isArray(s?.layers));
  if (!raw) return null;
  const sources = {};
  for (const [id, s] of Object.entries(raw.sources || {})) {
    if (s?.type === 'vector') sources[id] = { type: 'vector', tiles: ['tiles/{z}/{x}/{y}'] };
    else if (s?.type === 'raster') {
      const tiles = inside(s.tiles?.[0]);
      if (tiles) sources[id] = { type: 'raster', tiles: [`part/${tiles}`], tileSize: Number(s.tileSize) || 256, minzoom: Number(s.minzoom) || 0, maxzoom: Number(s.maxzoom) || 6 };
    }
  }
  const glyphs = inside(raw.glyphs), sprite = inside(raw.sprite);
  const layers = raw.layers.filter((l) => l && (l.type === 'background' || Object.hasOwn(sources, l.source)));
  if (!layers.some((l) => sources[l.source]?.type === 'vector')) return null;
  return { version: 8, sources, ...(glyphs ? { glyphs: `part/${glyphs}` } : {}), ...(sprite ? { sprite: `part/${sprite}` } : {}), layers };
}

const PART = { pbf: 'application/x-protobuf', json: 'application/json', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' };
/** A font, icon or background picture its style asks for: { type, body } or null. */
export function zimPart(doc, path) {
  const type = PART[/\.([a-z]+)$/.exec(path)?.[1]];
  const e = type && !/^(tiles|assets|content)\//.test(path) && doc.find('C', path);
  return e ? { type, body: doc.content(doc.resolve(e), 32 * 1024 * 1024) } : null;
}

/** Where a place page of the archive ("search/Atafu") points: { lat, lon, zoom }, or null. */
export function zimPlace(doc, path) {
  const e = /^C\/search\//.test(path) && doc.lookup(path);
  if (!e) return null;
  const m = /#lat=(-?[\d.]+)&(?:amp;)?lon=(-?[\d.]+)(?:&(?:amp;)?zoom=([\d.]+))?/.exec(doc.content(e, 1024 * 1024).toString('utf8'));
  const lat = Number(m?.[1]), lon = Number(m?.[2]);
  return m && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon, zoom: Number(m[3]) || null } : null;
}
