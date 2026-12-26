import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');

fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, 'listsync.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    google_sub TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    avatar_url TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS lists (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    organizer_id TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    description TEXT,
    capacity INTEGER CHECK(capacity IS NULL OR capacity >= 1),
    allowed_domain TEXT,
    require_approval INTEGER NOT NULL DEFAULT 0 CHECK(require_approval IN (0, 1)),
    allow_plus_one INTEGER NOT NULL DEFAULT 0 CHECK(allow_plus_one IN (0, 1)),
    is_locked INTEGER NOT NULL DEFAULT 0 CHECK(is_locked IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    list_id TEXT NOT NULL REFERENCES lists(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    display_name TEXT NOT NULL,
    guest_name TEXT,
    party_size INTEGER NOT NULL CHECK(party_size IN (1, 2)),
    note TEXT,
    status TEXT NOT NULL CHECK(status IN ('pending', 'confirmed', 'waitlisted', 'rejected')),
    queue_time INTEGER NOT NULL,
    idempotency_key TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(list_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_entries_list_status_queue
    ON entries(list_id, status, queue_time);

  CREATE INDEX IF NOT EXISTS idx_entries_user_id
    ON entries(user_id);
`);

export default db;
