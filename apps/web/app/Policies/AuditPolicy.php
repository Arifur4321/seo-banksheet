<?php

namespace App\Policies;

use App\Models\Audit;
use App\Models\User;

/**
 * Tenant isolation for saved audits, checked here as well as in
 * `Audit::scopeVisibleTo` — the same belt-and-braces the project policy uses.
 */
class AuditPolicy
{
    public function before(User $user, string $ability): ?bool
    {
        return $user->isPlatformAdmin() ? true : null;
    }

    public function viewAny(User $user): bool
    {
        return $user->organization_id !== null;
    }

    public function view(User $user, Audit $audit): bool
    {
        return $user->organization_id !== null
            && $user->organization_id === $audit->organization_id;
    }

    public function create(User $user): bool
    {
        return $user->organization_id !== null;
    }

    public function delete(User $user, Audit $audit): bool
    {
        return $this->view($user, $audit);
    }
}
