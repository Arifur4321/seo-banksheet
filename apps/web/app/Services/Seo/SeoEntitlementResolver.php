<?php

namespace App\Services\Seo;

use App\Models\Organization;
use App\Models\PlanEntitlement;

/**
 * The single authority on "what is this organization allowed to do".
 *
 * Resolution order for a limit:
 *   1. an organization-specific override row  (plan_entitlements.organization_id set)
 *   2. a plan-wide row                        (plan_entitlements.organization_id null)
 *   3. config/seo.php                         (the seed/fallback)
 *
 * A null value means unlimited at every level. Controllers and views must ask
 * this class rather than testing plan names — that is what keeps plan changes
 * from turning into a codebase-wide search-and-replace.
 */
class SeoEntitlementResolver
{
    /** @var array<string, array<string, int|null>> */
    private array $cache = [];

    public function __construct(private readonly SeoPlanCatalog $catalog) {}

    public function planKey(Organization $organization): string
    {
        return $this->catalog->resolveKey($organization->plan);
    }

    public function planLabel(Organization $organization): string
    {
        return $this->catalog->label($this->planKey($organization));
    }

    /** @return array<string, int|null> */
    public function limits(Organization $organization): array
    {
        $cacheKey = $organization->id.':'.$this->planKey($organization);

        if (isset($this->cache[$cacheKey])) {
            return $this->cache[$cacheKey];
        }

        $plan = $this->planKey($organization);
        $limits = $this->catalog->limits($plan);

        $rows = PlanEntitlement::query()
            ->where('plan', $plan)
            ->where(fn ($q) => $q->whereNull('organization_id')->orWhere('organization_id', $organization->id))
            // Organization overrides are applied last so they win.
            ->orderByRaw('CASE WHEN organization_id IS NULL THEN 0 ELSE 1 END')
            ->get(['key', 'value']);

        foreach ($rows as $row) {
            $limits[$row->key] = $row->value;
        }

        return $this->cache[$cacheKey] = $limits;
    }

    /** Null = unlimited. */
    public function limit(Organization $organization, string $key): ?int
    {
        $limits = $this->limits($organization);

        if (! array_key_exists($key, $limits)) {
            return 0; // unknown capability: deny rather than silently allow
        }

        $value = $limits[$key];

        return $value === null ? null : (int) $value;
    }

    public function isUnlimited(Organization $organization, string $key): bool
    {
        return $this->limit($organization, $key) === null;
    }

    public function hasFeature(Organization $organization, string $feature): bool
    {
        return in_array($feature, $this->catalog->features($this->planKey($organization)), true);
    }

    public function forgetCache(): void
    {
        $this->cache = [];
    }
}
