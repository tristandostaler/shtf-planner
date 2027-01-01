// Hands out the Ready Android app (its APK) from this Hub: fetched from the app's releases on GitHub when the server starts, kept here, and replaced when there is a newer one,
// so that a phone on the home network can install it without internet. The APK is public: its page needs no passcode, and shows nothing of the plan.
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { DATA_DIR } from './db.mjs';
import { safeFetch, safeStream } from './web.mjs';

export const RELEASES_PAGE = 'https://github.com/tristandostaler/Ready-Android/releases/latest';
const LATEST = 'https://api.github.com/repos/tristandostaler/Ready-Android/releases/latest';
const MAX = 300 * 1024 * 1024;
const MINUTE = 60 * 1000;
const dir = () => join(DATA_DIR, 'android-app');
const APK = () => join(dir(), 'Ready.apk');
const INFO = () => join(dir(), 'info.json');
const err = (message, status = 400) => Object.assign(new Error(message), { status });

/** Replaced by tests: how to ask for the newest release, and how to get a file. */
export const net = {
  latest: async () => {
    const r = await safeFetch(LATEST, { headers: { accept: 'application/vnd.github+json' } });
    if (r.status !== 200) throw err(`GitHub answered HTTP ${r.status}`, 502);
    return JSON.parse(r.buf.toString('utf8'));
  },
  file: (url) => safeStream(url),
};

let work = null; // { got, total }
let running = null;
let error = '';
let auto = false; // does this server look for the app by itself?

function info() {
  try {
    const i = JSON.parse(readFileSync(INFO(), 'utf8'));
    return statSync(APK()).size === i.size ? i : null;
  } catch { return null; }
}

/** Addresses of this server on the home network, for when it was opened as localhost. */
const addresses = () => Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address);

export function status() {
  const i = info();
  return { auto, ready: !!i, version: i?.version || null, size: i?.size || null, checked_at: i?.checked_at || null, progress: work && { ...work }, error, addresses: addresses(), releases: RELEASES_PAGE };
}

async function run() {
  const rel = await net.latest();
  const asset = (rel.assets || []).find((a) => /\.apk$/i.test(a.name || ''));
  const version = String(rel.tag_name || '').replace(/^v/, '');
  const sha = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest || '')?.[1];
  if (!asset || !/^[\w.-]{1,30}$/.test(version)) throw err('The newest release has no app file', 502);
  if (!sha) throw err('GitHub gave no checksum for the app file, so it was not kept', 502);
  const old = info();
  mkdirSync(dir(), { recursive: true });
  if (old?.sha256 !== sha) {
    const { status: code, res } = await net.file(asset.browser_download_url);
    if (code !== 200) { res.resume(); throw err(`GitHub answered HTTP ${code}`, 502); }
    const part = `${APK()}.part`;
    const hash = createHash('sha256');
    work = { got: 0, total: Number(asset.size) || 0 };
    try {
      await pipeline(res, new Transform({
        transform(b, _e, done) {
          work.got += b.length;
          if (work.got > MAX) return done(err('The app file is too large', 502));
          hash.update(b); done(null, b);
        },
      }), createWriteStream(part));
      if (hash.digest('hex') !== sha) throw err('The app file arrived damaged. Try again.', 502);
      renameSync(part, APK());
    } finally { rmSync(part, { force: true }); }
  }
  writeFileSync(INFO(), JSON.stringify({ version, sha256: sha, size: statSync(APK()).size, checked_at: new Date().toISOString() }));
}

/** Gets the newest app in the background. What is here already stays until the new one is complete. */
export function fetchLatest() {
  running ||= run().then(() => { error = ''; }, (e) => { error = e.message; }).finally(() => { work = null; running = null; });
  work ||= { got: 0, total: 0 };
  return running;
}

/** The file to send, or null while there is none. */
export function apk() { const i = info(); return i && { path: APK(), ...i }; }

/**
 * Gets the app when the server starts, then looks for a newer one every few hours. After a failure (no internet yet, say) it tries again soon, then
 * hourly. A server that restarts again and again does not ask GitHub each time: one look within `recent` is enough. Returns a function that stops it.
 */
export function startRefresh({ first = 5000, every = 6 * 60 * MINUTE, retry = [MINUTE, 5 * MINUTE, 15 * MINUTE, 60 * MINUTE], recent = 10 * MINUTE } = {}) {
  let timer;
  let failed = 0;
  let stopped = false;
  auto = true;
  const next = (ms) => { if (!stopped) timer = setTimeout(look, ms).unref(); };
  const look = async () => {
    const age = Date.now() - Date.parse(info()?.checked_at);
    if (age >= 0 && age < recent) return next(every);
    await fetchLatest();
    if (error) next(retry[Math.min(failed++, retry.length - 1)]);
    else { failed = 0; next(every); }
  };
  next(first);
  return () => { stopped = true; auto = false; clearTimeout(timer); };
}

const html = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The page for a phone without the app. Nothing on it comes from elsewhere. `hub`: the address to type in the app, when it is known. */
export function page({ version, size }, hub) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Get the Ready app</title><style>
body{font:17px/1.5 system-ui,sans-serif;margin:0;background:#14160f;color:#eceade}main{max-width:34rem;margin:0 auto;padding:1.5rem}h1{font-size:1.7rem;margin:.5rem 0}
a{display:block;text-align:center;background:#f5a524;color:#1a1405;padding:1rem;border-radius:.9rem;text-decoration:none;font-weight:700;margin:1rem 0}li{margin:.5rem 0}small{color:#b5b3a4}code{word-break:break-all}</style></head>
<body><main><h1>Ready for Android</h1><p>The family's emergency planner on your phone. It works without internet.</p>
<a href="get-app/Ready-${html(version)}.apk" download>Get the app (${Math.round(size / 1e6)} MB)</a>
<ol><li>If the browser warns about the file, choose <b>Download anyway</b> or <b>Keep</b>.</li><li>Open the file. If Android asks, allow this browser to install apps, then go back and tap <b>Install</b>.</li>
${hub ? `<li>To see the family's plan, open Ready, go to <b>More → Settings → Server</b> and enter <code>${html(hub)}</code></li>` : ''}</ol>
<p><small>Version ${html(version)}, for Android 7 or later.</small></p></main></body></html>`;
}
