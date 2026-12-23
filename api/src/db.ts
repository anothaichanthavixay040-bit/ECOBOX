import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

// Node's own .env loader; real environment variables win.
try { process.loadEnvFile(); } catch { /* no .env: rely on the environment */ }
process.env.TZ ??= 'Asia/Vientiane';

export const MATERIALS = ['aluminium_can', 'plastic_bottle'] as const;
export type Material = (typeof MATERIALS)[number];

const dbPath = resolve(process.env.DB_SQLITE_FILE ?? 'ecobox.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });
const sqlite = new DatabaseSync(dbPath);
sqlite.exec('PRAGMA foreign_keys = ON');

// Timestamps are stored as UTC text ('YYYY-MM-DD HH:MM:SS'): CURRENT_TIMESTAMP, datetime('now') and
// run() below all write UTC. Parse them as UTC, never as local time. Date-only strings stay strings.
function normalizeRow(row: Record<string, unknown>) {
  for (const [key, value] of Object.entries(row)) {
    if ((key === 'at' || key.endsWith('_at')) && typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value))
      row[key] = new Date(`${value.replace(' ', 'T')}Z`);
  }
  return row;
}

function translateSql(sql: string, params: unknown[]) {
  let text = sql
    .replace(/`/g, '')
    .replace(/NOW\(\)\s*-\s*INTERVAL\s+(\d+)\s+MINUTE/gi,
      (_m, n) => `datetime('now', '-${n} minutes')`)
    .replace(/NOW\(\)/gi, "datetime('now')")
    .replace(/VALUES\(([^)]+)\)/gi, 'excluded.$1')
    .replace(/COALESCE\(SUM\(failed_(full|closed|nothing|lost)\),\s*0\)\s+(full|closed|nothing|lost)\b/gi,
      (_m, _field, alias) => `COALESCE(SUM(failed_${alias}), 0) AS "${alias}"`)
    .replace(/ON DUPLICATE KEY UPDATE/gi, 'ON CONFLICT DO UPDATE SET');

  const insertSet = text.match(/^INSERT\s+INTO\s+([a-zA-Z0-9_]+)\s+SET\s+\?\s*$/i);
  if (insertSet && params[0] && typeof params[0] === 'object' && !Array.isArray(params[0])) {
    const row = params[0] as Record<string, unknown>;
    const keys = Object.keys(row);
    text = `INSERT INTO ${insertSet[1]} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
    params = keys.map((key) => row[key]);
  }

  const bulk = text.match(/INSERT\s+INTO[\s\S]*?\bVALUES\s+\?/i);
  if (bulk && Array.isArray(params[0])) {
    const rows = params[0] as unknown[][];
    text = text.replace(/\bVALUES\s+\?/i, `VALUES ${rows.map(() => `(${rows[0].map(() => '?').join(', ')})`).join(', ')}`);
    params = rows.flat();
  }

  if (/ON CONFLICT DO UPDATE SET/i.test(text)) {
    if (/INSERT INTO admins/i.test(text)) text = text.replace(/ON CONFLICT DO UPDATE SET[\s\S]*$/i,
      'ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash');
    if (/INSERT INTO push_subscriptions/i.test(text)) text = text.replace(/ON CONFLICT DO UPDATE SET[\s\S]*$/i,
      'ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth');
  }

  return { sql: text, params };
}

/** Synchronous, so a transaction() body can't interleave with other requests' queries. */
export function run(sql: string, params: unknown[] = []): any {
  const translated = translateSql(sql, params);
  const statement = sqlite.prepare(translated.sql);
  const values = translated.params.map((value): SQLInputValue =>
    value === undefined ? null :
    value instanceof Date ? value.toISOString().replace('T', ' ').slice(0, 19) :
    value as SQLInputValue);
  if (/^\s*(SELECT|WITH|PRAGMA)\b/i.test(translated.sql)) {
    return statement.all(...values).map((row) => normalizeRow(row as Record<string, unknown>));
  }
  const result = statement.run(...values);
  return { insertId: Number(result.lastInsertRowid), affectedRows: Number(result.changes) };
}

