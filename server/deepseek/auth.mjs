// DeepSeek authentication — mirrors how DeepSeek Harness (`@deepseek-ai/dsh-deepseek-account-platform`)
// signs in with a DeepSeek account so requests are billed to that account's credits:
//
//   1. POST {platform}/auth-api/v0/dsh/auth_init   { code_challenge (S256), state, redirect_uri, locale, login_source }
//        -> { authorize_url, authorize_id, expires_in }
//   2. The user approves in the browser at {platform}/dsh/authorize; the platform redirects to
//      http://localhost:<port>/oauth/callback?code=…&state=…  (loopback only)
//   3. POST {platform}/auth-api/v0/dsh/auth_exchange { code, code_verifier, redirect_uri, device_id, device_model, os_version }
//        -> { token, authorized_url, user }
//   4. Inference: POST {api}/chat/completions with header `x-dsh-auth-token: <token>`
//      Profile:   GET {platform}/auth-api/v0/users/current
//      Balance:   GET {platform}/api/v0/users/get_user_summary  -> normal_wallets / bonus_wallets
//      Sign-out:  POST {platform}/auth-api/v0/users/logout
//
// A plain DeepSeek API key (Authorization: Bearer) is supported as a fallback.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { platform as osPlatform, arch, release } from 'node:os';
import { getSecret, setSecret } from '../db.mjs';

const UA = 'ReadyPlanner/1.0 (+self-hosted)';
// The DeepSeek Harness release whose sign-in protocol this follows; its client headers are sent with
// every platform request, as the harness does.
const CLIENT_VERSION = '0.2.1-alpha.2';

function clientHeaders(locale = 'en') {
  const offset = -new Date().getTimezoneOffset() * 60;
  return {
    'x-client-bundle-id': '',
    'x-client-platform': { darwin: 'desktop-mac', win32: 'desktop-win' }[osPlatform()] || 'web',
    'x-client-version': CLIENT_VERSION,
    'x-client-locale': String(locale).toLowerCase().startsWith('zh') ? 'zh_CN' : 'en_US',
    'x-client-timezone-offset': String(offset),
  };
}
const REQUEST_TIMEOUT = 15_000;
const ATTEMPT_TIMEOUT = 10 * 60_000;

export const config = {
  platformOrigin: (process.env.DEEPSEEK_PLATFORM_ORIGIN || 'https://platform.deepseek.com').replace(/\/$/, ''),
  apiOrigin: (process.env.DEEPSEEK_API_ORIGIN || 'https://api.deepseek.com').replace(/\/$/, ''),
  allowLoopbackHttp: process.env.DEEPSEEK_ALLOW_LOOPBACK_HTTP === '1',
};

for (const [k, v] of Object.entries({ platformOrigin: config.platformOrigin, apiOrigin: config.apiOrigin })) {
  const u = new URL(v);
  if (u.protocol !== 'https:' && !(config.allowLoopbackHttp && isLoopbackHost(u.hostname))) {
    throw new Error(`${k} must be HTTPS (set DEEPSEEK_ALLOW_LOOPBACK_HTTP=1 only for a local mock)`);
  }
}

export class DeepSeekError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status || 400; }
}

function isLoopbackHost(h) {
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';
}

// ---------------- low-level platform requests ----------------

async function platformRequest(url, init) {
  let res;
  try {
    res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT), headers: { 'user-agent': UA, ...clientHeaders(init.locale), ...init.headers } });
  } catch (e) {
    throw new DeepSeekError(`Could not reach DeepSeek (${new URL(url).host}): ${e.cause?.code || e.message}`, 'NETWORK', 502);
  }
  const text = await res.text();
  if (res.status === 401) throw new DeepSeekError('DeepSeek rejected the sign-in token', 'TOKEN_INVALID', 401);
  if (!res.ok) throw new DeepSeekError(`DeepSeek platform error (HTTP ${res.status})`, 'HTTP', 502);
  let payload;
  try { payload = JSON.parse(text); } catch { throw new DeepSeekError('DeepSeek platform returned an unexpected response', 'PROTOCOL', 502); }
  if (payload?.code !== 0 || !payload?.data || payload.data.biz_code !== 0) {
    const msg = payload?.data?.biz_msg || payload?.msg || 'request was refused';
    throw new DeepSeekError(`DeepSeek: ${msg}`, 'BUSINESS', 502);
  }
  return payload.data.biz_data;
}

