<?php

namespace App\Services\Team;

use App\Enums\Role;
use App\Models\Organization;
use App\Models\PlanEntitlement;
use App\Models\User;
use App\Services\Seo\SeoPlanCatalog;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Creates an organization and makes the given user its Owner, in one
 * transaction. Registration and the "create workspace" screen both go through
 * here so the invariants hold in every path.
 */
class OrganizationProvisioner
{
    public function __construct(
        private readonly SeoPlanCatalog $catalog,
        private readonly ActivityLogger $activity,
    ) {}

    public function createForOwner(User $user, string $name): Organization
    {
        return DB::transaction(function () use ($user, $name): Organization {
            $organization = Organization::create([
                'name' => trim($name) !== '' ? trim($name) : $user->name."'s workspace",
                'slug' => $this->uniqueSlug($name !== '' ? $name : $user->name),
                'plan' => $this->catalog->defaultKey(),
                'subscription_status' => 'inactive',
                'usage_period_started_at' => now()->startOfMonth(),
            ]);

            $user->forceFill([
                'organization_id' => $organization->id,
                'role' => Role::Owner,
            ])->save();

            $organization->forceFill(['owner_user_id' => $user->id])->save();

            $this->activity->log($user->refresh(), 'organization.created', $organization, ['name' => $organization->name]);

            return $organization;
        });
    }

    /** Seeds plan-wide entitlement rows from config so limits are DB-tunable. */
    public function seedPlanEntitlements(): int
    {
        $written = 0;

        foreach ($this->catalog->all() as $plan => $definition) {
            foreach ((array) ($definition['limits'] ?? []) as $key => $value) {
                PlanEntitlement::updateOrCreate(
                    ['plan' => $plan, 'organization_id' => null, 'key' => $key],
                    ['value' => $value],
                );
                $written++;
            }
        }

        return $written;
    }

    private function uniqueSlug(string $name): string
    {
        $base = Str::slug($name) ?: 'workspace';
        $slug = $base;
        $i = 2;

        while (Organization::withTrashed()->where('slug', $slug)->exists()) {
            $slug = $base.'-'.$i++;
        }

        return $slug;
    }
}
