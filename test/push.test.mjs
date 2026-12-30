import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ready-push-'));
const { openDb, getDb } = await import('../server/db.mjs');
openDb();
const P = await import('../server/push.mjs');
const M = await import('../server/messages.mjs');
const un = (s) => Buffer.from(s, 'base64url');
const left = () => getDb().prepare('SELECT device FROM message_push ORDER BY device').all().map((r) => r.device);

/** A browser: its keys, and how it reads what it gets. */
function browser(name) {
  const ec = createECDH('prime256v1'); ec.generateKeys();
  const auth = randomBytes(16);
  return {
    sub: { endpoint: `https://push.example.com/${name}`, keys: { p256dh: ec.getPublicKey('base64url'), auth: auth.toString('base64url') } },
    read(b) {
      const salt = b.subarray(0, 16), from = b.subarray(21, 86), rest = b.subarray(86);
      const ikm = hkdfSync('sha256', ec.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ec.getPublicKey(), from]), 32);
      const part = (n, l) => Buffer.from(hkdfSync('sha256', ikm, salt, `Content-Encoding: ${n}\0`, l));
      const d = createDecipheriv('aes-128-gcm', part('aes128gcm', 16), part('nonce', 12)); d.setAuthTag(rest.subarray(-16));
      const text = Buffer.concat([d.update(rest.subarray(0, -16)), d.final()]);
      assert.equal(text.at(-1), 2);
      return JSON.parse(text.subarray(0, -1));
    },
  };
}

test('encrypts as in the example of RFC 8291', () => {
  const out = P.encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { salt: un('DGv6ra1nlYgDCS1FRnbzlw'), sender: un('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('the carrier can check who sends', () => {
  const [, jwt, k] = /^vapid t=(\S+), k=(\S+)$/.exec(P.authorization('https://push.example.com/abc'));
  assert.equal(k, P.publicKey());
  const [head, body, sig] = jwt.split('.'), pub = un(k);
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }, un(sig)));
  assert.equal(JSON.parse(un(body)).aud, 'https://push.example.com');
});

test('only sound subscriptions are kept, one for each browser', async () => {
  const a = browser('a');
  M.register('phone-alex', { name: 'Alex' });
  M.register('laptop-sam', { name: 'Sam' });
  assert.throws(() => M.subscribe('laptop-nobody', a.sub), /name first/);
  assert.throws(() => M.subscribe('laptop-sam', { ...a.sub, endpoint: 'http://push.example.com/a' }), /address/);
  assert.throws(() => M.subscribe('laptop-sam', { ...a.sub, keys: { ...a.sub.keys, p256dh: Buffer.alloc(65, 4).toString('base64url') } }), /keys/);
  assert.throws(() => M.subscribe('laptop-sam', { endpoint: a.sub.endpoint }), /keys/);
  M.subscribe('phone-alex', a.sub);
  M.subscribe('laptop-sam', a.sub);
  assert.deepEqual(left(), ['laptop-sam'], 'the browser got a new id');

  const got = [];
  const post = (status) => async (url, o) => { got.push([url, o]); return { status }; };
  await P.notify(['laptop-sam', 'phone-alex'], { body: 'Hé 💧' }, 'family', post(201));
  assert.equal(got.length, 1);
  assert.deepEqual(a.read(got[0][1].body), { body: 'Hé 💧' });
  assert.ok(!JSON.stringify(got[0][1].headers).includes('family'));
  await P.notify(['laptop-sam'], {}, 'x', async () => { throw new Error('no internet'); });
  assert.deepEqual(left(), ['laptop-sam']);
  await P.notify(['laptop-sam'], {}, 'x', post(410));
  assert.deepEqual(left(), [], 'the browser no longer wants them');
});

test('an address on the local network is never asked', async () => {
  const s = browser('b').sub, warn = console.warn, said = [];
  M.subscribe('laptop-sam', { ...s, endpoint: 'https://192.168.1.1/x' });
  console.warn = (...a) => said.push(a.join(' '));
  try { await P.notify(['laptop-sam'], {}, 'x'); } finally { console.warn = warn; }
  assert.match(said[0], /not sent: BLOCKED/i);
  M.unregister('laptop-sam');
  assert.deepEqual(left(), []);
});

test('a message is news to closed browsers, a reaction is not', async () => {
  const warn = console.warn, said = [], now = Math.floor(Date.now() / 1000);
  M.register('laptop-sam', { name: 'Sam' });
  M.subscribe('laptop-sam', { ...browser('c').sub, endpoint: 'https://192.168.1.1/x' }); // refused at once, which says that it was tried
  console.warn = (...a) => said.push(a.join(' '));
  const settle = () => new Promise((ok) => setTimeout(ok, 200));
  try {
    M.send('phone-alex', { to: null, time: now, text: 'r:65e4:00' });
    await settle(); assert.equal(said.length, 0);
    M.send('phone-alex', { to: null, time: now + 1, text: 'Join me\nm:45.5,-73.5|ABCD|poi' });
    await settle(); assert.equal(said.length, 1);
  } finally { console.warn = warn; }
});