const dshPost = (method, body) => platformRequest(`${config.platformOrigin}/auth-api/v0/dsh/${method}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

const accountGet = (path, token) => platformRequest(`${config.platformOrigin}${path}`, { method: 'GET', headers: { 'x-dsh-auth-token': token } });

// ---------------- stored credentials ----------------

function readGrant() {
  const raw = getSecret('deepseek_account');
  if (!raw) return null;
  try {
    const g = JSON.parse(raw);
    // A grant issued by another platform deployment is discarded, like the harness does.
    if (g.issuer !== config.platformOrigin) { setSecret('deepseek_account', null); return null; }
    return g;
  } catch { return null; }
}

function deviceId() {
  let id = getSecret('deepseek_device_id');
  if (!id) { id = randomUUID(); setSecret('deepseek_device_id', id); }
  return id;
}

export const getApiKey = () => getSecret('deepseek_api_key');

export function setApiKey(key) {
  const k = String(key || '').trim();
  if (!k) { setSecret('deepseek_api_key', null); return; }
  if (!/^[\x21-\x7e]{8,200}$/.test(k)) throw new DeepSeekError('That does not look like a valid API key', 'INVALID_KEY');
  setSecret('deepseek_api_key', k);
}

export function setAuthPreference(pref) {
  if (!['auto', 'account', 'api-key'].includes(pref)) throw new DeepSeekError('Invalid preference', 'INVALID');
  setSecret('deepseek_auth_pref', pref);
}

/** Credentials for one inference request: account sign-in first (like `billing: auto`), then API key. */
export function inferenceAuth() {
  const pref = getSecret('deepseek_auth_pref') || 'auto';
  const grant = readGrant();
  const key = getApiKey();
  const account = grant ? { kind: 'account', baseURL: config.apiOrigin, headers: { 'x-dsh-auth-token': grant.token } } : null;
  const apiKey = key ? { kind: 'api-key', baseURL: config.apiOrigin, headers: { authorization: `Bearer ${key}` } } : null;
  if (pref === 'account') return account;
  if (pref === 'api-key') return apiKey;
  return account || apiKey;
}

/** Called when inference returns 401 with an account token: drop it only if it is still the stored one. */
export function rejectAccountToken(token) {
  const g = readGrant();
  if (g && g.token === token) setSecret('deepseek_account', null);
}

// ---------------- browser PKCE sign-in ----------------

let attempt = null; // { state, verifier, redirectUri, authorizeId, authorizeUrl, expiresAt, phase, error }

// The harness protocol only accepts a loopback redirect. When the app is opened from another device
// (Home Assistant, a phone), we still use a loopback redirect, and the user pastes the address of the
// page DeepSeek sends them to ("This site can't be reached" at 127.0.0.1/oauth/callback?code=…).
const PASTE_ORIGIN = 'http://127.0.0.1:8787';

export function validateCallbackOrigin(origin, { forcePaste = false } = {}) {
  let u;
  try { u = new URL(origin); } catch { throw new DeepSeekError('Invalid callback origin', 'INVALID_ORIGIN'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new DeepSeekError('Invalid callback origin', 'INVALID_ORIGIN');
  // Under Home Assistant ingress the browser's origin is Home Assistant's, never this server's.
  if (forcePaste || !isLoopbackHost(u.hostname)) return { origin: PASTE_ORIGIN, mode: 'paste' };
  return { origin: `${u.protocol}//${u.host}`, mode: 'redirect' };
}

function checkBrowserUrl(raw, path) {
  const u = new URL(raw);
  if (u.origin !== config.platformOrigin || u.pathname !== path || u.username || u.password || u.hash) {
    throw new DeepSeekError('DeepSeek returned an unexpected sign-in address', 'PROTOCOL', 502);
  }
  return u;
}

