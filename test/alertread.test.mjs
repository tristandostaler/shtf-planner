import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { alertKey, officialKey } from '../shared/alertread.mjs';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-alertread-'));
const { openDb, setSecret } = await import('../server/db.mjs');
openDb();
const reads = await import('../server/alertreads.mjs');
const { bus, planRev, setSettings } = await import('../server/crud.mjs');
const ha = await import('../server/ha.mjs');

const freezer = { type: 'ha-high', level: 'danger', text: 'Freezer is at -9.5 °C (above -15)' };
const watch = { event: 'wind watch', area: 'Lévis', level: 'warn' };

// The same cases as in HubAlertsTest.kt of the Android app: phones and the server must make the same keys.
test('the keys', () => {
  assert.equal(alertKey(freezer), 'ha-high:danger:freezer is at # °c (above #)');
  assert.equal(officialKey(watch), 'official:warn:wind watch · lévis');
  assert.equal(officialKey({ event: 'Flood Warning', area: null, level: 'danger' }), 'official:danger:flood warning');
});

test('a read alert stays read while its figures change, not when it gets worse', () => {
  assert.equal(alertKey(freezer), alertKey({ ...freezer, text: 'Freezer is at -7 °C (above -15)' }));
  assert.notEqual(alertKey(freezer), alertKey({ ...freezer, text: 'Fridge is at -9.5 °C (above -15)' }));
  assert.notEqual(officialKey(watch), officialKey({ ...watch, level: 'danger' }));
  assert.notEqual(officialKey(watch), officialKey({ ...watch, area: 'Québec' }));
});

test('marks are shared, told to everyone, and forgotten when the alert ends', () => {
  const f = alertKey(freezer), w = officialKey(watch), unknown = { official: null, sensors: null };
  const told = []; const on = (e) => told.push(...e.collections); bus.on('change', on);
  const rev = planRev();
  reads.mark(f, true); reads.mark(w, true); reads.mark(w, true);
  assert.deepEqual(told, ['alert_reads', 'alert_reads']);
  assert.equal(planRev(), rev, 'not a change of the plan');
  assert.deepEqual(reads.readKeys(unknown), [f, w], 'nobody answered yet: nothing is known to have ended');
  assert.deepEqual(reads.readKeys({ official: [w], sensors: null }), [f, w]);
  assert.deepEqual(reads.readKeys({ official: [w], sensors: [] }), [w]);
  reads.mark(w, false);
  assert.deepEqual(reads.readKeys(unknown), []);
  assert.throws(() => reads.mark('', true), /key/);
  assert.throws(() => reads.mark('x'.repeat(501), true), /key/);
  bus.off('change', on);
});

test('only alerts of the moment can be marked', () => {
  const [a, b, c] = reads.withReads([freezer, { type: 'expired', level: 'danger', text: 'Beans' }, { type: 'official-error', level: 'info', text: 'Could not get alerts' }]);
  assert.equal(a.read, false); assert.equal(a.key, alertKey(freezer));
  assert.equal(b.key, undefined); assert.equal(c.key, undefined);
});

// The state of a server that has just started: nobody was asked yet.
test('a restart does not forget what was read', () => {
  const w = officialKey(watch);
  setSettings({ official_alerts: 'ca', home_lat: 46.8, home_lon: -71.2 }, { source: 'user', batch: 'b1' });
  reads.mark(w, true);
  assert.deepEqual(reads.readKeys(), [w]);
  setSettings({ official_alerts: 'off' }, { source: 'user', batch: 'b2' });
  assert.deepEqual(reads.readKeys(), [], 'turned off: nothing is on');
});

test('a sensor that tells nothing keeps its mark until it says that it is over', async () => {
  let state = 'on', key;
  const server = createServer((req, res) => res.end(JSON.stringify({ state, attributes: { friendly_name: 'Basement 2', device_class: 'moisture' } })));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  setSecret('ha_url', `http://127.0.0.1:${server.address().port}`); setSecret('ha_token', 'x'.repeat(24));
  setSettings({ ha_links: [{ id: 'l1', entity_id: 'binary_sensor.leak', kind: 'alarm', alarm_states: 'on' }] }, { source: 'user', batch: 'b3' });
  try {
    await ha.poll();
    key = alertKey(ha.haAlerts()[0]);
    reads.mark(key, true);
    state = 'unavailable'; await ha.poll(); // as while Home Assistant starts
    assert.deepEqual(reads.readKeys(), [key]);
    state = 'on'; await ha.poll();
    assert.deepEqual(reads.readKeys(), [key]);
    state = 'off'; await ha.poll();
    assert.deepEqual(reads.readKeys(), []);
  } finally { server.close(); }
});
