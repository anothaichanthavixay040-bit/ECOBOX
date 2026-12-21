import { createPool } from 'mysql2/promise';

// Node's own .env loader; real environment variables win.
try { process.loadEnvFile(); } catch { /* no .env: rely on the environment */ }
process.env.TZ ??= 'Asia/Vientiane'; // MariaDB session uses the system zone (+07); keep JS dates on the same clock

export const MATERIALS = ['cardboard', 'plastic', 'tape'] as const;
export type Material = (typeof MATERIALS)[number];

export const dbOptions = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? 3306),
  database: process.env.DB_DATABASE ?? 'ecobox',
  user: process.env.DB_USERNAME ?? 'ecobox',
  password: process.env.DB_PASSWORD,
  decimalNumbers: true, // DECIMAL columns as numbers, not strings
};
export const db = createPool({ ...dbOptions, connectionLimit: 10 });

/** Run a query and return rows typed as T. */
export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db.query(sql, params);
  return rows as T[];
}

/** INSERT and return the new id. */
export async function insert(table: string, row: Record<string, unknown>): Promise<number> {
  const [res]: any = await db.query(`INSERT INTO ${table} SET ?`, [row]);
  return res.insertId;
}
