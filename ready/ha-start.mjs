// Entry point inside the Home Assistant app container.
// Reads the app options, finds where the data is (the app's config folder, or the SD card it was moved to), and runs the
// server as a child process, so that it can be stopped and started again when the data moves (server/ha-storage.mjs).
import { readFileSync, mkdirSync, accessSync, constants, existsSync, copyFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import * as st from './server/ha-storage.mjs';

const OPTIONS_FILE = process.env.HA_OPTIONS_FILE || '/data/options.json';
const CONFIG_DIR = process.env.HA_CONFIG_DIR || '/config'; // app_config mapping (visible to the user, backed up)
const FALLBACK_DIR = process.env.HA_DATA_DIR || '/data';   // always-present private volume
const MOUNT_POINT = process.env.HA_CARD_MOUNT || '/mnt/ready-card'; // also named in apparmor.txt
const STATE_FILE = join(FALLBACK_DIR, 'storage.json');
const RETRY_MS = Number(process.env.HA_CARD_RETRY_MS || 10_000);
const COPY_EVERY_MS = 24 * 60 * 60 * 1000;

let options = {};
try { options = JSON.parse(readFileSync(OPTIONS_FILE, 'utf8')); } catch { /* no options yet */ }

function writable(dir) {
  try { mkdirSync(dir, { recursive: true }); accessSync(dir, constants.W_OK); return true; } catch { return false; }
}
const internal = writable(CONFIG_DIR) ? CONFIG_DIR : FALLBACK_DIR;
const state = st.readState(STATE_FILE);
const save = (changes) => { Object.assign(state, changes); st.writeSafe(STATE_FILE, JSON.stringify(state)); };

// A database left in the fallback folder (older Supervisor without app_config) moves to the config folder once.
if (state.location === 'internal' && internal === CONFIG_DIR && !st.hasData(CONFIG_DIR) && st.hasData(FALLBACK_DIR)) {
  for (const f of ['ready.db', 'ready.db-wal', 'ready.db-shm']) {
    if (existsSync(join(FALLBACK_DIR, f))) copyFileSync(join(FALLBACK_DIR, f), join(CONFIG_DIR, f));
  }
  console.log(`  ▲ Moved the existing database from ${FALLBACK_DIR} to ${CONFIG_DIR}.`);
}
if (internal !== CONFIG_DIR) console.warn(`  ⚠  ${CONFIG_DIR} is not writable; storing data in ${FALLBACK_DIR} instead.`);

const passcode = String(options.passcode || '');
const PORT = process.env.PORT || '8787';
const INGRESS_PORT = process.env.INGRESS_PORT || '8099';
const INGRESS_PROXY_IP = process.env.INGRESS_PROXY_IP || '172.30.32.2';
const childEnv = {
  ...process.env, HOST: '0.0.0.0', PORT, INGRESS_PORT, READY_STORAGE: '1',
  ...(passcode ? { APP_PASSCODE: passcode } : { DIRECT_ACCESS: '0' }), // without a passcode, only Home Assistant ingress is served
};

// ---------------------------------------------------------------- the card
const device = String(options.sd_card || '');
const cardDir = join(MOUNT_POINT, st.CARD_FOLDER);
let card = { state: 'none' }; // none | ready | error
let mark = null;
let triedAt = 0;

function openCard() {
  if (!device) { card = { state: 'none' }; return false; }
  if (card.state === 'ready') {
    if (st.deviceMark(device) === mark) return true;
    closeCard('The card was removed.');
  } else if (Date.now() - triedAt < RETRY_MS - 500) return false;
  triedAt = Date.now();
  mark = st.deviceMark(device);
  try {
    card = { state: 'ready', ...st.mountCard(device, MOUNT_POINT, internal) };
    console.log(`  ▲ Card ${device} is connected (${card.fstype}).`);
    return true;
  } catch (e) {
    if (card.error !== e.message) console.warn(`[storage] ${e.message}${e.detail ? ` (${e.detail})` : ''}`);
    card = { state: 'error', error: e.message };
    return false;
  }
}
function closeCard(error) { st.unmountCard(MOUNT_POINT); card = { state: 'error', error }; }
const dirOf = (place) => (place === 'card' ? cardDir : internal);
/** Why the data on the card cannot be used now, or null. */
function cardProblem() {
  if (!device) return 'Your data is on an SD card, but no card is chosen in the app’s Configuration tab.';
  if (!openCard()) return card.error;
  if (st.cardId(cardDir) !== state.cardId || !st.hasData(cardDir)) return 'This is not the card your data was moved to.';
  return null;
}

// ---------------------------------------------------------------- the server
let server = null;
let stopping = false;
let expected = false; // the server is being stopped on purpose

function startServer() {
  const dataDir = dirOf(state.location);
  console.log(`  ▲ Ready for Home Assistant · database: ${join(dataDir, 'ready.db')} · direct access: ${passcode ? `port ${PORT}` : 'off'}`);
  expected = false;
  const child = fork(fileURLToPath(new URL('./server/index.mjs', import.meta.url)), [], { env: { ...childEnv, DATA_DIR: dataDir } });
  server = child;
  child.on('message', async (m) => {
    if (m.op === 'started') { child.ready = true; afterStart(); return; }
    let reply;
    try { reply = { id: m.id, result: await answer(m.op, m.arg) }; } catch (e) { reply = { id: m.id, error: e.message, code: e.code }; }
    if (child.connected) child.send(reply, () => {});
  });
  child.on('exit', (code, signal) => {
    if (server === child) server = null;
    if (expected) return;
    if (state.location === 'card' && st.deviceMark(device) !== mark) { cardLost(); return; }
    if (!stopping) console.error(`Ready stopped unexpectedly (${signal || code}).`);
    process.exit(stopping ? 0 : code || 1);
  });
}
function stopServer() {
  expected = true;
  const child = server;
  if (!child) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => child.kill('SIGKILL'), 8000);
    child.once('exit', () => { clearTimeout(t); resolve(); });
    child.kill('SIGTERM');
  });
}
for (const s of ['SIGTERM', 'SIGINT']) {
  process.on(s, async () => {
    if (stopping) return;
    stopping = true;
    moving?.abort.abort();
    copying?.kill();
    await stopServer();
    process.exit(0);
  });
}

