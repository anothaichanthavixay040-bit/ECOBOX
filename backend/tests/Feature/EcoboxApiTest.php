<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class EcoboxApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_device_deposit_flows_to_dashboard(): void
    {
        Artisan::call('ecobox:machine', ['code' => 'EB-T1', 'location' => 'Test lab']);
        $token = trim(last(explode("\n", trim(Artisan::output()))));
        $device = ['Authorization' => "Bearer $token", 'Accept' => 'application/json'];
        $event = ['event_id' => '1b4e28ba-2fa1-41d2-883f-0016d3cca427', 'items' => [['material' => 'aluminium_can', 'weight_kg' => 0.75]]];

        // no / wrong token is refused — nobody can submit arbitrary weights
        $this->postJson('/api/collections', $event)->assertUnauthorized();
        $this->postJson('/api/collections', $event, ['Authorization' => 'Bearer nope'])->assertUnauthorized();

        // first send stores, retry of same event is acknowledged but not duplicated
        $this->postJson('/api/collections', $event, $device)->assertCreated();
        $this->postJson('/api/collections', $event, $device)->assertOk()->assertJson(['duplicate' => true]);
        $this->assertSame(1, DB::table('collections')->count());

        // bad input rejected at the boundary
        $this->postJson('/api/collections', ['event_id' => 'x', 'items' => [['material' => 'glass', 'weight_kg' => -1]]], $device)
            ->assertUnprocessable()->assertJsonValidationErrors(['event_id', 'items.0.material', 'items.0.weight_kg']);

        $this->postJson('/api/machines/readings', ['readings' => [
            ['compartment' => 'aluminium_can', 'weight_kg' => 0.75, 'fill_level' => 96],
        ]], $device)->assertCreated();

        // dashboard: admin only
        $this->getJson('/api/dashboard/summary')->assertUnauthorized();
        $admin = User::factory()->create(['password' => 'secret-pass']);
        $auth = ['Authorization' => 'Basic '.base64_encode("$admin->email:secret-pass")];
        $sum = $this->getJson('/api/dashboard/summary', $auth)->assertOk()->json();

        $this->assertSame(0.75, end($sum['daily']['aluminium_can']));
        $this->assertSame(1, $sum['sessions']);
        $this->assertTrue($sum['machines'][0]['online']);
        $this->assertSame(96, $sum['machines'][0]['compartments']['aluminium_can']['fill']);
        $this->assertNull($sum['machines'][0]['compartments']['plastic_bottle']['fill']);

        // Public page: same status, no login, no internal ids.
        $public = $this->getJson('/api/machines')->assertOk()->json(0);
        $this->assertSame(96, $public['compartments']['aluminium_can']['fill']);
        $this->assertArrayNotHasKey('id', $public);

        // transfer counts as recycled only after the partner confirms
        $partner = $this->postJson('/api/partners', ['name' => 'Paper Co'], $auth)->assertCreated()->json('id');
        $summary = $this->getJson('/api/dashboard/summary', $auth)->json();
        $this->assertSame([['id' => $partner, 'name' => 'Paper Co']], $summary['partners']); // feeds the staff form selects
        $this->assertSame(DB::table('machines')->value('id'), $summary['machines'][0]['id']);
        $this->postJson('/api/transfers', ['machine_id' => $summary['machines'][0]['id'], 'partner_id' => $partner,
            'material' => 'aluminium_can', 'weight_kg' => 1, 'transferred_at' => now()->addDays(2)->toDateString()], $auth)
            ->assertUnprocessable()->assertJsonValidationErrors('transferred_at');
        $tid = $this->postJson('/api/transfers', ['machine_id' => DB::table('machines')->value('id'), 'partner_id' => $partner,
            'material' => 'aluminium_can', 'weight_kg' => 10], $auth)->assertCreated()->json('id');
        $this->assertEquals(['transferred_kg' => 10.0, 'confirmed_kg' => 0.0], $this->getJson('/api/dashboard/summary', $auth)->json('transfer_totals'));
        $this->patchJson("/api/transfers/$tid/confirm", ['confirmed_kg' => 9.2], $auth)->assertOk();
        $this->assertEquals(['transferred_kg' => 10.0, 'confirmed_kg' => 9.2], $this->getJson('/api/dashboard/summary', $auth)->json('transfer_totals'));
    }
}
