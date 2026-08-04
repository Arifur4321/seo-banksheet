<?php

namespace App\Enums;

/**
 * Organization roles. Mirrors BankSheet Pro's owner / company_admin / member
 * ladder using the vocabulary of this product.
 *
 *  Owner  — full control, including billing and organization deletion.
 *  Admin  — projects, audits, crawls and member management (Members only).
 *  Member — uses SEO features; no billing, no privileged settings.
 */
enum Role: string
{
    case Owner = 'owner';
    case Admin = 'admin';
    case Member = 'member';

    public function label(): string
    {
        return match ($this) {
            self::Owner => __('Owner'),
            self::Admin => __('Admin'),
            self::Member => __('Member'),
        };
    }

    /** Roles this role may grant when inviting someone. */
    public function invitableRoles(): array
    {
        return match ($this) {
            self::Owner => [self::Admin, self::Member],
            self::Admin => [self::Member],
            self::Member => [],
        };
    }

    public function canManageMembers(): bool
    {
        return $this !== self::Member;
    }

    public function canManageBilling(): bool
    {
        return $this === self::Owner;
    }

    /** Projects, audits and crawls are usable by everyone in the org. */
    public function canManageProjects(): bool
    {
        return true;
    }

    public function atLeast(self $other): bool
    {
        $rank = [self::Member->value => 0, self::Admin->value => 1, self::Owner->value => 2];

        return $rank[$this->value] >= $rank[$other->value];
    }
}
