// Notifications of messages in browsers where Ready is closed (Web Push: RFC 8030, 8188, 8291, 8292), without dependencies. The browser's maker
// (Google, Mozilla, Apple, Microsoft) carries them, so both the server and the browser need internet. What a message says is encrypted for that
// one browser: the carrier only sees that something was sent, when and how large. Addresses come from browsers, so requests go through safeFetch.
import { createCipheriv, createECDH, createHash, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { getDb, getSecret, setSecret } from './db.mjs';
import { safeFetch } from './web.mjs';

const STORE = 'push_key';
const TTL_S = 86400;
const b64 = (b) => Buffer.from(b).toString('base64url');
const err = (message, status = 400) => Object.assign(new Error(message), { status });

/** This server's own key: browsers accept notifications only from whoever has it. */
function keys() {
  const ec = createECDH('prime256v1');
  const saved = getSecret(STORE);
  if (saved) ec.setPrivateKey(Buffer.from(saved, 'base64url'));
  else { ec.generateKeys(); setSecret(STORE, b64(ec.getPrivateKey())); }
  return { pub: ec.getPublicKey(), priv: ec.getPrivateKey() };
}
export const publicKey = () => b64(keys().pub);

/** `salt` and `sender` are only given by the test, which has the example of RFC 8291. */
export function encrypt(text, { p256dh, auth }, { salt = randomBytes(16), sender } = {}) {
  const to = Buffer.from(p256dh, 'base64url');
  const ec = createECDH('prime256v1');
  if (sender) ec.setPrivateKey(sender); else ec.generateKeys();
  const from = ec.getPublicKey();
  const ikm = hkdfSync('sha256', ec.computeSecret(to), Buffer.from(auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), to, from]), 32);
  const part = (name, n) => Buffer.from(hkdfSync('sha256', ikm, salt, `Content-Encoding: ${name}\0`, n));
  const c = createCipheriv('aes-128-gcm', part('aes128gcm', 16), part('nonce', 12));
  const size = Buffer.alloc(5);
  size.writeUInt32BE(4096); size[4] = from.length;
  return Buffer.concat([salt, size, from, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

/** Says to the carrier who sends. The contact is a placeholder on purpose: nothing about the household leaves. */
export function authorization(endpoint, now = Date.now()) {
  const { pub, priv } = keys();
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)), d: b64(priv) } });
  const what = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'mailto:ready@example.com' }].map((o) => b64(JSON.stringify(o))).join('.');
  return `vapid t=${what}.${b64(sign('sha256', Buffer.from(what), { key, dsaEncoding: 'ieee-p1363' }))}, k=${b64(pub)}`;
}

/** Keeps where the browser `device` gets its notifications. */
export function subscribe(device, sub = {}) {
  let url;
  try { url = new URL(sub.endpoint); } catch {}
  if (url?.protocol !== 'https:' || sub.endpoint.length > 1000) throw err('That is not an address for notifications');
  const { p256dh, auth } = sub.keys || {};
  try {
    if (Buffer.from(auth, 'base64url').length !== 16 || Buffer.from(p256dh, 'base64url').length !== 65) throw 0;
    encrypt('', { p256dh, auth }); // fails when it is not a point on the curve
  } catch { throw err('The keys for notifications are not valid'); }
  // The browser is one, also when it got a new id.
  getDb().prepare('DELETE FROM message_push WHERE endpoint = ?').run(sub.endpoint);
  getDb().prepare('INSERT INTO message_push(device, endpoint, p256dh, auth) VALUES (?, ?, ?, ?) ON CONFLICT(device) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth')
    .run(device, sub.endpoint, p256dh, auth);
  return { ok: true };
}
export function unsubscribe(device) {
  getDb().prepare('DELETE FROM message_push WHERE device = ?').run(String(device));
  return { ok: true };
}

/** Sends `data` to these devices, those with a subscription. Never throws: a notification is not worth failing a message. `topic`: a newer one replaces it on the way. */
export async function notify(devices, data, topic, post = safeFetch) {
  const find = getDb().prepare('SELECT * FROM message_push WHERE device = ?');
  await Promise.all(devices.map((d) => find.get(d)).filter(Boolean).map(async (s) => {
    try {
      const body = encrypt(JSON.stringify(data), s);
      const r = await post(s.endpoint, {
        method: 'POST', body, timeoutMs: 20_000, maxBytes: 10_000,
        headers: { 'user-agent': 'Ready', authorization: authorization(s.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', 'content-length': body.length, ttl: TTL_S, urgency: 'high', topic: createHash('sha256').update(topic).digest('base64url').slice(0, 32) },
      });
      // The browser no longer wants them.
      if (r.status === 404 || r.status === 410) getDb().prepare('DELETE FROM message_push WHERE device = ? AND endpoint = ?').run(s.device, s.endpoint);
      else if (r.status >= 400) console.warn(`[push] ${new URL(s.endpoint).hostname} answered ${r.status}`);
    } catch (e) { console.warn(`[push] not sent: ${e.code || 'error'}`); }
  }));
}
