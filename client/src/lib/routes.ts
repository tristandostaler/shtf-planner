import * as maplibregl from 'maplibre-gl';
import { BASE } from './api';
import { streetTile } from './streetMap';
import { onlineMap } from '../../../shared/maptiles.mjs';
import { legTiles, roadColorAt, tilePixel, tilePosition } from '../../../shared/pictureroute.mjs';

// Route planning on the map being looked at. The part of the map around a leg is drawn into a picture, and the
// route follows the roads it shows (shared/pictureroute.mjs). It all happens in the browser, so it works offline
// wherever the map itself does.

export type Pos = { lat: number; lon: number };
export type Leg = { line: Pos[]; drawn: boolean; off: Pos[][] };
export type Route = { stops: Pos[]; legs: Leg[] };
export type Mode = 'drive' | 'walk';
type Px = { x: number; y: number };

/** Part of a map as a picture, and where its pixels are. */
type Picture = { key: string; w: number; h: number; data: ImageData; toPx: (p: Pos) => Px; toPos: (p: Px) => Pos; known: boolean };
/** What the planner reads: draws the area around two positions. `reuse` says whether the last picture will do. */
export type PictureSource = { id: string; teachable: boolean; picture: (a: Pos, b: Pos) => Promise<Picture> };

const NOT_ENOUGH = 'This part of the map is not saved in enough detail. View it zoomed in while online first, or draw this part by hand.';
const TOO_FAR = 'These points are too far apart to follow the roads in one go. Add a stop between them.';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#ebebe6'; // missing tiles: like land, not a road
  g.fillRect(0, 0, w, h);
  return g;
}
const tilePicture = (key: string, t: any, data: ImageData, known: boolean): Picture =>
  ({ key: `${key}/${t.z}/${t.x}/${t.y}/${t.cols}x${t.rows}`, w: t.cols * 256, h: t.rows * 256, data, known, toPx: (p) => tilePixel(t, p), toPos: (p) => tilePosition(t, p) });

