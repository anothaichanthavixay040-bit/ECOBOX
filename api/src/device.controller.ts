import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { DeviceGuard } from './auth.js';
import { isUniqueViolation, MATERIALS, q, run, transaction } from './db.js';

// ponytail: reward rule is still an open decision (handover §18); one constant until it's settled.
export const POINTS_PER_KG = 10;
export const FAILS = ['full', 'closed', 'nothing', 'lost'] as const;
const count = z.number().int().min(0).max(1000);

const material = z.enum(MATERIALS);

const collectionSchema = z.object({
  event_id: z.uuid(),
  // Buffered offline events keep their original time; small clock drift allowed.
  collected_at: z.iso.datetime({ offset: true }).pipe(z.coerce.date())
    .refine((d) => d.getTime() < Date.now() + 5 * 60e3, 'must not be in the future').optional(),
  items: z.array(z.object({
    material,
    weight_kg: z.number().gt(0).max(50), // ponytail: 50 kg sanity cap, tune to the real platform
  })).min(1).max(2),
  // Whatever the QR scanner read: the card URL or the bare code. Only the last path segment matters.
  user_code: z.string().max(200).transform((s) => s.trim().split('/').pop()!).optional(),
});

const readingsSchema = z.object({
  readings: z.array(z.object({
    compartment: material,
    weight_kg: z.number().min(0).max(200),
    fill_level: z.number().int().min(0).max(100),
    failed: z.object({ full: count, closed: count, nothing: count, lost: count }).partial().optional(),
  })).min(1).max(2)
    .refine((r) => new Set(r.map((x) => x.compartment)).size === r.length, 'compartments must be distinct'),
});

@Controller()
@UseGuards(DeviceGuard)
export class DeviceController {
  @Post('collections')
  async collect(@Req() req: any, @Res({ passthrough: true }) res: any,
    @Body({ schema: collectionSchema }) body: z.infer<typeof collectionSchema>) {
    const machineId = req.machine.id;
    const existing = () => q('SELECT id FROM collections WHERE machine_id = ? AND event_id = ?', [machineId, body.event_id]);

    // Device retried after a network drop: already stored, acknowledge without duplicating.
    const [dup] = await existing();
    if (dup) {
      res.status(200);
      return { id: dup.id, duplicate: true };
    }

    // Unknown card = guest deposit. Never reject: the firmware drops events that get a 4xx.
    const [user] = body.user_code ? await q('SELECT id FROM users WHERE code = ?', [body.user_code]) : [];
    const points = user ? Math.round(body.items.reduce((s, i) => s + i.weight_kg, 0) * POINTS_PER_KG) : 0;

    try {
      // One transaction: never a collection row without its items (a retry would then be acked as a duplicate).
      const id = transaction(() => {
        const c = run('INSERT INTO collections SET ?',
          [{ machine_id: machineId, user_id: user?.id ?? null, points, event_id: body.event_id, collected_at: body.collected_at ?? new Date() }]);
        run('INSERT INTO collection_details (collection_id, material, weight_kg) VALUES ?',
          [body.items.map((i) => [c.insertId, i.material, i.weight_kg])]);
        return c.insertId as number;
      });
      return { id, card: !!user, points };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const [d] = await existing(); // the same retry raced us
      res.status(200);
      return { id: d.id, duplicate: true };
    }
  }

  @Post('machines/readings')
  async readings(@Req() req: any, @Body({ schema: readingsSchema }) body: z.infer<typeof readingsSchema>) {
    await q(`INSERT INTO machine_readings (machine_id, compartment, weight_kg, fill_level, ${FAILS.map((f) => `failed_${f}`).join(', ')}) VALUES ?`,
      [body.readings.map((r) => [req.machine.id, r.compartment, r.weight_kg, r.fill_level, ...FAILS.map((f) => r.failed?.[f] ?? 0)])]);
    // The station learns which slots staff closed from this reply (every 60 s), and refuses deposits there.
    const [m] = await q('SELECT closed_compartments c FROM machines WHERE id = ?', [req.machine.id]);
    return { ok: true, closed: m.c ? m.c.split(',') : [] };
  }
}
