// User manuals: storage, PDF text extraction, the page index, the assistant's tools. Throwaway database and data folder.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { jsPDF } from 'jspdf';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-manuals-'));

let crud, manuals, tools, web, db;
before(async () => {
  crud = await import('../server/crud.mjs');
  manuals = await import('../server/manuals.mjs');
  tools = await import('../server/ai/tools.mjs');
  web = await import('../server/web.mjs');
  db = await import('../server/db.mjs');
});
const ctx = (extra = {}) => ({ source: 'ai', batch: crud.newBatch(), web: true, ...extra });

/** A small PDF: one string per page, optional bookmarks. */
function makePdf(pages, outline = []) {
  const doc = new jsPDF();
  pages.forEach((t, i) => { if (i) doc.addPage(); doc.text(t, 10, 20); });
  for (const [title, page] of outline) doc.outline.add(null, title, { pageNumber: page });
  return Buffer.from(doc.output('arraybuffer'));
}

const GENERATOR = makePdf([
  'Honda EU2200i owner manual. Safety: carbon monoxide is deadly, never run indoors.',
  'Maintenance schedule: change the engine oil after the first 20 hours, then every 100 hours.',
  'Spark plug: NGK CR5HSB, gap 0.6 to 0.7 mm. Oil capacity 0.4 liters SAE 10W-30.',
  'Troubleshooting: the engine will not start. Check the fuel valve and the oil alert.',
], [['Safety', 1], ['Maintenance', 2], ['Troubleshooting', 4]]);

test('a PDF is stored once, indexed page by page, with its bookmarks', async () => {
  const { file, indexing, duplicate } = manuals.saveBuffer(GENERATOR, { name: 'eu2200i.pdf' });
  assert.equal(duplicate, false);
  const done = await indexing;
  assert.equal(done.status, 'ready');
  assert.equal(done.pages, 4);
  assert.deepEqual(done.outline.map((o) => [o.title, o.page]), [['Safety', 1], ['Maintenance', 2], ['Troubleshooting', 4]]);
  assert.ok(existsSync(join(manuals.MANUALS_DIR, `${file.id}.pdf`)));

  const again = manuals.saveBuffer(GENERATOR, { name: 'copy.pdf' });
  assert.equal(again.duplicate, true);
  assert.equal(again.file.id, file.id);

  assert.throws(() => manuals.saveBuffer(Buffer.from('<html>not a pdf</html>'), { name: 'x.pdf' }), /not a PDF/);
});

test('search finds the right page (stemmed words, any order) and read_manual returns it', async () => {
  const { file, indexing } = manuals.saveBuffer(GENERATOR, { name: 'eu2200i.pdf' });
  await indexing;
  const m = crud.create('manuals', { name: 'Honda EU2200i manual', brand: 'Honda', model: 'EU2200i', file_id: file.id }, ctx());

  const hits = manuals.search('how often should I change the oil?');
  assert.equal(hits[0].page, 2);
  assert.equal(hits[0].manual_id, m.id);
  assert.match(hits[0].snippet, /\*\*oil\*\*/i);
  assert.equal(manuals.search('spark plugs gap')[0].page, 3); // "plugs" matches "plug"
  assert.deepEqual(manuals.search('") OR * NEAR( ^:'), []); // quotes and operators are not FTS syntax
  assert.deepEqual(manuals.search(''), []);

  const r = tools.runTool('search_manuals', { query: 'engine will not start' }, ctx());
  assert.equal(r.result.results[0].page, 4);
  assert.equal(r.result.untrusted_manual_content, true);

  const ov = tools.runTool('read_manual', { id: m.id }, ctx()).result;
  assert.equal(ov.total_pages, 4);
  assert.deepEqual(ov.outline, ['Safety — p. 1', 'Maintenance — p. 2', 'Troubleshooting — p. 4']);
  assert.equal(ov.pages[0].page, 1);

  const p = tools.runTool('read_manual', { id: m.id, from_page: 3, to_page: 9 }, ctx()).result;
  assert.deepEqual(p.pages.map((x) => x.page), [3, 4]);
  assert.match(p.pages[0].text, /CR5HSB/);
  assert.equal(p.next_page, undefined);

  // The assistant sees page count and index state, not the internal file id, and cannot set file_id.
  const listed = tools.runTool('list_records', { collection: 'manuals' }, ctx()).result.records.find((x) => x.id === m.id);
  assert.equal(listed.file_id, undefined);
  assert.deepEqual(listed.pdf, { pages: 4, status: 'ready', bookmarks: 3 });
  const made = tools.runTool('create_records', { collection: 'manuals', records: [{ name: 'Fake', file_id: file.id }] }, ctx());
  assert.equal(crud.get('manuals', made.result.records[0].id).file_id, null);
});

