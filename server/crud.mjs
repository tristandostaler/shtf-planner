import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { getDb, tx } from './db.mjs';
import { collections, SETTINGS } from './schema.mjs';
import { normalizeCheckins } from './checkins.mjs';

export const bus = new EventEmitter();
bus.setMaxListeners(100);

/**
 * Changes whenever the plan does (and at every restart), so a client can ask cheaply whether it is up to date.
 * Sensor readings and official alerts don't count: they come often and are not part of the plan.
 */
const boot = randomUUID().slice(0, 8);
let changes = 0;
bus.on('change', (e) => { if (!['homeassistant', 'alerts', 'library'].includes(e.source) || e.collections?.includes('maps')) changes++; });
export const planRev = () => `${boot}-${changes}`;

export class ValidationError extends Error {
  constructor(message) { super(message); this.status = 400; }
}
export class NotFoundError extends Error {
  constructor(message) { super(message); this.status = 404; }
}

const ORDER = {
  inventory: 'category, name COLLATE NOCASE, id',
  tasks: 'done, CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date, id',
  documents: "CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, category, name COLLATE NOCASE",
  contacts: 'is_ice DESC, name COLLATE NOCASE',
  members: 'id',
  medications: 'member_id, name COLLATE NOCASE, id',
  skills: 'category, name COLLATE NOCASE',
  power_devices: 'name COLLATE NOCASE',
  power_stations: 'name COLLATE NOCASE',
  generators: 'name COLLATE NOCASE',
  power_loads: 'essential DESC, watts * hours_per_day * quantity DESC, name COLLATE NOCASE',
  cash_stashes: 'id',
  waypoints: 'kind, name COLLATE NOCASE',
  routes: 'name COLLATE NOCASE, id',
  vehicles: 'name COLLATE NOCASE',
  manuals: 'name COLLATE NOCASE',
  equipment_docs: 'purchase_date DESC, name COLLATE NOCASE',
  reference_cards: 'sort, title COLLATE NOCASE, id',
  crisis_log: 'at DESC, id DESC',
};

/** Local calendar date (honours the TZ environment variable), not UTC. */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function newBatch() { return randomUUID(); }

/** Per-collection hooks that check and tidy a record after field coercion: (row, before) => row. Registered by other modules. */
export const normalizers = {};

const toSql = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v && typeof v === 'object' ? JSON.stringify(v) : v ?? null);

function col(name) {
  const c = collections[name];
  if (!c) throw new ValidationError(`Unknown collection "${name}". Valid: ${Object.keys(collections).join(', ')}`);
  return c;
}

function coerceValue(field, f, v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return f.type === 'bool' ? 0 : null;
  switch (f.type) {
    case 'bool':
      if (typeof v === 'string') return ['true', '1', 'yes', 'y', 'on'].includes(v.toLowerCase()) ? 1 : 0;
      return v ? 1 : 0;
    case 'int': {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n)) throw new ValidationError(`${field} must be a whole number`);
      if (f.min != null && n < f.min) return f.min;
      if (f.max != null && n > f.max) return f.max;
      return n;
    }
    case 'number': {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new ValidationError(`${field} must be a number`);
      return n;
    }
    case 'date': {
      const s = String(v).trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new ValidationError(`${field} must be a date YYYY-MM-DD`);
      return s;
    }
    case 'json': {
      let o = v;
      if (typeof v === 'string') { try { o = JSON.parse(v); } catch { throw new ValidationError(`${field} must be JSON`); } }
      if (!o || typeof o !== 'object') throw new ValidationError(`${field} must be an object or array`);
      return o;
    }
    case 'enum': {
      const s = String(v).trim();
      const hit = f.values.find((x) => x.toLowerCase() === s.toLowerCase());
      if (!hit) throw new ValidationError(`${field} must be one of: ${f.values.join(', ')}`);
      return hit;
    }
    default:
      return String(v).trim();
  }
}

