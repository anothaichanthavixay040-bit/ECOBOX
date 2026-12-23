import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { push } from './alerts.js';
import { AdminGuard } from './auth.js';
import { db, insert, MATERIALS, q } from './db.js';
import { FAILS } from './device.controller.js';
import { machineStatus } from './public.controller.js';

const id = z.coerce.number().int().positive();
const kg = z.coerce.number(); // HTML number inputs arrive as strings

const partnerSchema = z.object({
  name: z.string().trim().min(1).max(255),
  contact: z.string().max(255).optional(),
  acceptance_notes: z.string().optional(),
});
const transferSchema = z.object({
  machine_id: id,
  partner_id: id,
  material: z.enum(MATERIALS),
  weight_kg: kg.pipe(z.number().gt(0)),
  transferred_at: z.string()
    .transform((s) => new Date(/^\d{4}-\d\d-\d\d$/.test(s) ? `${s}T00:00` : s)) // <input type="date"> = local midnight, not UTC
    .refine((d) => !isNaN(+d) && +d <= Date.now(), 'must be a valid date, not in the future').optional(),
});
const closedSchema = z.object({ closed: z.array(z.enum(MATERIALS)).max(2) });
const pushSchema = z.object({ // what PushSubscription.toJSON() gives the browser
  endpoint: z.url({ protocol: /^https$/ }).max(500),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});
const confirmSchema = z.object({ confirmed_kg: kg.pipe(z.number().min(0)) });
const inspectionSchema = z.object({
  machine_id: id,
  boxes_inspected: z.coerce.number().int().min(0),
  boxes_reused: z.coerce.number().int().min(0),
}).refine((b) => b.boxes_reused <= b.boxes_inspected, { message: 'cannot exceed boxes_inspected', path: ['boxes_reused'] });

/** Unknown machine_id / partner_id: the foreign key says no, we answer 400 instead of 500. */
const fk = (e: any): never => {
  if (e.code === 'ER_NO_REFERENCED_ROW_2' || e.errcode === 787)
    throw new BadRequestException('machine_id or partner_id does not exist');
  throw e;
};

@Controller()
@UseGuards(AdminGuard)
export class AdminController {
  @Get('dashboard/summary')
  async summary() {
    const days = [...Array(14)].map((_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - 13 + i);
      return d.toLocaleDateString('sv'); // YYYY-MM-DD in local time
    });
    const from = new Date(`${days[0]}T00:00:00`); // local midnight; run() stores it as UTC like every timestamp
    // Timestamps are UTC text; shift them to local time before taking the calendar day.
    const local = `'${-new Date().getTimezoneOffset()} minutes'`;

    const rows = await q(
      `SELECT strftime('%Y-%m-%d', c.collected_at, ${local}) day, d.material, SUM(d.weight_kg) kg
       FROM collection_details d JOIN collections c ON c.id = d.collection_id
       WHERE c.collected_at >= ? GROUP BY day, d.material`, [from]);
    const daily = Object.fromEntries(MATERIALS.map((m) =>
      [m, days.map((day) => rows.find((r) => r.day === day && r.material === m)?.kg ?? 0)]));

    const [[sessions], [failed], [boxes], [sent], partners, transfers, [synced]] = await Promise.all([
      q('SELECT COUNT(*) n, COUNT(user_id) card FROM collections WHERE collected_at >= ?', [from]),
      q(`SELECT ${FAILS.map((f) => `COALESCE(SUM(failed_${f}), 0) ${f}`).join(', ')} FROM machine_readings WHERE recorded_at >= ?`, [from]),
      q('SELECT SUM(boxes_inspected) inspected, SUM(boxes_reused) reused FROM box_inspections WHERE inspected_at >= ?', [from]),
      q('SELECT SUM(weight_kg) sent, SUM(confirmed_kg) confirmed FROM transfers WHERE transferred_at >= ?', [from]),
      q('SELECT id, name FROM partners ORDER BY name'),
      q(`SELECT t.id, strftime('%Y-%m-%d', t.transferred_at, ${local}) date, m.code machine, p.name partner,
                t.material, t.weight_kg kg, t.confirmed_kg, t.status
         FROM transfers t JOIN machines m ON m.id = t.machine_id JOIN partners p ON p.id = t.partner_id
         ORDER BY t.transferred_at DESC, t.id DESC LIMIT 20`),
      q('SELECT MAX(last_seen_at) at FROM machines'),
    ]);

