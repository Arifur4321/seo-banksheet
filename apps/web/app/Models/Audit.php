<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A saved audit: scores and rule outcomes, never page content.
 *
 * There is deliberately no `evidence`, `findings_text` or `raw` attribute. The
 * absence is the feature — see `docs/PRIVACY_AND_PERMISSIONS.md`.
 */
class Audit extends Model
{
    protected $fillable = [
        'organization_id', 'project_id', 'user_id',
        'url', 'url_hash', 'host',
        'schema_version', 'ruleset_version', 'scoring_version',
        'overall_score', 'category_scores', 'severity_counts', 'status_counts',
        'rule_outcomes', 'total_rules', 'analyzed_at',
    ];

    protected function casts(): array
    {
        return [
            'category_scores' => 'array',
            'severity_counts' => 'array',
            'status_counts' => 'array',
            'rule_outcomes' => 'array',
            'overall_score' => 'integer',
            'total_rules' => 'integer',
            'analyzed_at' => 'datetime',
        ];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * Tenant isolation. Every audit query goes through here, and the policy
     * checks the same thing again — one of the two being forgotten should not
     * be enough to leak another organization's data.
     */
    public function scopeVisibleTo(Builder $query, User $user): void
    {
        if ($user->isPlatformAdmin()) {
            return;
        }

        $query->where('organization_id', $user->organization_id ?? 0);
    }

    /** Audits older than the plan's retention window. */
    public function scopeOlderThanDays(Builder $query, int $days): void
    {
        $query->where('analyzed_at', '<', now()->subDays($days));
    }
}
