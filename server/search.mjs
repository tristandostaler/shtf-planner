// Which search engine the assistant's web_search uses. Kept in the secrets table, not in settings, so only
// the household (through the Settings page) can change it: the assistant can read and write settings, and
// the SearXNG address is allowed onto the local network.
import { setTimeout as sleep } from 'node:timers/promises';
import { getSecret, setSecret } from './db.mjs';
import { duckDuckGoSearch, braveSearch, googleSearch, searxngSearch } from './web.mjs';

export const PROVIDERS = ['duckduckgo', 'brave', 'google', 'searxng'];
const BRAVE_GAP_MS = 1100; // Brave's entry plans allow one request per second

class SearchConfigError extends Error {
  constructor(message) { super(message); this.status = 400; this.code = 'INVALID'; }
}

function config() {
  try { return { provider: 'duckduckgo', ...JSON.parse(getSecret('web_search') || '{}') }; } catch { return { provider: 'duckduckgo' }; }
}

/** What the Settings page shows. The Brave key never leaves the server. */
export function status() {
  const c = config();
  return {
    provider: c.provider,
    brave: { set: !!c.braveKey, hint: c.braveKey ? `…${c.braveKey.slice(-4)}` : null },
    google: { set: !!c.googleKey, hint: c.googleKey ? `…${c.googleKey.slice(-4)}` : null, cx: c.googleCx || '' },
    searxng: { url: c.searxngUrl || '' },
  };
}

/** A SearXNG base address: http(s), no user name, password, query or fragment; trailing slash and /search dropped. */
export function normalizeSearxngUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`); } catch { throw new SearchConfigError('That is not a valid web address'); }
  if (!/^https?:$/.test(u.protocol)) throw new SearchConfigError('The SearXNG address must start with http:// or https://');
  if (u.username || u.password) throw new SearchConfigError('Leave the user name and password out of the SearXNG address');
  if (u.search || u.hash) throw new SearchConfigError('Give only the SearXNG address, without ?… or #…');
  const path = u.pathname.replace(/\/+$/, '').replace(/\/search$/, '');
  return `${u.origin}${path}`;
}

/** Changes the search settings. An empty string removes a key; an omitted field is kept. */
export function setConfig(patch = {}) {
  const c = config();
  if (patch.braveKey !== undefined) {
    const k = String(patch.braveKey || '').trim();
    if (k && !/^[\x21-\x7e]{10,200}$/.test(k)) throw new SearchConfigError('That does not look like a Brave Search API key');
    c.braveKey = k || undefined;
  }
  if (patch.googleKey !== undefined) {
    const k = String(patch.googleKey || '').trim();
    if (k && !/^[\x21-\x7e]{10,200}$/.test(k)) throw new SearchConfigError('That does not look like a Google API key');
    c.googleKey = k || undefined;
  }
  if (patch.googleCx !== undefined) {
    const cx = String(patch.googleCx || '').trim();
    if (cx && !/^[\w:.-]{5,100}$/.test(cx)) throw new SearchConfigError('That does not look like a Google search engine ID');
    c.googleCx = cx || undefined;
  }
  if (patch.searxngUrl !== undefined) c.searxngUrl = normalizeSearxngUrl(patch.searxngUrl) || undefined;
  if (patch.provider !== undefined) {
    if (!PROVIDERS.includes(patch.provider)) throw new SearchConfigError('Unknown search engine');
    c.provider = patch.provider;
  }
  if (c.provider === 'brave' && !c.braveKey) throw new SearchConfigError('Add a Brave Search API key first');
  if (c.provider === 'google' && !(c.googleKey && c.googleCx)) throw new SearchConfigError('Add a Google API key and search engine ID first');
  if (c.provider === 'searxng' && !c.searxngUrl) throw new SearchConfigError('Add the address of your SearXNG server first');
  setSecret('web_search', JSON.stringify(c));
  return status();
}

let braveQueue = Promise.resolve();
let braveLast = 0;

/** Runs one search with the engine the household picked. Returns { query, results } or { query, error }. */
export async function webSearch(query, { signal } = {}) {
  const q = String(query || '').trim().slice(0, 300);
  if (!q) throw new Error('Give a search query');
  const c = config();
  if (c.provider === 'brave' && c.braveKey) {
    // one request at a time, spaced out, so back-to-back searches stay within the plan's rate limit
    const run = braveQueue.then(async () => {
      const wait = braveLast + BRAVE_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait, undefined, { signal });
      try { return await braveSearch(q, { key: c.braveKey, signal }); } finally { braveLast = Date.now(); }
    });
    braveQueue = run.catch(() => {});
    return run;
  }
  if (c.provider === 'google' && c.googleKey && c.googleCx) return googleSearch(q, { key: c.googleKey, cx: c.googleCx, signal });
  if (c.provider === 'searxng' && c.searxngUrl) return searxngSearch(q, { base: c.searxngUrl, signal });
  return duckDuckGoSearch(q, { signal });
}

/** The assistant-facing error, reworded for the person reading the Settings page. */
const forPeople = (msg) => msg && msg
  .replace(/ ?Meanwhile you can open a specific web address with web_fetch\./, '')
  .replace(/\btheir (own|Brave|plan)\b/g, 'your $1')
  .replace(/Tell the user (they can|to|that) (\w)/g, (m, how, c) => (how === 'they can' ? `You can ${c}` : c.toUpperCase()));

/** Settings page "Test" button: one sample search with the current engine. */
export async function test(query = 'how long does stored water keep') {
  try {
    const r = await webSearch(query, { signal: AbortSignal.timeout(30000) });
    return { provider: config().provider, ok: !r.error && r.results.length > 0, count: r.results?.length || 0, error: forPeople(r.error) || (r.results?.length ? null : 'The search worked but found nothing'), first: r.results?.[0] || null };
  } catch (e) {
    return { provider: config().provider, ok: false, count: 0, error: e.message };
  }
}
