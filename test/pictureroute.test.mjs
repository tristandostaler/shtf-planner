// Routes read from the picture of a map. The Android app has the same tests (PictureRouterTest).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as R from '../shared/pictureroute.mjs';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-routes-'));
let crud, tools;
before(async () => { crud = await import('../server/crud.mjs'); tools = await import('../server/ai/tools.mjs'); });

const LAND = [242, 239, 233], ROAD = [255, 255, 255], INK = [60, 60, 60], WATER = [170, 211, 223];
/** A picture of land with rectangles [x, y, w, h, colour] on it. */
function picture(w, h, rects, land = LAND) {
  const px = new Uint8ClampedArray(w * h * 4);
  const fill = (x0, y0, rw, rh, c) => { for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) px.set([...c, 255], (y * w + x) * 4); };
  fill(0, 0, w, h, land);
  for (const [x, y, rw, rh, c] of rects) fill(x, y, rw, rh, c);
  return px;
}
// A road along the top, one down the right side: the way from the top left to the bottom right goes round the corner.
const CORNER = [[10, 20, 280, 8, ROAD], [282, 20, 8, 170, ROAD]];
const passes = (path, x, y, d = 8) => path.some((p) => Math.hypot(p.x - x, p.y - y) <= d);

test('a route follows the roads instead of cutting across', () => {
  const map = R.analyse(picture(300, 200, CORNER), 300, 200, { known: true });
  const { path, off } = R.routeBetween(map, 'drive', { x: 15, y: 24 }, { x: 286, y: 185 });
  assert.ok(passes(path, 286, 24, 12), 'goes round the corner');
  assert.equal(off.length, 0);
  assert.ok(path.length < 12, 'straightened');
});

test('lettering over a road does not cut it, water does', () => {
  const letters = [100, 112, 124, 136].map((x) => [x, 18, 7, 12, INK]);
  const named = R.routeBetween(R.analyse(picture(300, 200, [...CORNER, ...letters]), 300, 200, { known: true }), 'drive', { x: 15, y: 24 }, { x: 270, y: 24 });
  assert.equal(named.off.length, 0);
  assert.ok(named.path.every((p) => Math.abs(p.y - 24) < 9));
  const cut = R.routeBetween(R.analyse(picture(300, 200, [...CORNER, [120, 0, 40, 200, WATER]]), 300, 200, { known: true }), 'drive', { x: 15, y: 24 }, { x: 270, y: 24 });
  assert.equal(cut.off.length, 1, 'the crossing is marked for checking');
});

test('a tap beside a road starts on it, and the line reaches the tap', () => {
  const map = R.analyse(picture(300, 200, CORNER), 300, 200, { known: true });
  const { path } = R.routeBetween(map, 'drive', { x: 50, y: 45 }, { x: 250, y: 24 });
  assert.deepEqual(path[0], { x: 50, y: 45 });
  assert.ok(passes(path, 50, 27, 3));
});

test('a map with other colours: no roads until one is shown, then it follows them', () => {
  const brown = [150, 70, 40], px = picture(300, 200, CORNER.map((r) => [...r.slice(0, 4), brown]), [225, 235, 205]);
  assert.equal(R.analyse(px, 300, 200).roads, 0);
  const c = R.roadColorAt(px, 300, 200, 150, 24);
  assert.deepEqual(c, brown);
  const { path, off } = R.routeBetween(R.analyse(px, 300, 200, { colors: [c] }), 'drive', { x: 15, y: 24 }, { x: 286, y: 185 });
  assert.ok(passes(path, 286, 24, 12) && !off.length);
});

test('a white page is not one big road', () => {
  assert.equal(R.analyse(picture(300, 200, [[10, 20, 280, 3, INK]], [255, 255, 255]), 300, 200).roads, 0);
});

