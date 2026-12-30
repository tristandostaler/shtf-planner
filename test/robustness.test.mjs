// Long assistant turns and texts, wrong vault passwords sent together, failing sensors, interrupted sign-outs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-robust-'));
let profileGate = null;
let failing = new Set();
const srv = http.createServer(async (q, s) => {
  s.setHeader('content-type', 'application/json');
  if (q.url.includes('/users/current')) { profileGate?.hit(); await profileGate?.wait; return s.end(JSON.stringify({ code: 0, data: { biz_code: 0, biz_data: { id: 'u1', id_profile: { name: 'Sam' } } } })); }
  const id = q.url.split('/').pop();
  if (failing.has(id)) { s.statusCode = 500; return s.end('x'); }
  s.end(JSON.stringify(q.url.includes('/states/') ? { entity_id: id, state: id.includes('leak') ? 'on' : '-2', attributes: { unit_of_measurement: '°C', friendly_name: id }, last_updated: new Date().toISOString() } : { message: 'API running.' }));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${srv.address().port}`;
Object.assign(process.env, { DATA_DIR, DEEPSEEK_PLATFORM_ORIGIN: origin, DEEPSEEK_ALLOW_LOOPBACK_HTTP: '1' });

const { getDb, getSecret, setSecret } = await import('../server/db.mjs');
const crud = await import('../server/crud.mjs');
const agent = await import('../server/ai/agent.mjs');
const { runTool } = await import('../server/ai/tools.mjs');
const manuals = await import('../server/manuals.mjs');
const vault = await import('../server/vault.mjs');
const ha = await import('../server/ha.mjs');
const deepseek = await import('../server/deepseek/auth.mjs');
const { normalizeCheckins } = await import('../server/checkins.mjs');
after(() => { srv.close(); rmSync(DATA_DIR, { recursive: true, force: true }); });

const newChat = () => Number(getDb().prepare("INSERT INTO chats(title) VALUES('x')").run().lastInsertRowid);
const say = (chat, role, content, calls = null, callId = null) => getDb().prepare('INSERT INTO chat_messages(chat_id, role, content, tool_calls, tool_call_id) VALUES (?,?,?,?,?)').run(chat, role, content, calls && JSON.stringify(calls), callId);
const call = (id) => ({ id, type: 'function', function: { name: 'web_search', arguments: '{}' } });

test('the assistant keeps the question in view however many tool calls the answer takes', () => {
  const chat = newChat();
  say(chat, 'user', 'an older question');
  say(chat, 'assistant', 'an older answer');
  say(chat, 'user', 'Find manuals for all my equipment');
  for (let s = 0; s < 12; s++) {
    const calls = Array.from({ length: 8 }, (_, i) => call(`c${s}_${i}`));
    say(chat, 'assistant', '', calls);
    for (const c of calls) say(chat, 'tool', '{}', null, c.id);
  }
  const h = agent.loadHistory(chat);
  assert.equal(h[0].content, 'Find manuals for all my equipment');
  assert.equal(h.length, 1 + 12 * 9);
});

test('tool calls cut short by a restart get an answer in the history', () => {
  const chat = newChat();
  say(chat, 'user', 'hi');
  say(chat, 'assistant', '', [call('a'), call('b')]);
  say(chat, 'tool', '{"ok":1}', null, 'a');
  say(chat, 'user', 'go on');
  const h = agent.loadHistory(chat);
  assert.deepEqual(h.map((m) => m.tool_call_id || m.role), ['user', 'assistant', 'a', 'b', 'user']);
  assert.match(h[3].content, /Interrupted/);
});

test('a long attached document is read to its end, piece by piece', async () => {
  const chat = newChat();
  const text = Array.from({ length: 4500 }, (_, i) => `"w${i}"\n`).join('');
  const [doc] = agent.storeDocuments(chat, [{ name: 'policy.pdf', text }]);
  let got = '';
  let offset = 0;
  for (let i = 0; i < 20 && offset != null; i++) {
    const { result } = await runTool('read_attached_document', { id: doc.id, offset }, { source: 'ai', batch: 'b', chatId: chat, web: true });
    const seen = JSON.parse(agent.resultText('read_attached_document', result)); // not cut, so still JSON
    got += seen.text;
    offset = seen.next_offset ?? null;
  }
  assert.equal(got, getDb().prepare('SELECT text FROM chat_documents WHERE id = ?').get(doc.id).text);
  assert.match(agent.resultText('list_records', { a: 'x'.repeat(20000) }), /cut here/);
});

test('a long text file is read page by page, without gaps', async () => {
  const text = Array.from({ length: 4000 }, (_, i) => `line${i}`).join('\n');
  const saved = manuals.saveBuffer(Buffer.from(text), { name: 'terms.txt', doc: true });
  await saved.indexing;
  const d = crud.create('equipment_docs', { name: 'Terms', kind: 'Warranty', file_id: saved.file.id }, { source: 'user', batch: 'b' });
  let got = '';
  for (let page = 1; page;) {
    const r = manuals.readDoc(d.id, page);
    got += r.pages.map((p) => p.text).join('');
    page = r.next_page;
  }
  assert.equal(got, text);
  assert.equal(manuals.docText(d.id).text, text);
});

test('wrong vault passwords sent together count one by one', async () => {
  await vault.setup('correct horse battery');
  const codes = await Promise.all(Array.from({ length: 12 }, (_, i) => vault.unlock(`wrong${i}`).then(() => 200, (e) => e.status)));
  assert.equal(codes.filter((c) => c === 401).length, 5);
  assert.equal(codes.filter((c) => c === 429).length, 7);
});

test('one failing sensor does not hide the others, nor end its own alarm', async () => {
  await ha.connect({ url: origin, token: 'x'.repeat(40) });
  ha.saveLinks([
    { id: 'l', entity_id: 'binary_sensor.leak', kind: 'alarm', label: 'Basement' },
    { id: 'a', entity_id: 'sensor.attic', kind: 'other', label: 'Attic' },
    { id: 'f', entity_id: 'sensor.freezer', kind: 'temperature', label: 'Freezer', max: -10 },
  ], { source: 'user', batch: 'b' });
  await ha.poll();
  failing = new Set(['sensor.attic', 'binary_sensor.leak']);
  await ha.poll();
  const texts = ha.haAlerts().map((a) => a.text).join('\n');
  assert.match(texts, /Freezer is at -2/);
  assert.match(texts, /Alarm: Basement/);
  assert.match(texts, /Attic: sensor home assistant answered 500/);
});

test('signing out of DeepSeek stays so when a status request was under way', async () => {
  let hit; let release;
  const reached = new Promise((r) => { hit = r; });
  profileGate = { hit, wait: new Promise((r) => { release = r; }) };
  setSecret('deepseek_account', JSON.stringify({ version: 1, token: 'T', issuer: origin }));
  const p = deepseek.profile();
  await reached;
  await deepseek.signOut();
  release();
  await p;
  assert.equal(getSecret('deepseek_account'), null);
});

test('a check-in with an empty hour takes it from its time', () => {
  assert.deepEqual(normalizeCheckins([{ every: 'day', hour: null, time: '20:15' }]), normalizeCheckins([{ every: 'day', time: '20:15' }]));
});
