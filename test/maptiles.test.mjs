// Which tiles "Save this area offline" downloads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ancestorPart, countTiles, defaultRange, listTiles, ONLINE_MAPS, onlineMap, tileAddress, zoomDetail } from '../shared/maptiles.mjs';

const montreal = { west: -73.62, south: 45.47, east: -73.52, north: 45.54 };

test('tiles of an area match OpenStreetMap numbering, and the count matches the list', () => {
  const at13 = listTiles(montreal, 13, 13).map((t) => t.join('/'));
  assert.ok(at13.includes('13/2421/2930'));
  for (const [lo, hi] of [[0, 3], [10, 14], [13, 13]]) assert.equal(listTiles(montreal, lo, hi).length, countTiles(montreal, lo, hi));
  assert.equal(new Set(at13).size, at13.length);
});

test('areas across the date line wrap, and the whole world is each tile once', () => {
  const xs = listTiles({ west: 170, south: -10, east: 190, north: 10 }, 4, 4).map((t) => t[1]);
  assert.ok(xs.includes(15) && xs.includes(0) && xs.every((x) => x >= 0 && x < 16));
  assert.deepEqual(listTiles({ west: -400, south: -90, east: 400, north: 90 }, 1, 1).map((t) => t.join('/')).sort(), ['1/0/0', '1/0/1', '1/1/0', '1/1/1']);
});

test('the first range offered fits the limit', () => {
  assert.deepEqual(defaultRange(montreal, 13), [13, 15]);
  assert.deepEqual(defaultRange({ west: -40, south: -20, east: 40, north: 50 }, 8), [8, 8]);
  assert.deepEqual(defaultRange(montreal, 19), [19, 19]);
  assert.equal(zoomDetail(12, 15), 'From all roads and villages down to streets, trails and rivers.');
});

test('a zoomed-out tile stands in for a missing one', () => {
  assert.deepEqual(ancestorPart(2421, 2930, 1), { x: 1210, y: 1465, sx: 128, sy: 0, s: 128 });
  for (let up = 1; up <= 19; up++) {
    const last = 2 ** 19 - 1, p = ancestorPart(last, last, up);
    assert.ok(p.s >= 1 && p.sx + p.s <= 256 && p.sy + p.s <= 256);
  }
});

test('the online maps: their addresses, zooms and credits', () => {
  assert.deepEqual(ONLINE_MAPS.map((m) => m.id), ['online', 'opentopo', 'esri-dark', 'esri-satellite']);
  assert.equal(tileAddress(onlineMap('online').url, 13, 2421, 2930), 'https://tile.openstreetmap.org/13/2421/2930.png');
  assert.equal(tileAddress(onlineMap('opentopo').url, 13, 2421, 2930), 'https://a.tile.opentopomap.org/13/2421/2930.png');
  // Esri puts the row before the column.
  for (const id of ['esri-dark', 'esri-satellite']) assert.match(tileAddress(onlineMap(id).url, 13, 2421, 2930), /^https:\/\/services\.arcgisonline\.com\/.*\/tile\/13\/2930\/2421$/);
  assert.match(tileAddress(onlineMap('esri-satellite').tilemap, 13, 2421, 2930), /\/tilemap\/13\/2930\/2421\/1\/1\?f=json$/);
  for (const m of ONLINE_MAPS) assert.ok(m.attribution && m.maxzoom <= 19);
  assert.equal(onlineMap('3'), undefined); // an uploaded map's id
  assert.deepEqual(defaultRange(montreal, 15, 1000, onlineMap('esri-dark').maxzoom), [15, 16]);
});
