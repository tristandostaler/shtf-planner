import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FORGET_S, metres, replaces, worthSending } from '../shared/peoplepositions.mjs';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-people-'));
const { openDb, getSecret } = await import('../server/db.mjs');
openDb();
const people = await import('../server/people.mjs');
const { bus, planRev } = await import('../server/crud.mjs');

const at = (lat, lon, acc, ms) => ({ lat, lon, acc, at: ms });

// The same cases as in PeoplePositionsTest.kt of the Android app.
test('distances', () => {
  assert.equal(Math.round(metres({ lat: 45.5, lon: -73.5 }, { lat: 45.501, lon: -73.5 })), 111);
  assert.equal(Math.round(metres({ lat: 45.5, lon: -73.5 }, { lat: 45.5, lon: -73.501 })), 78);
  assert.equal(metres({ lat: 45.5, lon: -73.5 }, { lat: 45.5, lon: -73.5 }), 0);
});

test('a rough fix does not replace a recent precise one', () => {
  const gps = at(45.5, -73.5, 5, 100_000);
  assert.equal(replaces(null, gps), true);
  assert.equal(replaces(gps, at(45.51, -73.5, 800, 105_000)), false);
  assert.equal(replaces(gps, at(45.51, -73.5, null, 105_000)), false);
  assert.equal(replaces(gps, at(45.51, -73.5, 800, 115_000)), true, 'GPS was lost');
  assert.equal(replaces(gps, at(45.5, -73.5, 9, 101_000)), true, 'about as good');
  assert.equal(replaces(gps, at(45.5, -73.5, 3, 99_000)), false, 'older');
  assert.equal(replaces(at(45.5, -73.5, 800, 100_000), gps), true);
});

test('what is worth sending', () => {
  const sent = at(45.5, -73.5, 20, 0);
  assert.equal(worthSending(null, 0, sent, 0), true);
  assert.equal(worthSending(sent, 0, at(45.6, -73.5, 5, 0), 2000), false, 'too soon');
  assert.equal(worthSending(sent, 0, at(45.50003, -73.5, 20, 0), 3000), true, 'moved 3 m');
  assert.equal(worthSending(sent, 0, at(45.500005, -73.5, 20, 0), 3000), false, 'did not move');
  assert.equal(worthSending(sent, 0, at(45.5, -73.5, 5, 0), 3000), true, 'more precise');
  assert.equal(worthSending(sent, 0, sent, 30_000), true, 'still there');
});

test('the latest position of each device, as precise as it was sent', () => {
  const rev = planRev(), told = [];
  const on = (l) => told.push(l.length); bus.on('people', on);
  people.put('phone-aaaa', { name: ' Alex ', lat: 45.50171234, lon: -73.56731239, acc: 3.2, alt: 41, speed: 1.4, heading: 270 });
  people.put('phone-bbbb', { name: 'Sam', lat: 46, lon: -71, acc: 'x', heading: 999, age: 90 });
  const [a, b] = people.list();
  assert.deepEqual(a, { id: 'phone-aaaa', name: 'Alex', lat: 45.5017123, lon: -73.5673124, acc: 3.2, alt: 41, speed: 1.4, heading: 270, age: 0 });
  assert.equal(b.age, 90); assert.equal(b.acc, null); assert.equal(b.heading, null);
  people.put('phone-aaaa', { name: 'Alex', lat: 10, lon: 10, age: 60 });
  assert.equal(people.list()[0].lat, 45.5017123, 'an older position that arrives late');
  assert.deepEqual(told, [1, 2]);
  assert.equal(planRev(), rev, 'not a change of the plan');
  bus.off('people', on);
});

test('refuses what is not a position', () => {
  for (const [id, b] of [['x', { name: 'A', lat: 1, lon: 1 }], ['phone-cccc', { lat: 1, lon: 1 }], ['phone-cccc', { name: 'A', lat: '1', lon: 1 }],
    ['phone-cccc', { name: 'A', lat: 91, lon: 1 }], ['phone-cccc', { name: 'A', lat: NaN, lon: 1 }], ['phone-cccc', { name: 'A', lat: 1, lon: 1, age: FORGET_S }]]) {
    assert.throws(() => people.put(id, b), (e) => e.status === 400);
  }
});

test('forgotten when sharing stops, or after a day', (t) => {
  people.remove('phone-aaaa');
  assert.deepEqual(people.list().map((p) => p.name), ['Sam']);
  assert.ok(!getSecret('people_positions').includes('Alex'), 'also on the disk');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + FORGET_S * 1000 });
  assert.deepEqual(people.list(), []);
});

test('a position heard over MeshCore moves the same person', () => {
  people.clear();
  people.put('mesh-0123456789abcdef', { name: 'Kim', lat: 1, lon: 1, age: 300 });
  assert.deepEqual(people.list().map((p) => p.id), ['mesh-0123456789abcdef']);
  people.put('phone-kim0', { name: 'kim', lat: 2, lon: 2, age: 200 });
  assert.deepEqual(people.list().map((p) => p.id), ['phone-kim0'], 'one person, once');
  people.put('mesh-0123456789abcdef', { name: 'Kim', lat: 3, lon: 3, age: 10 });
  people.put('mesh-0123456789abcdef', { name: 'Kim', lat: 4, lon: 4, age: 100 });
  assert.deepEqual(people.list().map((p) => [p.id, p.lat]), [['phone-kim0', 3]]);
  people.clear();
});
