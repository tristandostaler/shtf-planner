// Address search for meeting points: turns an address into coordinates with OpenStreetMap's Nominatim.
// Only ever called when the user asks (saving a meeting point with an address, or "Find on map").
import { readFileSync } from 'node:fs';
import { safeFetch } from './web.mjs';
import { ValidationError } from './crud.mjs';

const ORIGIN = 'https://nominatim.openstreetmap.org';
const VERSION = (() => { try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version; } catch { return '0'; } })();

/** Up to 5 matches for an address: [{ name, lat, lon }], best first. */
export async function geocode(query, { fetcher = safeFetch, lang } = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!q) throw new ValidationError('Type an address to look up');
  const url = `${ORIGIN}/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`;
  let r;
  try {
    r = await fetcher(url, { headers: { accept: 'application/json', 'user-agent': `Ready-preparedness-planner/${VERSION} (self-hosted)`, ...(lang ? { 'accept-language': String(lang).slice(0, 100) } : {}) } });
  } catch (e) { throw Object.assign(new Error(`The address search is not reachable (${e.message}). It needs internet; enter the coordinates or pick the place on the map instead.`), { status: 502 }); }
  if (r.status !== 200) throw Object.assign(new Error(`The address search answered ${r.status}; try again later or pick the place on the map.`), { status: 502 });
  let list;
  try { list = JSON.parse(r.buf.toString('utf8')); } catch { list = null; }
  if (!Array.isArray(list)) throw Object.assign(new Error('The address search gave an unreadable answer'), { status: 502 });
  return list
    .map((x) => ({ name: String(x.display_name || q), lat: Number(Number(x.lat).toFixed(6)), lon: Number(Number(x.lon).toFixed(6)) }))
    .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon) && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180);
}