export function resetSqliteSchema() {
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(`
    DROP TABLE IF EXISTS pickups;
    DROP TABLE IF EXISTS email_verifications;
    DROP TABLE IF EXISTS account_sessions;
    DROP TABLE IF EXISTS accounts;
    DROP TABLE IF EXISTS push_subscriptions;
    DROP TABLE IF EXISTS box_inspections;
    DROP TABLE IF EXISTS transfers;
    DROP TABLE IF EXISTS partners;
    DROP TABLE IF EXISTS machine_readings;
    DROP TABLE IF EXISTS collection_details;
    DROP TABLE IF EXISTS collections;
    DROP TABLE IF EXISTS users;
    DROP TABLE IF EXISTS machines;
    DROP TABLE IF EXISTS admins;

    CREATE TABLE admins (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE machines (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, location TEXT NOT NULL, latitude REAL, longitude REAL, api_token_hash TEXT NOT NULL UNIQUE, last_seen_at TEXT, closed_compartments TEXT NOT NULL DEFAULT '', alerts TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL COLLATE NOCASE UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('user','collector')), email_verified_at TEXT, collector_approved_at TEXT, user_id INTEGER NOT NULL UNIQUE, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));
    CREATE TABLE account_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(account_id) REFERENCES accounts(id) ON DELETE CASCADE);
    CREATE TABLE email_verifications (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(account_id) REFERENCES accounts(id) ON DELETE CASCADE);
    CREATE TABLE collections (id INTEGER PRIMARY KEY AUTOINCREMENT, machine_id INTEGER NOT NULL, user_id INTEGER, points INTEGER NOT NULL DEFAULT 0, event_id TEXT NOT NULL, collected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(machine_id, event_id), FOREIGN KEY(machine_id) REFERENCES machines(id), FOREIGN KEY(user_id) REFERENCES users(id));
    CREATE TABLE collection_details (id INTEGER PRIMARY KEY AUTOINCREMENT, collection_id INTEGER NOT NULL, material TEXT NOT NULL CHECK(material IN ('aluminium_can','plastic_bottle')), weight_kg REAL NOT NULL, FOREIGN KEY(collection_id) REFERENCES collections(id) ON DELETE CASCADE);
    CREATE TABLE machine_readings (id INTEGER PRIMARY KEY AUTOINCREMENT, machine_id INTEGER NOT NULL, compartment TEXT NOT NULL CHECK(compartment IN ('aluminium_can','plastic_bottle')), weight_kg REAL NOT NULL, fill_level INTEGER NOT NULL, failed_full INTEGER NOT NULL DEFAULT 0, failed_closed INTEGER NOT NULL DEFAULT 0, failed_nothing INTEGER NOT NULL DEFAULT 0, failed_lost INTEGER NOT NULL DEFAULT 0, recorded_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(machine_id) REFERENCES machines(id));
    CREATE TABLE partners (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact TEXT, acceptance_notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE transfers (id INTEGER PRIMARY KEY AUTOINCREMENT, machine_id INTEGER NOT NULL, partner_id INTEGER NOT NULL, material TEXT NOT NULL CHECK(material IN ('aluminium_can','plastic_bottle')), weight_kg REAL NOT NULL, status TEXT NOT NULL DEFAULT 'pending', confirmed_kg REAL, transferred_at TEXT DEFAULT CURRENT_TIMESTAMP, confirmed_at TEXT, FOREIGN KEY(machine_id) REFERENCES machines(id), FOREIGN KEY(partner_id) REFERENCES partners(id));
    CREATE TABLE box_inspections (id INTEGER PRIMARY KEY AUTOINCREMENT, machine_id INTEGER NOT NULL, boxes_inspected INTEGER NOT NULL, boxes_reused INTEGER NOT NULL CHECK(boxes_reused <= boxes_inspected), inspected_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(machine_id) REFERENCES machines(id));
    CREATE TABLE pickups (id INTEGER PRIMARY KEY AUTOINCREMENT, machine_id INTEGER NOT NULL, collector_account_id INTEGER NOT NULL, collected_kg REAL, collected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(machine_id) REFERENCES machines(id), FOREIGN KEY(collector_account_id) REFERENCES accounts(id));
  `);
  sqlite.exec('PRAGMA foreign_keys = ON');
}

export const db = {
  async query(sql: string, params: unknown[] = []) {
    return [run(sql, params)];
  },
  async end() {},
};

/** All-or-nothing. The body must be synchronous (use run()), so no other request's query lands inside it. */
export function transaction<T>(body: () => T): T {
  sqlite.exec('BEGIN');
  try {
    const result = body();
    sqlite.exec('COMMIT');
    return result;
  } catch (e) {
    sqlite.exec('ROLLBACK');
    throw e;
  }
}

/** SQLITE_CONSTRAINT_UNIQUE */
export const isUniqueViolation = (e: unknown) => (e as { errcode?: number })?.errcode === 2067;

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return run(sql, params) as T[];
}

export async function insert(table: string, row: Record<string, unknown>): Promise<number> {
  const keys = Object.keys(row);
  const values = Object.values(row).map((value) => value instanceof Date ? value.toISOString().replace('T', ' ').slice(0, 19) : value);
  const [res]: any = await db.query(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, values);
  return res.insertId;
}
