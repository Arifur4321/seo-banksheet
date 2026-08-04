<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A short-lived, single-use authorization code.
 *
 * Only the SHA-256 hash is stored. The code itself exists for the duration of
 * one redirect and is never written down.
 */
class OauthAuthCode extends Model
{
    protected $fillable = [
        'user_id', 'oauth_client_id', 'code_hash', 'code_challenge',
        'code_challenge_method', 'redirect_uri', 'scopes', 'expires_at', 'used_at',
    ];

    protected function casts(): array
    {
        return [
            'scopes' => 'array',
            'expires_at' => 'datetime',
            'used_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(OauthClient::class, 'oauth_client_id');
    }

    public function isExpired(): bool
    {
        return $this->expires_at->isPast();
    }

    public function isUsed(): bool
    {
        return $this->used_at !== null;
    }
}