export async function startSignIn({ callbackOrigin, locale = 'en', forcePaste = false }) {
  const { origin, mode } = validateCallbackOrigin(callbackOrigin, { forcePaste });
  cancelSignIn();
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const redirectUri = `${origin}/oauth/callback`;
  const a = { state, verifier, redirectUri, mode, phase: 'initializing', expiresAt: Date.now() + ATTEMPT_TIMEOUT };
  attempt = a;
  try {
    const init = await dshPost('auth_init', {
      code_challenge: challenge, code_challenge_method: 'S256', state, redirect_uri: redirectUri,
      locale: String(locale).toLowerCase().startsWith('zh') ? 'zh_CN' : 'en_US', login_source: 'web',
    });
    if (!init?.authorize_url || !init?.authorize_id) throw new DeepSeekError('DeepSeek returned an incomplete sign-in response', 'PROTOCOL', 502);
    if (attempt !== a) throw new DeepSeekError('Sign-in was cancelled', 'CANCELLED');
    a.authorizeId = init.authorize_id;
    a.authorizeUrl = checkBrowserUrl(init.authorize_url, '/dsh/authorize').href;
    a.expiresAt = Math.min(a.expiresAt, Date.now() + Number(init.expires_in || 600) * 1000);
    a.phase = 'waiting-browser';
    return { authorizeUrl: a.authorizeUrl, expiresAt: a.expiresAt, mode };
  } catch (e) {
    if (attempt === a) { a.phase = 'failed'; a.error = e.message; }
    throw e;
  }
}

export function cancelSignIn() {
  const a = attempt;
  if (!a || ['done', 'failed', 'cancelled'].includes(a.phase)) return;
  a.phase = 'cancelled';
  if (a.authorizeId) dshPost('auth_cancel', { authorize_id: a.authorizeId, code_verifier: a.verifier }).catch(() => {});
}

/** Handles GET /oauth/callback. Returns { redirect } or { status, message }. */
export async function handleCallback(query) {
  const a = attempt;
  const code = query.get('code');
  const state = query.get('state') || '';
  if (!a || !code || query.getAll('state').length !== 1 || query.getAll('code').length !== 1) return { status: 400, message: 'Invalid or expired sign-in request.' };
  const validState = Buffer.byteLength(state) === Buffer.byteLength(a.state) && timingSafeEqual(Buffer.from(state), Buffer.from(a.state));
  if (!validState) return { status: 400, message: 'Sign-in state did not match. Please start again from the app.' };
  if (a.phase !== 'waiting-browser') return { status: 410, message: 'This sign-in attempt is no longer active.' };
  if (Date.now() > a.expiresAt) { a.phase = 'failed'; a.error = 'Sign-in expired'; return { status: 410, message: 'Sign-in expired. Please try again.' }; }
  a.phase = 'exchanging';
  try {
    const result = await dshPost('auth_exchange', {
      code, code_verifier: a.verifier, redirect_uri: a.redirectUri,
      device_id: deviceId(), device_model: `${osPlatform()}-${arch()}`, os_version: `${osPlatform()} ${release()}`,
    });
    if (!result?.token || !/^[\x21-\x7e]+$/.test(result.token)) throw new DeepSeekError('DeepSeek returned no token', 'PROTOCOL', 502);
    if (attempt !== a || a.phase !== 'exchanging') return { status: 410, message: 'Sign-in was cancelled.' };
    setSecret('deepseek_account', JSON.stringify({ version: 1, token: result.token, issuer: config.platformOrigin, user: safeProfile(result.user), at: new Date().toISOString() }));
    a.phase = 'done';
    let redirect = null;
    try {
      const u = checkBrowserUrl(result.authorized_url, '/dsh/authorized');
      u.searchParams.set('login_source', 'web');
      redirect = u.href;
    } catch {}
    return { redirect, message: 'Signed in to DeepSeek. You can close this tab and return to Ready.' };
  } catch (e) {
    a.phase = 'failed';
    a.error = e.message;
    return { status: 502, message: `DeepSeek sign-in failed: ${e.message}` };
  }
}

/**
 * Finishes a sign-in from the callback address the user copied out of their browser.
 * Accepts the whole address (whatever host the browser shows: 127.0.0.1, localhost…), or just its
 * `?code=…&state=…` part. The state ties it to the attempt; the code is useless without the PKCE
 * verifier, which never leaves this server.
 */
