<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Saved audits.
 *
 * The shape of this table *is* the privacy promise. It has columns for scores,
 * counts and per-rule outcomes, and it has no column for evidence, explanation,
 * recommendation or any page-derived text — because there is nowhere to put
 * such data, uploading it cannot silently start working later.
 *
 * `rule_outcomes` holds one entry per rule: id, category, severity, status.
 * That is a measurement, not content: it says "meta.title.length failed", never
 * what the title said.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('audits', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            // Attached when the audited host matches a project in the same
            // organization. Nullable because a user may audit any page.
            $table->foreignId('project_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();

            $table->string('url', 2048);
            // SHA-256 of the normalized URL. Indexing a 2048-char column is not
            // portable; this gives exact-match lookup and history grouping.
            $table->char('url_hash', 64);
            $table->string('host', 255);

            $table->string('schema_version', 16);
            $table->string('ruleset_version', 16);
            $table->string('scoring_version', 16);

            $table->unsignedTinyInteger('overall_score');
            $table->json('category_scores');
            $table->json('severity_counts');
            $table->json('status_counts');
            // [{ id, category, severity, status }] — outcomes only, never text.
            $table->json('rule_outcomes');
            $table->unsignedSmallInteger('total_rules');

            $table->timestamp('analyzed_at');
            $table->timestamps();

            // History for one page, newest first.
            $table->index(['organization_id', 'url_hash', 'analyzed_at']);
            // "How is this site trending" across all its pages.
            $table->index(['organization_id', 'host', 'analyzed_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audits');
    }
};
