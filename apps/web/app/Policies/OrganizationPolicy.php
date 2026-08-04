<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\Organization;
use App\Models\User;

class OrganizationPolicy
{
    public function before(User $user, string $ability): ?bool
    {
        return $user->isPlatformAdmin() ? true : null;
    }

    public function view(User $user, Organization $organization): bool
    {
        return $user->belongsToOrganization($organization);
    }

    public function update(User $user, Organization $organization): bool
    {
        return $this->view($user, $organization) && $user->role->canManageMembers();
    }

    public function manageMembers(User $user, Organization $organization): bool
    {
        return $this->view($user, $organization) && $user->role->canManageMembers();
    }

    public function manageBilling(User $user, Organization $organization): bool
    {
        return $this->view($user, $organization) && $user->role->canManageBilling();
    }

    public function delete(User $user, Organization $organization): bool
    {
        return $this->view($user, $organization) && $user->role === Role::Owner;
    }

    /** Whether $user may grant $role, and act on a member who holds it. */
    public function grantRole(User $user, Organization $organization, Role $role): bool
    {
        return $this->manageMembers($user, $organization) && $user->canInviteRole($role);
    }
}
