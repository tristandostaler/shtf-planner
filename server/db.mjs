import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { collections, sqlType } from './schema.mjs';

export const DATA_DIR = resolve(process.env.DATA_DIR || new URL('../data', import.meta.url).pathname);

let db;

export function openDb(file = process.env.DB_FILE || resolve(DATA_DIR, 'ready.db')) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const fresh = file === ':memory:' || !existsSync(file);
  db = new DatabaseSync(file);
  if (fresh && file !== ':memory:') { try { chmodSync(file, 0o600); } catch {} }
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  migrate();
  return db;
}

export function getDb() {
  if (!db) openDb();
  return db;
}

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS secrets (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS changelog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch TEXT NOT NULL,
      source TEXT NOT NULL,
      collection TEXT NOT NULL,
      record_id INTEGER,
      op TEXT NOT NULL,
      before TEXT,
      after TEXT,
      summary TEXT,
      undone INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS changelog_batch ON changelog(batch);
    CREATE TABLE IF NOT EXISTS chats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT,
      reasoning TEXT,
      tool_calls TEXT,
      tool_call_id TEXT,
      batch TEXT,
      meta TEXT,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS chat_messages_chat ON chat_messages(chat_id, id);
    CREATE TABLE IF NOT EXISTS chat_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS chat_images_chat ON chat_images(chat_id);
    CREATE TABLE IF NOT EXISTS chat_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      shortened INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS chat_documents_chat ON chat_documents(chat_id);
    -- Document vault (server/vault.mjs). meta and data are sealed: unreadable without the vault password.
    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS message_devices (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, mesh_key TEXT, mesh_name TEXT, seen_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS message_reads (
      person TEXT NOT NULL, chat TEXT NOT NULL, rev INTEGER NOT NULL, PRIMARY KEY (person, chat)
    );
    CREATE TABLE IF NOT EXISTS message_push (
      device TEXT PRIMARY KEY, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS message_files (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      rev INTEGER PRIMARY KEY, uid TEXT NOT NULL, from_name TEXT NOT NULL, from_key TEXT NOT NULL, to_name TEXT, to_key TEXT,
      time INTEGER NOT NULL, text TEXT NOT NULL DEFAULT '', file_id TEXT, file_tag TEXT, via TEXT NOT NULL DEFAULT 'hub'
    );
    CREATE INDEX IF NOT EXISTS messages_uid ON messages(uid);
    CREATE TABLE IF NOT EXISTS vault_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER,
      source TEXT NOT NULL DEFAULT 'upload',
      size INTEGER NOT NULL DEFAULT 0,
      meta BLOB NOT NULL,
      data BLOB NOT NULL,
      drive_id TEXT,
      drive_version TEXT,
      drive_folder TEXT,
      format INTEGER NOT NULL DEFAULT 1,
      content_key BLOB,
      complete INTEGER NOT NULL DEFAULT 1,
      drive_missing INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS vault_files_document ON vault_files(document_id);
    CREATE UNIQUE INDEX IF NOT EXISTS vault_files_drive ON vault_files(drive_id) WHERE drive_id IS NOT NULL;
    -- Which checklist documents a vault file backs up (one file can cover several).
    CREATE TABLE IF NOT EXISTS vault_links (
      file_id INTEGER NOT NULL REFERENCES vault_files(id) ON DELETE CASCADE,
      document_id INTEGER NOT NULL,
      PRIMARY KEY (file_id, document_id)
    );
    CREATE INDEX IF NOT EXISTS vault_links_document ON vault_links(document_id);
    -- Format 2 files: content encrypted in chunks (server/vault.mjs), so large files never sit whole in memory.
    CREATE TABLE IF NOT EXISTS vault_chunks (
      file_id INTEGER NOT NULL REFERENCES vault_files(id) ON DELETE CASCADE,
      idx INTEGER NOT NULL,
      data BLOB NOT NULL,
      PRIMARY KEY (file_id, idx)
    );
    -- User manuals (server/manuals.mjs): the PDF is a file in DATA_DIR/manuals; its text is indexed per page.
    CREATE TABLE IF NOT EXISTS manual_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      size INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL,
      pages INTEGER,
      title TEXT,
      outline TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS manual_files_sha ON manual_files(sha256);
    CREATE VIRTUAL TABLE IF NOT EXISTS manual_text USING fts5(text, file_id UNINDEXED, page UNINDEXED, tokenize = 'porter unicode61 remove_diacritics 2');
  `);

  // Receipts and warranties (1.36.0) share the manuals' file store: photos, emails and text files besides PDFs.
  const manualCols = new Set(db.prepare('PRAGMA table_info(manual_files)').all().map((r) => r.name));
  if (!manualCols.has('mime')) db.exec("ALTER TABLE manual_files ADD COLUMN mime TEXT NOT NULL DEFAULT 'application/pdf'");

  // A PDF attached in the chat keeps its file in the manuals' store (1.37.0), so it can become a manual or a receipt.
  const chatDocCols = new Set(db.prepare('PRAGMA table_info(chat_documents)').all().map((r) => r.name));
  if (!chatDocCols.has('file_id')) db.exec('ALTER TABLE chat_documents ADD COLUMN file_id INTEGER');

  // Columns added to vault_files after 1.3.0.
  const vaultCols = new Set(db.prepare('PRAGMA table_info(vault_files)').all().map((r) => r.name));
  if (!vaultCols.has('drive_folder')) db.exec('ALTER TABLE vault_files ADD COLUMN drive_folder TEXT');
  if (!vaultCols.has('format')) db.exec('ALTER TABLE vault_files ADD COLUMN format INTEGER NOT NULL DEFAULT 1');
  if (!vaultCols.has('content_key')) db.exec('ALTER TABLE vault_files ADD COLUMN content_key BLOB');
  if (!vaultCols.has('complete')) db.exec('ALTER TABLE vault_files ADD COLUMN complete INTEGER NOT NULL DEFAULT 1');
  // Uploads cut off by a crash or restart.
  db.exec('DELETE FROM vault_files WHERE complete = 0');
  // Up to 1.4.0 a file linked to one document through vault_files.document_id: move those links (once).
  db.exec(`INSERT OR IGNORE INTO vault_links(file_id, document_id) SELECT id, document_id FROM vault_files WHERE document_id IS NOT NULL;
    UPDATE vault_files SET document_id = NULL WHERE document_id IS NOT NULL;`);

  for (const [name, c] of Object.entries(collections)) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${name} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`);
    const existing = new Set(db.prepare(`PRAGMA table_info(${name})`).all().map((r) => r.name));
    for (const [field, f] of Object.entries(c.fields)) {
      if (!existing.has(field)) db.exec(`ALTER TABLE ${name} ADD COLUMN ${field} ${sqlType(f.type)}`);
    }
    if (c.parent) db.exec(`CREATE INDEX IF NOT EXISTS ${name}_parent ON ${name}(${c.parent.field})`);
  }
}

/** Run fn inside a transaction (node:sqlite has no helper). Nested calls join the outer one. */
let depth = 0;
export function tx(fn) {
  const d = getDb();
  if (depth > 0) return fn();
  depth++;
  d.exec('BEGIN');
  try {
    const r = fn();
    d.exec('COMMIT');
    return r;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

export function getSecret(key) {
  return getDb().prepare('SELECT value FROM secrets WHERE key = ?').get(key)?.value ?? null;
}
export function setSecret(key, value) {
  if (value == null) getDb().prepare('DELETE FROM secrets WHERE key = ?').run(key);
  else getDb().prepare(`INSERT INTO secrets(key, value, updated_at) VALUES(?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(key, value);
}
