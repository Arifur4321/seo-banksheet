<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class OauthRefreshToken extends Model
{
    protected $fillable = ['oauth_access_token_id', 'token_hash', 'expires_at', 'revoked_at', 'rotated_to_id'];

    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'revoked_at' => 'datetime',
        ];
    }

    public function accessToken(): BelongsTo
    {
        return $this->belongsTo(OauthAccessToken::class, 'oauth_access_token_id');
    }

    public function isUsable(): bool
    {
        return $this->revoked_at === null && $this->rotated_to_id === null && $this->expires_at->isFuture();
    }

    /**
     * True when this token was already exchanged.
     *
     * Presenting one of these is the canonical signal that a refresh token
     * leaked: the legitimate client has moved on to its successor, so whoever
     * is presenting the old one is not the legitimate client — or is, and the
     * attacker got there first. Either way the safe response is to revoke the
     * whole chain and make both parties sign in again.
     */
    public function wasAlreadyRotated(): bool
    {
        return $this->rotated_to_id !== null;
    }
}