    return {
      synced_at: synced.at?.toISOString() ?? null,
      daily: { dates: days, ...daily },
      sessions: sessions.n,
      card_sessions: sessions.card, // participation with a points card (handover §13)
      failed_attempts: Object.fromEntries(FAILS.map((f) => [f, Number(failed[f])])), // reliability = sessions / (sessions + these)
      boxes: { inspected: boxes.inspected ?? 0, reused: boxes.reused ?? 0 },
      transfer_totals: { transferred_kg: sent.sent ?? 0, confirmed_kg: sent.confirmed ?? 0 },
      machines: await machineStatus(),
      transfers,
      partners,
    };
  }

  @Get('admin/collectors/pending')
  async pendingCollectors() {
    return q(
      `SELECT id, email, created_at FROM accounts
       WHERE role = 'collector' AND email_verified_at IS NOT NULL AND collector_approved_at IS NULL
       ORDER BY created_at`,
    );
  }

  @Patch('admin/collectors/:id/approve')
  async approveCollector(@Param('id', { schema: id }) accountId: number) {
    const [account] = await q(
      `SELECT id FROM accounts
       WHERE id = ? AND role = 'collector' AND email_verified_at IS NOT NULL`,
      [accountId],
    );
    if (!account) throw new NotFoundException('Verified collector account not found.');
    await q('UPDATE accounts SET collector_approved_at = NOW() WHERE id = ?', [accountId]);
    return { ok: true };
  }

  @Post('partners')
  async partner(@Body({ schema: partnerSchema }) body: z.infer<typeof partnerSchema>) {
    return { id: await insert('partners', body) };
  }

  // Staff hands material to a partner. Not "recycled" until confirmed below.
  @Post('transfers')
  async transfer(@Body({ schema: transferSchema }) body: z.infer<typeof transferSchema>) {
    return { id: await insert('transfers', body).catch(fk) };
  }

  // Partner receipt / weight confirmation (handover §14 q7).
  @Patch('transfers/:id/confirm')
  async confirm(@Param('id', { schema: id }) tid: number, @Body({ schema: confirmSchema }) body: z.infer<typeof confirmSchema>) {
    const [r]: any = await db.query(
      "UPDATE transfers SET confirmed_kg = ?, status = 'confirmed', confirmed_at = NOW() WHERE id = ?", [body.confirmed_kg, tid]);
    if (!r.affectedRows) throw new NotFoundException();
    return { ok: true };
  }

  // Close or reopen slots (broken sensor, cleaning, no pickup possible). Sends the full list of closed slots.
  @Patch('machines/:id/closed')
  async close(@Param('id', { schema: id }) mid: number, @Body({ schema: closedSchema }) body: z.infer<typeof closedSchema>) {
    const [r]: any = await db.query('UPDATE machines SET closed_compartments = ? WHERE id = ?', [body.closed.join(','), mid]);
    if (!r.affectedRows) throw new NotFoundException();
    return { ok: true };
  }

  @Post('inspections')
  async inspection(@Body({ schema: inspectionSchema }) body: z.infer<typeof inspectionSchema>) {
    return { id: await insert('box_inspections', body).catch(fk) };
  }

  /** Public VAPID key the browser needs to subscribe. null = push not set up on this server. */
  @Get('push/key')
  pushKey() {
    return { key: process.env.VAPID_PUBLIC_KEY || null };
  }

  /** This phone wants alerts. Sends one right away so staff see it works. */
  @Post('push')
  async subscribe(@Body({ schema: pushSchema }) b: z.infer<typeof pushSchema>) {
    await q(`INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE p256dh = VALUES(p256dh), auth = VALUES(auth)`, [b.endpoint, b.keys.p256dh, b.keys.auth]);
    await push('ECOBOX\nແຈ້ງເຕືອນເປີດແລ້ວໃນເຄື່ອງນີ້. Alerts are on for this device.', b.endpoint);
    return { ok: true };
  }
}