test('tiles for a leg: the closest zoom that fits, and none when it is too long', () => {
  const a = { lat: 45.4, lon: -71.9 };
  assert.equal(R.legTiles(a, { lat: 45.41, lon: -71.89 })[0].z, 16);
  const far = R.legTiles(a, { lat: 45.5, lon: -71.7 });
  assert.ok(far.length && far[0].z < 16 && far.every((t) => t.cols * t.rows <= R.LEG_TILES));
  assert.deepEqual(R.legTiles(a, { lat: 46.4, lon: -70.9 }), []);
  assert.equal(R.legTiles(a, { lat: 45.41, lon: -71.89 }, 10, 12)[0].z, 12, 'a map that stops earlier is read at its closest zoom');
  const t = far[0], p = R.tilePosition(t, R.tilePixel(t, a));
  assert.ok(Math.abs(p.lat - a.lat) < 1e-9 && Math.abs(p.lon - a.lon) < 1e-9);
});

const line = (...p) => p.map(([lat, lon]) => ({ lat, lon }));
const sample = () => ({
  stops: line([45, -72], [45, -71.99], [45.01, -71.99]),
  legs: [{ line: line([45, -72], [45, -71.995], [45, -71.99]), drawn: false, off: [line([45, -71.998], [45, -71.997])] }, { line: line([45, -71.99], [45.01, -71.99]), drawn: true, off: [] }],
});

test('a saved route reads back the same; anything else is refused', () => {
  assert.equal(R.encodeLine(line([38.5, -120.2], [40.7, -120.95], [43.252, -126.453])), '_p~iF~ps|U_ulLnnqC_mqNvxq`@', "Google's published example");
  assert.deepEqual(R.unpackRoute(JSON.parse(JSON.stringify(R.packRoute(sample())))), sample());
  for (const bad of [null, {}, { stops: '', legs: [] }, { stops: '_p~iF', legs: [{}] }, { stops: 5, legs: 'x' }]) assert.equal(R.unpackRoute(bad), null);
  assert.ok(Math.abs(R.routeLength(sample()) - 1898) < 5);
  assert.ok(R.offRoadLength(sample()) > 70 && R.offRoadLength(sample()) < 90);
});

test('a hand-drawn line replaces the part of the route between its ends, whichever way it was drawn', () => {
  const pen = line([45.0001, -71.997], [44.998, -71.99], [45.005, -71.9899]);
  for (const l of [pen, [...pen].reverse()]) {
    const r = R.drawInto(sample(), l);
    assert.equal(r.stops.length, r.legs.length + 1);
    r.legs.forEach((g, i) => { assert.deepEqual(g.line[0], r.stops[i]); assert.deepEqual(g.line.at(-1), r.stops[i + 1]); });
    assert.deepEqual(r.stops[0], sample().stops[0]);
    assert.deepEqual(r.stops.at(-1), sample().stops.at(-1));
    assert.ok(r.legs[1].drawn && r.legs[1].line.some((p) => p.lat === 44.998));
  }
});

test('GPX has every point once, and a safe name', () => {
  const g = R.toGpx('A <b> & "c"', sample());
  assert.equal(g.split('<trkpt').length - 1, 4);
  assert.ok(!g.includes('<b>'));
});

test('routes are records: saved, undone, and the assistant does not see the line', async () => {
  const ctx = { source: 'user', batch: crud.newBatch() };
  const r = crud.create('routes', { name: 'Way out', distance_km: 1.9, shape: R.packRoute(sample()) }, ctx);
  assert.equal(r.mode, 'drive');
  assert.deepEqual(R.unpackRoute(crud.get('routes', r.id).shape), sample());
  const seen = await tools.runTool('list_records', { collection: 'routes' }, { source: 'assistant', batch: crud.newBatch() });
  assert.equal(seen.result.records[0].name, 'Way out');
  assert.ok(!('shape' in seen.result.records[0]));
  const del = { source: 'user', batch: crud.newBatch() };
  crud.remove('routes', r.id, del);
  assert.equal(crud.list('routes').length, 0);
  crud.undoBatch(del.batch);
  assert.deepEqual(R.unpackRoute(crud.list('routes')[0].shape), sample());
});