/** Draws the closest zoom that is there: every zoom that fits is tried until one is nearly complete. */
async function fromTiles(key: string, options: any[], load: (z: number, x: number, y: number) => Promise<Blob | null>, known: boolean) {
  if (!options.length) throw new Error(TOO_FAR);
  let best: { t: any; g: CanvasRenderingContext2D; missing: number } | null = null;
  for (const t of options) {
    const g = canvas(t.cols * 256, t.rows * 256), total = t.cols * t.rows;
    let next = 0, missing = 0;
    const worker = async () => {
      while (next < total) {
        const i = next++, col = i % t.cols, row = Math.floor(i / t.cols);
        const blob = await load(t.z, t.x + col, t.y + row).catch(() => null);
        const img = blob && await createImageBitmap(blob).catch(() => null);
        if (img) { g.drawImage(img, col * 256, row * 256, 256, 256); img.close(); } else missing++;
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    if (!best || missing / total < best.missing) best = { t, g, missing: missing / total };
    if (best.missing <= 0.1) break;
  }
  if (best!.missing > 0.5) throw new Error(NOT_ENOUGH);
  return tilePicture(key, best!.t, best!.g.getImageData(0, 0, best!.t.cols * 256, best!.t.rows * 256), known);
}

/** An online map. Only the street map's road colours are known; the others can be taught. */
export const streetSource = (map: string): PictureSource => {
  const known = map === 'online', id = known ? 'street' : map;
  return { id, teachable: !known, picture: (a, b) => fromTiles(id, legTiles(a, b, 0, onlineMap(map)!.maxzoom), (z, x, y) => streetTile(map, z, x, y, navigator.onLine), known) };
};

const rasterSource = (m: any): PictureSource => ({
  id: `map${m.id}`, teachable: true,
  picture: (a, b) => fromTiles(`map${m.id}`, legTiles(a, b, m.minzoom, m.maxzoom), async (z, x, y) => {
    const r = await fetch(`${BASE}/api/maps/${m.id}/tiles/${z}/${x}/${y}`, { credentials: 'same-origin' });
    return r.ok && r.status !== 204 ? r.blob() : null;
  }, false),
});

/** Vector maps hold the roads themselves: draw only those, in OpenStreetMap's colours, and read that. */
const vectorSource = (m: any, isRoad: (layer: string) => boolean): PictureSource => ({
  id: `map${m.id}`, teachable: false,
  picture: async (a, b) => {
    const t: any = legTiles(a, b, 0, 15)[0];
    if (!t) throw new Error(TOO_FAR);
    const layers = (m.vector_layers || []).map((l: any) => l.id).filter(isRoad);
    if (!layers.length) throw new Error('This vector map has no roads to follow.');
    const w = t.cols * 256, h = t.rows * 256, box = document.createElement('div');
    box.style.cssText = `position:fixed;left:-99999px;top:0;width:${w}px;height:${h}px;visibility:hidden`;
    document.body.append(box);
    const kind = ['to-string', ['coalesce', ['get', 'class'], ['get', 'kind'], ['get', 'highway'], '']];
    const has = (...v: string[]) => ['match', kind, v, true, false];
    const roads = (id: string, filter: any, color: string, width: number) => layers.map((l: string) => ({
      id: `${l}-${id}`, type: 'line', source: 'base', 'source-layer': l, filter: ['all', ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], filter],
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width },
    }));
    const PATHS = ['path', 'footway', 'cycleway', 'track', 'steps', 'pedestrian', 'bridleway'], BIG = ['motorway', 'highway', 'trunk'], MAIN = ['primary', 'secondary', 'tertiary', 'major_road'];
    const NOT = ['rail', 'transit', 'ferry', 'aerialway', 'pier', 'aeroway', 'runway', 'taxiway', 'railway'];
    try {
      const map = new maplibregl.Map({
        container: box, interactive: false, attributionControl: false, pixelRatio: 1, fadeDuration: 0, maxCanvasSize: [w, h], canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
        // MapLibre counts zoom for 512 px tiles.
        center: (() => { const c = tilePosition(t, { x: w / 2, y: h / 2 }); return [c.lon, c.lat] as [number, number]; })(), zoom: t.z - 1,
        style: {
          version: 8,
          sources: { base: { type: 'vector', tiles: [`${location.origin}${BASE}/api/maps/${m.id}/tiles/{z}/{x}/{y}`], minzoom: m.minzoom, maxzoom: m.maxzoom, ...(m.bounds ? { bounds: m.bounds } : {}) } },
          layers: [
            { id: 'bg', type: 'background', paint: { 'background-color': '#ebebe6' } },
            ...roads('path', has(...PATHS), '#fa8072', 3),
            ...roads('minor', ['!', has(...PATHS, ...BIG, ...MAIN, ...NOT)], '#ffffff', 4),
            ...roads('main', has(...MAIN), '#fcd6a4', 5),
            ...roads('big', has(...BIG), '#e892a2', 5),
          ],
        } as any,
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('The map took too long to draw')), 30_000);
          map.once('idle', () => { clearTimeout(timer); resolve(); });
        });
        const g = canvas(w, h);
        g.drawImage(map.getCanvas(), 0, 0, w, h);
        return tilePicture(`map${m.id}`, t, g.getImageData(0, 0, w, h), true);
      } finally { map.remove(); }
    } finally { box.remove(); }
  },
});

export const mapSource = (m: any, isRoad: (layer: string) => boolean) => (m.format === 'pbf' ? vectorSource(m, isRoad) : rasterSource(m));

/** A GeoPDF: the part of its page around the leg, drawn with pdf.js. */
export function pdfSource(m: any, getPage: () => Promise<any>): PictureSource {
  const [a, b, c] = m.georef.affine.x, [d, e, f] = m.georef.affine.y, det = a * e - b * d;
  return {
    id: `map${m.id}`, teachable: true,
    picture: async (from, to) => {
      const page = await getPage(), full = page.getViewport({ scale: 1 });
      const at = (v: any, p: Pos): Px => { const [x, y] = v.convertToViewportPoint(a * p.lon + b * p.lat + c, d * p.lon + e * p.lat + f); return { x, y }; };
      const A = at(full, from), B = at(full, to), room = Math.max(40, Math.max(Math.abs(A.x - B.x), Math.abs(A.y - B.y)) * 0.3);
      const x0 = Math.max(0, Math.min(A.x, B.x) - room), x1 = Math.min(full.width, Math.max(A.x, B.x) + room);
      const y0 = Math.max(0, Math.min(A.y, B.y) - room), y1 = Math.min(full.height, Math.max(A.y, B.y) + room);
      if (x1 - x0 < 2 || y1 - y0 < 2) throw new Error('That point is outside this map.');
      // 3 pixels a point (216 dpi) shows the thinnest roads; less for a long leg, to keep the picture small enough.
      const scale = Math.min(3, Math.sqrt(6.5e6 / ((x1 - x0) * (y1 - y0)))), w = Math.ceil((x1 - x0) * scale), h = Math.ceil((y1 - y0) * scale);
      if (scale < 0.8) throw new Error(TOO_FAR);
      const v = page.getViewport({ scale, offsetX: -x0 * scale, offsetY: -y0 * scale }), g = canvas(w, h);
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
      await page.render({ canvasContext: g, viewport: v, canvas: g.canvas }).promise;
      return {
        key: `map${m.id}/${x0}/${y0}/${w}/${h}`, w, h, data: g.getImageData(0, 0, w, h), known: false,
        toPx: (p) => at(v, p),
        toPos: (p) => { const [x, y] = v.convertToPdfPoint(p.x, p.y); return { lon: (e * (x - c) - b * (y - f)) / det, lat: (a * (y - f) - d * (x - c)) / det }; },
      };
    },
  };
}

