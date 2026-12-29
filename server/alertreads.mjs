// Alerts marked as read, for the whole household: every browser and every connected phone shows them the same way.
// An alert that ends is forgotten, so that it is news when it comes back.
import * as crud from './crud.mjs';
import * as ha from './ha.mjs';
import * as officialAlerts from './official-alerts.mjs';
import { getSecret, setSecret } from './db.mjs';
import { alertKey, keyText, officialKey } from '../shared/alertread.mjs';

const STORE = 'alert_reads'; // a list of keys; kept with the other values that are not part of the plan
const MAX = 200;

function load() { try { const v = JSON.parse(getSecret(STORE) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function save(keys) {
  setSecret(STORE, JSON.stringify(keys));
  // As 'alerts', like the alerts themselves: it is not a change of the plan.
  crud.bus.emit('change', { collections: ['alert_reads'], source: 'alerts' });
}

/**
 * The keys of what is going on. Null when that is not known: nobody has answered yet, as just after a start, or not this time.
 * `silent`: names of the sensors that tell nothing now, as while Home Assistant starts, so their alerts may still be on.
 */
function going() {
  const o = officialAlerts.status(), h = ha.status();
  return {
    // The setting, and not o.source: that one is empty until the first check after a start.
    official: !officialAlerts.SOURCES[crud.getSettings().official_alerts] ? [] : o.at && !o.error ? o.items.filter((a) => !a.ends || Date.parse(a.ends) > Date.now()).map(officialKey) : null,
    sensors: h.last_poll && !h.error ? ha.haAlerts().map(alertKey) : null,
    silent: ha.silentSensors().map(keyText),
  };
}

/** The keys of the alerts marked as read that are still on. */
export function readKeys(now = going()) {
  const all = load();
  const left = all.filter((k) => {
    const on = k.startsWith('official:') ? now.official : now.sensors;
    return !on || on.includes(k) || (!k.startsWith('official:') && now.silent?.some((name) => k.includes(name)));
  });
  if (left.length !== all.length) save(left);
  return left;
}

export function mark(key, read) {
  if (typeof key !== 'string' || !key || key.length > 500 || typeof read !== 'boolean') throw Object.assign(new Error('Give the key of an alert, and whether it is read'), { status: 400 });
  const keys = load();
  if (keys.includes(key) !== read) save(read ? [...keys, key].slice(-MAX) : keys.filter((k) => k !== key));
}

/** Trouble getting the alerts is not an alert: it stays visible until it is solved. */
const canRead = (a) => a.type === 'official' || a.type === 'pressure-drop' || a.type.startsWith('ha-') || a.type.startsWith('grid-');

/** Gives the alerts of the moment in a list of calc.alerts() their `key`, and whether they were `read`. */
export function withReads(alerts) {
  const keys = readKeys();
  return alerts.map((a) => { if (!canRead(a)) return a; const key = alertKey(a); return { ...a, key, read: keys.includes(key) }; });
}

/** officialAlerts.status() with the same, and `read`: all the keys, for the Android app. */
export function officialStatus() {
  const s = officialAlerts.status(), read = readKeys();
  return { ...s, items: s.items.map((a) => { const key = officialKey(a); return { ...a, key, read: read.includes(key) }; }), read };
}

/** Forgets what ended as soon as it does: a leak that stops and starts again is a new one. */
export function watch() {
  crud.bus.on('change', (e) => { if (e.collections?.some((c) => c === 'ha' || c === 'official_alerts')) readKeys(); });
}
