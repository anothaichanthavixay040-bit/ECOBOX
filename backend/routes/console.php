<?php

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

// Registers a station (or rotates its token). The token is shown once: paste it into the ESP32 firmware.
Artisan::command('ecobox:machine {code} {location?}', function (string $code, ?string $location = null) {
    $token = Str::random(40);
    $row = ['api_token_hash' => hash('sha256', $token), 'updated_at' => now()] + array_filter(['location' => $location]);
    DB::table('machines')->where('code', $code)->update($row)
        || DB::table('machines')->insert($row + ['code' => $code, 'location' => $code, 'created_at' => now()]);
    $this->info("Machine $code ready. Device token (shown once):");
    $this->line($token);
})->purpose('Register an ECOBOX machine and print its device token');

// Creates or resets an admin login for the dashboard.
Artisan::command('ecobox:admin {email}', function (string $email) {
    $password = $this->secret('Password');
    DB::table('users')->updateOrInsert(['email' => $email], [
        'name' => Str::before($email, '@'), 'password' => bcrypt($password), 'updated_at' => now(), 'created_at' => now(),
    ]);
    $this->info("Admin $email saved.");
})->purpose('Create or reset a dashboard admin user');
