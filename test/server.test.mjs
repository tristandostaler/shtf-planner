// Server-side tests: run with `npm test`. Each run uses a throwaway database.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-test-'));

let crud, calc, templates, tools;
before(async () => {
  crud = await import('../server/crud.mjs');
  calc = await import('../server/calc.mjs');
  templates = await import('../server/templates.mjs');
  tools = await import('../server/ai/tools.mjs');
});
const ctx = () => ({ source: 'user', batch: crud.newBatch() });

test('create, update, list and validation', () => {
  const r = crud.create('inventory', { name: 'Rice', category: 'Food', qty: 5, unit: 'kg', calories_per_unit: 3600 }, ctx());
  assert.ok(r.id);
  const u = crud.update('inventory', r.id, { qty: 8 }, ctx());
  assert.equal(u.qty, 8);
  assert.ok(crud.list('inventory', { search: 'rice' }).some((x) => x.id === r.id));
  assert.throws(() => crud.create('inventory', { category: 'Food' }, ctx()), crud.ValidationError);
  assert.throws(() => crud.create('inventory', { name: 'x', category: 'Nope' }, ctx()), crud.ValidationError);
});

test('household needs math', () => {
  crud.setSettings({ climate: 'temperate', target_days: 10 }, ctx());
  crud.create('members', { name: 'A', kind: 'adult' }, ctx());
  crud.create('members', { name: 'B', kind: 'adult' }, ctx());
  const n = calc.computeNeeds(10);
  assert.equal(n.household.people, 2);
  assert.equal(n.water.needL, Math.round(2 * 3.8 * 10 * 100) / 100);
  assert.equal(n.food.needKcal, 2 * 2200 * 10);
  assert.equal(n.food.haveKcal, 8 * 3600);
});

test('battery needs from devices', () => {
  crud.create('power_devices', { name: 'Lantern', battery_type: 'AA', batteries_per_set: 4, runtime_hours: 20, hours_per_day: 4, quantity: 1 }, ctx());
  const aa = calc.computeNeeds(10).batteries.find((b) => b.type === 'AA');
  assert.equal(aa.need, 2 * 4); // 40 h of use / 20 h per set = 2 sets of 4
});

test('undo reverts a whole batch, including cascades', () => {
  const b = crud.newBatch();
  const r = templates.applyTemplate('list', 'bob72', { source: 'user', batch: b });
  const listId = r.list.id;
  const items = crud.list('list_items', { filter: { list_id: listId } }).length;
  assert.ok(items > 10);
  const del = crud.newBatch();
  crud.remove('lists', listId, { source: 'user', batch: del });
  assert.equal(crud.list('list_items', { filter: { list_id: listId } }).length, 0);
  crud.undoBatch(del);
  assert.equal(crud.list('list_items', { filter: { list_id: listId } }).length, items);
  crud.undoBatch(b);
  assert.throws(() => crud.get('lists', listId), crud.NotFoundError);
});

test('recurring task reschedules when done', () => {
  const t = crud.create('tasks', { title: 'Rotate water', interval_days: 30, due_date: crud.today() }, ctx());
  const u = crud.update('tasks', t.id, { done: true }, ctx());
  assert.equal(u.done, false);
  assert.equal(u.due_date, crud.addDays(crud.today(), 30));
  assert.equal(u.last_done, crud.today());
});

test('new kits are not flagged as never inspected', () => {
  const l = crud.create('lists', { name: 'Car kit', kind: 'kit' }, ctx());
  assert.ok(!calc.alerts().some((a) => a.type === 'kit-check' && a.id === l.id));
});

test('AI tools: create, search, delete', () => {
  const c = { source: 'ai', batch: crud.newBatch() };
  const made = tools.runTool('create_records', { collection: 'contacts', records: [{ name: 'Aunt May', phone: '555-0100', is_ice: true }] }, c);
  assert.equal(made.result.created, 1);
  const found = tools.runTool('search_everything', { query: 'Aunt May' }, c);
  assert.equal(found.result.contacts.length, 1);
  tools.runTool('delete_records', { collection: 'contacts', ids: [made.result.records[0].id] }, c);
  assert.equal(crud.list('contacts', { search: 'Aunt May' }).length, 0);
  assert.throws(() => tools.runTool('navigate', { page: 'nowhere' }, c));
});

