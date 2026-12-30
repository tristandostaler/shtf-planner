// Official weather and emergency alerts for the home location, when the household turns them on
// (Settings → official_alerts): the US National Weather Service or Environment and Climate Change Canada.
// Only rounded home coordinates are sent, to fixed government hosts, through safeFetch.
import * as crud from './crud.mjs';
import { safeFetch } from './web.mjs';
import { officialText } from '../shared/alertread.mjs';

const POLL_MS = Math.max(2, Number(process.env.ALERTS_POLL_MINUTES) || 10) * 60000;
const UA = 'Ready-preparedness-planner/1 (self-hosted)';
export const SOURCES = {
  us: { label: 'US National Weather Service', page: 'https://www.weather.gov/' },
  ca: { label: 'Environment Canada', page: 'https://weather.gc.ca/warnings/index_e.html' },
};

let state = { source: null, at: null, items: [], error: null };
let timer = null, running = null, lastKey = null;

const round = (v) => Math.round(Number(v) * 100) / 100; // about 1 km: enough for alert areas

/** Ray-casting point-in-polygon for GeoJSON Polygon / MultiPolygon ([lon, lat] rings). */
export function pointInGeometry(geom, lon, lat) {
  if (!geom) return true; // no geometry: the server already matched the area
  const inRing = (ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const inPoly = (rings) => inRing(rings[0]) && !rings.slice(1).some(inRing);
  if (geom.type === 'Polygon') return inPoly(geom.coordinates);
  if (geom.type === 'MultiPolygon') return geom.coordinates.some(inPoly);
  return true;
}

// 'info' alerts only show; the others also notify on phones. Advisories do, even those rated minor.
const LEVEL = { Extreme: 'danger', Severe: 'danger', Moderate: 'warn', Minor: 'info', Unknown: 'info' };

const nwsLevel = (p) => { const l = LEVEL[p.severity] || 'info'; return l === 'info' && /\badvisory$/i.test(p.event || '') ? 'warn' : l; };

/** api.weather.gov /alerts/active?point= GeoJSON → alert items. */
export function parseNws(json, now = Date.now()) {
  return (json?.features || []).map((f) => f.properties || {}).filter((p) => {
    const end = Date.parse(p.ends || p.expires || '');
    return p.status !== 'Test' && p.messageType !== 'Cancel' && (!end || end > now);
  }).map((p) => ({
    id: p.id || p['@id'] || `${p.event}-${p.sent}`,
    event: p.event || 'Alert', headline: p.headline || null, area: p.areaDesc || null,
    severity: p.severity || 'Unknown', level: nwsLevel(p),
    starts: p.onset || p.effective || null, ends: p.ends || p.expires || null,
    text: [p.description, p.instruction].filter(Boolean).join('\n\n').slice(0, 4000) || null,
    url: SOURCES.us.page,
  }));
}

/** api.weather.gc.ca weather-alerts items (bbox query) → alert items covering the point. */
export function parseEccc(json, { lat, lon }, now = Date.now()) {
  const seen = new Map();
  for (const f of json?.features || []) {
    const p = f.properties || {};
    if (String(p.status_en || '').toLowerCase() === 'ended') continue;
    const end = Date.parse(p.expiration_datetime || p.event_end_datetime || '');
    if (end && end <= now) continue;
    if (!pointInGeometry(f.geometry, lon, lat)) continue;
    const type = String(p.alert_type || '').toLowerCase();
    const key = `${p.alert_code}|${p.alert_name_en}`;
    if (seen.has(key)) continue;
    // Some short names repeat the type: "Blowing snow (advisory)".
    const short = String(p.alert_short_name_en || '').replace(/\s*\([^)]*\)\s*$/, '');
    seen.set(key, {
      id: `${p.alert_code}-${p.feature_id}-${p.publication_datetime}`,
      event: short ? `${short} ${type}`.trim() : (p.alert_name_en || 'Alert'),
      headline: p.alert_name_en || null, area: p.feature_name_en || null,
      severity: type || 'alert', level: type === 'warning' ? 'danger' : type === 'watch' || type === 'advisory' ? 'warn' : 'info',
      starts: p.validity_datetime || null, ends: p.event_end_datetime || p.expiration_datetime || null,
      text: String(p.alert_text_en || '').slice(0, 4000) || null,
      url: SOURCES.ca.page,
    });
  }
  return [...seen.values()];
}