export async function completeSignInFromUrl(raw) {
  const text = String(raw || '').trim();
  let query;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || text.startsWith('/')) {
    let u;
    try { u = new URL(text, 'http://127.0.0.1'); } catch { throw new DeepSeekError('Paste the full address from the browser tab, starting with http://127.0.0.1', 'BAD_CALLBACK_URL'); }
    if (u.pathname !== '/oauth/callback') {
      throw new DeepSeekError('That is not the sign-in address. It should look like http://127.0.0.1:8787/oauth/callback?code=…&state=…', 'BAD_CALLBACK_URL');
    }
    query = u.searchParams;
  } else if (/(^|[?&])(code|state|error)=/.test(text)) {
    query = new URLSearchParams(text.replace(/^\?/, ''));
  } else {
    throw new DeepSeekError('Paste the full address from the browser tab, starting with http://127.0.0.1', 'BAD_CALLBACK_URL');
  }
  if (query.get('error')) throw new DeepSeekError(`DeepSeek reported: ${query.get('error').slice(0, 200)}`, 'SIGN_IN_FAILED');
  if (!query.get('code') || !query.get('state')) {
    throw new DeepSeekError('Paste the whole address from the browser bar: it contains code=… and state=…', 'BAD_CALLBACK_URL');
  }
  const r = await handleCallback(query);
  if (r.status && r.status >= 400) throw new DeepSeekError(r.message, 'SIGN_IN_FAILED', r.status === 502 ? 502 : 400);
  return status();
}

function safeProfile(u) {
  if (!u || typeof u !== 'object') return null;
  return { id: u.id ?? null, name: u.id_profile?.name || null, avatarUrl: u.id_profile?.picture || null, contact: u.mobile || u.mobile_number || u.email || null };
}

export async function profile() {
  const g = readGrant();
  if (!g) return null;
  try {
    const p = safeProfile(await accountGet('/auth-api/v0/users/current', g.token));
    // Not when the user signed out, or in to another account, while waiting.
    const now = readGrant();
    if (p && now?.token === g.token) setSecret('deepseek_account', JSON.stringify({ ...now, user: p }));
    return p;
  } catch (e) {
    if (e.code === 'TOKEN_INVALID') rejectAccountToken(g.token);
    return g.user || null;
  }
}

