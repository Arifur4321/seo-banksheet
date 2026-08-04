<?php

namespace App\Services\OAuth;

use App\Models\OauthAccessToken;
use App\Models\OauthAuthCode;
use App\Models\OauthClient;
use App\Models\OauthRefreshToken;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Issues, refreshes, resolves and revokes tokens.
 *
 * Tokens are opaque random strings, not JWTs. A JWT here would put claims on
 * the client's side of the trust boundary and make revocation a cache-invalidation
 * problem; an opaque token is a database lookup, and revocation is immediate.
 *
 * Only SHA-256 hashes are stored. SHA-256 rather than bcrypt is correct for
 * this specific case: the input is 64 characters of full-entropy randomness, so
 * there is no dictionary to attack and nothing for a slow hash to buy — while a
 * slow hash on every API request would be a real cost.
 */
class TokenService
{
    private const ACCESS_PREFIX = 'bsa_at_';

    private const REFRESH_PREFIX = 'bsa_rt_';

    /**
     * @return array{access_token: string, refresh_token: string, token_type: string, expires_in: int, scope: string}
     */
    public function issueForCode(OauthAuthCode $code): array
    {
        return DB::transaction(function () use ($code): array {
            $accessToken = self::ACCESS_PREFIX.Str::random(64);
            $refreshToken = self::REFRESH_PREFIX.Str::random(64);

            $access = OauthAccessToken::create([
                'user_id' => $code->user_id,
                'oauth_client_id' => $code->oauth_client_id,
                'token_hash' => hash('sha256', $accessToken),
                'scopes' => $code->scopes,
                'expires_at' => now()->addMinutes($this->accessTtlMinutes()),
            ]);

            OauthRefreshToken::create([
                'oauth_access_token_id' => $access->id,
                'token_hash' => hash('sha256', $refreshToken),
                'expires_at' => now()->addDays($this->refreshTtlDays()),
            ]);

            return $this->response($accessToken, $refreshToken, $access);
        });
    }

    /**
     * Exchange a refresh token for a new pair, rotating it.
     *
     * Rotation means a refresh token is good exactly once. If one is presented
     * twice, the second presentation is treated as a compromise: the entire
     * chain is revoked and both the real client and the attacker are forced to
     * re-authorize. That is deliberately disruptive — a user re-authorizing is
     * a smaller harm than an attacker holding a renewable session.
     *
     * @return array{access_token: string, refresh_token: string, token_type: string, expires_in: int, scope: string}
     *
     * @throws OAuthException
     */
    public function refresh(string $presented, OauthClient $client): array
    {
        // As in AuthorizationCodeService::redeem — the chain revocation must
        // outlive the transaction, or throwing rolls it straight back and the
        // stolen session survives.
        $compromised = null;

        $result = DB::transaction(function () use ($presented, $client, &$compromised): ?array {
            $existing = OauthRefreshToken::query()
                ->where('token_hash', hash('sha256', $presented))
                ->lockForUpdate()
                ->first();

            if ($existing === null) {
                throw OAuthException::invalidGrant();
            }

            $access = $existing->accessToken;

            if ($access === null || $access->oauth_client_id !== $client->id) {
                throw OAuthException::invalidGrant();
            }

            if ($existing->wasAlreadyRotated()) {
                $compromised = $existing->id;

                return null;
            }

            if ($existing->revoked_at !== null || $existing->expires_at->isPast()) {
                throw OAuthException::invalidGrant();
            }

            $newAccessToken = self::ACCESS_PREFIX.Str::random(64);
            $newRefreshToken = self::REFRESH_PREFIX.Str::random(64);

            $newAccess = OauthAccessToken::create([
                'user_id' => $access->user_id,
                'oauth_client_id' => $access->oauth_client_id,
                'token_hash' => hash('sha256', $newAccessToken),
                'scopes' => $access->scopes,
                'expires_at' => now()->addMinutes($this->accessTtlMinutes()),
            ]);

            $newRefresh = OauthRefreshToken::create([
                'oauth_access_token_id' => $newAccess->id,
                'token_hash' => hash('sha256', $newRefreshToken),
                'expires_at' => now()->addDays($this->refreshTtlDays()),
            ]);

            // The old access token dies with its refresh token: a rotated pair
            // should not leave a still-valid access token behind it.
            $access->forceFill(['revoked_at' => now()])->save();
            $existing->forceFill(['rotated_to_id' => $newRefresh->id, 'revoked_at' => now()])->save();

            return $this->response($newAccessToken, $newRefreshToken, $newAccess);
        });

        if ($compromised !== null) {
            $token = OauthRefreshToken::find($compromised);

            if ($token !== null) {
                $this->revokeChain($token);
            }

            throw OAuthException::invalidGrant('This refresh token was already used. The session has been revoked; please sign in again.');
        }

        if ($result === null) {
            throw OAuthException::invalidGrant();
        }

        return $result;
    }

