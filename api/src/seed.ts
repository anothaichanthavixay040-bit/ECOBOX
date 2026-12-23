import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword, sha256 } from './auth.js';
import { db, insert, q, resetSqliteSchema } from './db.js';

/** Drop and recreate every ECOBOX table from schema.sql. Dev/test only. */
export async function resetSchema() {
  resetSqliteSchema();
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
  for (const [code, location, seen, latitude, longitude] of [
    ['EB-001', 'Landmark Vientain', 2, 17.9664, 102.6089],
    ['EB-002', 'Luangprabang nightmarket', 1, 19.8864, 102.1353],
    ['EB-003', 'Vientain train station', 3, 18.0308, 102.659],
    ['EB-004', 'Thatluang park', 5, 17.9761, 102.6342],
    ['EB-005', 'Vatai International Airport', 300, 17.9883, 102.5634], // minutes since last seen → offline
  ] as const) {
    // Demo machines get a random token nobody knows; use `npm run cli machine` for a real one.
    ids[code] = await insert('machines', {
      code, location, latitude, longitude,
      api_token_hash: sha256(randomUUID()), last_seen_at: ago(seen),
    });
  }

  for (const machineId of Object.values(ids)) {
    for (let day = 13; day >= 0; day--) {
      for (let n = rand(5, 14); n > 0; n--) {
        const at = new Date();
        at.setDate(at.getDate() - day);
        at.setHours(0, rand(8 * 60, 21 * 60), 0, 0);
        if (at > new Date()) continue;
        const cid = await insert('collections', { machine_id: machineId, event_id: randomUUID(), collected_at: at });
        const items: [string, number][] = [['aluminium_can', rand(20, 180) / 100]];
        if (rand(0, 1)) items.push(['plastic_bottle', rand(5, 40) / 100]);
        await q('INSERT INTO collection_details (collection_id, material, weight_kg) VALUES ?', [items.map((i) => [cid, ...i])]);
      }
    }
  }

  const fills = {
    'EB-001': [86, 41],
    'EB-002': [54, 97],
    'EB-003': [30, 12],
    'EB-004': [25, 70],
    'EB-005': [45, 55],
  };
  for (const [code, levels] of Object.entries(fills)) {
    await q('INSERT INTO machine_readings (machine_id, compartment, fill_level, weight_kg, recorded_at) VALUES ?', [
      (['aluminium_can', 'plastic_bottle'] as const).map((m, i) => [ids[code], m, levels[i], +(levels[i] * [0.12, 0.045][i]).toFixed(2), ago(3)]),
    ]);
  }

  const syncula = await insert('partners', { name: 'SyncuLa ຮັບຊື້ເສດເຫຼືອຣີໄຊເຄີນ' });
  const tropical = await insert('partners', { name: 'pizaa Tropical' });
  const pukham = await insert('partners', { name: 'Pukham Cave' });
  const zeroWaste = await insert('partners', { name: 'Zero Watse Laos' });
  for (const [code, partner_id, material, weight_kg, daysAgo, confirmed_kg] of [
    ['EB-001', syncula, 'aluminium_can', 42.0, 1, 40.5],
    ['EB-002', tropical, 'plastic_bottle', 9.5, 3, null],
    ['EB-003', pukham, 'aluminium_can', 55.3, 6, 53.9],
    ['EB-004', zeroWaste, 'plastic_bottle', 1.8, 9, null],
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
