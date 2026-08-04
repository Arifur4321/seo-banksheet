<?php

namespace App\Services\Seo;

use App\Models\Audit;
use App\Models\Organization;
use App\Models\Project;
use App\Models\User;
use App\Support\Url;
use Illuminate\Support\Carbon;

/**
 * Stores a saved audit against an organization, inside its plan limits.
 *
 * The quota is a *resource* limit counted live from the audits table rather
 * than a metered counter, because deleting an audit should give the allowance
 * back — a user who tidies up should not stay locked out until the period rolls
 * over.
 */
class AuditStorageService
{
    public function __construct(
        private readonly SeoUsageService $usage,
        private readonly SeoEntitlementResolver $entitlements,
        private readonly AuditPayloadValidator $validator,
    ) {}

    /**
     * @param  array<mixed>  $payload  Already shape-validated by the form request
     *                                 and allow-list-checked by the validator.
     *
     * @throws QuotaExceededException
     */
    public function store(User $user, Organization $organization, array $payload): Audit
    {
        $this->validator->assertMinimal($payload);

        $url = (string) $payload['url'];
        $normalized = Url::normalizeOrigin($url) === '' ? $url : $url;

        return $this->usage->reserveResource(
            $organization,
            'saved_audits',
            fn (): int => Audit::query()->where('organization_id', $organization->id)->count(),
            fn (): Audit => Audit::create([
                'organization_id' => $organization->id,
                'project_id' => $this->matchProject($organization, $url)?->id,
                'user_id' => $user->id,
                'url' => mb_substr($url, 0, 2048),
                'url_hash' => hash('sha256', $normalized),
                'host' => mb_substr($this->hostOf($url), 0, 255),
                'schema_version' => (string) $payload['schema_version'],
                'ruleset_version' => (string) $payload['ruleset_version'],
                'scoring_version' => (string) $payload['scoring_version'],
                'overall_score' => (int) $payload['score']['overall'],
                'category_scores' => $payload['score']['categories'],
                'severity_counts' => $payload['score']['counts'],
                'status_counts' => $payload['score']['status_counts'],
                'rule_outcomes' => $payload['rules'],
                'total_rules' => (int) $payload['score']['total_rules'],
                'analyzed_at' => Carbon::parse((string) $payload['analyzed_at']),
            ]),
        );
    }

    /**
     * Attach the audit to a project when the host matches one the organization
     * already tracks. Best-effort: an unmatched audit is still saved.
     */
    private function matchProject(Organization $organization, string $url): ?Project
    {
        $host = $this->hostOf($url);

        if ($host === '') {
            return null;
        }

        $bare = preg_replace('/^www\./', '', $host) ?? $host;

        return Project::query()
            ->where('organization_id', $organization->id)
            ->whereIn('host', array_unique([$host, $bare, 'www.'.$bare]))
            ->first();
    }

    private function hostOf(string $url): string
    {
        $host = parse_url($url, PHP_URL_HOST);

        return is_string($host) ? mb_strtolower($host) : '';
    }

    /** Retention: audits beyond the plan's history window are no longer shown. */
    public function retentionDays(Organization $organization): ?int
    {
        return $this->entitlements->limit($organization, 'audit_history_days');
    }
}
