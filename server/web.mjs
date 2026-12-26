// Internet access for the assistant (web_search, web_fetch) with the local network walled off.
//
// Every connection goes through `guardedLookup`, which resolves the host name and refuses any address
// that is not a public, globally routable one — loopback, private (10/8, 172.16/12, 192.168/16),
// link-local (169.254/16, includes cloud metadata), CGNAT, multicast, unique-local IPv6, and so on.
// The check runs on the address the socket is actually about to connect to, so DNS rebinding and
// redirects to internal hosts cannot get around it. IP-literal URLs are checked up front.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

const UA = 'Mozilla/5.0 (compatible; ReadyPlanner/1.0; +self-hosted)';
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15000;
const ALLOWED_PORTS = new Set([80, 443, 8080, 8443]);

export class BlockedError extends Error {
  constructor(message) { super(message); this.code = 'BLOCKED'; }
}

const v4 = (ip) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);
const inV4 = (n, base, bits) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits));
const BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

/** Expands an IPv6 address into eight 16-bit groups, or null when it is not valid. */
function groups6(ip) {
  ip = ip.split('%')[0].toLowerCase();
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (tail) {
    const n = v4(tail[1]);
    ip = ip.slice(0, -tail[1].length) + `${((n >>> 16) & 0xffff).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, rest, extra] = ip.split('::');
  if (extra !== undefined) return null;
  const a = head ? head.split(':') : [];
  const b = rest === undefined ? [] : rest ? rest.split(':') : [];
  const fill = rest === undefined ? 0 : 8 - a.length - b.length;
  if (fill < 0 || (rest === undefined && a.length !== 8)) return null;
  const g = [...a, ...Array(fill).fill('0'), ...b].map((x) => parseInt(x, 16));
  return g.length === 8 && g.every((x) => x >= 0 && x <= 0xffff) ? g : null;
}

/** True only for public unicast addresses (IPv4 or IPv6). Anything unparseable is refused. */
export function isPublicIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const n = v4(ip);
    return !BLOCKED_V4.some(([base, bits]) => inV4(n, base, bits));
  }
  if (kind === 6) {
    const g = groups6(ip);
    if (!g) return false;
    const embedded = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPublicIp(embedded(g[6], g[7])); // ::ffff:a.b.c.d
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPublicIp(embedded(g[6], g[7])); // NAT64
    if (g[0] === 0x2002) return isPublicIp(embedded(g[1], g[2])); // 6to4
    if ((g[0] & 0xe000) !== 0x2000) return false; // only 2000::/3 is global unicast
    if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0x0db8)) return false; // Teredo, documentation
    return true;
  }
  return false;
}

/** `dns.lookup` replacement: resolves, then refuses unless every address is public. */
export function guardedLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    const bad = addrs.find((a) => !isPublicIp(a.address));
    if (bad || !addrs.length) return cb(new BlockedError(`${hostname} is on the local network, which the assistant is not allowed to reach`));
    if (options.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}

function checkUrl(u) {
  if (!/^https?:$/.test(u.protocol)) throw new BlockedError('Only http and https links can be opened');
  if (u.username || u.password) throw new BlockedError('Links with a user name or password are not allowed');
  const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
  if (!ALLOWED_PORTS.has(port)) throw new BlockedError(`Port ${port} is not allowed (only 80, 443, 8080 and 8443)`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicIp(host)) throw new BlockedError(`${host} is on the local network, which the assistant is not allowed to reach`);
  if (!host.includes('.') && !net.isIP(host)) throw new BlockedError(`${host} is not a public internet address`);
  if (/(^|\.)(localhost|local|internal|lan|home|home\.arpa|localdomain|intranet|corp)$/i.test(host)) throw new BlockedError(`${host} is a local-network name`);
}

/** The one address the household chose for their own search engine may be on the local network. */
function checkTrustedUrl(u) {
  if (!/^https?:$/.test(u.protocol)) throw new BlockedError('Only http and https links can be opened');
  if (u.username || u.password) throw new BlockedError('Links with a user name or password are not allowed');
}

function once(u, { method = 'GET', headers = {}, body, signal, trusted = false, agents }) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, {
      method,
      lookup: trusted ? dns.lookup : guardedLookup,
      agent: agents?.[u.protocol] || false, // never reuse a socket that was opened for another host (an agent keeps them apart by host)
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5', 'accept-language': 'en', 'accept-encoding': 'identity', ...headers },
      timeout: TIMEOUT_MS,
      signal,
    }, resolve);
    req.on('timeout', () => req.destroy(Object.assign(new Error('The site took too long to respond'), { code: 'TIMEOUT' })));
    req.on('error', reject);
    req.end(body);
  });
}

async function readBody(res, max = MAX_BYTES) {
  const chunks = [];
  let size = 0;
  let truncated = false;
  for await (const c of res) {
    size += c.length;
    if (size > max) { chunks.push(c.subarray(0, c.length - (size - max))); truncated = true; res.destroy(); break; }
    chunks.push(c);
  }
  return { buf: Buffer.concat(chunks), truncated };
}

/**
 * GET (or POST) a public web page. Follows redirects itself so every hop is checked.
 * Returns { url, status, contentType, buf, truncated }. `maxBytes` raises the 2 MB body limit (manual PDFs).
 * `trustedOrigin` (set only by the app, never by the assistant) lets requests to that exact origin reach the
 * local network: it is the household's own SearXNG server. A redirect to any other origin is checked as usual.
 */
export async function safeFetch(url, opts = {}) {
  let u;
  try { u = new URL(url); } catch { throw new BlockedError('That is not a valid web address'); }
  const deadline = AbortSignal.timeout(opts.timeoutMs || TIMEOUT_MS * 2);
  const signal = opts.signal ? AbortSignal.any([opts.signal, deadline]) : deadline;
  let method = opts.method || 'GET';
  let body = opts.body;
  const headers = { ...(opts.headers || {}) };
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const trusted = !!opts.trustedOrigin && u.origin === opts.trustedOrigin;
    if (trusted) checkTrustedUrl(u); else checkUrl(u);
    let res;
    try { res = await once(u, { method, headers, body, signal, trusted }); } catch (e) {
      const blocked = e instanceof BlockedError ? e : e.cause instanceof BlockedError ? e.cause : null;
      if (blocked) throw blocked;
      throw Object.assign(new Error(e.code === 'TIMEOUT' ? e.message : `Could not reach ${u.hostname}: ${e.code || e.message}`), { code: e.code || 'NETWORK' });
    }
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      try { u = new URL(res.headers.location, u); } catch { throw new BlockedError('The site redirected to an invalid address'); }
      if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === 'POST')) { method = 'GET'; body = undefined; delete headers['content-type']; }
      continue;
    }
    const { buf, truncated } = await readBody(res, opts.maxBytes || MAX_BYTES);
    return { url: u.href, status: res.statusCode, headers: res.headers, contentType: String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase(), charset: /charset=([\w-]+)/i.exec(String(res.headers['content-type'] || ''))?.[1], buf, truncated };
  }
  throw new Error('The site redirected too many times');
}

/**
 * Opens a public file for streaming (large downloads to the library): same address checks as safeFetch on every hop, but
 * the body is left to the caller. Resolves with { url, status, headers, res }. Without a deadline: a connection that stays
 * silent for TIMEOUT_MS is dropped, and `signal` cancels. `agents` ({ 'http:', 'https:' }) keeps connections open for the
 * many small requests of a preview; addresses are still checked whenever one is opened.
 */
export async function safeStream(url, { headers = {}, signal, trustedOrigin, agents } = {}) {
  let u;
  try { u = new URL(url); } catch { throw new BlockedError('That is not a valid web address'); }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const trusted = !!trustedOrigin && u.origin === trustedOrigin;
    if (trusted) checkTrustedUrl(u); else checkUrl(u);
    let res;
    try { res = await once(u, { headers: { accept: '*/*', ...headers }, signal, trusted, agents }); } catch (e) {
      const blocked = e instanceof BlockedError ? e : e.cause instanceof BlockedError ? e.cause : null;
      if (blocked) throw blocked;
      throw Object.assign(new Error(e.code === 'TIMEOUT' ? e.message : `Could not reach ${u.hostname}: ${e.code || e.message}`), { code: e.code || 'NETWORK' });
    }
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      try { u = new URL(res.headers.location, u); } catch { throw new BlockedError('The site redirected to an invalid address'); }
      continue;
    }
    return { url: u.href, status: res.statusCode, headers: res.headers, res };
  }
  throw new Error('The site redirected too many times');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', deg: '°' };
const decodeEntities = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENTITIES[e.toLowerCase()] ?? m;
});

/** Readable plain text from HTML: drops scripts/styles/navigation, keeps headings, lists, links and table rows. */
export function htmlToText(html, base) {
  const title = decodeEntities((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/\s+/g, ' ').trim());
  let body = /<body[\s\S]*<\/body>/i.exec(html)?.[0] || html;
  body = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|iframe|nav|footer|form|select|button)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, href, inner) => {
      const text = inner.replace(/<[^>]+>/g, '').trim();
      if (text && /^https?:\/\//i.test(href)) return `${text} (${href})`;
      // Relative links are kept only when they look like a document to download (a manual's PDF).
      if (text && base && /\.pdf(?:[?#]|$)|manual|download/i.test(href)) { try { return `${text} (${new URL(decodeEntities(href), base).href})`; } catch {} }
      return text;
    })
    .replace(/<h([1-6])\b[^>]*>/gi, (m, n) => `\n\n${'#'.repeat(Number(n))} `)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<(br|\/p|\/div|\/tr|\/h[1-6]|\/section|\/article|\/ul|\/ol|\/table|\/pre|\/blockquote)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const text = decodeEntities(body).replace(/[ \t\f\v ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, text };
}

const decodeBody = (buf, charset) => {
  try { return new TextDecoder(charset || 'utf-8').decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
};

/** Fetch a page and return its readable text, shortened to `maxChars`. */
export async function fetchPage(url, { maxChars = 10000, signal } = {}) {
  const r = await safeFetch(url, { signal });
  if (r.status >= 400) return { url: r.url, error: `The site answered HTTP ${r.status}` };
  const type = r.contentType;
  if (type === 'application/pdf' || r.buf.subarray(0, 5).toString('latin1') === '%PDF-') return { url: r.url, error: 'That link is a PDF. If it is a user manual, keep it with save_manual_from_url (then read it with read_manual); otherwise ask the user to upload the file with the paperclip button.' };
  if (type && !/^(text\/|application\/(json|xml|xhtml\+xml|ld\+json|rss\+xml|atom\+xml))/.test(type)) return { url: r.url, error: `Cannot read ${type} content` };
  const raw = decodeBody(r.buf, r.charset);
  const isHtml = /html/.test(type) || /^\s*(<!doctype html|<html)/i.test(raw);
  const { title, text } = isHtml ? htmlToText(raw, r.url) : { title: '', text: raw.trim() };
  const out = text.length > maxChars ? `${text.slice(0, maxChars)}\n…[page shortened]` : text;
  return { url: r.url, ...(title ? { title } : {}), content: out, ...(r.truncated || text.length > maxChars ? { shortened: true } : {}) };
}

/** Web search via DuckDuckGo's HTML endpoint (no account or key needed). */
export function parseSearchResults(html, limit = 8) {
  const results = [];
  const re = /<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a\b[^>]*class="[^"]*result__a|$)/gi;
  let m;
  while ((m = re.exec(html)) && results.length < limit) {
    let href = decodeEntities(m[1]);
    const uddg = /[?&]uddg=([^&]+)/.exec(href);
    if (uddg) href = decodeURIComponent(uddg[1]);
    else if (href.startsWith('//')) href = `https:${href}`;
    if (!/^https?:\/\//i.test(href) || /duckduckgo\.com\/y\.js/.test(href)) continue; // skip ads
    const snippet = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/i.exec(m[3])?.[1] || '';
    results.push({
      title: decodeEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(),
      url: href,
      snippet: decodeEntities(snippet.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(),
    });
  }
  return results;
}

const stripTags = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const SEARCH_LIMIT = 8;
const SETUP_HINT = 'Tell the user they can set up Brave Search, Google or their own SearXNG server in Settings → Assistant → Web search. Meanwhile you can open a specific web address with web_fetch.';

function parseJson(r) {
  try { return JSON.parse(decodeBody(r.buf, r.charset)); } catch { return null; }
}

/** DuckDuckGo's HTML results page: no account needed, but it often refuses automated requests outright. */
export async function duckDuckGoSearch(q, { signal } = {}) {
  const r = await safeFetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `q=${encodeURIComponent(q)}`,
    signal,
  });
  const html = r.status === 200 ? decodeBody(r.buf, r.charset) : '';
  const results = parseSearchResults(html, SEARCH_LIMIT);
  if (!results.length && (r.status !== 200 || /anomaly-modal|challenge-form|captcha/i.test(html))) {
    return { query: q, error: `DuckDuckGo is blocking automated searches from this network (HTTP ${r.status}); waiting will not help. ${SETUP_HINT}` };
  }
  return results.length ? { query: q, results } : { query: q, results: [], message: 'No results' };
}

/** Brave Search API (needs the household's API key). */
export async function braveSearch(q, { key, signal } = {}) {
  const r = await safeFetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${SEARCH_LIMIT}`, {
    headers: { accept: 'application/json', 'x-subscription-token': key },
    signal,
  });
  if (r.status === 401 || r.status === 403) return { query: q, error: 'Brave Search refused the API key. Tell the user to check it in Settings → Assistant → Web search.' };
  if (r.status === 429) return { query: q, error: 'Brave Search says the plan\'s rate limit or monthly quota is used up. Wait a moment and try once more, or tell the user to check their Brave Search plan.' };
  const data = r.status === 200 ? parseJson(r) : null;
  if (!data) return { query: q, error: `Brave Search answered HTTP ${r.status}` };
  const results = (data.web?.results || []).slice(0, SEARCH_LIMIT)
    .filter((x) => /^https?:\/\//i.test(x?.url || ''))
    .map((x) => ({ title: stripTags(x.title), url: x.url, snippet: stripTags(x.description) }));
  return results.length ? { query: q, results } : { query: q, results: [], message: 'No results' };
}

/** Google's Custom Search JSON API (needs an API key and a Programmable Search Engine id). */
export async function googleSearch(q, { key, cx, signal } = {}) {
  const r = await safeFetch(`https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(q)}&num=${SEARCH_LIMIT}`, {
    headers: { accept: 'application/json' },
    signal,
  });
  const data = parseJson(r);
  if (r.status === 429 || (r.status === 403 && /quota|rateLimit/i.test(JSON.stringify(data?.error || '')))) return { query: q, error: 'Google says the daily search quota is used up. Tell the user to wait until tomorrow or raise the quota in Google Cloud.' };
  if (r.status === 400 || r.status === 401 || r.status === 403) {
    const why = String(data?.error?.message || '').slice(0, 200);
    return { query: q, error: `Google refused the search${why ? ` (${why})` : ''}. Tell the user to check the API key and search engine ID in Settings → Assistant → Web search, and that the Custom Search API is enabled for the key's project.` };
  }
  if (r.status !== 200 || !data) return { query: q, error: `Google answered HTTP ${r.status}` };
  const results = (data.items || []).slice(0, SEARCH_LIMIT)
    .filter((x) => /^https?:\/\//i.test(x?.link || ''))
    .map((x) => ({ title: stripTags(x.title), url: x.link, snippet: stripTags(x.snippet) }));
  return results.length ? { query: q, results } : { query: q, results: [], message: 'No results' };
}

/** The household's own SearXNG server (JSON output must be enabled in its settings.yml). */
export async function searxngSearch(q, { base, signal } = {}) {
  const r = await safeFetch(`${base}/search?q=${encodeURIComponent(q)}&format=json`, {
    headers: { accept: 'application/json' },
    trustedOrigin: new URL(base).origin,
    signal,
  });
  if (r.status === 403) return { query: q, error: 'SearXNG refused to answer in JSON. Tell the user to add json under search → formats in SearXNG\'s settings.yml and restart it.' };
  if (r.status === 429) return { query: q, error: 'SearXNG\'s rate limiter is blocking Ready. Tell the user to turn off the limiter in SearXNG\'s settings.yml (or allow Ready\'s address).' };
  const data = r.status === 200 ? parseJson(r) : null;
  if (!data || !Array.isArray(data.results)) return { query: q, error: `SearXNG did not return search results (HTTP ${r.status}). Tell the user to check its address in Settings → Assistant → Web search.` };
  const results = data.results.slice(0, SEARCH_LIMIT)
    .filter((x) => /^https?:\/\//i.test(x?.url || ''))
    .map((x) => ({ title: stripTags(x.title), url: x.url, snippet: stripTags(x.content) }));
  return results.length ? { query: q, results } : { query: q, results: [], message: 'No results' };
}
