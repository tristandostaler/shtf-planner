// Which map tiles cover an area, for saving street-map areas offline. Standard 256 px web-map tiles (z/x/y, y from
// the top). An area is { west, south, east, north } in degrees; east may pass 180 when it crosses the date line.

const ESRI = 'https://services.arcgisonline.com/arcgis/rest/services';
/**
 * The online maps, saved on the device as they are viewed. `id` is also the value of the `default_map` setting.
 * `labels`: see-through tiles with the names, drawn over the map. `gaps`: some places have no picture at the closest
 * zooms; `tilemap` tells where. Ported to the Android app as `OnlineMaps.kt`: change both.
 */
export const ONLINE_MAPS = [
  { id: 'online', name: 'Street map', by: 'OpenStreetMap', about: 'streets and places', maxzoom: 19, tileBytes: 20_000,
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors' },
  { id: 'opentopo', name: 'Topographic map', by: 'OpenTopoMap', about: 'contour lines, trails and relief', maxzoom: 17, tileBytes: 40_000,
    url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', attribution: 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)' },
  { id: 'esri-dark', name: 'Dark map', by: 'Esri', about: 'easy on the eyes at night', maxzoom: 16, tileBytes: 12_000,
    url: `${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, labels: `${ESRI}/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`,
    gaps: true, tilemap: `${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tilemap/{z}/{y}/{x}/1/1?f=json`,
    attribution: 'Powered by Esri | Esri, HERE, Garmin, © OpenStreetMap contributors, and the GIS user community' },
  { id: 'esri-satellite', name: 'Satellite', by: 'Esri', about: 'pictures from above', maxzoom: 19, tileBytes: 20_000,
    url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
    gaps: true, tilemap: `${ESRI}/World_Imagery/MapServer/tilemap/{z}/{y}/{x}/1/1?f=json`,
    attribution: 'Powered by Esri | Esri, Vantor, Earthstar Geographics, and the GIS User Community' },
];
export const onlineMap = (id) => ONLINE_MAPS.find((m) => m.id === id);
export const tileAddress = (template, z, x, y) => template.replace('{z}', z).replace('{x}', x).replace('{y}', y);

// Tiles sent between browsers, Ready and phones: for each its zoom, column and row (4 bytes each), when it was saved
// (ms, 8 bytes), then the size of its picture (4 bytes) and the picture; big-endian. A list of tiles has only the first
// TILE_HEAD bytes of each. The Android app reads and writes the same (`HubTiles.kt`): change both.
export const TILE_HEAD = 20;
export function writeTileHead(view, at, t) {
  view.setInt32(at, t.z); view.setInt32(at + 4, t.x); view.setInt32(at + 8, t.y);
  view.setBigInt64(at + 12, BigInt(Math.floor(t.at)));
}
export function readTileHead(view, at) {
  return { z: view.getInt32(at), x: view.getInt32(at + 4), y: view.getInt32(at + 8), at: Number(view.getBigInt64(at + 12)) };
}
/** Tiles as { z, x, y, at, data: Uint8Array } in one piece. */
export function packTiles(list) {
  const out = new Uint8Array(list.reduce((n, t) => n + TILE_HEAD + 4 + t.data.length, 0)), view = new DataView(out.buffer);
  let p = 0;
  for (const t of list) {
    writeTileHead(view, p, t);
    view.setInt32(p + TILE_HEAD, t.data.length);
    out.set(t.data, p + TILE_HEAD + 4);
    p += TILE_HEAD + 4 + t.data.length;
  }
  return out;
}
/** Throws when the piece is cut short. */
export function unpackTiles(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
  for (let p = 0; p < bytes.byteLength;) {
    const head = readTileHead(view, p), size = view.getInt32(p + TILE_HEAD), from = p + TILE_HEAD + 4;
    if (size < 0 || from + size > bytes.byteLength) throw new Error('Damaged');
    out.push({ ...head, data: bytes.subarray(from, from + size) });
    p = from + size;
  }
  return out;
}

export const OSM_MAX_ZOOM = 19;
/** How far any map can be zoomed in (256 px tiles): past its own closest zoom, its pictures are enlarged. The Android app has the same one. */
export const VIEW_MAX_ZOOM = 26;
/** New tiles one "Save this area" may download: the map services do not allow bulk downloads. */
export const AREA_TILE_LIMIT = 10_000;
/** Saving an area stops once the map service has refused this many tiles in a row. More than are downloaded at once, so one bad moment is not enough. */
export const REFUSALS_LIMIT = 20;

const MAX_LAT = 85.05112878;
const mercX = (lon) => (lon + 180) / 360;
const mercY = (lat) => {
  const r = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};

/** First column, number of columns, first row and last row covering an area at one zoom. */
function span(b, z) {
  const n = 2 ** z;
  const x0 = Math.floor(mercX(b.west) * n);
  const cols = Math.min(n, Math.floor(mercX(b.east) * n) - x0 + 1);
  const row = (lat) => Math.max(0, Math.min(n - 1, Math.floor(mercY(lat) * n)));
  return { n, x0, cols, y0: row(b.north), y1: row(b.south) };
}

/** How many tiles cover an area over a range of zooms, without listing them (it can be millions). */
export function countTiles(b, lo, hi) {
  let total = 0;
  for (let z = lo; z <= hi; z++) { const s = span(b, z); total += s.cols * (s.y1 - s.y0 + 1); }
  return total;
}

/** The tiles covering an area over a range of zooms, as [z, x, y]. */
export function listTiles(b, lo, hi) {
  const out = [];
  for (let z = lo; z <= hi; z++) {
    const s = span(b, z);
    for (let y = s.y0; y <= s.y1; y++) for (let i = 0; i < s.cols; i++) out.push([z, (((s.x0 + i) % s.n) + s.n) % s.n, y]);
  }
  return out;
}

/** The zooms to offer first: the one on screen and up to two closer ones, as many as fit the limit. */
export function defaultRange(b, z, limit = AREA_TILE_LIMIT, maxzoom = OSM_MAX_ZOOM) {
  let hi = Math.min(maxzoom, z + 2);
  while (hi > z && countTiles(b, z, hi) > limit) hi--;
  return [z, hi];
}

/**
 * The part of the tile `up` zooms further out (a size×size picture) that covers tile (x, y). At least one pixel,
 * so any zoom can be drawn from any coarser tile.
 */
export function ancestorPart(x, y, up, size = 256) {
  const f = 2 ** up;
  return { x: Math.floor(x / f), y: Math.floor(y / f), sx: Math.floor(((x % f) * size) / f), sy: Math.floor(((y % f) * size) / f), s: Math.max(1, Math.floor(size / f)) };
}

const detail = (z) => (z <= 5 ? 'countries' : z <= 8 ? 'regions and highways' : z <= 11 ? 'towns and main roads' : z <= 13 ? 'all roads and villages' : z <= 15 ? 'streets, trails and rivers' : z <= 17 ? 'paths and buildings' : 'house numbers');
/** What a range of zooms shows, in plain words. */
export const zoomDetail = (lo, hi) => (detail(lo) === detail(hi) ? `Shows ${detail(hi)}.` : `From ${detail(lo)} down to ${detail(hi)}.`);
