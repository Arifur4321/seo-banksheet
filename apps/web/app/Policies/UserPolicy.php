<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\User;

/**
 * Acts on a *member* of an organization. Laravel resolves a policy from the
 * class of the model passed to can(), so member-management abilities must live
 * here rather than on OrganizationPolicy.
 */
class UserPolicy
{
    public function before(User $user, string $ability): ?bool
    {
        // Platform admins may support any tenant, but must still never be able
        // to remove an Owner — that invariant is absolute.
        return null;
    }

    public function removeMember(User $actor, User $target): bool
    {
        if (! $this->sameOrganization($actor, $target)) {
            return false;
        }

        // The Owner is never removable through team management, and nobody
        // removes themselves here.
        if ($target->isOwner() || $target->id === $actor->id) {
            return false;
        }

        if ($actor->isPlatformAdmin()) {
            return true;
        }

        return match ($actor->role) {
            Role::Owner => true,
            Role::Admin => $target->role === Role::Member,
            Role::Member => false,
        };
    }

    public function changeRole(User $actor, User $target): bool
    {
        if (! $this->sameOrganization($actor, $target)) {
            return false;
        }

        // Ownership transfer is a separate, deliberate flow — never a role edit.
        if ($target->isOwner() || $target->id === $actor->id) {
            return false;
        }

        return $actor->isPlatformAdmin() || $actor->role === Role::Owner;
    }

    private function sameOrganization(User $actor, User $target): bool
    {
        if ($actor->isPlatformAdmin()) {
            return $target->organization_id !== null;
        }

        return $actor->organization_id !== null
            && $actor->organization_id === $target->organization_id;
    }
}
