// Entry point inside the Home Assistant app container.
// Reads the app options, picks the persistent folder for the database, then starts the normal server.
import { readFileSync, mkdirSync, accessSync, constants, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const OPTIONS_FILE = process.env.HA_OPTIONS_FILE || '/data/options.json';
const CONFIG_DIR = process.env.HA_CONFIG_DIR || '/config'; // app_config mapping (visible to the user, backed up)
const FALLBACK_DIR = process.env.HA_DATA_DIR || '/data';   // always-present private volume

let options = {};
try { options = JSON.parse(readFileSync(OPTIONS_FILE, 'utf8')); } catch { /* no options yet */ }

function writable(dir) {
  try { mkdirSync(dir, { recursive: true }); accessSync(dir, constants.W_OK); return true; } catch { return false; }
}
const dataDir = writable(CONFIG_DIR) ? CONFIG_DIR : FALLBACK_DIR;
// A database left in the fallback folder (older Supervisor without app_config) moves to the config folder once.
if (dataDir === CONFIG_DIR && !existsSync(join(CONFIG_DIR, 'ready.db')) && existsSync(join(FALLBACK_DIR, 'ready.db'))) {
  for (const f of ['ready.db', 'ready.db-wal', 'ready.db-shm']) {
    if (existsSync(join(FALLBACK_DIR, f))) copyFileSync(join(FALLBACK_DIR, f), join(CONFIG_DIR, f));
  }
  console.log(`  ▲ Moved the existing database from ${FALLBACK_DIR} to ${CONFIG_DIR}.`);
}
if (dataDir !== CONFIG_DIR) console.warn(`  ⚠  ${CONFIG_DIR} is not writable; storing data in ${FALLBACK_DIR} instead.`);

process.env.DATA_DIR = dataDir;
process.env.HOST = '0.0.0.0';
process.env.PORT = process.env.PORT || '8787';
process.env.INGRESS_PORT = process.env.INGRESS_PORT || '8099';
const passcode = String(options.passcode || '');
if (passcode) process.env.APP_PASSCODE = passcode;
else process.env.DIRECT_ACCESS = '0'; // without a passcode, only Home Assistant ingress is served

console.log(`  ▲ Ready for Home Assistant · database: ${join(dataDir, 'ready.db')} · direct access: ${passcode ? `port ${process.env.PORT}` : 'off'}`);
await import('./server/index.mjs');
