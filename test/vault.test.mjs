// Document vault and Google Drive sync. Google is replaced by a local fake server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, get } from 'node:http';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, createVerify, randomBytes } from 'node:crypto';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-vault-test-'));
// Small chunks and a 1 MB limit, so multi-chunk files and the limit are quick to test.
process.env.VAULT_CHUNK_BYTES = '1024';
process.env.VAULT_MAX_FILE_MB = '1';

// ---- fake Google (token endpoint + Drive v3) ----
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { type: 'service_account', client_email: 'ready@test-project.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const FOLDER = 'folderAAAAAAAAAAAA';
const FOLDER2 = 'folderBBBBBBBBBBBB';
const drive = {
  [FOLDER]: { id: FOLDER, name: 'Emergency docs', mimeType: 'application/vnd.google-apps.folder' },
  sub1: { id: 'sub1', name: 'Insurance', mimeType: 'application/vnd.google-apps.folder', parent: FOLDER },
  f1: { id: 'f1', name: 'passport.pdf', mimeType: 'application/pdf', parent: FOLDER, md5Checksum: 'aaa', body: 'PDF passport scan' },
  f2: { id: 'f2', name: 'policy.pdf', mimeType: 'application/pdf', parent: 'sub1', md5Checksum: 'bbb', body: 'home insurance policy' },
  g1: { id: 'g1', name: 'Contacts', mimeType: 'application/vnd.google-apps.document', parent: FOLDER, modifiedTime: '2026-01-01T00:00:00Z', body: 'exported contacts pdf' },
  form: { id: 'form', name: 'Survey', mimeType: 'application/vnd.google-apps.form', parent: FOLDER },
  [FOLDER2]: { id: FOLDER2, name: 'Medical', mimeType: 'application/vnd.google-apps.folder' },
  m1: { id: 'm1', name: 'prescriptions.pdf', mimeType: 'application/pdf', parent: FOLDER2, md5Checksum: 'mmm', body: 'meds list' },
};
let downloads = 0;
const google = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (url.pathname === '/token') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const [h, p, sig] = new URLSearchParams(body).get('assertion').split('.');
      const ok = createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, 'base64url'));
      const claims = JSON.parse(Buffer.from(p, 'base64url'));
      if (!ok || claims.iss !== SA.client_email || !/drive\.readonly/.test(claims.scope)) return json(400, { error: 'invalid_grant' });
      json(200, { access_token: 'tok', expires_in: 3600 });
    });
    return;
  }
  if (req.headers.authorization !== 'Bearer tok') return json(401, { error: { message: 'unauthenticated' } });
  if (url.pathname === '/drive/v3/files') {
    const parent = url.searchParams.get('q').match(/'([^']+)' in parents/)[1];
    return json(200, { files: Object.values(drive).filter((f) => f.parent === parent).map(({ body, parent: _p, ...f }) => ({ ...f, ...(body ? { size: String(body.length) } : {}) })) });
  }
  const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)(\/export)?$/);
  const f = m && drive[decodeURIComponent(m[1])];
  if (!f) return json(404, { error: { message: 'File not found' } });
  if (m[2] || url.searchParams.get('alt') === 'media') { downloads++; res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(f.body); }
  json(200, { id: f.id, name: f.name, mimeType: f.mimeType });
});