test('long pages are read in parts', async () => {
  const long = Array.from({ length: 6 }, (_, i) => `Section ${i + 1}. ${'Lorem ipsum dolor sit amet. '.repeat(60)}`);
  const doc = new jsPDF();
  long.forEach((t, i) => { if (i) doc.addPage(); doc.text(doc.splitTextToSize(t, 180), 10, 20); });
  const { file, indexing } = manuals.saveBuffer(Buffer.from(doc.output('arraybuffer')), { name: 'long.pdf' });
  await indexing;
  const r = manuals.readPages(file.id, 1, 6, 4000);
  assert.ok(r.pages.length >= 1 && r.pages.length < 6);
  assert.equal(r.next_page, r.pages.at(-1).page + 1);
});

test('uploads stream to disk; a scan without text is flagged; broken files fail cleanly', async () => {
  const blank = Buffer.from(new jsPDF().output('arraybuffer'));
  const up = await manuals.saveStream(Readable.from([blank.subarray(0, 100), blank.subarray(100)]), { name: 'scan.pdf', declared: blank.length });
  assert.equal((await up.indexing).status, 'no_text');

  await assert.rejects(manuals.saveStream(Readable.from([Buffer.from('hello')]), { name: 'x.pdf' }), /must be PDF/);
  await assert.rejects(manuals.saveStream(Readable.from([blank]), { name: 'x.pdf', declared: blank.length + 5 }), /cut off/);

  const broken = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('garbage '.repeat(50))]);
  const b = manuals.saveBuffer(broken, { name: 'broken.pdf' });
  const res = await b.indexing;
  assert.equal(res.status, 'error');
  const m = crud.create('manuals', { name: 'Broken', file_id: b.file.id }, ctx());
  assert.match(tools.runTool('read_manual', { id: m.id }, ctx()).result.error, /could not be read/);
});

test('downloads go through the guarded fetch: the local network stays blocked', async () => {
  const r = await tools.runTool('save_manual_from_url', { url: 'http://127.0.0.1:8787/manual.pdf', name: 'x' }, ctx());
  assert.match(r.result.error, /^Blocked/);
  const off = await tools.runTool('save_manual_from_url', { url: 'https://example.com/a.pdf', name: 'x' }, ctx({ web: false }));
  assert.match(off.result.error, /turned off/);
  assert.equal(tools.toolDefs({ web: false }).some((t) => t.function.name === 'save_manual_from_url'), false);
});

test('page text keeps relative links to PDFs so the assistant can find a manual', () => {
  const { text } = web.htmlToText('<body><a href="/docs/eu2200i.pdf">Owner manual</a> <a href="/about">About us</a></body>', 'https://powerequipment.example.com/support/eu2200i');
  assert.match(text, /Owner manual \(https:\/\/powerequipment\.example\.com\/docs\/eu2200i\.pdf\)/);
  assert.doesNotMatch(text, /\/about/);
});

test('files no manual uses are pruned after a day; files a deleted manual used stay for undo', async () => {
  const a = manuals.saveBuffer(makePdf(['Water filter manual: replace the cartridge every 6 months.']), { name: 'a.pdf' });
  const b = manuals.saveBuffer(makePdf(['Radio manual: hold PTT for two seconds before speaking.']), { name: 'b.pdf' });
  await Promise.all([a.indexing, b.indexing]);
  const m = crud.create('manuals', { name: 'Radio', file_id: b.file.id }, { source: 'user', batch: crud.newBatch() });
  crud.remove('manuals', m.id, { source: 'user', batch: crud.newBatch() });
  db.getDb().exec("UPDATE manual_files SET created_at = '2000-01-01T00:00:00Z'");
  manuals.pruneFiles();
  assert.equal(manuals.getFile(a.file.id), undefined);
  assert.equal(existsSync(join(manuals.MANUALS_DIR, `${a.file.id}.pdf`)), false);
  assert.equal(manuals.getFile(b.file.id).status, 'ready'); // the activity log still mentions it
});
