import { Controller, Get, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { randomBytes } from 'node:crypto';
import { insert, MATERIALS, q } from './db.js';
import { POINTS_PER_KG } from './device.controller.js';

/** Latest reading per machine/compartment. Shared by the admin summary and the public page. */
export async function machineStatus() {
  const machines = await q(
    `SELECT id, code, location, latitude, longitude, last_seen_at, closed_compartments, last_seen_at > NOW() - INTERVAL 5 MINUTE AS online
     FROM machines ORDER BY code`, // devices send readings every 60 s
  );
  const latest = await q(
    `SELECT r.machine_id, r.compartment, r.fill_level, r.weight_kg FROM machine_readings r
     JOIN (SELECT MAX(id) id FROM machine_readings GROUP BY machine_id, compartment) x ON x.id = r.id`,
  );
  return machines.map((m) => ({
    id: m.id,
    code: m.code,
    location: m.location,
    latitude: m.latitude,
    longitude: m.longitude,
    online: m.online === 1,
    last_seen: m.last_seen_at?.toISOString() ?? null,
    compartments: Object.fromEntries(MATERIALS.map((mat) => {
      const r = latest.find((x) => x.machine_id === m.id && x.compartment === mat);
      return [mat, { fill: r?.fill_level ?? null, kg: r?.weight_kg ?? null, closed: m.closed_compartments.split(',').includes(mat) }];
    })),
  }));
}

@Controller()
@UseGuards(ThrottlerGuard) // public, no login: 60 requests/min per IP
export class PublicController {
  @Get('machines')
  async machines() {
    return (await machineStatus()).map(({ id, ...m }) => m); // no internal ids
  }

  /** New points card. Nothing personal is asked or stored. */
  @Post('users')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async createCard() {
    const code = randomBytes(16).toString('base64url');
    await insert('users', { code });
    return { code };
  }

  @Get('users/:code')
  async card(@Param('code') code: string) {
    const [user] = /^[\w-]{22}$/.test(code) ? await q('SELECT id, created_at FROM users WHERE code = ?', [code]) : [];
    if (!user) throw new NotFoundException('No card with this code');

    const [[totals], byMaterial, rows] = await Promise.all([
      q('SELECT COUNT(*) sessions, COALESCE(SUM(points), 0) points FROM collections WHERE user_id = ?', [user.id]),
      q(`SELECT d.material, SUM(d.weight_kg) kg FROM collection_details d
         JOIN collections c ON c.id = d.collection_id WHERE c.user_id = ? GROUP BY d.material`, [user.id]),
      q(`SELECT c.id, c.collected_at, c.points, m.location, d.material, d.weight_kg kg
         FROM (SELECT * FROM collections WHERE user_id = ? ORDER BY collected_at DESC, id DESC LIMIT 30) c
         JOIN machines m ON m.id = c.machine_id JOIN collection_details d ON d.collection_id = c.id
         ORDER BY c.collected_at DESC, c.id DESC`, [user.id]),
    ]);

    const history: any[] = [];
    for (const r of rows) {
      if (history.at(-1)?.id !== r.id) history.push({ id: r.id, at: r.collected_at.toISOString(), location: r.location, points: r.points, items: [] });
      history.at(-1).items.push({ material: r.material, kg: r.kg });
    }
    return {
      since: user.created_at.toISOString(),
      points: Number(totals.points),
      points_per_kg: POINTS_PER_KG,
      sessions: totals.sessions,
      kg: Object.fromEntries(MATERIALS.map((m) => [m, byMaterial.find((r) => r.material === m)?.kg ?? 0])),
      history: history.map(({ id, ...h }) => h),
    };
  }
}