/** `restore`: a value that is no longer among the choices becomes the default, rather than stopping a whole backup. */
export function coerce(name, data, { partial = false, restore = false } = {}) {
  const c = col(name);
  if (!data || typeof data !== 'object') throw new ValidationError('Record must be an object');
  const out = {};
  for (const [k, f] of Object.entries(c.fields)) {
    let v;
    try { v = coerceValue(k, f, data[k]); } catch (e) { if (!restore || f.type !== 'enum') throw e; }
    if (v === undefined) {
      if (partial) continue;
      v = f.default !== undefined ? coerceValue(k, f, f.default) : null;
    }
    if (f.required && (v === null || v === '') ) throw new ValidationError(`${c.label}: "${k}" is required`);
    out[k] = f.type === 'json' && v != null ? JSON.stringify(v) : v;
  }
  return out;
}

export function rowOut(name, row) {
  if (!row) return row;
  const c = collections[name];
  const o = { ...row };
  for (const [k, f] of Object.entries(c.fields)) {
    if (f.type === 'bool') o[k] = !!o[k];
    else if (f.type === 'json' && typeof o[k] === 'string') { try { o[k] = JSON.parse(o[k]); } catch { o[k] = null; } }
  }
  return o;
}

function emit(collectionsTouched, source, batch) {
  bus.emit('change', { collections: [...new Set(collectionsTouched)], source, batch });
}

function log(ctx, collection, record_id, op, before, after) {
  // Readings pushed by a sensor (Home Assistant) are not user changes: keep them out of the activity log.
  if (ctx.nolog) return;
  getDb().prepare('INSERT INTO changelog(batch, source, collection, record_id, op, before, after, summary) VALUES (?,?,?,?,?,?,?,?)')
    .run(ctx.batch, ctx.source, collection, record_id, op, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
      describe(collection, op, after || before));
}

function describe(collection, op, row) {
  const label = row?.name || row?.title || row?.text || row?.location || row?.key || `#${row?.id ?? ''}`;
  return `${op} ${collection.replace(/_/g, ' ')}: ${String(label).slice(0, 80)}`;
}

// ---------- reads ----------

// Far more than a household has: figures and backups must never leave records out silently.
const MAX_ROWS = 1_000_000;

export function list(name, { filter = {}, search, limit = MAX_ROWS, offset = 0 } = {}) {
  const c = col(name);
  const where = [];
  const params = [];
  for (const [k, v] of Object.entries(filter || {})) {
    if (k === 'id') { where.push('id = ?'); params.push(Number(v)); continue; }
    const f = c.fields[k];
    if (!f) throw new ValidationError(`Unknown field "${k}" on ${name}`);
    if (v === null) { where.push(`${k} IS NULL`); continue; }
    where.push(`${k} = ?`);
    params.push(coerceValue(k, f, v));
  }
  if (search) {
    const textFields = Object.entries(c.fields).filter(([, f]) => ['string', 'text', 'enum'].includes(f.type)).map(([k]) => k);
    where.push(`(${textFields.map((k) => `${k} LIKE ?`).join(' OR ')})`);
    for (const _ of textFields) params.push(`%${search}%`);
  }
  const order = ORDER[name] || (c.fields.sort ? 'sort, id' : 'id');
  const sql = `SELECT * FROM ${name} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT ? OFFSET ?`;
  return getDb().prepare(sql).all(...params, Math.min(Number(limit) || MAX_ROWS, MAX_ROWS), Number(offset) || 0).map((r) => rowOut(name, r));
}

export function get(name, id) {
  col(name);
  const row = getDb().prepare(`SELECT * FROM ${name} WHERE id = ?`).get(Number(id));
  if (!row) throw new NotFoundError(`${collections[name].label}: no record with id ${id}`);
  return rowOut(name, row);
}

// ---------- writes ----------

function checkParent(name, data) {
  const p = collections[name].parent;
  if (!p || data[p.field] == null) return;
  const exists = getDb().prepare(`SELECT 1 FROM ${p.collection} WHERE id = ?`).get(Number(data[p.field]));
  if (!exists) throw new ValidationError(`${p.field} ${data[p.field]} does not exist in ${p.collection}`);
}

function nextSort(name, data) {
  const c = collections[name];
  if (!c.fields.sort || data.sort) return data.sort;
  const p = c.parent;
  const row = p
    ? getDb().prepare(`SELECT MAX(sort) m FROM ${name} WHERE ${p.field} = ?`).get(data[p.field])
    : getDb().prepare(`SELECT MAX(sort) m FROM ${name}`).get();
  return (row?.m ?? 0) + 1;
}

