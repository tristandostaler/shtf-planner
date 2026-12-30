// Messages between the people who use this Ready: to everyone (the family) or to one person. Like positions, they are not part of the plan:
// not in the exports, the history or the plan revision, and the assistant does not see them. There are no accounts, so a person is a name.
// A phone with a MeshCore radio also passes on what it heard over the radio; the id of a message (its uid) says when both are the same.
import { createHash, randomBytes } from 'node:crypto';
import { bus } from './crud.mjs';
import { getDb, getSecret, setSecret, tx } from './db.mjs';
import { sniffImage } from './photos.mjs';
import * as push from './push.mjs';
import { directChat, FAMILY_CHAT, personKey, uidSource } from '../shared/messages.mjs';
import { isReaction, oneLine } from '../shared/richmessages.mjs';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT = 4000;
const KEEP_MESSAGES = 5000;
const KEEP_FILE_BYTES = 300 * 1024 * 1024;
const FORGET_DEVICE_S = 180 * 86400;
const CHANNEL = 'mesh_family_channel';

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const nowS = () => Math.floor(Date.now() / 1000);
const clean = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const validId = (id) => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);

export const uidOf = (m) => createHash('sha256').update(uidSource(m)).digest('hex').slice(0, 16);

// ---------------- people and their devices ----------------

