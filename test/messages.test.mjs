import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-messages-'));
const { openDb, getDb } = await import('../server/db.mjs');
openDb();
const M = await import('../server/messages.mjs');
const { bus, planRev } = await import('../server/crud.mjs');
const { familyKeyCode, personKey } = await import('../shared/messages.mjs');

const T = 1_790_000_000;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]);

// The same cases as in MessengerTest.kt of the Android app.
test('the id of a message is the same whichever way it came', () => {
  assert.equal(personKey('  Zoé   ROY '), 'zoé roy');
  assert.equal(M.uidOf({ from: 'Zoé Roy', to: null, time: T, content: 'On arrive à 17 h 💧' }), 'a671ce3665afbdce');
  assert.equal(M.uidOf({ from: 'Alex', to: 'Sam', time: T, content: 'file:0a0b0c0d' }), 'fdb83e0e0a49670a');
});

test('everyone sees the family, and only the two people their direct messages', () => {
  const rev = planRev(), told = [];
  bus.on('messages', (m) => told.push(m.rev));
  assert.throws(() => M.list('phone-alex'), /name first/);
  M.register('phone-alex', { name: ' Alex ', mesh_key: 'ab'.repeat(32), mesh_name: 'Alex radio' });
  M.register('laptop-alex', { name: 'alex' });
  M.register('phone-sam0', { name: 'Sam' });
  M.register('phone-kim0', { name: 'Kim' });
  assert.equal(M.directory().length, 3, 'two devices, one person');
  assert.equal(M.directory().find((p) => personKey(p.name) === 'alex').radio_name, 'Alex radio');
  M.send('phone-alex', { text: 'Hello all', time: T });
  M.send('phone-alex', { text: 'Just you', to: 'sam', time: T + 1 });
  const texts = (d) => M.list(d).messages.map((m) => m.text);
  assert.deepEqual(texts('phone-sam0'), ['Hello all', 'Just you']);
  assert.deepEqual(texts('laptop-alex'), ['Hello all', 'Just you'], 'on all their devices');
  assert.deepEqual(texts('phone-kim0'), ['Hello all']);
  assert.ok(told.length >= 2);
  assert.equal(planRev(), rev, 'not a change of the plan');
  const at = M.list('phone-sam0').rev;
  assert.deepEqual(M.list('phone-sam0', { after: at }).messages, []);
});

test('what a phone heard over the radio is kept once', () => {
  const before = M.list('phone-kim0').messages.length;
  const heard = { from: 'Alex', text: 'Hello all', time: T, via: 'mesh' };
  M.send('phone-kim0', heard);
  assert.equal(M.list('phone-kim0').messages.length, before);
  M.send('phone-kim0', { ...heard, text: 'From the forest', from: 'Grandpa' });
  assert.equal(M.list('phone-sam0').messages.at(-1).via, 'mesh');
  assert.throws(() => M.send('phone-kim0', { ...heard, to: 'Sam' }), /family/, 'nobody writes to one person in the name of another');
});

test('files: a small copy from the radio is replaced by the better one', () => {
  const small = M.addFile(PNG, 'a/b\\c.png', 'text/html');
  assert.deepEqual([small.name, small.mime], ['a b c.png', 'image/png']);
  M.send('phone-kim0', { from: 'Alex', time: T + 5, file: small.id, file_tag: '0a0b0c0d', via: 'mesh' });
  const { rev } = M.list('phone-sam0');
  const big = M.addFile(Buffer.concat([PNG, Buffer.alloc(500)]), 'photo.png', 'image/png');
  M.send('phone-alex', { time: T + 5, file: big.id, file_tag: '0a0b0c0d' });
  const news = M.list('phone-sam0', { after: rev }).messages;
  assert.deepEqual(news.map((m) => [m.from, m.file.id]), [['Alex', big.id]], 'told again, with the better file');
  assert.equal(M.list('phone-sam0').messages.filter((m) => m.file?.tag === '0a0b0c0d').length, 1);
  assert.equal(M.addFile(Buffer.from('<script>'), 'x.svg', 'image/svg+xml').mime, 'application/octet-stream', 'only real pictures are shown');
  assert.throws(() => M.addFile(Buffer.alloc(0), 'x'), /empty/);
  assert.throws(() => M.send('phone-alex', { file: 'f'.repeat(32) }), /no longer here/);
});

test('the family channel key: adopted from a phone once, and renewed', () => {
  const { rev } = M.list('phone-sam0');
  M.clear();
  M.register('phone-alex', { name: 'Alex', channel_key: '11'.repeat(16) });
  assert.equal(M.register('phone-sam0', { name: 'Sam', channel_key: '22'.repeat(16) }).channel.key, '11'.repeat(16));
  M.send('phone-alex', { text: 'After a reset' });
  assert.equal(M.list('phone-sam0', { after: rev }).messages.length, 1, 'a phone that saw older ones gets it');
  assert.notEqual(M.renewChannel().key, '11'.repeat(16));
});

// The Android app reads this code (FamilyKeyCode.kt), and MessagesScreenTest.kt there has the same form.
test('the family key as a QR code', () => {
  assert.equal(familyKeyCode('0123456789abcdef'.repeat(2)), 'ready-family:0123456789abcdef0123456789abcdef');
});

test('old ones make room', () => {
  M.register('phone-alex', { name: 'Alex' });
  const ins = getDb().prepare("INSERT INTO messages(rev, uid, from_name, from_key, time, text) VALUES (?, ?, 'Alex', 'alex', ?, 'x')");
  for (let i = 1; i <= 5010; i++) ins.run(i, `u${i}`, T);
  M.send('phone-alex', { text: 'new', time: T });
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM messages').get().n, 5000);
});

test('what was read is the same on all devices of a person', () => {
  M.clear();
  const told = [];
  const hear = (m) => told.push(m.reader);
  M.register('phone-alex', { name: 'Alex' });
  M.send('phone-alex', { text: 'Before Sam' });
  M.register('phone-sam0', { name: 'Sam' });
  const first = M.list('phone-sam0');
  assert.equal(first.reads.family, first.rev, 'for somebody new, what was said before is not news');
  M.register('laptop-sam', { name: ' sam' });
  M.send('phone-alex', { text: 'Hello', time: T + 50 });
  M.send('phone-alex', { text: 'You', to: 'Sam', time: T + 51 });
  const [, hello, you] = M.list('laptop-sam').messages.map((m) => m.rev);
  bus.on('messages', hear);
  M.markRead('phone-sam0', { family: hello, 'p:alex': you + 1e9 });
  assert.deepEqual(told, ['sam']);
  assert.deepEqual({ ...M.list('laptop-sam').reads }, { family: hello, 'p:alex': you }, 'not further than there is');
  M.markRead('laptop-sam', { family: 1 });
  assert.equal(M.list('phone-sam0').reads.family, hello, 'never back');
  assert.deepEqual(told, ['sam'], 'nothing new, nobody told');
  assert.equal(M.list('phone-alex').reads['p:sam'], undefined, 'nobody sees what others read');
  for (const bad of [{ 'p:Alex': 1 }, { other: 1 }, { family: 1.5 }, { family: 'x' }]) assert.throws(() => M.markRead('phone-sam0', bad), /how far/);
  assert.throws(() => M.markRead('phone-nobody', {}), /name first/);
  bus.off('messages', hear);
});
