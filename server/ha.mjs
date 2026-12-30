// Home Assistant sensors linked to the plan: live power-station charge, freezer/fridge temperatures, tank and
// fuel levels, and grid power (which can turn on crisis mode during an outage).
// Inside the Home Assistant app the Supervisor gives a token (SUPERVISOR_TOKEN, config.yaml homeassistant_api);
// a standalone install connects with a URL and a long-lived access token kept in the secrets table.
// These requests go only to the Home Assistant the user configured; the assistant cannot set or reach it.
import * as crud from './crud.mjs';
import { getSecret, setSecret } from './db.mjs';

export const LINK_KINDS = {
  station_charge: 'Power station charge (%)',
  temperature: 'Temperature (freezer, fridge, room)',
  level: 'Level (water tank, fuel, propane)',
  grid: 'Grid power (on/off)',
  alarm: 'Alarm (water leak, smoke, CO, door)',
  pressure: 'Air pressure (barometer)',
  other: 'Other reading',
};
const POLL_MS = Math.max(10, Number(process.env.HA_POLL_SECONDS) || 60) * 1000;
/** Alarms and grid power are read more often than the rest: minutes count. */
const FAST_MS = Math.min(POLL_MS, 10000);
const isFast = (l) => l.kind === 'alarm' || l.kind === 'grid';
const err = (message, status = 400) => Object.assign(new Error(message), { status });

let readings = {}; // link id -> { value, state, unit, name, at, ok, error }
let lastPoll = null, lastError = null, timer = null, polling = null, pollingAll = false, lastFull = 0;
const grid = {}; // link id -> { since, triggered, restoredAt }
const pressure = {}; // link id -> [{ t, hpa }] for the last few hours

const HPA_PER = { hpa: 1, mbar: 1, mb: 1, pa: 0.01, kpa: 10, inhg: 33.8639, mmhg: 1.33322, psi: 68.9476 };
/** A pressure reading in hPa, from Home Assistant's unit (hPa when unknown). */
export const toHpa = (value, unit) => value * (HPA_PER[String(unit || 'hpa').toLowerCase().replace(/[^a-z]/g, '')] ?? 1);

/** Change in hPa over about the last 3 hours, from samples [{ t, hpa }]; null until 1.5 h of data. */
export function pressureTrend(samples, now = Date.now()) {
  const win = (samples || []).filter((x) => x.t >= now - 3.25 * 3600000 && x.t <= now).sort((a, b) => a.t - b.t);
  if (win.length < 2) return null;
  const first = win[0], last = win[win.length - 1];
  const hours = (last.t - first.t) / 3600000;
  if (hours < 1.5) return null;
  return { change: Math.round((last.hpa - first.hpa) * 10) / 10, hours: Math.round(hours * 10) / 10, now: Math.round(last.hpa * 10) / 10 };
}

export function connection() {
  if (process.env.SUPERVISOR_TOKEN) return { mode: 'supervisor', base: 'http://supervisor/core/api', token: process.env.SUPERVISOR_TOKEN };
  const url = getSecret('ha_url'), token = getSecret('ha_token');
  return url && token ? { mode: 'direct', base: `${url.replace(/\/+$/, '')}/api`, token, url } : null;
}

