// Member and supply photos: unencrypted photo storage, and keeping the assistant away from photo links.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-photos-'));

let crud, photos, tools, schema, db;
before(async () => {
  crud = await import('../server/crud.mjs');
  photos = await import('../server/photos.mjs');
  tools = await import('../server/ai/tools.mjs');
  schema = await import('../server/schema.mjs');
  db = await import('../server/db.mjs');
});
const ctx = () => ({ source: 'user', batch: crud.newBatch() });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);

test('photos are stored by their real image type only', () => {
  const p = photos.addPhoto(PNG);
  assert.equal(p.mime, 'image/png');
  assert.equal(photos.getPhoto(p.id).mime, 'image/png');
  assert.equal(photos.addPhoto(JPEG).mime, 'image/jpeg');
  assert.throws(() => photos.addPhoto(Buffer.from('<svg onload="alert(1)"></svg> padding padding')), /JPEG, PNG/);
  assert.throws(() => photos.addPhoto(Buffer.alloc(0)), /empty/);
  assert.throws(() => photos.getPhoto(999999), (e) => e.status === 404);
});

test('a member links an open photo or a vault file', () => {
  const p = photos.addPhoto(PNG);
  const m = crud.create('members', { name: 'Ana', kind: 'adult', photo_id: p.id }, ctx());
  assert.equal(m.photo_id, p.id);
  const u = crud.update('members', m.id, { photo_id: null, photo_vault_id: 7 }, ctx());
  assert.equal(u.photo_id, null);
  assert.equal(u.photo_vault_id, 7);
});

test('the assistant cannot set or change photo links', () => {
  const c = { source: 'assistant', batch: crud.newBatch() };
  const made = tools.runTool('create_records', { collection: 'members', records: [{ name: 'Bo', kind: 'child', photo_id: 1, photo_vault_id: 2 }] }, c);
  const id = made.result.records[0].id;
  let row = crud.get('members', id);
  assert.equal(row.photo_id, null);
  assert.equal(row.photo_vault_id, null);
  crud.update('members', id, { photo_vault_id: 5 }, ctx());
  tools.runTool('update_records', { collection: 'members', updates: [{ id, changes: { photo_vault_id: null, name: 'Bob' } }] }, c);
  row = crud.get('members', id);
  assert.equal(row.photo_vault_id, 5);
  assert.equal(row.name, 'Bob');
  assert.ok(!('photo_id' in schema.fieldsJsonSchema('members').properties));
});

test('pruning keeps photos in use or in the activity log', () => {
  const d = db.getDb();
  // Four different pictures: the same one is only kept once.
  let n = 10;
  const other = () => Buffer.concat([PNG, Buffer.from([n++])]);
  const used = photos.addPhoto(other()).id;
  crud.create('members', { name: 'Cy', photo_id: used }, { ...ctx(), nolog: true });
  const logged = photos.addPhoto(other()).id;
  const m = crud.create('members', { name: 'Di', photo_id: logged }, ctx());
  crud.update('members', m.id, { photo_id: null }, ctx()); // still in the log, so undo can bring it back
  const orphan = photos.addPhoto(other()).id;
  const fresh = photos.addPhoto(other()).id;
  d.prepare(`UPDATE photos SET created_at = '2000-01-01T00:00:00.000Z' WHERE id IN (?, ?, ?)`).run(used, logged, orphan);
  photos.prunePhotos();
  const left = new Set(d.prepare('SELECT id FROM photos').all().map((r) => r.id));
  assert.ok(left.has(used));
  assert.ok(left.has(logged));
  assert.ok(left.has(fresh)); // less than a day old: may belong to an edit in progress
  assert.ok(!left.has(orphan));
});

test('backup export and import carry photos', () => {
  const list = photos.exportPhotos();
  assert.ok(list.length > 0);
  const d = db.getDb();
  db.tx(() => { d.exec('DELETE FROM photos'); photos.importPhotos([...list, { id: 99, data: Buffer.from('nope, not a picture').toString('base64') }]); });
  for (const p of list) assert.equal(Buffer.from(photos.getPhoto(p.id).data).toString('base64'), p.data);
  assert.throws(() => photos.getPhoto(99));
});

test('supply items keep a photo: pruning and backups count it, the assistant cannot set it', () => {
  const d = db.getDb();
  const p = photos.addPhoto(JPEG).id;
  const item = crud.create('inventory', { name: 'Water filter', photo_id: p }, ctx());
  d.prepare(`UPDATE photos SET created_at = '2000-01-01T00:00:00.000Z' WHERE id = ?`).run(p);
  photos.prunePhotos();
  assert.equal(photos.getPhoto(p).mime, 'image/jpeg');
  assert.ok(photos.exportPhotos().some((x) => x.id === p));
  tools.runTool('update_records', { collection: 'inventory', updates: [{ id: item.id, changes: { photo_id: null } }] }, { source: 'assistant', batch: crud.newBatch() });
  assert.equal(crud.get('inventory', item.id).photo_id, p);
});