test('readiness returns an overall score between 0 and 1', () => {
  const r = calc.readiness();
  assert.ok(r.overall >= 0 && r.overall <= 1);
  assert.ok(r.areas.water);
});

test('DeepSeek sign-in: paste mode away from localhost and under ingress', async () => {
  const ds = await import('../server/deepseek/auth.mjs');
  assert.deepEqual(ds.validateCallbackOrigin('http://localhost:8787'), { origin: 'http://localhost:8787', mode: 'redirect' });
  assert.equal(ds.validateCallbackOrigin('http://homeassistant.local:8123').mode, 'paste');
  assert.equal(ds.validateCallbackOrigin('http://homeassistant.local:8123').origin, 'http://127.0.0.1:8787');
  assert.equal(ds.validateCallbackOrigin('http://localhost:8123', { forcePaste: true }).mode, 'paste');
  assert.throws(() => ds.validateCallbackOrigin('javascript:alert(1)'));
  await assert.rejects(ds.completeSignInFromUrl('http://127.0.0.1:8787/settings?code=x&state=y'), /not the sign-in address/);
  await assert.rejects(ds.completeSignInFromUrl('http://127.0.0.1:8787/oauth/callback?code=x'), /code=… and state=…/);
  await assert.rejects(ds.completeSignInFromUrl('http://127.0.0.1:8787/oauth/callback?error=access_denied'), /access_denied/);
  // Any host the browser shows, or just the query, is accepted; the state decides.
  await assert.rejects(ds.completeSignInFromUrl('http://localhost:8787/oauth/callback?code=x&state=y'), /Invalid or expired/);
  await assert.rejects(ds.completeSignInFromUrl('?code=x&state=y'), /Invalid or expired/);
  await assert.rejects(ds.completeSignInFromUrl('not a url'), /Paste the full address/);
  await assert.rejects(ds.completeSignInFromUrl('http://127.0.0.1:8787/oauth/callback?code=x&state=y'), /Invalid or expired/);
});

test('local dates, not UTC', () => {
  const d = new Date();
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  assert.equal(crud.today(), local);
});

test('photos: stored only when they are real images, vision model picked', async () => {
  const agent = await import('../server/ai/agent.mjs');
  const { getDb } = await import('../server/db.mjs');
  const chatId = Number(getDb().prepare('INSERT INTO chats(title) VALUES (NULL)').run().lastInsertRowid);
  const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  const ids = agent.storeImages(chatId, [png]);
  assert.equal(ids.length, 1);
  assert.equal(getDb().prepare('SELECT mime FROM chat_images WHERE id = ?').get(ids[0]).mime, 'image/png');
  // declared as JPEG but the bytes are PNG: stored with the real type
  assert.equal(getDb().prepare('SELECT mime FROM chat_images WHERE id = ?').get(agent.storeImages(chatId, [png.replace('image/png', 'image/jpeg')])[0]).mime, 'image/png');
  assert.throws(() => agent.storeImages(chatId, ['data:image/png;base64,' + Buffer.from('not an image').toString('base64')]), /not a readable photo/);
  assert.throws(() => agent.storeImages(chatId, ['data:text/html;base64,PGgxPg==']), /JPEG, PNG/);
  assert.throws(() => agent.storeImages(chatId, Array(agent.MAX_IMAGES + 1).fill(png)), /at most/);
  assert.deepEqual(agent.storeImages(chatId, []), []);

  assert.equal(agent.pickVisionModel('deepseek-v4-pro', ['deepseek-v4-flash', 'deepseek-v4-pro'], ''), 'deepseek-v4-flash');
  assert.equal(agent.pickVisionModel('deepseek-v4-pro', ['deepseek-v4-pro', 'deepseek-v4-flash-vision-exp'], ''), 'deepseek-v4-flash-vision-exp');
  assert.equal(agent.pickVisionModel('deepseek-flash', ['deepseek-flash'], ''), 'deepseek-flash');
  assert.equal(agent.pickVisionModel('deepseek-v4-pro', ['deepseek-v4-pro'], 'my-model'), 'my-model');
  // deleting the chat removes its photos
  getDb().prepare('DELETE FROM chats WHERE id = ?').run(chatId);
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM chat_images WHERE chat_id = ?').get(chatId).n, 0);
});
