<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('projects', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('created_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('name');
            // Normalized origin, e.g. "https://banksheet.pro" — no path, no
            // trailing slash, lowercased host.
            $table->string('site_url', 512);
            $table->string('host', 255)->index();
            $table->boolean('is_verified')->default(false);
            $table->timestamp('verified_at')->nullable();
            $table->string('verification_method', 32)->nullable();
            $table->timestamps();
            $table->softDeletes();

            // Tenant-scoped uniqueness: the same host may exist in different
            // organizations, never twice inside one.
            $table->unique(['organization_id', 'host']);
        });

        Schema::create('site_verifications', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            // dns_txt | html_file | meta_tag | search_console
            $table->string('method', 32);
            $table->string('token', 128);
            $table->string('status', 32)->default('pending');
            $table->timestamp('verified_at')->nullable();
            $table->timestamp('last_checked_at')->nullable();
            $table->text('last_error')->nullable();
            $table->unsignedInteger('attempts')->default(0);
            $table->timestamps();

            $table->index(['project_id', 'method']);
            $table->unique(['project_id', 'method', 'token']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('site_verifications');
        Schema::dropIfExists('projects');
    }
};
