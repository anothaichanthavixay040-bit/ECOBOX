<?php

use Illuminate\Support\Facades\Route;

// Public: locations, live compartment space, Lao/English instructions (handover Phase 3).
Route::get('/', fn () => response()->file(resource_path('public.html')));

// Browser shows its native login prompt; same credentials then flow to /api/dashboard/summary.
Route::get('/dashboard', fn () => response()->file(resource_path('dashboard.html')))->middleware('auth.basic');
