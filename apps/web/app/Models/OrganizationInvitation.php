<?php

namespace App\Models;

use App\Enums\Role;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class OrganizationInvitation extends Model
{
    use HasFactory;

    public const STATUS_PENDING = 'pending';

    public const STATUS_ACCEPTED = 'accepted';

    public const STATUS_REVOKED = 'revoked';

    public const STATUS_EXPIRED = 'expired';

    public const EXPIRY_DAYS = 14;

    protected $fillable = [
        'organization_id', 'inviter_user_id', 'email', 'role', 'token_hash',
        'status', 'expires_at', 'last_sent_at', 'accepted_at', 'accepted_by_user_id',
    ];

    /** The hash must never be serialized into a response or a log line. */
    protected $hidden = ['token_hash'];

    protected function casts(): array
    {
        return [
            'role' => Role::class,
            'expires_at' => 'datetime',
            'last_sent_at' => 'datetime',
            'accepted_at' => 'datetime',
        ];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function inviter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'inviter_user_id');
    }

    /** @return array{0: string, 1: string} [rawToken, sha256Hash] */
    public static function newToken(): array
    {
        $raw = Str::random(64);

        return [$raw, hash('sha256', $raw)];
    }

    public static function hashToken(string $raw): string
    {
        return hash('sha256', $raw);
    }

    public function isPending(): bool
    {
        return $this->status === self::STATUS_PENDING;
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function isActionable(): bool
    {
        return $this->isPending() && ! $this->isExpired() && $this->token_hash !== null;
    }

    public function scopePendingActive(Builder $query): void
    {
        $query->where('status', self::STATUS_PENDING)
            ->where(fn (Builder $q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()));
    }
}
