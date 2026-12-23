import { Body, Controller, Get, NotFoundException, Post, Req, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { AccountGuard, CollectorGuard } from './auth.js';
import { insert, q } from './db.js';
import { machineStatus } from './public.controller.js';

const pickupSchema = z.object({
  machine_id: z.coerce.number().int().positive(),
  collected_kg: z.coerce.number().min(0).max(500).optional(),
});

@Controller('collector')
@UseGuards(ThrottlerGuard, AccountGuard, CollectorGuard)
export class CollectorController {
  @Get('stations')
  async stations() {
    const [stations, pickups] = await Promise.all([
      machineStatus(),
      q(
        `SELECT p.machine_id, p.collected_at, p.collected_kg, a.email collector_email
         FROM pickups p
         JOIN (SELECT machine_id, MAX(id) id FROM pickups GROUP BY machine_id) latest ON latest.id = p.id
         JOIN accounts a ON a.id = p.collector_account_id`,
      ),
    ]);
    return stations.map((station) => ({
      ...station,
      last_pickup: pickups.find((pickup) => pickup.machine_id === station.id) ?? null,
    }));
  }

  @Post('pickups')
  async recordPickup(@Req() req: any, @Body({ schema: pickupSchema }) body: z.infer<typeof pickupSchema>) {
    const [machine] = await q('SELECT id FROM machines WHERE id = ?', [body.machine_id]);
    if (!machine) throw new NotFoundException('Station not found.');
    const id = await insert('pickups', {
      machine_id: machine.id,
      collector_account_id: req.account.id,
      collected_kg: body.collected_kg ?? null,
      collected_at: new Date(),
    });
    return {
      id,
      message: 'Pickup recorded. Bin levels will refresh when the station sends its next sensor reading.',
    };
  }
}
