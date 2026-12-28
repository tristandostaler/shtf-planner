// Reading a typed position. The Android app reads the same ones: keep PositionParsingTest.kt the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePosition, looksLikePosition, toMgrs, toUtm, runCalculator } from '../shared/calculators.mjs';

const READ = [
  // Decimal degrees
  ['45.5017, -73.5673', 45.5017, -73.5673],
  [' 45.5017 -73.5673 ', 45.5017, -73.5673],
  ['45.5017;-73.5673', 45.5017, -73.5673],
  ['(45.5017, −73.5673)', 45.5017, -73.5673],
  ['45,5017 -73,5673', 45.5017, -73.5673],
  ['45,5017, -73,5673', 45.5017, -73.5673],
  ['75.123, 42.456', 75.123, 42.456],
  ['45, 73', 45, 73],
  ['lat: 45.5017 lon: -73.5673', 45.5017, -73.5673],
  ['Longitude -73.5673, Latitude 45.5017', 45.5017, -73.5673],
  // Letters instead of signs
  ['42N 71W', 42, -71],
  ['42.36N, 71.06W', 42.36, -71.06],
  ['42.36° N 71.06° W', 42.36, -71.06],
  ['N42.36 W71.06', 42.36, -71.06],
  ['71.06W 42.36N', 42.36, -71.06],
  ['33.8688 South 151.2093 East', -33.8688, 151.2093],
  ['45.5 nord, 73.5 ouest', 45.5, -73.5],
  ['42.36N, -71.06', 42.36, -71.06],
  // Degrees and minutes, with or without seconds
  ["45°30'N 73°34'W", 45.5, -73.566667],
  ['45°30′06″N 73°34′02″W', 45.501667, -73.567222],
  ['45º 30’ 06” N, 73º 34’ 02” W', 45.501667, -73.567222],
  ["45°30'06''N 73°34'02''W", 45.501667, -73.567222],
  ['45°30.1\'N 73°34.0\'W', 45.501667, -73.566667],
  ["45°30,1'N 73°34,2'W", 45.501667, -73.57],
  ['N45 30.1 W73 34.0', 45.501667, -73.566667],
  ['45 30 06 N 73 34 02 W', 45.501667, -73.567222],
  ['45 30 06 -73 34 02', 45.501667, -73.567222],
  ['45:30:06N 73:34:02W', 45.501667, -73.567222],
  ['45-30-06N 73-34-02W', 45.501667, -73.567222],
  ["45°30' -73°34'02\"", 45.5, -73.567222],
  ['45 deg 30 min N 73 deg 34 min W', 45.5, -73.566667],
  // Grid references
  ['18T XR 11928 39683', 45.5017, -73.5673],
  ['18TXR1192839683', 45.5017, -73.5673],
  ['MGRS 18 T XR 11928 39683', 45.5017, -73.5673],
  ['18T 611929 5039684', 45.5017, -73.5673],
  ['18T 611929 E 5039684 N', 45.5017, -73.5673],
  ['UTM 18 N 611929mE 5039684mN', 45.5017, -73.5673],
  ['56H 334369 6250948', -33.8688, 151.2093],
  ['56S 334369 6250948', -33.8688, 151.2093], // S as the southern hemisphere
];
const REFUSED = ['', '45.5', '1 Main St, Springfield', '12 rue Sherbrooke E, 45 avenue', '1234 Wellington', '10 Elm 55', '300 S 500 E', 'H2X 1Y4',
  '95, 200', '45.5 71 W', '42N 71', '42N 43N', '-42N 71W', '45 75 N 73 10 W', '45.5 30 N 73 W', '1, 2, 3', '4512 7334', '45.5 - 73.5', '99T XR 11928 39683', '18T XR 119 3968', '18T 611929 1000'];

test('typed positions are read in the common forms', () => {
  for (const [text, lat, lon] of READ) {
    const p = parsePosition(text);
    assert.ok(p && Math.abs(p.lat - lat) < 2e-5 && Math.abs(p.lon - lon) < 2e-5, `${text} -> ${JSON.stringify(p)}`);
  }
  // Band S is in the north: what Ready itself shows as UTM and MGRS reads back.
  for (const [lat, lon] of [[36.1, -115.17], [-33.8688, 151.2093], [4.6, -74.08], [-1.29, 36.82], [69.65, 18.96]]) {
    const u = toUtm({ lat, lon });
    for (const t of [toMgrs({ lat, lon }).mgrs, `${u.zone}${u.band} ${u.easting} E ${u.northing} N`]) {
      const p = parsePosition(t);
      assert.ok(p && Math.abs(p.lat - lat) < 5e-5 && Math.abs(p.lon - lon) < 5e-5, `${t} -> ${JSON.stringify(p)}`);
    }
  }
  assert.deepEqual(runCalculator('parse_lat_lon', { text: '42N 71W' }), { lat: 42, lon: -71 });
  assert.throws(() => runCalculator('parse_lat_lon', { text: 'nowhere' }), /latitude and longitude/);
});

test('addresses and unclear text are not positions', () => {
  for (const t of REFUSED) assert.equal(parsePosition(t), null, t);
});

test('a mistyped position is told from an address, so it is not looked up', () => {
  for (const t of ['95, 200', '42.5N 43.5N', '45.5 71 W', "45°75'N 73°W"]) assert.equal(looksLikePosition(t), true, t);
  for (const t of ['', '1 Main St, Springfield', '12 rue Sherbrooke E, 45 avenue', '300 S 500 E', 'Boston', '02139']) assert.equal(looksLikePosition(t), false, t);
});
