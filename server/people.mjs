// Where the people who share their position are: the latest position of each device, no trail. Not part of the plan: it is
// not in the exports, the history or the plan revision, and the assistant does not see it. Forgotten after FORGET_S.
import { bus } from './crud.mjs';
import { getSecret, setSecret } from './db.mjs';
import { FORGET_S } from '../shared/peoplepositions.mjs';
import { personKey } from '../shared/messages.mjs';

const STORE = 'people_positions';
const SAVE_MS = 60_000; // positions come every few seconds; the disk is written at most once a minute
const MAX = 50;

let people = null; // Map of device id -> { id, name, lat, lon, acc, alt, speed, heading, at }
let savedAt = 0;

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const validId = (id) => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);

function load() {
  if (!people) {
    let kept = [];
    try { kept = JSON.parse(getSecret(STORE) || '[]'); } catch {}
    people = new Map((Array.isArray(kept) ? kept : []).map((p) => [p.id, p]));
  }
  const oldest = Date.now() - FORGET_S * 1000;
  for (const [id, p] of people) if (!(p.at > oldest)) people.delete(id);
  return people;
}
function changed(saveNow) {
  if (saveNow || Date.now() - savedAt >= SAVE_MS) { savedAt = Date.now(); setSecret(STORE, people.size ? JSON.stringify([...people.values()]) : null); }
  bus.emit('people', list());
}

/** Everyone, with the age of each position in seconds: the clocks of the devices may not agree. */
export function list() {
  const now = Date.now();
  return [...load().values()].map(({ at, ...p }) => ({ ...p, age: Math.max(0, Math.round((now - at) / 1000)) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The position of a device. `age`: how many seconds ago it was measured. */
export function put(id, body = {}) {
  if (!validId(id)) throw bad('Give the id of the device');
  const name = String(body.name ?? '').trim().slice(0, 60);
  if (!name) throw bad('Give a name to show on the map');
  const { lat, lon } = body;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw bad('Give a latitude and a longitude');
  const num = (v, ok) => (typeof v === 'number' && Number.isFinite(v) && ok(v) ? v : null);
  const age = num(body.age, (v) => v >= 0) ?? 0;
  if (age >= FORGET_S) throw bad('This position is too old');
  const all = load(), at = Date.now() - age * 1000;
  // `mesh-…`: a phone passes on where someone else said to be over MeshCore. It is that person's device, when it is known here.
  const same = [...all.values()].filter((p) => p.id !== id && personKey(p.name) === personKey(name)).sort((a, b) => b.at - a.at);
  if (id.startsWith('mesh-')) id = same[0]?.id ?? id;
  else for (const p of same) if (p.id.startsWith('mesh-')) all.delete(p.id);
  const old = all.get(id);
  // A late answer from a slow connection does not move anyone back.
  if (old && at < old.at - 1000) return list();
  const digits = (v) => Number(v.toFixed(7)); // about 1 cm
  all.set(id, {
    id, name, lat: digits(lat), lon: digits(lon), at,
    acc: num(body.acc, (v) => v >= 0), alt: num(body.alt, (v) => Math.abs(v) < 100_000),
    speed: num(body.speed, (v) => v >= 0), heading: num(body.heading, (v) => v >= 0 && v <= 360),
  });
  if (all.size > MAX) all.delete([...all.values()].sort((a, b) => a.at - b.at)[0].id);
  changed(!old);
  return list();
}

/** Stops showing a device, at once. */
export function remove(id) {
  if (!validId(id)) throw bad('Give the id of the device');
  if (load().delete(id)) changed(true);
  return list();
}

export function clear() { load().clear(); changed(true); }