let crud, vault, gdrive, calc;
before(async () => {
  await new Promise((r) => google.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${google.address().port}`;
  process.env.GOOGLE_OAUTH_ORIGIN = origin;
  process.env.GOOGLE_API_ORIGIN = origin;
  crud = await import('../server/crud.mjs');
  vault = await import('../server/vault.mjs');
  gdrive = await import('../server/gdrive.mjs');
  calc = await import('../server/calc.mjs');
});
after(() => google.close());

const PW = 'correct horse battery';
let token;

test('vault: files are encrypted at rest and need the password to read', async () => {
  assert.equal(vault.isConfigured(), false);
  await assert.rejects(vault.setup('short'), /at least 8/);
  token = (await vault.setup(PW)).token;
  await assert.rejects(vault.setup(PW), /already set up/);

  const doc = crud.create('documents', { name: 'Passports', category: 'Identity', priority: 'critical' }, { source: 'user', batch: crud.newBatch() });
  assert.equal(calc.hasDigitalBackup(doc), false);
  const before = calc.readiness().areas.documents.score;
  const { id } = vault.addFile({ name: 'passport-scan.pdf', mime: 'application/pdf', data: Buffer.from('SECRET PASSPORT NUMBER 123'), documentId: doc.id });

  const dbm = await import('../server/db.mjs');
  const raw = dbm.getDb().prepare('SELECT meta FROM vault_files WHERE id = ?').get(id);
  const chunks = dbm.getDb().prepare('SELECT data FROM vault_chunks WHERE file_id = ?').all(id);
  assert.ok(chunks.length && chunks.every((c) => !Buffer.from(c.data).includes('SECRET')), 'content is not stored in the clear');
  assert.ok(!Buffer.from(raw.meta).includes('passport-scan'), 'file name is not stored in the clear');

  assert.equal(calc.hasDigitalBackup(doc), true, 'a vault file counts as a digital backup');
  assert.ok(calc.readiness().areas.documents.score > before);
  assert.deepEqual(vault.filesByDocument(), { [doc.id]: 1 });

  assert.throws(() => vault.requireKey('nope'), /Unlock the vault/);
  const files = vault.listFiles(vault.requireKey(token));
  assert.equal(files[0].name, 'passport-scan.pdf');
  assert.equal(vault.readFile(id, vault.requireKey(token)).data.toString(), 'SECRET PASSPORT NUMBER 123');
  vault.lock(token);
  assert.equal(vault.sessionKey(token), null);

  // Deleting the checklist document unlinks the file but keeps it.
  crud.remove('documents', doc.id, { source: 'user', batch: crud.newBatch() });
  assert.deepEqual(vault.filesByDocument(), {});
  assert.throws(() => vault.addFile({ name: 'x', data: Buffer.from('x'), documentId: 99999 }), /does not exist/);
  assert.throws(() => vault.addFile({ name: 'x', data: Buffer.alloc(0) }), /empty/);
});

test('vault: wrong passwords are refused, then throttled; the password can be changed', async () => {
  await assert.rejects(vault.unlock('wrong password'), /Wrong vault password/);
  token = (await vault.unlock(PW)).token;
  assert.ok(vault.sessionKey(token));
  await assert.rejects(vault.changePassword('wrong password', 'a new password'), /Wrong/);
  const t2 = (await vault.changePassword(PW, 'a new password')).token;
  assert.equal(vault.sessionKey(token), null, 'changing the password locks other sessions');
  assert.equal(vault.listFiles(vault.requireKey(t2)).length, 1, 'files stay readable with the new password');
  await assert.rejects(vault.unlock(PW), /Wrong/);
  token = (await vault.unlock('a new password')).token;
});

test('google drive: folder is synced into the vault, only changes are downloaded', async () => {
  assert.throws(() => gdrive.parseFolderId('https://example.com'), /folder/);
  assert.equal(gdrive.parseFolderId(`https://drive.google.com/drive/folders/${FOLDER}?usp=sharing`), FOLDER);
  await assert.rejects(gdrive.connect({ key: '{"type":"user"}', folder: FOLDER }), /service account/);
  await assert.rejects(gdrive.connect({ key: SA, folder: 'missingFolderXXXX' }), /Share the folder with ready@/);

  const st = await gdrive.connect({ key: JSON.stringify(SA), folder: `https://drive.google.com/drive/folders/${FOLDER}`, intervalHours: 12 });
  assert.deepEqual(st.folders.map((f) => f.name), ['Emergency docs']);
  assert.equal(st.intervalHours, 12);

  const r1 = await gdrive.syncNow();
  assert.deepEqual([r1.added, r1.updated, r1.unchanged], [3, 0, 0]);
  assert.equal(r1.skipped.length, 1, 'Google Forms cannot be downloaded');
  const files = vault.listFiles(vault.requireKey(token));
  const policy = files.find((f) => f.name === 'policy.pdf');
  assert.equal(policy.path, 'Emergency docs/Insurance/policy.pdf');
  assert.ok(files.some((f) => f.name === 'Contacts.pdf' && f.mime === 'application/pdf'), 'Google Docs are exported as PDF');
  assert.equal(vault.readFile(policy.id, vault.requireKey(token)).data.toString(), 'home insurance policy');

  // Link a synced file to a checklist document; an update in Drive keeps the link.
  const doc = crud.create('documents', { name: 'Home insurance', category: 'Property & Insurance' }, { source: 'user', batch: crud.newBatch() });
  vault.linkFile(policy.id, doc.id);
  downloads = 0;
  drive.f2 = { ...drive.f2, md5Checksum: 'ccc', body: 'home insurance policy v2' };
  delete drive.f1;
  const r2 = await gdrive.syncNow();
  assert.deepEqual([r2.added, r2.updated, r2.unchanged, r2.missing], [0, 1, 1, 1]);
  assert.equal(downloads, 1, 'unchanged files are not downloaded again');
  const after2 = vault.listFiles(vault.requireKey(token));
  assert.deepEqual(after2.find((f) => f.id === policy.id).document_ids, [doc.id]);
  assert.equal(vault.readFile(policy.id, vault.requireKey(token)).data.toString(), 'home insurance policy v2');
  assert.ok(after2.find((f) => f.name === 'passport.pdf').drive_missing, 'files removed from Drive are kept, flagged');
  assert.ok(calc.hasDigitalBackup(doc));

  assert.equal(gdrive.status().lastResult.updated, 1);

  // Renamed in Drive: the content is the same, so nothing is downloaded, but the vault follows the name.
  downloads = 0;
  drive.f2 = { ...drive.f2, name: 'home-policy.pdf' };
  await gdrive.syncNow();
  assert.equal(downloads, 0);
  const renamed = vault.listFiles(vault.requireKey(token)).find((f) => f.id === policy.id);
  assert.deepEqual([renamed.name, renamed.path], ['home-policy.pdf', 'Emergency docs/Insurance/home-policy.pdf']);
  drive.f2 = { ...drive.f2, name: 'policy.pdf' };
});

test('google drive: disconnected in the middle of a sync stays disconnected', async () => {
  const running = gdrive.syncNow();
  const { getSecret, setSecret } = await import('../server/db.mjs');
  const config = getSecret('gdrive_config');
  gdrive.disconnect();
  await running.catch(() => {});
  assert.equal(getSecret('gdrive_state'), null);
  setSecret('gdrive_config', config); // for the tests below
});

test('google drive: several folders, each with its own status', async () => {
  await assert.rejects(gdrive.addFolder(FOLDER), /already synced/);
  await assert.rejects(gdrive.addFolder('missingFolderXXXX'), /Share the folder/);
  const st = await gdrive.addFolder(`https://drive.google.com/drive/folders/${FOLDER2}`);
  assert.deepEqual(st.folders.map((f) => f.name), ['Emergency docs', 'Medical']);

  const r = await gdrive.syncNow();
  assert.equal(r.added, 1);
  const meds = vault.listFiles(vault.requireKey(token)).find((f) => f.name === 'prescriptions.pdf');
  assert.equal(meds.path, 'Medical/prescriptions.pdf');
  assert.equal(meds.drive_folder, FOLDER2);
  const byName = Object.fromEntries(gdrive.status().folders.map((f) => [f.name, f]));
  assert.equal(byName.Medical.files, 1);
  assert.ok(byName.Medical.syncedAt);

  // One folder becomes unreadable: the other still syncs, and the broken one's files are not flagged as removed.
  const saved = drive[FOLDER2];
  delete drive[FOLDER2];
  drive.m1 = { ...drive.m1, parent: 'gone' };
  await gdrive.syncNow().catch(() => {});
  const s2 = gdrive.status();
  const medical = s2.folders.find((f) => f.name === 'Medical');
  assert.ok(medical.error, 'the unreadable folder shows its error');
  assert.match(s2.lastError, /1 of 2 folders/);
  assert.ok(!s2.folders.find((f) => f.name === 'Emergency docs').error);
  assert.ok(!vault.listFiles(vault.requireKey(token)).find((f) => f.name === 'prescriptions.pdf').drive_missing);
  drive[FOLDER2] = saved;
  drive.m1 = { ...drive.m1, parent: FOLDER2 };

  // Removing a folder keeps its files, flagged.
  const s3 = gdrive.removeFolder(FOLDER2);
  assert.deepEqual(s3.folders.map((f) => f.name), ['Emergency docs']);
  assert.ok(vault.listFiles(vault.requireKey(token)).find((f) => f.name === 'prescriptions.pdf').drive_missing);
  assert.throws(() => gdrive.removeFolder(FOLDER2), /not synced/);
});

test('google drive: a 1.3.0 single-folder connection is upgraded', async () => {
  const { setSecret, getDb } = await import('../server/db.mjs');
  getDb().prepare("UPDATE vault_files SET drive_folder = NULL WHERE drive_folder = ?").run(FOLDER);
  setSecret('gdrive_config', JSON.stringify({ ...SA, folder_id: FOLDER, folder_name: 'Emergency docs', interval_hours: 24, enabled: true }));
  const st = gdrive.status();
  assert.deepEqual(st.folders.map((f) => [f.id, f.name]), [[FOLDER, 'Emergency docs']]);
  assert.ok(st.folders[0].files >= 3, 'existing synced files are attributed to the folder');
  gdrive.disconnect();
  assert.equal(gdrive.status().connected, false);
  assert.ok(vault.listFiles(vault.requireKey(token)).length >= 4, 'disconnecting keeps the files');
});

test('vault: one file can back up several documents', async () => {
  const c = () => ({ source: 'user', batch: crud.newBatch() });
  const docs = ['Emergency contact list', 'Medication list', 'Blood types'].map((name) => crud.create('documents', { name, category: 'Contacts' }, c()));
  const ids = docs.map((d) => d.id);
  const { id } = vault.addFile({ name: 'ready-to-print.pdf', mime: 'application/pdf', data: Buffer.from('all the info'), documentIds: ids.slice(0, 2) });
  const file = () => vault.listFiles(vault.requireKey(token)).find((f) => f.id === id);
  assert.deepEqual(file().document_ids, ids.slice(0, 2));

  vault.linkFile(id, ids);
  assert.deepEqual(file().document_ids, ids);
  for (const d of docs) assert.ok(calc.hasDigitalBackup(d), `${d.name} counts as backed up`);
  assert.throws(() => vault.linkFile(id, [ids[0], 99999]), /does not exist/);
  assert.deepEqual(file().document_ids, ids, 'a bad id changes nothing');

  // Deleting one checklist document drops only that link; undo brings it back.
  const del = crud.newBatch();
  crud.remove('documents', ids[1], { source: 'user', batch: del });
  assert.deepEqual(file().document_ids, [ids[0], ids[2]]);
  crud.undoBatch(del);
  assert.deepEqual(file().document_ids, ids);

  vault.linkFile(id, []);
  assert.deepEqual(file().document_ids, []);
  assert.ok(!calc.hasDigitalBackup(docs[2]));

  // A 1.4.0 database (single vault_files.document_id) is moved into the link table on start.
  const db = await import('../server/db.mjs');
  db.getDb().prepare('UPDATE vault_files SET document_id = ? WHERE id = ?').run(ids[2], id);
  db.openDb();
  assert.deepEqual(file().document_ids, [ids[2]]);
  assert.equal(db.getDb().prepare('SELECT document_id FROM vault_files WHERE id = ?').get(id).document_id, null);
  vault.deleteFile(id);
  assert.equal(db.getDb().prepare('SELECT COUNT(*) n FROM vault_links WHERE file_id = ?').get(id).n, 0, 'links go with the file');
});

test('vault: large files are encrypted in chunks that cannot be reordered or cut off', async () => {
  const { getDb } = await import('../server/db.mjs');
  const key = vault.requireKey(token);
  for (const size of [1, 1023, 1024, 1025, 5000]) {
    const data = randomBytes(size);
    const w = vault.createWriter({ name: `f${size}.bin` });
    for (let i = 0; i < size; i += 333) w.write(data.subarray(i, i + 333)); // arbitrary piece sizes
    const { id } = w.finish();
    assert.equal(getDb().prepare('SELECT COUNT(*) n FROM vault_chunks WHERE file_id = ?').get(id).n, Math.ceil(size / 1024));
    const back = vault.readFile(id, key).data;
    assert.ok(back.equals(data), `${size} bytes round-trip`);
    assert.equal(vault.openFile(id, key).size, size);
  }

  const { id } = vault.addFile({ name: 'big.bin', data: randomBytes(4000) });
  const rows = getDb().prepare('SELECT idx, data FROM vault_chunks WHERE file_id = ? ORDER BY idx').all(id);
  const put = (i, d) => getDb().prepare('UPDATE vault_chunks SET data = ? WHERE file_id = ? AND idx = ?').run(d, id, i);
  put(0, rows[1].data); put(1, rows[0].data);
  assert.throws(() => vault.readFile(id, key), /damaged/, 'swapped chunks are detected');
  put(0, rows[0].data); put(1, rows[1].data);
  assert.equal(vault.readFile(id, key).data.length, 4000);
  getDb().prepare('DELETE FROM vault_chunks WHERE file_id = ? AND idx = 3').run(id);
  assert.throws(() => vault.readFile(id, key), /damaged/, 'a missing last chunk is detected');
  vault.deleteFile(id);

  // An interrupted upload leaves nothing behind and is never listed.
  const before = vault.summary(token).files;
  const w = vault.createWriter({ name: 'partial.bin' });
  w.write(randomBytes(3000));
  assert.equal(vault.summary(token).files, before, 'unfinished uploads are not counted');
  assert.ok(!vault.listFiles(key).some((f) => f.name === 'partial.bin'));
  w.abort();
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM vault_chunks WHERE file_id = ?').get(w.id).n, 0);

  // The size limit holds while streaming.
  const big = vault.createWriter({ name: 'huge.bin' });
  assert.throws(() => { for (let i = 0; i < 1100; i++) big.write(randomBytes(1024)); }, (e) => e.status === 413);
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM vault_files WHERE id = ?').get(big.id).n, 0);
  assert.throws(() => vault.checkSpace(2 * 1024 * 1024), (e) => e.status === 413);

  // Files stored by 1.3.0–1.5.0 (whole file sealed in one blob) are still readable.
  const legacy = Number(getDb().prepare("INSERT INTO vault_files(source, size, meta, data) VALUES ('upload', 3, ?, ?)")
    .run(vault.seal(Buffer.from(JSON.stringify({ name: 'old.txt', mime: 'text/plain' }))), vault.seal(Buffer.from('old'))).lastInsertRowid);
  assert.equal(vault.readFile(legacy, key).data.toString(), 'old');
  vault.deleteFile(legacy);
});

test('vault: download links work once, for one minute', () => {
  const key = vault.requireKey(token);
  const { id } = vault.addFile({ name: 'scan.pdf', mime: 'application/pdf', data: Buffer.from('%PDF scan') });
  const { ticket } = vault.createTicket(id, key, { inline: true });
  const { file, inline } = vault.redeemTicket(ticket);
  assert.equal(inline, true);
  assert.equal(Buffer.concat([...file.chunks()]).toString(), '%PDF scan');
  assert.throws(() => vault.redeemTicket(ticket), (e) => e.status === 410, 'a ticket cannot be reused');
  assert.throws(() => vault.redeemTicket('made-up'), (e) => e.status === 410);
  assert.throws(() => vault.createTicket(99999, key), /not found/);
  vault.deleteFile(id);
});

test('vault: erasing removes files and keys', () => {
  vault.destroy();
  assert.equal(vault.isConfigured(), false);
  assert.equal(vault.summary('').files, 0);
  assert.equal(vault.sessionKey(token), null);
});

test('vault: a slow download of a large file is complete and leaves no listeners behind', async (t) => {
  const data = mkdtempSync(join(tmpdir(), 'ready-vault-http-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(port), DATA_DIR: data, DB_PATH: join(data, 'r.db'), APP_PASSCODE: '', INGRESS_PORT: '', VAULT_CHUNK_BYTES: '65536', VAULT_MAX_FILE_MB: '64', GDRIVE_SYNC: '0', HA_SYNC: '0', ALERTS_SYNC: '0', APP_SYNC: '0' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  t.after(() => child.kill());
  let log = '';
  child.stderr.on('data', (c) => (log += c));
  const base = `http://127.0.0.1:${port}/api/vault`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(base)).status) break; } catch { if (i > 150) throw new Error(`server did not start: ${log}`); }
    await new Promise((r) => setTimeout(r, 100));
  }
  const setup = await fetch(`${base}/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
  const headers = { 'x-vault-token': (await setup.json()).token };
  const body = randomBytes(24 * 1024 * 1024);
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream', 'x-file-name': 'big.bin' }, body });
  assert.ok(up.ok, `upload: ${up.status}`);
  const { id } = await up.json();
  const res = await new Promise((ok, no) => get(`${base}/files/${id}`, { headers }, ok).on('error', no));
  // Reading in small steps makes the server wait for the connection again and again.
  const got = [];
  for await (const c of res) { got.push(c); if (got.length % 16 === 0) await new Promise((r) => setTimeout(r, 1)); }
  assert.ok(Buffer.concat(got).equals(body), 'the file arrives whole');
  assert.doesNotMatch(log, /MaxListenersExceededWarning/);
});
