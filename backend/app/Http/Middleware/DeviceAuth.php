<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

// "Authorization: Bearer <token>" from `php artisan ecobox:machine`. Every authed call counts as a heartbeat.
class DeviceAuth
{
    public function handle(Request $r, Closure $next)
    {
        $machine = DB::table('machines')->where('api_token_hash', hash('sha256', (string) $r->bearerToken()))->first();
        abort_unless($machine, 401, 'Unknown device token');
        DB::table('machines')->where('id', $machine->id)->update(['last_seen_at' => now()]);
        $r->attributes->set('machine', $machine);

        return $next($r);
    }
}
