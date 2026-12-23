<?php

use App\Http\Middleware\AdminAuth;
use App\Http\Middleware\DeviceAuth;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

$materials = ['aluminium_can', 'plastic_bottle'];
$material = 'required|in:'.implode(',', $materials);
$f = fn ($v) => $v === null ? null : (float) $v; // MySQL decimals arrive as strings

// Latest reading per machine/compartment; shared by the admin summary and the public map.
$machineStatus = function () use ($materials, $f) {
    $latest = DB::table('machine_readings')
        ->whereIn('id', DB::table('machine_readings')->selectRaw('MAX(id)')->groupBy('machine_id', 'compartment'))
        ->get()->groupBy('machine_id');

    return DB::table('machines')->orderBy('code')->get()->map(fn ($m) => [
        'id' => $m->id,
        'code' => $m->code,
        'location' => $m->location,
        'online' => $m->last_seen_at && Carbon::parse($m->last_seen_at)->gt(now()->subMinutes(5)), // readings every 60 s
        'last_seen' => $m->last_seen_at ? Carbon::parse($m->last_seen_at)->toIso8601String() : null,
        'compartments' => collect($materials)->mapWithKeys(function ($mat) use ($latest, $m, $f) {
            $x = $latest->get($m->id)?->firstWhere('compartment', $mat);

            return [$mat => ['fill' => $x?->fill_level, 'kg' => $f($x?->weight_kg)]];
        }),
    ]);
};

/* ---------------- Public (no login) ---------------- */

Route::get('/machines', fn () => $machineStatus()->map(fn ($m) => collect($m)->except('id')))->middleware('throttle:60,1');

/* ---------------- Device endpoints (ESP32) ---------------- */

