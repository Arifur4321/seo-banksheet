<?php

namespace App\Policies;

use App\Models\Project;
use App\Models\User;

/**
 * Tenant isolation is enforced here as well as in scopeVisibleTo, so a
 * hand-crafted request with another organization's project id is refused even
 * if a query is ever written without the scope.
 */
class ProjectPolicy
{
    public function before(User $user, string $ability): ?bool
    {
        return $user->isPlatformAdmin() ? true : null;
    }

    public function viewAny(User $user): bool
    {
        return $user->organization_id !== null;
    }

    public function view(User $user, Project $project): bool
    {
        return $user->organization_id !== null
            && $user->organization_id === $project->organization_id;
    }

    public function create(User $user): bool
    {
        return $user->organization_id !== null;
    }

    public function update(User $user, Project $project): bool
    {
        return $this->view($user, $project);
    }

    public function delete(User $user, Project $project): bool
    {
        // Members may create and audit; removing a project is a management act.
        return $this->view($user, $project) && $user->role->canManageMembers();
    }

    public function verify(User $user, Project $project): bool
    {
        return $this->view($user, $project);
    }
}