// ---------------------------------------------------------------- the page shown while the server is stopped
let pageServers = [];
let page = null; // { title, text, copyAt }
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function pageHtml() {
  const when = page.copyAt && new Date(page.copyAt).toISOString().slice(0, 16).replace('T', ' ');
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ready</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 20px;color:#1c2321;background:#f6f7f5}button{font:inherit;padding:10px 16px;border-radius:10px;border:1px solid #8a9691;background:#fff;color:inherit;cursor:pointer}@media(prefers-color-scheme:dark){body{color:#e8ecea;background:#141816}button{background:#232a27}}</style>
<h1>${escape(page.title)}</h1><p id="t">${escape(page.text)}</p>
${when ? `<p>Ready also keeps a daily copy of your plan inside Home Assistant (last one: ${when} UTC). It has your plan, checklists, chats and document vault, but not the map, manual and library files.</p><p><button id="b">Continue with that copy</button></p>` : ''}
<script>
setInterval(async()=>{try{const r=await fetch(location.href,{cache:'no-store'});if(!r.headers.get('x-ready-storage'))return location.reload();const d=new DOMParser().parseFromString(await r.text(),'text/html');document.getElementById('t').textContent=d.getElementById('t').textContent}catch{}},3000);
const b=document.getElementById('b');if(b)b.onclick=async()=>{if(!confirm('Continue with the copy kept inside Home Assistant? Changes made since then stay on the card only.'))return;b.disabled=true;try{const r=await fetch(location.href,{method:'POST',headers:{'x-ready-storage':'use-copy'}});if(!r.ok)throw new Error(await r.text())}catch(e){alert(e.message);b.disabled=false}};
</script></html>`;
}
let useCopy = null; // set while the user may choose the internal copy
async function showPage(p) {
  page = p;
  if (pageServers.length) return;
  const handler = (ingress) => (req, res) => {
    if (ingress && String(req.socket.remoteAddress).replace(/^::ffff:/, '') !== INGRESS_PROXY_IP) { res.writeHead(403).end('Forbidden'); return; }
    req.resume();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Ready-Storage', '1');
    if (ingress && req.method === 'POST' && req.headers['x-ready-storage'] === 'use-copy') {
      try { if (!useCopy) throw new Error('Not available now'); useCopy(); res.writeHead(200).end('ok'); } catch (e) { res.writeHead(409).end(e.message); }
      return;
    }
    if (/\/api\//.test(req.url)) { res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: `${page.title}. ${page.text}`, code: 'STORAGE' })); return; }
    if (!ingress) { res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`${page.title}. Open Ready from the Home Assistant sidebar for details.`); return; }
    // 200, because Home Assistant replaces error pages of an app with its own.
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(pageHtml());
  };
  const listen = (port, ingress) => new Promise((resolve) => {
    const s = createServer(handler(ingress));
    s.on('error', (e) => { console.error(`[storage] status page: ${e.message}`); resolve(); });
    s.listen(Number(port), '0.0.0.0', () => { pageServers.push(s); resolve(); });
  });
  await listen(INGRESS_PORT, true);
  if (passcode) await listen(PORT, false);
}
async function hidePage() {
  const all = pageServers;
  pageServers = [];
  await Promise.all(all.map((s) => new Promise((r) => { s.close(r); s.closeAllConnections(); })));
}

/** Starts the server, or waits (with a page that says so) for the card the data is on. Never starts with an empty plan instead. */
async function run() {
  let problem;
  // Stopped between the move and its clean-up: the old database is the copy.
  if (state.location === 'card' && state.cleanup === 'internal') st.keepAsCopy(internal);
  while (!stopping && state.location === 'card' && (problem = cardProblem())) {
    await showPage({ title: 'Ready cannot find its SD card', text: `${problem} Put the card back; Ready then starts by itself. If you changed the card in the Configuration tab, restart the app.`, copyAt: st.copyTime(internal) });
    await new Promise((resolve) => {
      const t = setTimeout(resolve, RETRY_MS);
      useCopy = () => {
        st.restoreCopy(internal);
        save({ location: 'internal', cardId: null, cleanup: null, pending: null });
        clearTimeout(t);
        resolve();
      };
    });
    useCopy = null;
  }
  if (stopping) return;
  await hidePage();
  startServer();
}
let losing = false;
async function cardLost() {
  if (losing || stopping) return;
  losing = true;
  console.error('[storage] The card was removed.');
  moving?.abort.abort();
  copying?.kill();
  if (moving) await moving.done;
  await stopServer();
  closeCard('The card was removed.');
  losing = false;
  if (!pageServers.length) await run();
}
setInterval(() => {
  if (card.state !== 'ready' || moving?.finishing || st.deviceMark(device) === mark) return;
  if (state.location === 'card') cardLost();
  else { moving?.abort.abort(new Error('The card was removed.')); closeCard('The card was removed.'); }
}, 5000).unref();

// ---------------------------------------------------------------- after a start: clean up, go on with a move, copy the plan
let copying = null;
let copyError = null;
let cleaning = null;
async function afterStart() {
  if (state.cleanup && state.cleanup !== state.location && (state.cleanup !== 'card' || card.state === 'ready')) {
    const place = state.cleanup;
    cleaning = (async () => {
      try {
        if (place === 'internal') st.keepAsCopy(internal);
        await st.clearData(dirOf(place));
        if (place === 'card') await st.dropCopy(internal);
        save({ cleanup: null });
        console.log(`[storage] The old data was removed from ${place === 'card' ? 'the card' : 'internal storage'}.`);
      } catch (e) { console.error(`[storage] could not remove the old data: ${e.message}`); }
    })();
    await cleaning;
    cleaning = null;
  }
  if (state.pending && !moving) {
    const p = state.pending;
    try {
      if (p.to === 'card' && (!openCard() || st.cardId(cardDir) !== p.cardId)) throw new Error('The move to the card was interrupted, and the card is not there any more.');
      beginMove(p.to);
    } catch (e) { save({ pending: null }); lastError = e.message; }
  }
  copyPlan();
}
function copyPlan() {
  if (state.location !== 'card' || copying || moving || stopping || !server) return;
  const last = st.copyTime(internal) || 0;
  let changed = 0;
  for (const f of ['ready.db', 'ready.db-wal']) { try { changed = Math.max(changed, statSync(join(cardDir, f)).mtimeMs); } catch { /* none */ } }
  if (Date.now() - last < COPY_EVERY_MS || changed <= last) return;
  let out = '';
  copying = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./server/ha-storage.mjs', import.meta.url)), 'copy', cardDir, internal], { stdio: ['ignore', 'ignore', 'pipe'] });
  copying.stderr.on('data', (d) => { out = (out + d).slice(-4000); });
  copying.on('exit', (code) => {
    copying = null;
    copyError = code === 0 || stopping ? null : (out.match(/^Error: (.*)$/m)?.[1] || 'The daily copy of your plan could not be made');
    if (copyError) console.error(`[storage] ${copyError}`);
  });
}
setInterval(copyPlan, 60 * 60 * 1000).unref();

// ---------------------------------------------------------------- moving
let moving = null; // { to, phase, progress, abort, done, finishing }
let lastError = null;

function beginMove(to) {
  lastError = null;
  const m = { to, phase: 'copying', progress: { copied: 0, total: 0 }, copied: new Map(), abort: new AbortController(), finishing: false };
  moving = m;
  m.done = doMove(m).finally(() => { moving = null; });
}
async function doMove(m) {
  const from = state.location;
  const [src, dst] = [dirOf(from), dirOf(m.to)];
  let committed = false;
  try {
    st.checkFits(src, dst, m.to === 'card' ? card.fstype : null);
    await st.mirror(src, dst, { final: false, progress: m.progress, copied: m.copied, signal: m.abort.signal });
    if (copying) { copying.kill(); await new Promise((r) => (copying ? copying.once('exit', r) : r())); }
    await new Promise((r) => setTimeout(r, 1000)); // lets the answer to a small move get out before the server stops
    m.abort.signal.throwIfAborted();
    m.phase = 'finishing';
    m.finishing = true;
    await stopServer();
    await showPage({ title: 'Ready is moving its data', text: 'Copying the last changes and your plan. Ready opens again by itself when it is done; this can take a few minutes.', copyAt: null });
    st.checkFits(src, dst, m.to === 'card' ? card.fstype : null);
    await st.mirror(src, dst, { final: true, progress: m.progress, copied: m.copied, signal: m.abort.signal });
    await st.copyDatabase(src, dst, { progress: m.progress, signal: m.abort.signal });
    save({ location: m.to, cardId: m.to === 'card' ? st.cardId(dst) : state.cardId, pending: null, cleanup: from });
    committed = true;
    console.log(`[storage] The data is now ${m.to === 'card' ? 'on the card' : 'in internal storage'}.`);
  } catch (e) {
    if (stopping) return; // the app is being stopped: `pending` makes it go on at the next start
    const cancelled = m.abort.signal.aborted && e.name === 'AbortError';
    lastError = cancelled ? null : e.message;
    if (!cancelled) console.error(`[storage] The move failed: ${e.message}`);
    save({ pending: null });
    try { await st.clearData(dst); } catch (e2) { console.error(`[storage] could not remove the partial copy: ${e2.message}`); }
  }
  if (stopping || !m.finishing) return;
  moving = null;
  if (committed || !losing) await run();
}

async function answer(op, arg) {
  if (op === 'status') return status();
  if (op === 'cancel') {
    if (moving && !moving.finishing) { const { done, abort } = moving; abort.abort(); await done; }
    return status();
  }
  const to = arg?.to;
  if (to !== 'card' && to !== 'internal') throw new Error('Unknown place');
  if (to === state.location) throw new Error('Your data is already there');
  if (moving) throw new Error('Your data is already being moved');
  if (cleaning) throw new Error('The last move is still being tidied up. Try again in a moment.');
  if (to === 'card' && !openCard()) throw new Error(card.error || 'Choose a card in the app’s Configuration tab first');
  if (state.cleanup) throw new Error('The old data of the last move could not be removed yet. Restart the app and try again.');
  const dst = dirOf(to);
  const occupied = st.hasData(dst);
  if (op === 'use') { // take over the data already on the card, for example after reinstalling Home Assistant
    if (to !== 'card' || !occupied) throw new Error('There is no Ready data on the card');
    const id = st.ensureCardId(dst);
    setTimeout(async () => {
      try {
        await stopServer();
        if (st.hasData(internal)) st.setAside(internal);
        save({ location: 'card', cardId: id, cleanup: null, pending: null });
      } catch (e) { lastError = e.message; console.error(`[storage] ${e.message}`); }
      run();
    }, 300);
    return status();
  }
  if (op !== 'move') throw new Error('Unknown request');
  if (occupied && !arg.replace) throw Object.assign(new Error('There is already Ready data there'), { code: 'HAS_DATA' });
  mkdirSync(dst, { recursive: true });
  st.checkFits(dirOf(state.location), dst, to === 'card' ? card.fstype : null);
  if (occupied) st.setAside(dst);
  save({ pending: { to, cardId: to === 'card' ? st.ensureCardId(dst) : null } });
  beginMove(to);
  return status();
}
function status() {
  openCard();
  const ready = card.state === 'ready';
  return {
    supported: true,
    location: state.location,
    used: st.dataSize(dirOf(state.location)),
    internal: st.space(internal),
    card: { state: card.state, error: card.error || null, device: device || null, fat32: card.fstype === 'vfat', hasData: ready && st.hasData(cardDir), ...(ready ? st.space(MOUNT_POINT) : {}) },
    move: moving ? { to: moving.to, phase: moving.phase, ...moving.progress } : null,
    error: lastError,
    copyAt: state.location === 'card' ? st.copyTime(internal) : null,
    copyError,
  };
}

openCard();
await run();