/**
 * Meeting points linked to a waypoint (waypoint_id) share its coordinates. Before a meeting point is written:
 * a new link takes the waypoint's lat/lon. Returns the coordinates to pass on to the waypoint afterwards, if any.
 */
function linkPlace(name, row, before, ctx) {
  // Power stations and generators can point at the Supplies item that is the same unit.
  if ((name === 'power_stations' || name === 'generators') && row.inventory_id != null && !ctx.restore) {
    if (!getDb().prepare('SELECT id FROM inventory WHERE id = ?').get(Number(row.inventory_id))) {
      // A link that broke before must not block other edits: it is cleared.
      if (before?.inventory_id === row.inventory_id) row.inventory_id = null;
      else throw new ValidationError(`inventory_id ${row.inventory_id} does not exist in inventory`);
    }
  }
  if (name !== 'meeting_points' || ctx.restore) return null;
  const wid = row.waypoint_id !== undefined ? row.waypoint_id : before?.waypoint_id;
  if (wid == null) return null;
  const wp = getDb().prepare('SELECT id, lat, lon FROM waypoints WHERE id = ?').get(Number(wid));
  if (!wp && before?.waypoint_id === wid) { row.waypoint_id = null; return null; }
  if (!wp) throw new ValidationError(`waypoint_id ${wid} does not exist in waypoints`);
  const newLink = !before || (row.waypoint_id !== undefined && row.waypoint_id !== before.waypoint_id);
  if (newLink) { row.lat = wp.lat; row.lon = wp.lon; return null; }
  const lat = row.lat !== undefined ? row.lat : before.lat, lon = row.lon !== undefined ? row.lon : before.lon;
  if (lat == null || lon == null) { row.lat = wp.lat; row.lon = wp.lon; return null; }
  return lat !== wp.lat || lon !== wp.lon ? { id: wp.id, lat, lon } : null;
}

/** After a write: move the linked waypoint, or the meeting points linked to a moved waypoint. */
function followPlace(name, after, push, ctx) {
  if (ctx.restore) return;
  if (push) update('waypoints', push.id, { lat: push.lat, lon: push.lon }, ctx);
  if (name === 'waypoints') {
    for (const mp of getDb().prepare('SELECT id, lat, lon FROM meeting_points WHERE waypoint_id = ?').all(after.id)) {
      if (mp.lat !== after.lat || mp.lon !== after.lon) update('meeting_points', mp.id, { lat: after.lat, lon: after.lon }, ctx);
    }
  }
}