export async function balance() {
  const auth = inferenceAuth();
  if (!auth) return null;
  if (auth.kind === 'account') {
    const g = readGrant();
    try {
      const s = await accountGet('/api/v0/users/get_user_summary', g.token);
      const wallets = (arr) => (Array.isArray(arr) ? arr : []).filter((w) => w && /^-?\d+(\.\d+)?$/.test(String(w.balance))).map((w) => ({ currency: w.currency, balance: String(w.balance) }));
      return { kind: 'account', wallets: wallets(s?.normal_wallets), bonus: wallets(s?.bonus_wallets) };
    } catch (e) {
      if (e.code === 'TOKEN_INVALID') rejectAccountToken(g.token);
      return { kind: 'account', error: e.message };
    }
  }
  // API key: documented endpoint
  try {
    const res = await fetch(`${config.apiOrigin}/user/balance`, { headers: { ...auth.headers, 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
    if (res.status === 401) return { kind: 'api-key', error: 'API key was rejected' };
    const j = await res.json();
    return {
      kind: 'api-key', available: j.is_available,
      wallets: (j.balance_infos || []).map((b) => ({ currency: b.currency, balance: b.topped_up_balance ?? b.total_balance })),
      bonus: (j.balance_infos || []).filter((b) => Number(b.granted_balance) > 0).map((b) => ({ currency: b.currency, balance: b.granted_balance })),
    };
  } catch (e) {
    return { kind: 'api-key', error: `Could not reach DeepSeek: ${e.cause?.code || e.message}` };
  }
}

export async function signOut() {
  const g = readGrant();
  setSecret('deepseek_account', null);
  if (g) {
    // Best effort, in the background, with backoff — local sign-out never waits on it.
    (async () => {
      for (let i = 0; i < 5; i++) {
        try { await platformRequest(`${config.platformOrigin}/auth-api/v0/users/logout`, { method: 'POST', headers: { 'x-dsh-auth-token': g.token } }); return; } catch {}
        await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
      }
    })();
  }
}

// Models are discovered from DeepSeek (GET {api}/models, OpenAI format) for whichever sign-in is active.
// The last list is kept, also across restarts, so a short outage does not shrink the picker; the
// fixed list is only used before anything was ever discovered.
const FALLBACK_MODELS = ['deepseek-v4-flash', 'deepseek-v4-pro'];
const MODEL_TTL = 10 * 60_000;
const MODEL_ID = /^[A-Za-z0-9][\w.:/-]{0,99}$/;
let modelCache = null;
let modelFetch = null;

/** Model ids from a /models response: strings only, sane characters, no duplicates, in DeepSeek's order. */
export function parseModels(j) {
  const seen = new Set();
  const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
  return list
    .map((m) => (typeof m === 'string' ? m : m?.id))
    .filter((id) => typeof id === 'string' && MODEL_ID.test(id) && !seen.has(id) && seen.add(id));
}

function readModelCache(key) {
  if (!modelCache) {
    try { modelCache = JSON.parse(getSecret('deepseek_models') || 'null'); } catch { modelCache = null; }
    modelCache ||= { key: '', at: 0, models: [] };
  }
  return modelCache.key === key && modelCache.models?.length ? modelCache : null;
}

/**
 * The models the active DeepSeek sign-in offers.
 * -> { models, source: 'discovered' | 'cached' | 'fallback' | 'none', fetchedAt, error? }
 * 'cached' is an earlier discovered list shown because the refresh failed; 'fallback' is the built-in list.
 */
export async function discoverModels({ refresh = false } = {}) {
  const auth = inferenceAuth();
  if (!auth) return { models: [], source: 'none', fetchedAt: null };
  const key = createHash('sha256').update(JSON.stringify(auth.headers)).digest('hex');
  const cached = readModelCache(key);
  const at = (c) => new Date(c.at).toISOString();
  if (cached && !refresh && Date.now() - cached.at < MODEL_TTL) return { models: cached.models, source: 'discovered', fetchedAt: at(cached) };
  if (modelFetch?.key === key) return modelFetch.promise;
  const promise = (async () => {
    try {
      const res = await fetch(`${auth.baseURL}/models`, { headers: { ...auth.headers, 'user-agent': UA, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(res.status === 401 ? 'DeepSeek refused the model list for this sign-in' : `DeepSeek answered HTTP ${res.status}`);
      const models = parseModels(await res.json());
      if (!models.length) throw new Error('DeepSeek listed no models');
      modelCache = { key, at: Date.now(), models };
      setSecret('deepseek_models', JSON.stringify(modelCache));
      return { models, source: 'discovered', fetchedAt: at(modelCache) };
    } catch (e) {
      const error = e.name === 'TimeoutError' ? 'DeepSeek did not answer in time' : e instanceof SyntaxError ? 'DeepSeek sent an unreadable model list' : e.cause?.code ? `Could not reach DeepSeek: ${e.cause.code}` : e.message;
      const prev = readModelCache(key);
      return prev ? { models: prev.models, source: 'cached', fetchedAt: at(prev), error } : { models: FALLBACK_MODELS, source: 'fallback', fetchedAt: null, error };
    }
  })();
  modelFetch = { key, promise };
  promise.finally(() => { if (modelFetch?.promise === promise) modelFetch = null; });
  return promise;
}

/** Model ids to choose from (never empty). */
export async function listModels() {
  const r = await discoverModels();
  return r.models.length ? r.models : FALLBACK_MODELS;
}

export function status() {
  const g = readGrant();
  const a = attempt;
  return {
    account: g ? { signedIn: true, user: g.user || null, since: g.at } : { signedIn: false },
    apiKey: { set: !!getApiKey(), hint: getApiKey() ? `…${getApiKey().slice(-4)}` : null },
    preference: getSecret('deepseek_auth_pref') || 'auto',
    active: inferenceAuth()?.kind || null,
    signIn: a ? { phase: a.phase, mode: a.mode || 'redirect', error: a.error || null, authorizeUrl: a.phase === 'waiting-browser' ? a.authorizeUrl : null, expiresAt: a.expiresAt } : null,
    platformOrigin: config.platformOrigin,
    topUpUrl: `${config.platformOrigin}/top_up`,
    usageUrl: `${config.platformOrigin}/usage`,
  };
}
