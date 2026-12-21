import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { createConnection } from 'mysql2/promise';
import { hashPassword, sha256 } from './auth.js';
import { db, dbOptions, insert, q } from './db.js';

/** Drop and recreate every ECOBOX table from schema.sql. Dev/test only. */
export async function resetSchema() {
  const conn = await createConnection({ ...dbOptions, multipleStatements: true }); // only this trusted file runs multi-statement
  await conn.query(readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8'));
  await conn.end();
}

/** Register a station or rotate its token. Returns the plain token: it is never stored. */
export async function saveMachine(code: string, location?: string) {
  const token = randomBytes(30).toString('base64url'); // 40 chars
  const [res]: any = await db.query(
    'UPDATE machines SET api_token_hash = ?, location = COALESCE(?, location) WHERE code = ?', [sha256(token), location ?? null, code]);
  if (!res.affectedRows) await insert('machines', { code, location: location ?? code, api_token_hash: sha256(token) });
  return token;
}

export async function saveAdmin(email: string, password: string) {
  await q('INSERT INTO admins (email, password_hash) VALUES (?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)',
    [email, hashPassword(password)]);
}

const rand = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
const ago = (min: number) => new Date(Date.now() - min * 60e3);

/** Fake but plausible data so the dashboard has something to show in development. */
export async function seedDemo() {
  const ids: Record<string, number> = {};
  for (const [code, location, seen] of [
    ['EB-001', 'NUOL Dongdok campus', 2],
    ['EB-002', 'Vientiane Center mall', 1],
    ['EB-003', 'Supermarket — Thongkhankham', 300], // minutes since last seen → offline
  ] as const) {
    // Demo machines get a random token nobody knows; use `npm run cli machine` for a real one.
    ids[code] = await insert('machines', { code, location, api_token_hash: sha256(randomUUID()), last_seen_at: ago(seen) });
  }

  for (const machineId of Object.values(ids)) {
    for (let day = 13; day >= 0; day--) {
      for (let n = rand(5, 14); n > 0; n--) {
        const at = new Date();
        at.setDate(at.getDate() - day);
        at.setHours(0, rand(8 * 60, 21 * 60), 0, 0);
        if (at > new Date()) continue;
        const cid = await insert('collections', { machine_id: machineId, event_id: randomUUID(), collected_at: at });
        const items: [string, number][] = [['cardboard', rand(20, 180) / 100]];
        if (rand(0, 1)) items.push(['plastic', rand(5, 40) / 100]);
        if (!rand(0, 2)) items.push(['tape', rand(1, 8) / 100]);
        await q('INSERT INTO collection_details (collection_id, material, weight_kg) VALUES ?', [items.map((i) => [cid, ...i])]);
      }
    }
  }

  const fills = { 'EB-001': [86, 41, 22], 'EB-002': [54, 97, 35], 'EB-003': [30, 12, 8] };
  for (const [code, levels] of Object.entries(fills)) {
    await q('INSERT INTO machine_readings (machine_id, compartment, fill_level, weight_kg, recorded_at) VALUES ?', [
      (['cardboard', 'plastic', 'tape'] as const).map((m, i) => [ids[code], m, levels[i], +(levels[i] * [0.22, 0.065, 0.025][i]).toFixed(2), ago(3)]),
    ]);
  }

  const cardboard = await insert('partners', { name: 'Cardboard recycler (TBD)' });
  const film = await insert('partners', { name: 'Plastic-film recycler (TBD)' });
  const none = await insert('partners', { name: 'Tape route not confirmed' });
  for (const [code, partner_id, material, weight_kg, daysAgo, confirmed_kg] of [
    ['EB-001', cardboard, 'cardboard', 42.0, 1, 40.5],
    ['EB-002', film, 'plastic', 9.5, 3, null],
    ['EB-001', cardboard, 'cardboard', 55.3, 6, 53.9],
    ['EB-003', none, 'tape', 1.8, 9, null],
  ] as const) {
    await insert('transfers', {
      machine_id: ids[code], partner_id, material, weight_kg, confirmed_kg,
      status: confirmed_kg ? 'confirmed' : 'pending',
      transferred_at: ago(daysAgo * 1440), confirmed_at: confirmed_kg ? ago((daysAgo - 1) * 1440) : null,
    });
  }

  for (const machine_id of Object.values(ids)) {
    await insert('box_inspections', { machine_id, boxes_inspected: rand(60, 110), boxes_reused: rand(20, 45), inspected_at: ago(2 * 1440) });
  }
}
