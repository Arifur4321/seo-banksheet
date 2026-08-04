<?php

namespace App\Models;

use App\Enums\Role;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

class User extends Authenticatable implements MustVerifyEmail
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    protected $fillable = [
        'organization_id', 'name', 'email', 'password', 'role',
        'is_platform_admin', 'locale', 'email_verified_at',
    ];

    protected $hidden = ['password', 'remember_token'];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_platform_admin' => 'boolean',
            'role' => Role::class,
        ];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function isPlatformAdmin(): bool
    {
        return (bool) $this->is_platform_admin;
    }

    public function isOwner(): bool
    {
        return $this->role === Role::Owner;
    }

    public function belongsToOrganization(?Organization $organization): bool
    {
        return $organization !== null
            && $this->organization_id !== null
            && $this->organization_id === $organization->id;
    }

    /**
     * Roles this user may grant. Platform admins inherit Owner's set for
     * support purposes; everyone else is bounded by their own role.
     */
    public function invitableRoles(): array
    {
        if ($this->isPlatformAdmin()) {
            return Role::Owner->invitableRoles();
        }

        return $this->organization_id === null ? [] : $this->role->invitableRoles();
    }

    public function canInviteRole(Role $role): bool
    {
        return in_array($role, $this->invitableRoles(), true);
    }
}
