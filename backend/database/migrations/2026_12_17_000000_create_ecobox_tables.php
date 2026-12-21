<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Material streams are fixed (handover §3), so an enum column replaces the `materials` table.
        $materials = ['cardboard', 'plastic', 'tape'];

        Schema::create('machines', function (Blueprint $t) {
            $t->id();
            $t->string('code')->unique();
            $t->string('location');
            $t->char('api_token_hash', 64)->unique(); // sha256 of the device token; plain token never stored
            $t->timestamp('last_seen_at')->nullable();
            $t->timestamps();
        });

        Schema::create('collections', function (Blueprint $t) {
            $t->id();
            $t->foreignId('machine_id')->constrained();
            $t->foreignId('user_id')->nullable()->constrained(); // null = guest mode
            $t->uuid('event_id'); // device-generated; makes retries after network loss idempotent
            $t->timestamp('collected_at')->index();
            $t->timestamps();
            $t->unique(['machine_id', 'event_id']);
        });

        Schema::create('collection_details', function (Blueprint $t) use ($materials) {
            $t->id();
            $t->foreignId('collection_id')->constrained()->cascadeOnDelete();
            $t->enum('material', $materials);
            $t->decimal('weight_kg', 8, 3);
        });

        // Raw sensor telemetry, kept apart from confirmed collection records (handover §9).
        Schema::create('machine_readings', function (Blueprint $t) use ($materials) {
            $t->id();
            $t->foreignId('machine_id')->constrained();
            $t->enum('compartment', $materials);
            $t->decimal('weight_kg', 8, 3);
            $t->unsignedTinyInteger('fill_level'); // 0–100 %
            $t->timestamp('recorded_at');
            $t->index(['machine_id', 'compartment', 'id']);
        });

        Schema::create('partners', function (Blueprint $t) {
            $t->id();
            $t->string('name');
            $t->string('contact')->nullable();
            $t->text('acceptance_notes')->nullable();
            $t->timestamps();
        });

        Schema::create('transfers', function (Blueprint $t) use ($materials) {
            $t->id();
            $t->foreignId('machine_id')->constrained();
            $t->foreignId('partner_id')->constrained();
            $t->enum('material', $materials);
            $t->decimal('weight_kg', 8, 3);
            $t->enum('status', ['pending', 'confirmed'])->default('pending');
            $t->decimal('confirmed_kg', 8, 3)->nullable(); // what the partner says it actually processed
            $t->timestamp('transferred_at');
            $t->timestamp('confirmed_at')->nullable();
            $t->timestamps();
        });

        Schema::create('box_inspections', function (Blueprint $t) {
            $t->id();
            $t->foreignId('machine_id')->constrained();
            $t->unsignedInteger('boxes_inspected');
            $t->unsignedInteger('boxes_reused');
            $t->timestamp('inspected_at');
            $t->timestamps();
        });
    }

    public function down(): void
    {
        foreach (['box_inspections', 'transfers', 'partners', 'machine_readings', 'collection_details', 'collections', 'machines'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