/** Everyone who has used messages. `ago`: seconds since one of their devices was last heard from. `radio`: the public key of their MeshCore radio. */
export function directory() {
  const people = new Map();
  for (const d of getDb().prepare('SELECT * FROM message_devices ORDER BY seen_at DESC').all()) {
    const p = people.get(personKey(d.name)) || { name: d.name, ago: Math.max(0, nowS() - d.seen_at), radio: null, radio_name: null, radio_ago: null };
    if (d.mesh_key && !p.radio) Object.assign(p, { radio: d.mesh_key, radio_name: d.mesh_name, radio_ago: Math.max(0, nowS() - d.seen_at) });
    people.set(personKey(d.name), p);
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const device = (id) => (validId(id) ? getDb().prepare('SELECT * FROM message_devices WHERE id = ?').get(id) : null);
function seen(id) {
  const d = device(id);
  if (!d) throw err('Choose your name first', 409);
  if (nowS() - d.seen_at >= 30) getDb().prepare('UPDATE message_devices SET seen_at = ? WHERE id = ?').run(nowS(), id);
  return d;
}

/** A device says whose it is, and which radio it has. `channel_key`: the family channel a phone already uses, taken over when there is none yet. */
export function register(id, body = {}) {
  if (!validId(id)) throw err('Give the id of the device');
  const name = clean(body.name, 60);
  if (!name) throw err('Give your name');
  const key = /^[0-9a-f]{64}$/.test(body.mesh_key || '') ? body.mesh_key : null;
  const old = device(id);
  const me = personKey(name);
  // For somebody new, what the family said before is not news.
  if (!directory().some((p) => personKey(p.name) === me)) {
    getDb().prepare('INSERT OR IGNORE INTO message_reads(person, chat, rev) VALUES (?, ?, ?)').run(me, FAMILY_CHAT, revNow());
  }
  getDb().prepare(`INSERT INTO message_devices(id, name, mesh_key, mesh_name, seen_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, mesh_key = excluded.mesh_key, mesh_name = excluded.mesh_name, seen_at = excluded.seen_at`)
    .run(id, name, key, key ? clean(body.mesh_name, 60) || null : null, nowS());
  getDb().prepare('DELETE FROM message_devices WHERE seen_at < ?').run(nowS() - FORGET_DEVICE_S);
  getDb().exec('DELETE FROM message_push WHERE device NOT IN (SELECT id FROM message_devices)');
  if (/^[0-9a-f]{32}$/.test(body.channel_key || '') && !getSecret(CHANNEL)) setSecret(CHANNEL, body.channel_key);
  if (old?.name !== name || old?.mesh_key !== key) told();
  return { people: directory(), channel: channel() };
}

export function unregister(id) {
  if (validId(id)) { getDb().prepare('DELETE FROM message_devices WHERE id = ?').run(id); push.unsubscribe(id); }
  return { ok: true };
}

// ---------------- the family's MeshCore channel ----------------

/** The key every radio of the family needs. Whoever has it can read the family channel. */
export function channel() {
  let key = getSecret(CHANNEL);
  if (!key) { key = randomBytes(16).toString('hex'); setSecret(CHANNEL, key); }
  return { name: 'Family', key };
}
/** After a phone or radio was lost: phones take the new key when they next reach this server. */
export function renewChannel() {
  setSecret(CHANNEL, randomBytes(16).toString('hex'));
  told();
  return channel();
}

// ---------------- messages ----------------

const revNow = () => getDb().prepare('SELECT COALESCE(MAX(rev), 0) r FROM messages').get().r;
const told = () => bus.emit('messages', { rev: revNow() });

const forClient = (m) => ({
  rev: m.rev, uid: m.uid, from: m.from_name, to: m.to_name, time: m.time, text: m.text, via: m.via,
  file: m.file_name ? { id: m.file_id, name: m.file_name, mime: m.file_mime, size: m.file_size, tag: m.file_tag } : null,
});

/** What the person of this device may see, changed since `after`: oldest change first. `more`: ask again. */
export function list(deviceId, { after = 0, limit = 500 } = {}) {
  const me = personKey(seen(deviceId).name);
  const n = Math.min(Math.max(Number(limit) || 500, 1), 1000);
  // Someone new gets the latest ones.
  const from = Number(after) || 0;
  const rows = getDb().prepare(`SELECT m.*, f.name file_name, f.mime file_mime, f.size file_size FROM messages m LEFT JOIN message_files f ON f.id = m.file_id
    WHERE m.rev > ? AND (m.to_name IS NULL OR m.to_key = ? OR m.from_key = ?) ORDER BY m.rev ${from ? 'ASC' : 'DESC'} LIMIT ?`).all(from, me, me, n);
  if (!from) rows.reverse();
  return { rev: from && rows.length === n ? rows.at(-1).rev : revNow(), more: !!from && rows.length === n, messages: rows.map(forClient), reads: readsOf(me), people: directory(), channel: channel() };
}

// ---------------- what was read ----------------

const readsOf = (person) => Object.fromEntries(getDb().prepare('SELECT chat, rev FROM message_reads WHERE person = ?').all(person).map((r) => [r.chat, r.rev]));

/** This person has read these conversations up to these revs, on one of their devices. Never goes back. */
export function markRead(deviceId, reads = {}) {
  const me = personKey(seen(deviceId).name);
  const rows = Object.entries(reads && typeof reads === 'object' ? reads : {});
  if (rows.length > 1000 || rows.some(([chat, rev]) => (chat !== FAMILY_CHAT && !(chat.length <= 80 && chat.length > 2 && chat === directChat(chat.slice(2)))) || !Number.isSafeInteger(rev) || rev < 0)) throw err('Give the conversations and how far they were read');
  const last = revNow();
  const put = getDb().prepare('INSERT INTO message_reads(person, chat, rev) VALUES (?, ?, ?) ON CONFLICT(person, chat) DO UPDATE SET rev = excluded.rev WHERE excluded.rev > rev');
  let n = 0;
  tx(() => { for (const [chat, rev] of rows) if (rev > 0) n += Number(put.run(me, chat, Math.min(rev, last)).changes); });
  // `reader`: only this person's devices need to ask.
  if (n) bus.emit('messages', { rev: last, reader: me });
  return { reads: readsOf(me) };
}

/** This browser wants notifications while Ready is closed. */
export function subscribe(deviceId, sub) { return push.subscribe(seen(deviceId).id, sub); }

/** Tells the closed browsers of whom a message is for. */
function pushOut(m) {
  const to = m.to && personKey(m.to), from = personKey(m.from);
  const devices = getDb().prepare('SELECT d.id, d.name FROM message_devices d JOIN message_push p ON p.device = d.id').all()
    .filter((d) => personKey(d.name) !== from && (!to || personKey(d.name) === to)).map((d) => d.id);
  if (!devices.length) return;
  const chat = to ? directChat(m.from) : FAMILY_CHAT;
  push.notify(devices, { chat, uid: m.uid, title: to ? m.from : 'Family', body: `${to ? '' : `${m.from}: `}${[...oneLine(m)].slice(0, 300).join('')}` }, chat);
}

/**
 * Keeps a message. `from`: only when a phone passes on what someone else said over MeshCore. One that is here already is not added again; it only
 * gets the larger file when a small copy came first.
 */
export function send(deviceId, body = {}) {
  const d = seen(deviceId);
  const from = clean(body.from, 60) || d.name;
  const relayed = personKey(from) !== personKey(d.name);
  const to = clean(body.to, 60) || null;
  if (relayed && to) throw err('Only messages to the family are passed on');
  const text = String(body.text ?? '').trim();
  if (text.length > MAX_TEXT) throw err(`A message can have at most ${MAX_TEXT} characters`);
  const file = body.file ? fileRow(body.file) : null;
  if (body.file && !file) throw err('That file is no longer here. Attach it again.', 404);
  if (!text && !file) throw err('Write something or attach a file');
  let time = Number.isInteger(body.time) ? body.time : nowS();
  if (time > nowS() + 86400 || time < 1_500_000_000) time = nowS();
  const tag = file ? (/^[0-9a-f]{8}$/.test(body.file_tag || '') ? body.file_tag : randomBytes(4).toString('hex')) : null;
  const uid = uidOf({ from, to, time, content: file ? `file:${tag}` : text });
  let isNew = false;
  const rev = tx(() => {
    // By the clock, so that it also grows after a reset or an older backup.
    const next = Math.max(revNow() + 1, Date.now());
    const old = getDb().prepare(`SELECT m.rev, m.uid, f.size FROM messages m LEFT JOIN message_files f ON f.id = m.file_id WHERE m.uid = ? AND m.to_key IS ?`).get(uid, to && personKey(to));
    if (!old) {
      isNew = true;
      getDb().prepare('INSERT INTO messages(rev, uid, from_name, from_key, to_name, to_key, time, text, file_id, file_tag, via) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(next, uid, from, personKey(from), to, to && personKey(to), time, file ? '' : text, file?.id ?? null, tag, body.via === 'mesh' ? 'mesh' : 'hub');
      return next;
    }
    if (file && file.size > (old.size || 0)) {
      getDb().prepare('UPDATE messages SET rev = ?, file_id = ? WHERE rev = ?').run(next, file.id, old.rev);
      return next;
    }
    return old.rev;
  });
  prune();
  told();
  const message = forClient(getDb().prepare(`SELECT m.*, f.name file_name, f.mime file_mime, f.size file_size FROM messages m LEFT JOIN message_files f ON f.id = m.file_id WHERE m.rev = ?`).get(rev));
  // A reaction is not news, as in an open page.
  if (isNew && !isReaction(message)) pushOut(message);
  return { message };
}

// ---------------- files ----------------

const fileRow = (id) => (/^[0-9a-f]{32}$/.test(id) ? getDb().prepare('SELECT id, name, mime, size FROM message_files WHERE id = ?').get(id) : null);

/** The type is what the bytes say for pictures, and only a label for anything else: such a file is only ever downloaded. */
export function addFile(buf, name, mime) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw err('That file is empty');
  if (buf.length > MAX_FILE_BYTES) throw err(`A file can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB`, 413);
  const type = sniffImage(buf) || (/^[\w.+-]{1,60}\/[\w.+-]{1,60}$/.test(mime || '') && !mime.startsWith('image/') ? mime : 'application/octet-stream');
  const id = randomBytes(16).toString('hex');
  const label = clean(String(name ?? '').replace(/[\\/\0-\x1f]/g, ' '), 120) || 'file';
  getDb().prepare('INSERT INTO message_files(id, name, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, label, type, buf.length, buf, nowS());
  return { id, name: label, mime: type, size: buf.length };
}

/** Its id cannot be guessed: only who got the message knows it. */
export function getFile(id) {
  const f = fileRow(id);
  if (!f) throw err('This file is no longer kept', 404);
  return { ...f, data: Buffer.from(getDb().prepare('SELECT data FROM message_files WHERE id = ?').get(id).data) };
}

/** Drops the oldest messages and files over the limits, and files that no message uses after a day. */
export function prune() {
  const db = getDb();
  db.prepare('DELETE FROM messages WHERE rev <= (SELECT rev FROM messages ORDER BY rev DESC LIMIT 1 OFFSET ?)').run(KEEP_MESSAGES);
  db.prepare('DELETE FROM message_files WHERE created_at < ? AND id NOT IN (SELECT file_id FROM messages WHERE file_id IS NOT NULL)').run(nowS() - 86400);
  let total = db.prepare('SELECT COALESCE(SUM(size), 0) n FROM message_files').get().n;
  if (total <= KEEP_FILE_BYTES) return;
  for (const f of db.prepare('SELECT id, size FROM message_files ORDER BY created_at').all()) {
    if (total <= KEEP_FILE_BYTES) break;
    db.prepare("UPDATE messages SET text = '[File no longer kept]' WHERE file_id = ? AND text = ''").run(f.id);
    db.prepare('DELETE FROM message_files WHERE id = ?').run(f.id);
    total -= f.size;
  }
}

/** Everything is reset, the channel key too. */
export function clear() {
  getDb().exec('DELETE FROM messages; DELETE FROM message_files; DELETE FROM message_devices; DELETE FROM message_reads; DELETE FROM message_push;');
  setSecret(CHANNEL, null);
  told();
}
