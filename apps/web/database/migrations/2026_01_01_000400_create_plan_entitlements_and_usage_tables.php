<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Limits live in the database so they can be tuned per plan — or overridden for
 * a single organization — without a deploy. config/seo.php seeds these rows and
 * remains the fallback when a row is absent.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('plan_entitlements', function (Blueprint $table): void {
            $table->id();
            $table->string('plan', 32);
            // Null = the plan-wide default. Set = an override for one tenant.
            $table->foreignId('organization_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('key', 64);
            // Null value = unlimited.
            $table->unsignedBigInteger('value')->nullable();
            $table->timestamps();

            $table->unique(['plan', 'organization_id', 'key'], 'plan_entitlements_unique');
            $table->index(['organization_id', 'key']);
        });

        Schema::create('usage_counters', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->string('key', 64);
            // First day of the usage period this counter belongs to.
            $table->date('period_start');
            $table->unsignedBigInteger('used')->default(0);
            $table->timestamps();

            $table->unique(['organization_id', 'key', 'period_start'], 'usage_counters_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('usage_counters');
        Schema::dropIfExists('plan_entitlements');
    }
};
