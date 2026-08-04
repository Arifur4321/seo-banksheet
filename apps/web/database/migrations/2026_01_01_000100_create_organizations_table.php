<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The organization is the tenant AND the future billing customer, mirroring
 * BankSheet Pro's Company so a later SSO bridge maps 1:1 with no reshaping.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('organizations', function (Blueprint $table): void {
            $table->id();
            $table->string('name');
            $table->string('slug')->unique();
            $table->foreignId('owner_user_id')->nullable()->index();

            // Plan + billing. Stripe columns stay null until Slice 7 is configured.
            $table->string('plan', 32)->default('free');
            $table->string('subscription_status', 32)->default('inactive');
            $table->string('stripe_id')->nullable()->index();
            $table->timestamp('plan_synced_at')->nullable();

            // Usage window; counters roll over monthly.
            $table->timestamp('usage_period_started_at')->nullable();

            $table->timestamps();
            $table->softDeletes();
        });

        Schema::table('users', function (Blueprint $table): void {
            $table->foreign('organization_id')->references('id')->on('organizations')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->dropForeign(['organization_id']);
        });

        Schema::dropIfExists('organizations');
    }
};
