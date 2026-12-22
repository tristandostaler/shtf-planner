// Which map tiles cover an area, for saving street-map areas offline. Standard 256 px web-map tiles (z/x/y, y from
// the top). An area is { west, south, east, north } in degrees; east may pass 180 when it crosses the date line.

export const OSM_MAX_ZOOM = 19;
/** New tiles one "Save this area" may download: OpenStreetMap's tile policy does not allow bulk downloads. */
export const AREA_TILE_LIMIT = 400;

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
export function defaultRange(b, z, limit = AREA_TILE_LIMIT) {
  let hi = Math.min(OSM_MAX_ZOOM, z + 2);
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