Route::middleware(DeviceAuth::class)->group(function () use ($material) {
    Route::post('/collections', function (Request $r) use ($material) {
        $data = $r->validate([
            'event_id' => 'required|uuid',
            'collected_at' => 'nullable|date|before:+5 minutes', // buffered offline events keep their original time
            'items' => 'required|array|min:1|max:2',
            'items.*.material' => $material,
            'items.*.weight_kg' => 'required|numeric|gt:0|max:50', // ponytail: 50 kg sanity cap, tune to the real platform
        ]);
        $machine = $r->attributes->get('machine');

        // Device retried after a network drop: already stored, acknowledge without duplicating.
        if ($id = DB::table('collections')->where(['machine_id' => $machine->id, 'event_id' => $data['event_id']])->value('id')) {
            return response()->json(['id' => $id, 'duplicate' => true]);
        }

        $id = DB::transaction(function () use ($data, $machine) {
            $id = DB::table('collections')->insertGetId([
                'machine_id' => $machine->id,
                'event_id' => $data['event_id'],
                'collected_at' => isset($data['collected_at']) ? Carbon::parse($data['collected_at'])->setTimezone(config('app.timezone')) : now(),
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('collection_details')->insert(array_map(fn ($i) => [
                'collection_id' => $id, 'material' => $i['material'], 'weight_kg' => $i['weight_kg'],
            ], $data['items']));

            return $id;
        });

        return response()->json(['id' => $id], 201);
    });

    Route::post('/machines/readings', function (Request $r) use ($material) {
        $data = $r->validate([
            'readings' => 'required|array|min:1|max:2',
            'readings.*.compartment' => $material.'|distinct',
            'readings.*.weight_kg' => 'required|numeric|min:0|max:200',
            'readings.*.fill_level' => 'required|integer|between:0,100',
        ]);
        $machineId = $r->attributes->get('machine')->id;
        DB::table('machine_readings')->insert(array_map(fn ($x) => $x + ['machine_id' => $machineId, 'recorded_at' => now()], $data['readings']));

        return response()->json(['ok' => true], 201);
    });
});

/* ---------------- Admin endpoints (dashboard / staff) ---------------- */

Route::middleware(AdminAuth::class)->group(function () use ($materials, $material, $f, $machineStatus) {
    Route::get('/dashboard/summary', function () use ($materials, $f, $machineStatus) {
        $from = today()->subDays(13);

        $rows = DB::table('collection_details as d')->join('collections as c', 'c.id', '=', 'd.collection_id')
            ->where('c.collected_at', '>=', $from)
            ->selectRaw('DATE(c.collected_at) as day, d.material, SUM(d.weight_kg) as kg')
            ->groupBy('day', 'd.material')->get()
            ->keyBy(fn ($x) => "$x->day|$x->material");
        $dates = collect(range(13, 0))->map(fn ($i) => today()->subDays($i)->toDateString());
        $daily = ['dates' => $dates];
        foreach ($materials as $m) {
            $daily[$m] = $dates->map(fn ($d) => $f($rows["$d|$m"]->kg ?? 0));
        }

        $machines = $machineStatus();

        $transfers = DB::table('transfers as t')
            ->join('machines as m', 'm.id', '=', 't.machine_id')->join('partners as p', 'p.id', '=', 't.partner_id')
            ->orderByDesc('t.transferred_at')->limit(20)
            ->get(['t.id', 't.transferred_at', 'm.code', 'p.name', 't.material', 't.weight_kg', 't.confirmed_kg', 't.status'])
            ->map(fn ($t) => [
                'id' => $t->id, 'date' => substr($t->transferred_at, 0, 10), 'machine' => $t->code, 'partner' => $t->name,
                'material' => $t->material, 'kg' => $f($t->weight_kg), 'confirmed_kg' => $f($t->confirmed_kg), 'status' => $t->status,
            ]);
        $window = DB::table('transfers')->where('transferred_at', '>=', $from)
            ->selectRaw('SUM(weight_kg) as sent, SUM(confirmed_kg) as confirmed')->first();
        $boxes = DB::table('box_inspections')->where('inspected_at', '>=', $from)
            ->selectRaw('SUM(boxes_inspected) as inspected, SUM(boxes_reused) as reused')->first();

        return [
            'synced_at' => ($s = DB::table('machines')->max('last_seen_at')) ? Carbon::parse($s)->toIso8601String() : null,
            'daily' => $daily,
            'sessions' => DB::table('collections')->where('collected_at', '>=', $from)->count(),
            'boxes' => ['inspected' => (int) $boxes->inspected, 'reused' => (int) $boxes->reused],
            'transfer_totals' => ['transferred_kg' => $f($window->sent ?? 0), 'confirmed_kg' => $f($window->confirmed ?? 0)],
            'machines' => $machines,
            'transfers' => $transfers,
            'partners' => DB::table('partners')->orderBy('name')->get(['id', 'name']),
        ];
    });

    Route::post('/partners', function (Request $r) {
        $data = $r->validate(['name' => 'required|string|max:255', 'contact' => 'nullable|string|max:255', 'acceptance_notes' => 'nullable|string']);

        return response()->json(['id' => DB::table('partners')->insertGetId($data + ['created_at' => now(), 'updated_at' => now()])], 201);
    });

    // Staff hands material to a partner. Not "recycled" until confirmed below.
    Route::post('/transfers', function (Request $r) use ($material) {
        $data = $r->validate([
            'machine_id' => 'required|exists:machines,id',
            'partner_id' => 'required|exists:partners,id',
            'material' => $material,
            'weight_kg' => 'required|numeric|gt:0',
            'transferred_at' => 'nullable|date|before_or_equal:now',
        ]);
        $data['transferred_at'] ??= now();

        return response()->json(['id' => DB::table('transfers')->insertGetId($data + ['created_at' => now(), 'updated_at' => now()])], 201);
    });

    // Partner receipt / weight confirmation (handover §14 q7).
    Route::patch('/transfers/{id}/confirm', function (Request $r, int $id) {
        $data = $r->validate(['confirmed_kg' => 'required|numeric|min:0']);
        $n = DB::table('transfers')->where('id', $id)
            ->update($data + ['status' => 'confirmed', 'confirmed_at' => now(), 'updated_at' => now()]);
        abort_unless($n, 404);

        return ['ok' => true];
    });

    Route::post('/inspections', function (Request $r) {
        $data = $r->validate([
            'machine_id' => 'required|exists:machines,id',
            'boxes_inspected' => 'required|integer|min:0',
            'boxes_reused' => 'required|integer|min:0|lte:boxes_inspected',
        ]);

        return response()->json(['id' => DB::table('box_inspections')->insertGetId($data + ['inspected_at' => now(), 'created_at' => now(), 'updated_at' => now()])], 201);
    });
});
