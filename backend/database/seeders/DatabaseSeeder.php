<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        DB::table('users')->updateOrInsert(['email' => 'admin@ecobox.test'], [
            'name' => 'ECOBOX Admin',
            'password' => bcrypt(env('ECOBOX_ADMIN_PASSWORD') ?: Str::random(32)),
            'created_at' => now(), 'updated_at' => now(),
        ]);

        if (app()->isLocal()) {
            $this->demo();
        }
    }

    // Fake but plausible data so the dashboard has something to show in development. Never runs outside APP_ENV=local.
    private function demo(): void
    {
        mt_srand(42);
        $machines = [
            ['EB-001', 'NUOL Dongdok campus', 2],
            ['EB-002', 'Vientiane Center mall', 1],
            ['EB-003', 'Supermarket — Thongkhankham', 300], // minutes since last seen → offline
        ];
        foreach ($machines as [$code, $location, $seen]) {
            DB::table('machines')->updateOrInsert(['code' => $code], [
                'location' => $location,
                'api_token_hash' => hash('sha256', Str::random(40)), // demo machines can't authenticate; use ecobox:machine for a real one
                'last_seen_at' => now()->subMinutes($seen),
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }
        $ids = DB::table('machines')->pluck('id', 'code');

        foreach ($ids as $machineId) {
            for ($day = 13; $day >= 0; $day--) {
                for ($n = mt_rand(5, 14); $n > 0; $n--) {
                    $at = today()->subDays($day)->addMinutes(mt_rand(8 * 60, 21 * 60));
                    if ($at->isFuture()) {
                        continue;
                    }
                    $cid = DB::table('collections')->insertGetId([
                        'machine_id' => $machineId, 'event_id' => Str::uuid(), 'collected_at' => $at, 'created_at' => $at, 'updated_at' => $at,
                    ]);
                    $items = [['cardboard', mt_rand(20, 180) / 100]];
                    if (mt_rand(0, 1)) $items[] = ['plastic', mt_rand(5, 40) / 100];
                    if (mt_rand(0, 2) === 0) $items[] = ['tape', mt_rand(1, 8) / 100];
                    foreach ($items as [$material, $kg]) {
                        DB::table('collection_details')->insert(['collection_id' => $cid, 'material' => $material, 'weight_kg' => $kg]);
                    }
                }
            }
        }

        $fills = ['EB-001' => [86, 41, 22], 'EB-002' => [54, 97, 35], 'EB-003' => [30, 12, 8]];
        foreach ($fills as $code => $levels) {
            foreach (['cardboard', 'plastic', 'tape'] as $i => $material) {
                DB::table('machine_readings')->insert([
                    'machine_id' => $ids[$code], 'compartment' => $material, 'fill_level' => $levels[$i],
                    'weight_kg' => round($levels[$i] * [0.22, 0.065, 0.025][$i], 2), 'recorded_at' => now()->subMinutes(3),
                ]);
            }
        }

        $cardboard = DB::table('partners')->insertGetId(['name' => 'Cardboard recycler (TBD)', 'created_at' => now(), 'updated_at' => now()]);
        $film = DB::table('partners')->insertGetId(['name' => 'Plastic-film recycler (TBD)', 'created_at' => now(), 'updated_at' => now()]);
        $none = DB::table('partners')->insertGetId(['name' => 'Tape route not confirmed', 'created_at' => now(), 'updated_at' => now()]);
        foreach ([
            ['EB-001', $cardboard, 'cardboard', 42.0, 1, 40.5],
            ['EB-002', $film, 'plastic', 9.5, 3, null],
            ['EB-001', $cardboard, 'cardboard', 55.3, 6, 53.9],
            ['EB-003', $none, 'tape', 1.8, 9, null],
        ] as [$code, $partner, $material, $kg, $daysAgo, $confirmed]) {
            DB::table('transfers')->insert([
                'machine_id' => $ids[$code], 'partner_id' => $partner, 'material' => $material, 'weight_kg' => $kg,
                'status' => $confirmed ? 'confirmed' : 'pending', 'confirmed_kg' => $confirmed,
                'transferred_at' => now()->subDays($daysAgo), 'confirmed_at' => $confirmed ? now()->subDays($daysAgo - 1) : null,
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        foreach ($ids as $machineId) {
            DB::table('box_inspections')->insert([
                'machine_id' => $machineId, 'boxes_inspected' => mt_rand(60, 110), 'boxes_reused' => mt_rand(20, 45),
                'inspected_at' => now()->subDays(2), 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }
}
