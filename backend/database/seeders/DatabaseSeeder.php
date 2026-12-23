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
            ['EB-001', 'Landmark Vientain', 2],
            ['EB-002', 'Luangprabang nightmarket', 1],
            ['EB-003', 'Vientain train station', 3],
            ['EB-004', 'Thatluang park', 5],
            ['EB-005', 'Vatai International Airport', 300], // minutes since last seen → offline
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
                    $items = [['aluminium_can', mt_rand(20, 180) / 100]];
                    if (mt_rand(0, 1)) $items[] = ['plastic_bottle', mt_rand(5, 40) / 100];
                    foreach ($items as [$material, $kg]) {
                        DB::table('collection_details')->insert(['collection_id' => $cid, 'material' => $material, 'weight_kg' => $kg]);
                    }
                }
            }
        }

        $fills = [
            'EB-001' => [86, 41],
            'EB-002' => [54, 97],
            'EB-003' => [30, 12],
            'EB-004' => [25, 70],
            'EB-005' => [45, 55],
        ];
        foreach ($fills as $code => $levels) {
            foreach (['aluminium_can', 'plastic_bottle'] as $i => $material) {
                DB::table('machine_readings')->insert([
                    'machine_id' => $ids[$code], 'compartment' => $material, 'fill_level' => $levels[$i],
                    'weight_kg' => round($levels[$i] * [0.12, 0.045][$i], 2), 'recorded_at' => now()->subMinutes(3),
                ]);
            }
        }

        $syncula = DB::table('partners')->insertGetId(['name' => 'SyncuLa ຮັບຊື້ເສດເຫຼືອຣີໄຊເຄີນ', 'created_at' => now(), 'updated_at' => now()]);
        $tropical = DB::table('partners')->insertGetId(['name' => 'pizaa Tropical', 'created_at' => now(), 'updated_at' => now()]);
        $pukham = DB::table('partners')->insertGetId(['name' => 'Pukham Cave', 'created_at' => now(), 'updated_at' => now()]);
        $zeroWaste = DB::table('partners')->insertGetId(['name' => 'Zero Watse Laos', 'created_at' => now(), 'updated_at' => now()]);
        foreach ([
            ['EB-001', $syncula, 'aluminium_can', 42.0, 1, 40.5],
            ['EB-002', $tropical, 'plastic_bottle', 9.5, 3, null],
            ['EB-003', $pukham, 'aluminium_can', 55.3, 6, 53.9],
            ['EB-004', $zeroWaste, 'plastic_bottle', 1.8, 9, null],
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
