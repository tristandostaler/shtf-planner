// Receipts & warranties: file types, email text, the assistant's tools, warranty reminders, pruning. Throwaway data.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { jsPDF } from 'jspdf';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-docs-'));

let crud, manuals, tools, db, calc, text;
before(async () => {
  crud = await import('../server/crud.mjs');
  manuals = await import('../server/manuals.mjs');
  tools = await import('../server/ai/tools.mjs');
  db = await import('../server/db.mjs');
  calc = await import('../server/calc.mjs');
  text = await import('../server/textfiles.mjs');
});
const ctx = (extra = {}) => ({ source: 'ai', batch: crud.newBatch(), web: true, ...extra });
const user = () => ({ source: 'user', batch: crud.newBatch() });

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const EMAIL = [
  'From: "Shop" <orders@shop.example>',
  'To: me@example.com',
  'Subject: =?UTF-8?B?Q29uZmlybWF0aW9uIOKAkyBleHRlbmRlZCB3YXJyYW50eQ==?=',
  'Date: Tue, 3 Mar 2026 10:00:00 +0000',
  'MIME-Version: 1.0',
  'Content-Type: multipart/alternative; boundary="b1"',
  '',
  '--b1',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Your 3-year protection plan for the Jackery Explorer 1000 is active until 2029-=',
  '03-02. Claims: 1-800-555-0100. Price paid: 89=E2=82=AC.',
  '--b1',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>HTML version</p>',
  '--b1--',
  '',
].join('\r\n');