// ---------------------------------------------------------------- road colours the user showed, by map, on this device

const COLORS_KEY = 'ready.road-colors';
export function roadColors(id: string): number[][] {
  try { const c = JSON.parse(localStorage.getItem(COLORS_KEY) || '{}')[id]; return Array.isArray(c) ? c : []; } catch { return []; }
}
export function setRoadColors(id: string, colors: number[][]) {
  let all: any = {};
  try { all = JSON.parse(localStorage.getItem(COLORS_KEY) || '{}'); } catch {}
  if (colors.length) all[id] = colors; else delete all[id];
  try { localStorage.setItem(COLORS_KEY, JSON.stringify(all)); } catch {}
}
/** The road colour at a tapped spot of the map. */
export async function readRoadColor(src: PictureSource, p: Pos): Promise<number[] | null> {
  const pic = await src.picture(p, p), at = pic.toPx(p);
  return roadColorAt(pic.data.data, pic.w, pic.h, at.x, at.y);
}

// ---------------------------------------------------------------- working out a leg

/** Follows roads in pictures of maps, one leg at a time. Call `stop` when done with it. */
export class RouteFinder {
  private worker: Worker | null = null;
  private last: Picture | null = null;
  private lastKey = '';
  private n = 0;
  private queue: Promise<unknown> = Promise.resolve();

  /** One at a time: the worker keeps a single picture. */
  leg(src: PictureSource, mode: Mode, a: Pos, b: Pos): Promise<Leg> {
    const r = this.queue.then(() => this.find(src, mode, a, b));
    this.queue = r.catch(() => {});
    return r;
  }
  stop() { this.worker?.terminate(); this.worker = null; this.last = null; }

  private async find(src: PictureSource, mode: Mode, a: Pos, b: Pos): Promise<Leg> {
    const colors = src.teachable ? roadColors(src.id) : [], tag = `${src.id}|${JSON.stringify(colors)}`;
    let send: Picture | null = null;
    // Good enough when both ends are well inside the last picture, and the leg isn't tiny compared with it.
    const fits = (p: Picture) => { const A = p.toPx(a), B = p.toPx(b), room = Math.max(80, Math.max(Math.abs(A.x - B.x), Math.abs(A.y - B.y)) * 0.2); return Math.abs(A.x - B.x) + Math.abs(A.y - B.y) > Math.max(150, 0.25 * Math.max(p.w, p.h)) && [A, B].every((q) => q.x > room && q.y > room && q.x < p.w - room && q.y < p.h - room); };
    if (!this.last || this.lastKey !== tag || !fits(this.last)) {
      send = await src.picture(a, b);
      this.last = send; this.lastKey = tag;
    }
    const pic = this.last!;
    this.worker ??= new Worker(new URL('./route.worker.ts', import.meta.url), { type: 'module' });
    const worker = this.worker, id = ++this.n;
    const buffer = send?.data.data.buffer;
    const r = await new Promise<any>((resolve, reject) => {
      worker.onmessage = (e) => { if (e.data.id === id) (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data)); };
      worker.onerror = () => { this.stop(); reject(new Error('Could not work out a route')); };
      worker.postMessage({ id, mode, a: pic.toPx(a), b: pic.toPx(b), picture: send && { data: buffer, w: send.w, h: send.h, options: { known: send.known, colors } } }, buffer ? [buffer] : []);
    });
    if (!r.roads) throw new Error(src.teachable ? 'No roads recognised here. Use “Road colour” and tap a road to show Ready what they look like on this map.' : 'No roads found on this part of the map.');
    const line = r.path.map(pic.toPos);
    line[0] = a; line[line.length - 1] = b;
    return { line: line.length > 1 ? line : [a, b], drawn: false, off: r.off.map((o: Px[]) => o.map(pic.toPos)) };
  }
}