export function create(name, data, ctx = { source: 'user', batch: newBatch() }) {
  return tx(() => {
    let row = coerce(name, data, { restore: ctx.restore });
    if (normalizers[name]) row = normalizers[name](row, null);
    if (name === 'scenarios' && row.active && !row.activated_at) row.activated_at = new Date().toISOString();
    if (name === 'crisis_log' && !row.at) row.at = new Date().toISOString();
    // Medications count down from the day the quantity was counted.
    if (name === 'medications' && !row.counted_on && !ctx.restore) row.counted_on = today();
    checkParent(name, row);
    const push = linkPlace(name, row, null, ctx);
    if (collections[name].fields.sort) row.sort = nextSort(name, row);
    if (data.id != null && ctx.restore) row.id = Number(data.id);
    if (ctx.restore) for (const k of ['created_at', 'updated_at']) if (typeof data[k] === 'string' && !Number.isNaN(Date.parse(data[k]))) row[k] = data[k];
    const keys = Object.keys(row);
    const info = getDb().prepare(`INSERT INTO ${name} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]));
    const created = get(name, Number(info.lastInsertRowid));
    log(ctx, name, created.id, 'create', null, created);
    followPlace(name, created, push, ctx);
    if (!ctx.silent) emit([name], ctx.source, ctx.batch);
    return created;
  });
}

/**
 * Creates a record unless this batch already did: then gives that one as it is now, or 410 when it was deleted since. For changes that reach the server more
 * than once: from several phones that shared them while the server was away, or again after an answer that got lost.
 */
export function createOnce(name, data, ctx) {
  col(name);
  const made = getDb().prepare("SELECT record_id FROM changelog WHERE batch = ? AND collection = ? AND op = 'create' ORDER BY id LIMIT 1").get(ctx.batch, name);
  if (!made) return create(name, data, ctx);
  try { return get(name, made.record_id); } catch { throw Object.assign(new Error('That was added before, and deleted since'), { status: 410, code: 'DELETED' }); }
}

export function update(name, id, changes, ctx = { source: 'user', batch: newBatch() }) {
  return tx(() => {
    const before = get(name, id);
    let patch = coerce(name, changes, { partial: true });
    if (normalizers[name]) patch = normalizers[name](patch, before);
    // Crisis mode: remember when it was turned on, for the crisis clock.
    if (name === 'scenarios' && patch.active === 1 && !before.active && !patch.activated_at) patch.activated_at = new Date().toISOString();
    // Medications: a new quantity is a new count, so it counts down from today unless another date was given with it.
    if (name === 'medications' && 'qty' in patch && patch.qty !== before.qty && (!('counted_on' in patch) || patch.counted_on === before.counted_on)) patch.counted_on = today();
    // Recurring tasks: completing one reschedules it instead of closing it.
    if (name === 'tasks' && patch.done === 1 && !before.done) {
      const interval = patch.interval_days ?? before.interval_days;
      if (interval > 0) {
        patch.done = 0;
        patch.last_done = today();
        patch.due_date = addDays(today(), interval);
      } else {
        patch.last_done = today();
      }
    }
    checkParent(name, patch);
    const push = linkPlace(name, patch, before, ctx);
    const keys = Object.keys(patch);
    if (!keys.length) return before;
    getDb().prepare(`UPDATE ${name} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .run(...keys.map((k) => patch[k]), Number(id));
    const after = get(name, id);
    log(ctx, name, after.id, 'update', before, after);
    if (name !== 'waypoints' || after.lat !== before.lat || after.lon !== before.lon) followPlace(name, after, push, ctx);
    if (!ctx.silent) emit([name], ctx.source, ctx.batch);
    return after;
  });
}

/** Children deleted along with their parent. */
function childrenOf(name) {
  return Object.entries(collections).filter(([, c]) => c.parent?.collection === name).map(([n, c]) => [n, c.parent.field]);
}

/** Fields of other collections that point at a record without belonging to it: cleared when it goes. */
const LINKS = { scenarios: [['lists', 'scenario_id']], inventory: [['power_stations', 'inventory_id'], ['generators', 'inventory_id']], waypoints: [['meeting_points', 'waypoint_id']] };
const linksTo = (name) => LINKS[name] || [];
const inUse = (name, id) => [...childrenOf(name), ...linksTo(name)].some(([c, field]) => getDb().prepare(`SELECT 1 FROM ${c} WHERE ${field} = ?`).get(Number(id)));

export function remove(name, id, ctx = { source: 'user', batch: newBatch() }) {
  return tx(() => {
    const before = get(name, id);
    const touched = [name];
    for (const [child, field] of childrenOf(name)) {
      for (const row of getDb().prepare(`SELECT * FROM ${child} WHERE ${field} = ?`).all(Number(id))) {
        getDb().prepare(`DELETE FROM ${child} WHERE id = ?`).run(row.id);
        log(ctx, child, row.id, 'delete', rowOut(child, row), null);
        touched.push(child);
      }
    }
    // A list keeps its items without its scenario, and a meeting point its coordinates without its waypoint; only the link is cleared.
    for (const [c, field] of linksTo(name)) {
      for (const row of getDb().prepare(`SELECT id FROM ${c} WHERE ${field} = ?`).all(Number(id))) {
        update(c, row.id, { [field]: null }, { ...ctx, silent: true });
        touched.push(c);
      }
    }
    getDb().prepare(`DELETE FROM ${name} WHERE id = ?`).run(Number(id));
    log(ctx, name, before.id, 'delete', before, null);
    if (!ctx.silent) emit(touched, ctx.source, ctx.batch);
    return before;
  });
}

// ---------- settings ----------

export function getSettings() {
  const rows = getDb().prepare('SELECT key, value FROM settings').all();
  const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)]));
  const out = {};
  for (const [k, s] of Object.entries(SETTINGS)) out[k] = stored[k] ?? s.default;
  for (const [k, v] of Object.entries(stored)) if (!(k in out)) out[k] = v;
  out.checkins = normalizeCheckins(out.checkins);
  return out;
}