    /** Resolve a bearer token, or null. Touches last_used_at at most once a minute. */
    public function resolveAccessToken(string $presented): ?OauthAccessToken
    {
        $token = OauthAccessToken::query()
            ->where('token_hash', hash('sha256', $presented))
            ->first();

        if ($token === null || ! $token->isUsable()) {
            return null;
        }

        // Throttled so a busy client does not turn every read into a write.
        if ($token->last_used_at === null || $token->last_used_at->diffInSeconds(now()) > 60) {
            $token->forceFill(['last_used_at' => now()])->saveQuietly();
        }

        return $token;
    }

    /**
     * Revoke a presented token, whichever kind it is.
     *
     * RFC 7009 says revocation is idempotent and an unknown token is still a
     * success — otherwise the endpoint becomes an oracle for guessing tokens.
     */
    public function revoke(string $presented): void
    {
        $hash = hash('sha256', $presented);

        $access = OauthAccessToken::query()->where('token_hash', $hash)->first();

        if ($access !== null) {
            $this->revokeAccessToken($access);

            return;
        }

        $refresh = OauthRefreshToken::query()->where('token_hash', $hash)->first();

        if ($refresh !== null && $refresh->accessToken !== null) {
            $this->revokeAccessToken($refresh->accessToken);
        }
    }

    /** Sign out everywhere: used by account deletion and "revoke all sessions". */
    public function revokeAllForUser(int $userId): void
    {
        OauthAccessToken::query()
            ->where('user_id', $userId)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);

        OauthRefreshToken::query()
            ->whereIn('oauth_access_token_id', OauthAccessToken::query()->where('user_id', $userId)->select('id'))
            ->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
    }

    private function revokeAccessToken(OauthAccessToken $access): void
    {
        $access->forceFill(['revoked_at' => now()])->save();

        OauthRefreshToken::query()
            ->where('oauth_access_token_id', $access->id)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
    }

    /** Walk a rotation chain to its end and revoke every link. */
    private function revokeChain(OauthRefreshToken $token): void
    {
        $seen = 0;
        $current = $token;

        while ($current !== null && $seen < 100) {
            if ($current->accessToken !== null) {
                $this->revokeAccessToken($current->accessToken);
            }

            $current->forceFill(['revoked_at' => now()])->save();
            $current = $current->rotated_to_id === null ? null : OauthRefreshToken::find($current->rotated_to_id);
            $seen++;
        }
    }

    /**
     * @return array{access_token: string, refresh_token: string, token_type: string, expires_in: int, scope: string}
     */
    private function response(string $accessToken, string $refreshToken, OauthAccessToken $access): array
    {
        return [
            'access_token' => $accessToken,
            'refresh_token' => $refreshToken,
            'token_type' => 'Bearer',
            'expires_in' => $this->accessTtlMinutes() * 60,
            'scope' => implode(' ', $access->scopes),
        ];
    }

    private function accessTtlMinutes(): int
    {
        return max(1, (int) config('seo.extension.access_token_ttl_minutes', 30));
    }

    private function refreshTtlDays(): int
    {
        return max(1, (int) config('seo.extension.refresh_token_ttl_days', 30));
    }
}
