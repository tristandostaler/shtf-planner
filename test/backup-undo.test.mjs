// Undo and backups: what one leaves behind must never break the other.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-backup-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const url = `http://127.0.0.1:${PORT}`;
const PASS = 'été-2026';
let crud, choices, db, server, cookie;

before(async () => {
  crud = await import('../server/crud.mjs');
  choices = await import('../server/choices.mjs');
  db = await import('../server/db.mjs');
  server = spawn(process.execPath, ['server/index.mjs'], {
    cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore',
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', APP_PASSCODE: PASS, DATA_DIR: mkdtempSync(join(tmpdir(), 'ready-backup-srv-')), APP_SYNC: '0', GDRIVE_SYNC: '0', HA_SYNC: '0', ALERTS_SYNC: '0' },
  });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
});
after(() => server.kill());

const ctx = () => ({ source: 'user', batch: crud.newBatch() });
const call = async (path, body, method = body ? 'POST' : 'GET') => {
  const res = await fetch(url + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
  return { status: res.status, res, body: await res.json().catch(() => null) };
};

test('undo of an edit leaves later edits of other fields alone', () => {
  const r = crud.create('inventory', { name: 'Rice', category: 'Food', qty: 5 }, ctx());
  const a = ctx();
  crud.update('inventory', r.id, { qty: 9 }, a);
  crud.update('inventory', r.id, { notes: 'Behind the door' }, ctx());
  crud.undoBatch(a.batch);
  const now = crud.get('inventory', r.id);
  assert.equal(now.qty, 5);
  assert.equal(now.notes, 'Behind the door');
});

test('undo of a new list takes along items added later, and they can come back', () => {
  const a = ctx();
  const l = crud.create('lists', { name: 'Kit', kind: 'kit' }, a);
  const i = crud.create('list_items', { list_id: l.id, name: 'Knife' }, ctx());
  crud.undoBatch(a.batch);
  assert.throws(() => crud.get('list_items', i.id), crud.NotFoundError);
  crud.undoBatch(crud.recentChanges(1)[0].batch);
  assert.equal(crud.get('list_items', i.id).list_id, l.id);
  assert.equal(crud.get('lists', l.id).name, 'Kit');
});

test('undo of a new waypoint or supply unlinks what pointed at it', () => {
  const a = ctx(), b = ctx();
  const w = crud.create('waypoints', { name: 'Well', lat: 46, lon: -72 }, a);
  const inv = crud.create('inventory', { name: 'EcoFlow' }, b);
  const mp = crud.create('meeting_points', { name: 'By the well', waypoint_id: w.id }, ctx());
  const st = crud.create('power_stations', { name: 'EcoFlow', capacity_wh: 1000, inventory_id: inv.id }, ctx());
  crud.undoBatch(a.batch);
  crud.undoBatch(b.batch);
  assert.equal(crud.get('meeting_points', mp.id).waypoint_id, null);
  assert.equal(crud.get('meeting_points', mp.id).lat, 46);
  assert.equal(crud.update('meeting_points', mp.id, { notes: 'x' }, ctx()).notes, 'x');
  assert.equal(crud.get('power_stations', st.id).inventory_id, null);
});

test('a link that broke before does not block edits', () => {
  const mp = crud.create('meeting_points', { name: 'Old', lat: 1, lon: 2 }, ctx());
  const st = crud.create('power_stations', { name: 'Old', capacity_wh: 1000 }, ctx());
  db.getDb().exec(`UPDATE meeting_points SET waypoint_id = 9999 WHERE id = ${mp.id}; UPDATE power_stations SET inventory_id = 9999 WHERE id = ${st.id}`);
  const m = crud.update('meeting_points', mp.id, { notes: 'x', waypoint_id: 9999 }, ctx());
  assert.deepEqual([m.notes, m.waypoint_id, m.lat], ['x', null, 1]);
  assert.equal(crud.update('power_stations', st.id, { notes: 'x', inventory_id: 9999 }, ctx()).inventory_id, null);
  assert.throws(() => crud.update('meeting_points', mp.id, { waypoint_id: 8888 }, ctx()), crud.ValidationError);
});

test('renaming a category keeps it as the value new supplies start with', () => {
  choices.setDefaults('inventory', { category: 'Food' }, ctx());
  choices.editChoices('inventory_category', { action: 'rename', value: 'Food', to: 'Pantry' }, ctx());
  assert.equal(crud.create('inventory', { name: 'Beans' }, ctx()).category, 'Pantry');
});

test('more than 1000 supplies all count', () => {
  const before = crud.list('inventory').length;
  db.tx(() => { for (let i = 0; i < 1100; i++) crud.create('inventory', { name: `n${i}` }, { ...ctx(), silent: true, nolog: true }); });
  assert.equal(crud.list('inventory').length, before + 1100);
});

test('passcode with accents: a wrong one of the same length is only wrong', async () => {
  assert.equal((await call('/api/session', { passcode: 'ete-2026' })).status, 401);
  const ok = await call('/api/session', { passcode: PASS });
  assert.equal(ok.status, 200);
  assert.equal((await fetch(`${url}/api/settings`, { headers: { cookie: 'ready_session=%E0%A4%A' } })).status, 401);
  cookie = ok.res.headers.get('set-cookie').split(';')[0];
});

test('a backup restores: over 20 MB, with leftovers of older versions, and with its dates', async () => {
  assert.equal((await call('/api/onboarding', { settings: {} })).status, 200);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(9 * 1024 * 1024, 7)]);
  const photos = [1, 2, 3].map((id) => ({ id, mime: 'image/jpeg', data: jpeg.toString('base64') }));
  const backup = {
    app: 'ready-shtf-planner', version: 1, settings: { household_name: 'Tremblay' }, photos,
    data: {
      members: [{ id: 5, name: 'A', photo_id: 1 }],
      medications: [{ id: 1, member_id: 5, name: 'As counted', qty: 4, counted_on: null }],
      lists: [{ id: 3, name: 'Kit', kind: 'kit', created_at: '2024-01-02T03:04:05.000Z' }],
      list_items: [{ id: 1, list_id: 3, name: 'Kept' }, { id: 2, list_id: 77, name: 'Its list is gone' }],
      inventory: [{ id: 1, name: 'Odd one', category: 'No longer a category', qty: 2 }],
    },
  };
  const r = await call('/api/import', backup);
  assert.equal(r.status, 200, r.body?.error);
  const { data, settings } = (await call('/api/bootstrap')).body;
  assert.equal(settings.household_name, 'Tremblay');
  assert.deepEqual(data.list_items.map((x) => x.name), ['Kept']);
  assert.equal(data.lists[0].created_at, '2024-01-02T03:04:05.000Z');
  assert.equal(data.medications[0].counted_on, null);
  assert.deepEqual([data.inventory[0].name, data.inventory[0].category], ['Odd one', 'Other']);
});

test('a backup that cannot be read changes nothing', async () => {
  const bad = { app: 'ready-shtf-planner', version: 1, settings: { choices: { inventory_category: { values: ['Only'] } } }, data: { inventory: [{ id: 1 }] } };
  assert.equal((await call('/api/import', bad)).status, 400);
  assert.equal((await call('/api/bootstrap')).body.data.lists.length, 1);
  assert.equal((await call('/api/c/inventory', { name: 'Water', category: 'Water' })).status, 200);
});

test('CSV: lists of values are readable', async () => {
  await call('/api/c/documents', { name: 'Key', not_needed: ['printed', 'in_safe'] });
  const csv = await (await fetch(`${url}/api/export/documents.csv`, { headers: { cookie } })).text();
  assert.ok(!csv.includes('[object Object]'));
  assert.ok(csv.includes('"[""printed"",""in_safe""]"'), csv);
});
