import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_TX_RETRIES = 6;
const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    google_sub TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    avatar_url TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS lists (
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
  )`,
  `CREATE TABLE IF NOT EXISTS entries (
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
  )`,
  'CREATE INDEX IF NOT EXISTS idx_entries_list_status_queue ON entries(list_id, status, queue_time)',
  'CREATE INDEX IF NOT EXISTS idx_entries_user_id ON entries(user_id)',
];

let client = null;
let initPromise = null;

function resolveDbConfig() {
  const rawUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (rawUrl) {
    const isLocalFile = rawUrl.startsWith('file:');
    // Force stateless HTTPS over libSQL WebSockets so serverless invocations don't hit stale sockets.
    const url = rawUrl.replace(/^libsql:\/\//i, 'https://');
    return {
      url,
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
      isLocalFile,
    };
  }
  if (process.env.VERCEL) {
    const err = new Error('Database is not configured (missing TURSO_DATABASE_URL)');
    err.status = 500;
    err.code = 'MISSING_TURSO_URL';
    err.expose = true;
    throw err;
  }
  const dataDir = path.resolve(__dirname, '../data');
  fs.mkdirSync(dataDir, { recursive: true });
  return { url: pathToFileURL(path.join(dataDir, 'listsync.db')).href, isLocalFile: true };
}

function isBusyError(err) {
  const text = `${err?.code ?? ''} ${err?.message ?? ''}`;
  return /SQLITE_BUSY|SQLITE_LOCKED|database (?:is|table is) locked|conflict/i.test(text);
}

function isTransientConnectionError(err) {
  const text = `${err?.code ?? ''} ${err?.message ?? ''}`;
  return /HRANA_WEBSOCKET_ERROR|HRANA_HTTP_ERROR|CLIENT_CLOSED|TRANSACTION_CLOSED|STREAM_EXPIRED|ECONNRESET|ETIMEDOUT|fetch failed|socket hang up/i.test(text);
}

const normalizeArgs = (args = []) => args.map((v) => (v === undefined ? null : v));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function initDb() {
  let db = null;
  try {
    const { url, authToken, isLocalFile } = resolveDbConfig();
    db = createClient(authToken ? { url, authToken } : { url });
    client = db;
    // Turso Cloud manages WAL, locking, and foreign keys server-side; run PRAGMAs only on local files.
    if (isLocalFile) {
      await db.execute('PRAGMA foreign_keys = ON');
      await db.execute('PRAGMA busy_timeout = 5000');
      await db.execute('PRAGMA journal_mode = WAL');
    }
    for (const sql of SCHEMA_STATEMENTS) {
      await db.execute(sql);
    }
    return db;
  } catch (err) {
    client = null;
    db?.close();
    throw err;
  }
}

export function ensureDb() {
  if (!initPromise) {
    const promise = initDb().catch((err) => {
      if (initPromise === promise) initPromise = null;
      throw err;
    });
    initPromise = promise;
  }
  return initPromise;
}

export async function query(sql, args = [], executor = null) {
  if (executor) return executor.execute({ sql, args: normalizeArgs(args) });
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const db = await ensureDb();
      return await db.execute({ sql, args: normalizeArgs(args) });
    } catch (err) {
      if (attempt === 0 && isTransientConnectionError(err)) {
        closeDb();
        await sleep(20);
        continue;
      }
      throw err;
    }
  }
}

export async function withTx(fn) {
  for (let attempt = 0; attempt <= MAX_TX_RETRIES; attempt++) {
    const db = await ensureDb();
    let tx;
    try {
      tx = await db.transaction('write');
      const result = await fn(tx);
      await tx.commit();
      return result;
    } catch (err) {
      if (tx && !tx.closed) await tx.rollback().catch(() => {});
      const busy = isBusyError(err);
      const transient = isTransientConnectionError(err);
      if ((busy || transient) && attempt < MAX_TX_RETRIES) {
        if (transient) closeDb();
        await sleep(10 + Math.random() * 50);
        continue;
      }
      throw err;
    } finally {
      tx?.close?.();
    }
  }
}

export function closeDb() {
  client?.close();
  client = null;
  initPromise = null;
}