export function setSettings(patch, ctx = { source: 'user', batch: newBatch() }) {
  return tx(() => {
    const before = getSettings();
    const clean = {};
    for (const [k, v] of Object.entries(patch || {})) {
      const s = SETTINGS[k];
      if (!s) throw new ValidationError(`Unknown setting "${k}". Valid: ${Object.keys(SETTINGS).join(', ')}`);
      let val = coerceValue(k, s, v);
      if (s.type === 'bool') val = !!val;
      if (k === 'checkins') val = normalizeCheckins(val);
      clean[k] = val ?? s.default;
    }
    const stmt = getDb().prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [k, v] of Object.entries(clean)) stmt.run(k, JSON.stringify(v));
    const changedBefore = Object.fromEntries(Object.keys(clean).map((k) => [k, before[k]]));
    getDb().prepare('INSERT INTO changelog(batch, source, collection, record_id, op, before, after, summary) VALUES (?,?,?,?,?,?,?,?)')
      .run(ctx.batch, ctx.source, 'settings', null, 'update', JSON.stringify(changedBefore), JSON.stringify(clean), `update settings: ${Object.keys(clean).join(', ')}`);
    if (!ctx.silent) emit(['settings'], ctx.source, ctx.batch);
    return getSettings();
  });
}

// ---------- history / undo ----------

export function recentChanges(limit = 50) {
  return getDb().prepare(`SELECT batch, source, MIN(created_at) at, COUNT(*) n, GROUP_CONCAT(summary, ' · ') summary, MAX(undone) undone
    FROM changelog GROUP BY batch ORDER BY MAX(id) DESC LIMIT ?`).all(limit);
}

export function batchChanges(batch) {
  return getDb().prepare('SELECT id, collection, record_id, op, summary, undone FROM changelog WHERE batch = ? ORDER BY id').all(batch);
}

export function undoBatch(batch) {
  const entries = getDb().prepare('SELECT * FROM changelog WHERE batch = ? AND undone = 0 ORDER BY id DESC').all(batch);
  if (!entries.length) throw new NotFoundError('Nothing to undo for that change');
  const ctx = { source: 'undo', batch: newBatch(), silent: true };
  const touched = new Set();
  tx(() => {
    for (const e of entries) {
      touched.add(e.collection);
      const before = e.before ? JSON.parse(e.before) : null;
      if (e.collection === 'settings') { setSettings(before, ctx); continue; }
      const exists = getDb().prepare(`SELECT 1 FROM ${e.collection} WHERE id = ?`).get(e.record_id);
      if (e.op === 'create') {
        if (!exists) continue;
        // What was added to it or linked to it since goes or is unlinked with it, as when it is deleted; this can be undone too.
        if (inUse(e.collection, e.record_id)) { remove(e.collection, e.record_id, ctx); for (const [c] of [...childrenOf(e.collection), ...linksTo(e.collection)]) touched.add(c); }
        else getDb().prepare(`DELETE FROM ${e.collection} WHERE id = ?`).run(e.record_id);
      }
      else if (e.op === 'update' && exists) {
        // Only what this change touched: other fields may have been edited since.
        const after = e.after ? JSON.parse(e.after) : {};
        const fields = Object.keys(collections[e.collection].fields).filter((k) => toSql(before[k]) !== toSql(after[k]));
        if (!fields.length) continue;
        getDb().prepare(`UPDATE ${e.collection} SET ${fields.map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
          .run(...fields.map((k) => toSql(before[k])), e.record_id);
      } else if (e.op === 'delete' && !exists) {
        const keys = ['id', 'created_at', ...Object.keys(collections[e.collection].fields)];
        getDb().prepare(`INSERT INTO ${e.collection} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
          .run(...keys.map((k) => toSql(before[k])));
      }
    }
    getDb().prepare('UPDATE changelog SET undone = 1 WHERE batch = ?').run(batch);
  });
  emit([...touched], 'undo', ctx.batch);
  return { undone: entries.length, collections: [...touched] };
}