async function getJson(url, accept) {
  const r = await safeFetch(url, { headers: { 'user-agent': UA, accept } });
  if (r.status >= 400) throw new Error(`the alert service answered ${r.status}`);
  try { return JSON.parse(Buffer.from(r.buf).toString('utf8')); } catch { throw new Error('the alert service sent an unreadable answer'); }
}

function config() {
  const s = crud.getSettings();
  const source = SOURCES[s.official_alerts] ? s.official_alerts : null;
  const ok = source && s.home_lat != null && s.home_lon != null;
  return { source, ok, lat: round(s.home_lat), lon: round(s.home_lon) };
}

/** Fetches current alerts now (no-op when turned off or without a home location). */
export async function refresh() {
  if (running) return running;
  running = (async () => {
    // Again when the place or the source changed meanwhile.
    do await fetchAlerts(); while (keyOf(config()) !== lastKey);
  })().finally(() => { running = null; });
  return running;
}

const keyOf = (c) => `${c.source}|${c.lat}|${c.lon}`;
let itemsKey = null; // the source and place the alerts in `state` are for

async function fetchAlerts() {
  const c = config();
  const key = keyOf(c);
  const before = JSON.stringify(state.items) + state.error;
  if (!c.ok) {
    state = { source: c.source, at: null, items: [], error: c.source ? 'Set your home location in Settings' : null };
  } else {
    try {
      const items = c.source === 'us'
        ? parseNws(await getJson(`https://api.weather.gov/alerts/active?point=${c.lat},${c.lon}`, 'application/geo+json'))
        : parseEccc(await getJson(`https://api.weather.gc.ca/collections/weather-alerts/items?f=json&limit=100&bbox=${c.lon - 0.01},${c.lat - 0.01},${c.lon + 0.01},${c.lat + 0.01}`, 'application/geo+json, application/json'), c);
      state = { source: c.source, at: new Date().toISOString(), items, error: null };
      itemsKey = key;
    } catch (e) {
      // Keep the last good alerts of this place (they may still be valid) and say why they are not fresh.
      state = { ...(itemsKey === key ? state : { at: null, items: [] }), source: c.source, error: `Could not get alerts: ${e.message}` };
    }
  }
  lastKey = key;
  if (JSON.stringify(state.items) + state.error !== before) crud.bus.emit('change', { collections: ['official_alerts'], source: 'alerts' });
}

export function status() {
  return { ...state, sources: Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, v.label])) };
}

/** Dashboard alerts, in the shape calc.alerts() returns. */
export function officialAlerts() {
  const now = Date.now();
  const out = state.items.filter((a) => !a.ends || Date.parse(a.ends) > now).map((a) => ({
    level: a.level, type: 'official', to: '/alerts',
    text: officialText(a),
    detail: a.ends ? `Official alert until ${new Date(a.ends).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Official alert',
  }));
  if (state.error && state.source) out.push({ level: 'info', type: 'official-error', to: '/settings#alerts', text: state.error });
  return out;
}

export function startPolling() {
  if (timer) return;
  const tick = () => refresh().catch(() => {});
  setTimeout(tick, 5000).unref?.();
  timer = setInterval(tick, POLL_MS);
  timer.unref?.();
  // Turning alerts on or moving home fetches right away.
  crud.bus.on('change', (e) => {
    if (!e?.collections?.includes('settings')) return;
    const c = config();
    if (keyOf(c) !== lastKey) tick();
  });
}

export function stopPolling() { clearInterval(timer); timer = null; }