test('accepted file types are recognised from their bytes', () => {
  assert.equal(manuals.sniffType(PNG), 'image/png');
  assert.equal(manuals.sniffType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
  assert.equal(manuals.sniffType(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1')), 'image/heic');
  assert.equal(manuals.sniffType(Buffer.from(EMAIL), 'confirmation.eml'), 'message/rfc822');
  assert.equal(manuals.sniffType(Buffer.from(EMAIL), 'noname'), 'message/rfc822');
  assert.equal(manuals.sniffType(Buffer.from('<!DOCTYPE html><html><body>x</body></html>'), 'order.html'), 'text/html');
  assert.equal(manuals.sniffType(Buffer.from('Serial 1234'), 'notes.txt'), 'text/plain');
  assert.equal(manuals.sniffType(Buffer.from('PK\x03\x04\0\0zip', 'latin1'), 'a.zip'), null);
  assert.equal(manuals.sniffType(Buffer.from('MZ binary'), 'setup.exe'), null);
});

test('a saved email becomes readable text: headers, encoded subject, quoted-printable body', () => {
  const r = text.emailToText(Buffer.from(EMAIL));
  assert.equal(r.subject, 'Confirmation – extended warranty');
  assert.match(r.text, /^Subject: Confirmation – extended warranty/m);
  assert.match(r.text, /active until 2029-03-02/);
  assert.match(r.text, /89€/);
  assert.doesNotMatch(r.text, /HTML version/); // plain text part preferred
  const html = text.htmlToText('<style>p{}</style><p>Order&nbsp;#42</p><script>alert(1)</script><a href="https://x.example/claim">Claim</a>');
  assert.equal(html, 'Order #42\nClaim (https://x.example/claim)');
});

test('manuals stay PDF-only; receipts accept photos and emails, and are indexed by type', async () => {
  await assert.rejects(manuals.saveStream(Readable.from([PNG]), { name: 'photo.png' }), /must be PDF/);
  assert.throws(() => manuals.saveBuffer(Buffer.from('MZ\0binary'), { name: 'x.exe', doc: true }), /Use a PDF, a photo/);

  const photo = await manuals.saveStream(Readable.from([PNG]), { name: 'receipt.png', doc: true });
  assert.equal(photo.file.mime, 'image/png');
  assert.equal((await photo.indexing).status, 'image');
  assert.ok(existsSync(join(manuals.MANUALS_DIR, `${photo.file.id}.bin`)));

  const mail = manuals.saveBuffer(Buffer.from(EMAIL), { name: 'confirmation.eml', doc: true });
  const done = await mail.indexing;
  assert.equal(done.status, 'ready');
  assert.equal(done.title, 'Confirmation – extended warranty');

  const pdf = new jsPDF(); pdf.text('Home Depot receipt. Honda EU2200i. Total 1,199.00', 10, 20);
  const receipt = manuals.saveBuffer(Buffer.from(pdf.output('arraybuffer')), { name: 'receipt.pdf', doc: true });
  assert.equal((await receipt.indexing).status, 'ready');

  const gen = crud.create('generators', { name: 'Honda EU2200i' }, user());
  const d1 = crud.create('equipment_docs', { name: 'Extended warranty', kind: 'Extended warranty', item_collection: 'generators', item_id: gen.id, file_id: mail.file.id }, user());
  const d2 = crud.create('equipment_docs', { name: 'Receipt photo', file_id: photo.file.id }, user());
  const d3 = crud.create('equipment_docs', { name: 'Receipt', file_id: receipt.file.id }, user());

  const r1 = tools.runTool('read_equipment_document', { id: d1.id }, ctx()).result;
  assert.equal(r1.file.kind, 'email');
  assert.equal(r1.untrusted_document_content, true);
  assert.match(r1.pages[0].text, /1-800-555-0100/);
  assert.equal(r1.record.file_id, undefined);
  assert.match(tools.runTool('read_equipment_document', { id: d2.id }, ctx()).result.error, /photo/);
  assert.match(tools.runTool('read_equipment_document', { id: d3.id }, ctx()).result.pages[0].text, /EU2200i/);

  const listed = tools.runTool('list_records', { collection: 'equipment_docs' }, ctx()).result.records;
  assert.deepEqual(listed.find((x) => x.id === d2.id).file, { kind: 'photo', name: 'receipt.png', readable: false });
  // The assistant cannot point a record at a file itself.
  const made = tools.runTool('create_records', { collection: 'equipment_docs', records: [{ name: 'Fake', file_id: receipt.file.id }] }, ctx());
  assert.equal(crud.get('equipment_docs', made.result.records[0].id).file_id, null);
  // Apps that only know manuals get no receipts.
  assert.deepEqual(manuals.search('protection plan'), []);
  const plan = manuals.search('protection plan', { docs: true });
  assert.deepEqual(plan.map((h) => [h.doc_id, h.doc, h.page, h.kind, h.manual_id]), [[d1.id, 'Extended warranty', 1, 'email', undefined]]);
  assert.match(plan[0].snippet, /\*\*protection\*\* \*\*plan\*\*/);
  assert.deepEqual(manuals.search('Home Depot', { docs: true }).map((h) => [h.doc_id, h.kind]), [[d3.id, 'pdf']]);
  assert.deepEqual(manuals.search('protection plan', { docs: true, manualId: 1 }), []); // inside one manual only
  // A photo is found by what its record says: every word, from the start of words, without accents.
  crud.update('equipment_docs', d2.id, { store: 'Quincaillerie Générale', details: 'Spark plug set, foil tape' }, user());
  const byRecord = manuals.search('generale spark plugs', { docs: true }).filter((h) => h.page === 0);
  assert.deepEqual(byRecord.map((h) => h.doc_id), [d2.id]);
  assert.match(byRecord[0].snippet, /\*\*Générale\*\* · \*\*Spark\*\* \*\*plug\*\* set/);
  assert.deepEqual(manuals.search('oil', { docs: true }), []);
  const found = tools.runTool('search_manuals', { query: 'protection plan' }, ctx()).result;
  assert.equal(found.untrusted_manual_content, true);
  assert.equal(found.results[0].doc_id, d1.id);
});

test('a photo from the chat can be kept as a receipt', () => {
  const g = db.getDb();
  const chat = Number(g.prepare("INSERT INTO chats(title) VALUES ('t')").run().lastInsertRowid);
  const img = Number(g.prepare("INSERT INTO chat_images(chat_id, mime, data) VALUES (?, 'image/png', ?)").run(chat, PNG).lastInsertRowid);
  g.prepare("INSERT INTO chat_messages(chat_id, role, content, meta) VALUES (?, 'user', 'here', ?)").run(chat, JSON.stringify({ images: [img] }));
  const r = tools.runTool('save_chat_photo', { fields: { name: 'Warranty card', kind: 'Warranty', file_id: 999 } }, ctx({ chatId: chat }));
  const row = crud.get('equipment_docs', r.result.doc_id);
  assert.equal(row.kind, 'Warranty');
  assert.equal(manuals.getFile(row.file_id).mime, 'image/png');
  assert.deepEqual(r.mutated, ['equipment_docs']);
  assert.throws(() => tools.runTool('save_chat_photo', { photo: 2, fields: { name: 'x' } }, ctx({ chatId: chat })), /only 1/);
  const other = Number(g.prepare("INSERT INTO chats(title) VALUES ('u')").run().lastInsertRowid);
  assert.throws(() => tools.runTool('save_chat_photo', { fields: { name: 'x' } }, ctx({ chatId: other })), /no photo/);
});

test('a reminder comes a month before the longest warranty of a piece of equipment ends', () => {
  const soon = crud.addDays(crud.today(), 10);
  const later = crud.addDays(crud.today(), 400);
  const ps = crud.create('power_stations', { name: 'Jackery 1000', capacity_wh: 1000 }, user());
  const a = crud.create('equipment_docs', { name: 'Maker warranty', kind: 'Warranty', item_collection: 'power_stations', item_id: ps.id, warranty_until: soon }, user());
  let hits = calc.alerts().filter((x) => x.type === 'warranty-ending');
  assert.deepEqual(hits.map((x) => x.id), [a.id]);
  assert.equal(hits[0].to, `/manuals/doc/${a.id}`);
  crud.create('equipment_docs', { name: 'Extended', kind: 'Extended warranty', item_collection: 'power_stations', item_id: ps.id, warranty_until: later }, user());
  hits = calc.alerts().filter((x) => x.type === 'warranty-ending');
  assert.equal(hits.length, 0);
});

test('files a receipt uses are kept when pruning; unused ones go', async () => {
  const used = manuals.saveBuffer(Buffer.concat([PNG, Buffer.from('a')]), { name: 'a.png', doc: true });
  const unused = manuals.saveBuffer(Buffer.concat([PNG, Buffer.from('b')]), { name: 'b.png', doc: true });
  await Promise.all([used.indexing, unused.indexing]);
  crud.create('equipment_docs', { name: 'Kept', file_id: used.file.id }, user());
  db.getDb().exec("UPDATE manual_files SET created_at = '2000-01-01T00:00:00Z'");
  manuals.pruneFiles();
  assert.equal(manuals.getFile(used.file.id).status, 'image');
  assert.equal(manuals.getFile(unused.file.id), undefined);
  assert.equal(existsSync(join(manuals.MANUALS_DIR, `${unused.file.id}.bin`)), false);
});

test('a PDF attached in the chat can become a manual or a receipt', async () => {
  const agent = await import('../server/ai/agent.mjs');
  const g = db.getDb();
  const chat = Number(g.prepare("INSERT INTO chats(title) VALUES ('pdf')").run().lastInsertRowid);
  const doc = new jsPDF();
  doc.text('Stove manual. Clean the burner monthly.', 10, 10);
  const pdf = Buffer.from(doc.output('arraybuffer'));
  const { file, indexing } = manuals.saveBuffer(pdf, { name: 'Coleman_stove.pdf' });
  await indexing;
  // A scan arrives without text but with its file; a file that is not a PDF is ignored.
  const [withFile, scan, textOnly] = agent.storeDocuments(chat, [
    { name: 'Coleman_stove.pdf', text: 'Stove manual', file_id: file.id },
    { name: 'scan.pdf', text: '', file_id: file.id },
    { name: 'notes.txt', text: 'hello', file_id: 999999 },
  ]);
  assert.equal(withFile.file_id, file.id);
  assert.equal(scan.chars, agent.NO_TEXT.length);
  assert.equal(textOnly.file_id, undefined);
  assert.throws(() => agent.storeDocuments(chat, [{ name: 'empty.pdf', text: '' }]), /no readable text/);

  const r = await tools.runTool('save_attached_document', { id: withFile.id, as: 'manual', fields: { brand: 'Coleman', file_id: 1 } }, ctx({ chatId: chat }));
  assert.equal(r.result.saved, true);
  const m = crud.get('manuals', r.result.manual_id);
  assert.equal(m.name, 'Coleman stove');
  assert.equal(m.brand, 'Coleman');
  assert.equal(m.file_id, file.id);
  const again = await tools.runTool('save_attached_document', { id: scan.id, as: 'manual' }, ctx({ chatId: chat }));
  assert.equal(again.result.already_saved, true);

  const rec = await tools.runTool('save_attached_document', { id: withFile.id, as: 'equipment_doc', fields: { kind: 'Warranty' } }, ctx({ chatId: chat }));
  assert.equal(crud.get('equipment_docs', rec.result.doc_id).name, 'Warranty: Coleman stove');
  assert.match((await tools.runTool('save_attached_document', { id: textOnly.id, as: 'manual' }, ctx({ chatId: chat }))).result.error, /Only the text/);
  const other = Number(g.prepare("INSERT INTO chats(title) VALUES ('other')").run().lastInsertRowid);
  await assert.rejects(tools.runTool('save_attached_document', { id: withFile.id, as: 'manual' }, ctx({ chatId: other })), /No attached document/);
});

test('pruning keeps PDFs attached in a chat, and drops them with the chat', async () => {
  const g = db.getDb();
  const chat = Number(g.prepare("INSERT INTO chats(title) VALUES ('keep')").run().lastInsertRowid);
  const doc = new jsPDF();
  doc.text('Only in a chat', 10, 10);
  const { file, indexing } = manuals.saveBuffer(Buffer.from(doc.output('arraybuffer')), { name: 'chat-only.pdf' });
  await indexing;
  g.prepare('INSERT INTO chat_documents(chat_id, name, text, file_id) VALUES (?, ?, ?, ?)').run(chat, 'chat-only.pdf', 'x', file.id);
  g.prepare(`UPDATE manual_files SET created_at = '2000-01-01T00:00:00.000Z' WHERE id = ?`).run(file.id);
  manuals.pruneFiles();
  assert.ok(manuals.getFile(file.id));
  g.prepare('DELETE FROM chats WHERE id = ?').run(chat);
  manuals.pruneFiles();
  assert.ok(!manuals.getFile(file.id));
});