async function call(path, conn = connection(), { timeout = 10000 } = {}) {
  if (!conn) throw err('Home Assistant is not connected');
  let res;
  try {
    res = await fetch(`${conn.base}${path}`, { headers: { authorization: `Bearer ${conn.token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(timeout), redirect: 'error' });
  } catch (e) {
    throw Object.assign(err(`Cannot reach Home Assistant: ${e.cause?.code || e.message}`, 502), { down: true });
  }
  if (res.status === 401 || res.status === 403) throw Object.assign(err('Home Assistant refused the access token', 502), { down: true });
  if (res.status === 404) return null;
  // 502 to 504 come from the proxy in front of a Home Assistant that is not running.
  if (!res.ok) throw Object.assign(err(`Home Assistant answered ${res.status}`, 502), { down: res.status >= 502 && res.status <= 504 });
  return res.json();
}

/** Saves a direct connection after checking it works. url = http(s)://host:8123, token = long-lived access token. */
export async function connect({ url, token }) {
  if (process.env.SUPERVISOR_TOKEN) throw err('Ready runs inside Home Assistant and is connected already');
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw err('Enter the Home Assistant address, e.g. http://homeassistant.local:8123'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw err('The address must start with http:// or https://');
  const t = String(token || '').trim();
  if (t.length < 20) throw err('Paste a long-lived access token (Home Assistant → your profile → Security)');
  const base = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  await call('/', { base: `${base}/api`, token: t });
  setSecret('ha_url', base);
  setSecret('ha_token', t);
  await poll();
  return status();
}

export function disconnect() {
  setSecret('ha_url', null);
  setSecret('ha_token', null);
  readings = {};
  lastError = null;
  crud.bus.emit('change', { collections: ['ha'], source: 'user' });
  return status();
}

export const links = () => {
  const l = crud.getSettings().ha_links;
  return Array.isArray(l) ? l : [];
};

/** "On , Wet" as "on, wet". */
const stateList = (v, fallback) => String(v ?? fallback).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).join(', ') || fallback;
const inStates = (states, state) => String(states).split(',').map((x) => x.trim()).includes(String(state).toLowerCase());

/** Checks and tidies the list of linked sensors before it is saved in the ha_links setting. */
export function cleanLinks(list) {
  if (!Array.isArray(list)) throw err('Links must be a list');
  if (list.length > 50) throw err('Up to 50 sensors can be linked');
  const stations = new Set(crud.list('power_stations').map((s) => s.id));
  const scenarios = new Set(crud.list('scenarios').map((s) => s.id));
  const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return list.map((l, i) => {
    const entity = String(l.entity_id || '').trim();
    if (!/^[a-z_]+\.[a-z0-9_]+$/.test(entity)) throw err(`Link ${i + 1}: "${entity}" is not a Home Assistant entity id (like sensor.freezer_temperature)`);
    const kind = LINK_KINDS[l.kind] ? l.kind : 'other';
    const o = { id: String(l.id || `l${Date.now().toString(36)}${i}`).slice(0, 40), entity_id: entity, kind, label: String(l.label || '').trim().slice(0, 80) || null };
    if (kind === 'station_charge') {
      if (!stations.has(Number(l.station_id))) throw err(`Link ${i + 1}: choose which power station it is`);
      o.station_id = Number(l.station_id);
    }
    if (kind === 'temperature' || kind === 'level' || kind === 'other') { o.min = num(l.min); o.max = num(l.max); }
    if (kind === 'pressure') o.drop = Math.max(0.5, Math.min(20, num(l.drop) ?? 4));
    if (kind === 'alarm') o.alarm_states = stateList(l.alarm_states, 'on');
    if (kind === 'grid') {
      o.outage_states = stateList(l.outage_states ?? 'off, unavailable', 'off');
      o.scenario_id = scenarios.has(Number(l.scenario_id)) ? Number(l.scenario_id) : null;
      o.after_min = Math.max(0, Math.min(1440, Math.round(num(l.after_min) ?? 5)));
    }
    return o;
  });
}

export function saveLinks(list, ctx) {
  const clean = cleanLinks(list);
  crud.setSettings({ ha_links: clean }, ctx);
  poll().catch(() => {});
  return clean;
}

/** Entities that can be linked, for the picker. */
export async function entities() {
  const all = (await call('/states')) || [];
  return all
    .filter((e) => /^(sensor|binary_sensor|input_number|input_boolean|switch|number)\./.test(e.entity_id))
    .map((e) => ({ entity_id: e.entity_id, name: e.attributes?.friendly_name || e.entity_id, state: e.state, unit: e.attributes?.unit_of_measurement || null, device_class: e.attributes?.device_class || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Where Home Assistant last saw one user's phone: { lat, lon, acc, at }. For the map when the browser gives no
 * location, as in the Home Assistant app. `userId` must come from the ingress proxy, so people only get their own.
 */
export async function userLocation(userId) {
  const all = (await call('/states')) || [];
  const person = userId && all.find((e) => e.entity_id.startsWith('person.') && e.attributes?.user_id === userId);
  if (!person) throw err('Home Assistant has no person linked to your user. Link one in Home Assistant → Settings → People.', 404);
  const a = person.attributes;
  if (!Number.isFinite(a.latitude) || !Number.isFinite(a.longitude)) throw err('Home Assistant does not know where your phone is. Turn on location in the Home Assistant app (Settings → Companion app → Manage sensors), and choose the phone under Settings → People.', 404);
  // The person only changes when the phone moves; its tracker says when the phone last reported.
  const tracker = all.find((e) => e.entity_id === a.source) || person;
  return { lat: a.latitude, lon: a.longitude, acc: a.gps_accuracy > 0 ? a.gps_accuracy : null, at: tracker.last_reported || tracker.last_updated || null };
}

const today = () => crud.today();

/** Reads every linked entity once and applies it to the plan. fastOnly: just the alarms and grid power. */
export async function poll({ fastOnly = false } = {}) {
  if (polling) {
    if (fastOnly || pollingAll) return polling;
    await polling;
    return poll();
  }
  pollingAll = !fastOnly;
  if (!fastOnly) lastFull = Date.now();
  polling = (async () => {
    const conn = connection();
    const ls = links();
    if (!conn || !ls.length) { if (!conn) lastError = null; readings = {}; return; }
    // A quick look keeps the other sensors' readings.
    const next = fastOnly ? Object.fromEntries(ls.filter((l) => readings[l.id]).map((l) => [l.id, readings[l.id]])) : {};
    const cache = {};
    try {
      for (const l of fastOnly ? ls.filter(isFast) : ls) {
        let e;
        try { e = cache[l.entity_id] ?? (cache[l.entity_id] = await call(`/states/${encodeURIComponent(l.entity_id)}`, conn)); } catch (x) {
          // One sensor that fails says nothing about the others, nor does it end its own alarm.
          next[l.id] = l.kind === 'alarm' && readings[l.id]?.ok ? readings[l.id] : { ok: false, error: x.message, at: new Date().toISOString() };
          if (x.down) throw x;
          continue;
        }
        if (!e) { next[l.id] = { ok: false, error: 'Entity not found', at: new Date().toISOString() }; continue; }
        if (l.kind === 'pressure') await warmPressure(l, conn, e.attributes?.unit_of_measurement);
        const state = String(e.state);
        const value = Number(state);
        next[l.id] = {
          ok: !['unavailable', 'unknown'].includes(state.toLowerCase()) || l.kind === 'grid',
          state, value: Number.isFinite(value) ? value : null, unit: e.attributes?.unit_of_measurement || null,
          name: e.attributes?.friendly_name || l.entity_id, device_class: e.attributes?.device_class || null, at: e.last_updated || new Date().toISOString(),
        };
        apply(l, next[l.id]);
      }
      lastError = null;
    } catch (x) {
      lastError = x.message;
      // Losing Home Assistant does not end an alarm.
      for (const l of ls) if (l.kind === 'alarm' && readings[l.id]?.ok && !next[l.id]?.ok) next[l.id] = readings[l.id];
    }
    const changed = JSON.stringify(next) !== JSON.stringify(readings);
    readings = next;
    lastPoll = new Date().toISOString();
    if (changed) crud.bus.emit('change', { collections: ['ha'], source: 'homeassistant' });
  })().finally(() => { polling = null; });
  return polling;
}

async function warmPressure(l, conn, unit) {
  if (pressure[l.id]?.length) return;
  const start = new Date(Date.now() - 3.25 * 3600000).toISOString();
  try {
    const h = await call(`/history/period/${encodeURIComponent(start)}?filter_entity_id=${encodeURIComponent(l.entity_id)}&minimal_response&no_attributes`, conn);
    pressure[l.id] = (h?.[0] || []).map((x) => ({ t: Date.parse(x.last_changed || x.last_updated), v: Number(x.state) }))
      .filter((x) => Number.isFinite(x.t) && Number.isFinite(x.v)).map((x) => ({ t: x.t, hpa: toHpa(x.v, unit) }));
  } catch { pressure[l.id] = []; }
}

function apply(l, r) {
  if (l.kind === 'pressure' && r.value != null) {
    const list = pressure[l.id] || [];
    list.push({ t: Date.now(), hpa: toHpa(r.value, r.unit) });
    pressure[l.id] = list.filter((x) => x.t >= Date.now() - 4 * 3600000).slice(-500);
    r.trend = pressureTrend(pressure[l.id]);
  }
  if (l.kind === 'station_charge' && r.value != null) {
    let s;
    try { s = crud.get('power_stations', l.station_id); } catch { return; }
    const pct = Math.max(0, Math.min(100, Math.round(r.value)));
    const patch = {};
    if (pct !== s.charge_percent) patch.charge_percent = pct;
    if (pct >= 95 && s.last_charged !== today()) patch.last_charged = today();
    if (Object.keys(patch).length) crud.update('power_stations', s.id, patch, { source: 'homeassistant', batch: crud.newBatch(), nolog: true });
  }
  if (l.kind === 'grid') {
    const g = grid[l.id] || (grid[l.id] = { since: null, triggered: false, restoredAt: null });
    const out = inStates(l.outage_states || 'off', r.state);
    if (out) {
      if (!g.since) { g.since = Date.now(); g.restoredAt = null; }
      if (!g.triggered && l.scenario_id && Date.now() - g.since >= (l.after_min ?? 5) * 60000) {
        g.triggered = true;
        try {
          const sc = crud.get('scenarios', l.scenario_id);
          if (!sc.active) crud.update('scenarios', sc.id, { active: true }, { source: 'homeassistant', batch: crud.newBatch() });
        } catch { /* scenario deleted */ }
      }
    } else if (g.since) { g.since = null; g.triggered = false; g.restoredAt = Date.now(); }
  }
}

export function status() {
  const conn = connection();
  const ls = links();
  return {
    available: !!conn, mode: conn?.mode || null, url: conn?.mode === 'direct' ? conn.url : null,
    inside_ha: !!process.env.SUPERVISOR_TOKEN,
    last_poll: lastPoll, error: lastError, kinds: LINK_KINDS,
    links: ls.map((l) => ({ ...l, reading: readings[l.id] || null, ...(l.kind === 'grid' ? { outage_since: grid[l.id]?.since ? new Date(grid[l.id].since).toISOString() : null, restored_at: grid[l.id]?.restoredAt ? new Date(grid[l.id].restoredAt).toISOString() : null } : {}) })),
  };
}

const fmt = (r) => `${Math.round(r.value * 10) / 10}${r.unit ? ` ${r.unit}` : ''}`;
const DETECTED = { moisture: 'Water detected', smoke: 'Smoke detected', carbon_monoxide: 'Carbon monoxide detected', gas: 'Gas detected', heat: 'High heat detected', cold: 'Freezing cold detected', door: 'Door open', garage_door: 'Garage door open', window: 'Window open', opening: 'Open', motion: 'Motion detected', tamper: 'Tampering detected', problem: 'Problem reported' };
const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** Alerts from the live sensors, in the shape calc.alerts() returns. */
export function haAlerts() {
  if (!connection()) return [];
  const out = [];
  if (lastError) out.push({ level: 'info', type: 'ha', to: '/settings#home-assistant', text: `Home Assistant: ${lastError}` });
  for (const l of links()) {
    const r = readings[l.id];
    const name = l.label || r?.name || l.entity_id;
    if (!r) continue;
    if (l.kind === 'grid') {
      const g = grid[l.id];
      if (g?.since) out.push({ level: 'danger', type: 'grid-out', to: '/alerts', text: `Grid power is out (since ${hm(g.since)})` });
      else if (g?.restoredAt && Date.now() - g.restoredAt < 6 * 3600000) out.push({ level: 'info', type: 'grid-back', to: '/alerts', text: `Grid power came back at ${hm(g.restoredAt)}` });
      continue;
    }
    if (l.kind === 'pressure') {
      const tr = r.trend;
      if (tr && tr.change <= -(l.drop ?? 4)) out.push({ level: tr.change <= -2 * (l.drop ?? 4) ? 'danger' : 'warn', type: 'pressure-drop', to: '/alerts', text: `${name} fell ${Math.abs(tr.change)} hPa in ${tr.hours} h: stormy weather or strong wind is likely soon. Check the forecast, charge radios and phones, and secure loose items` });
      continue;
    }
    if (!r.ok) { out.push({ level: 'info', type: 'ha-sensor', to: '/settings#home-assistant', text: `${name}: sensor ${r.error ? r.error.toLowerCase() : 'unavailable'}` }); continue; }
    if (l.kind === 'alarm') {
      if (inStates(l.alarm_states || 'on', r.state)) out.push({ level: 'danger', type: 'ha-alarm', to: '/alerts', text: `${DETECTED[r.device_class] || 'Alarm'}: ${name}` });
      continue;
    }
    if (r.value == null) continue;
    if (l.max != null && r.value > l.max) out.push({ level: l.kind === 'temperature' ? 'danger' : 'warn', type: 'ha-high', to: '/alerts', text: `${name} is at ${fmt(r)} (above ${l.max})${l.kind === 'temperature' ? ': check it and eat or cook what is thawing first' : ''}` });
    if (l.min != null && r.value < l.min) out.push({ level: 'warn', type: 'ha-low', to: '/alerts', text: `${name} is at ${fmt(r)} (below ${l.min})` });
  }
  return out;
}

/** Names of the linked sensors that give no usable reading now: whether their alert is over is not known. */
export function silentSensors() {
  if (!connection()) return [];
  return links().filter((l) => {
    const r = readings[l.id];
    if (l.kind === 'grid') return false; // no answer from it counts as a state
    return !r?.ok || (l.kind === 'pressure' ? !r.trend : l.kind !== 'alarm' && r.value == null);
  }).map((l) => l.label || readings[l.id]?.name || l.entity_id);
}

/** Live readings for the assistant's overview. */
export function liveSummary() {
  if (!connection()) return null;
  return links().map((l) => ({ label: l.label || readings[l.id]?.name || l.entity_id, kind: l.kind, state: readings[l.id]?.state ?? null, unit: readings[l.id]?.unit ?? null }));
}

export function startPolling() {
  if (timer) return;
  const tick = () => {
    const all = Date.now() - lastFull >= POLL_MS - 500;
    if (all || links().some(isFast)) poll({ fastOnly: !all }).catch(() => {});
  };
  setTimeout(tick, 3000).unref?.();
  timer = setInterval(tick, FAST_MS);
  timer.unref?.();
}

export function stopPolling() { clearInterval(timer); timer = null; }
