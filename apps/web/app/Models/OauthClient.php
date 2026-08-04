<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A registered OAuth client. In v1 there is exactly one: the browser extension.
 *
 * It is a *public* client — it ships to users' machines and therefore holds no
 * secret. What binds an authorization code to the instance that asked for it is
 * PKCE, not a shared secret.
 */
class OauthClient extends Model
{
    protected $fillable = ['client_id', 'name', 'redirect_uris', 'scopes', 'is_first_party', 'is_revoked'];

    protected function casts(): array
    {
        return [
            'redirect_uris' => 'array',
            'scopes' => 'array',
            'is_first_party' => 'boolean',
            'is_revoked' => 'boolean',
        ];
    }

    public function accessTokens(): HasMany
    {
        return $this->hasMany(OauthAccessToken::class);
    }

    /**
     * Exact match only.
     *
     * Prefix or wildcard matching on redirect URIs is how open redirects turn
     * into account takeover: an attacker registers a path under an allowed
     * prefix and the authorization code is delivered to them. The comparison is
     * also timing-safe, which costs nothing here.
     */
    public function allowsRedirectUri(string $candidate): bool
    {
        foreach ($this->redirect_uris as $allowed) {
            if (is_string($allowed) && hash_equals($allowed, $candidate)) {
                return true;
            }
        }

        return false;
    }

    /** @param  array<int, string>  $requested */
    public function allowsScopes(array $requested): bool
    {
        return array_diff($requested, $this->scopes) === [];
    }
}
