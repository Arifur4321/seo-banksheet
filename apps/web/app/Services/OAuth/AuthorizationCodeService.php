<?php

namespace App\Services\OAuth;

use App\Models\OauthAccessToken;
use App\Models\OauthAuthCode;
use App\Models\OauthClient;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Issues and redeems authorization codes.
 *
 * Every property that could be tampered with between issue and redemption is
 * bound into the stored row and re-checked on redemption: the client, the exact
 * redirect URI, and the PKCE challenge. A code is therefore only usable by the
 * same client, returning to the same place, holding the same verifier.
 */
class AuthorizationCodeService
{
    public function __construct(private readonly PkceService $pkce) {}

    /**
     * @param  array<int, string>  $scopes
     * @return string The plaintext code. Only its hash is persisted.
     */
    public function issue(
        User $user,
        OauthClient $client,
        string $redirectUri,
        string $codeChallenge,
        string $codeChallengeMethod,
        array $scopes,
    ): string {
        if (! $this->pkce->isSupportedMethod($codeChallengeMethod)) {
            throw OAuthException::invalidRequest('code_challenge_method must be S256.');
        }

        if (! $this->pkce->isValidChallenge($codeChallenge)) {
            throw OAuthException::invalidRequest('code_challenge is malformed.');
        }

        if (! $client->allowsRedirectUri($redirectUri)) {
            throw OAuthException::invalidRequest('redirect_uri is not registered for this client.');
        }

        if (! $client->allowsScopes($scopes)) {
            throw OAuthException::invalidScope();
        }

        $code = Str::random(64);

        OauthAuthCode::create([
            'user_id' => $user->id,
            'oauth_client_id' => $client->id,
            'code_hash' => hash('sha256', $code),
            'code_challenge' => $codeChallenge,
            'code_challenge_method' => $codeChallengeMethod,
            'redirect_uri' => $redirectUri,
            'scopes' => array_values($scopes),
            'expires_at' => now()->addSeconds((int) config('seo.extension.authorization_code_ttl_seconds', 120)),
        ]);

        return $code;
    }

    /**
     * Redeem a code, or explain why not.
     *
     * Locked and marked used inside one transaction, so two simultaneous
     * redemptions of the same code cannot both succeed.
     *
     * @throws OAuthException
     */
    public function redeem(string $code, OauthClient $client, string $redirectUri, string $verifier): OauthAuthCode
    {
        /**
         * Replay handling happens *after* the transaction commits, never inside
         * it. Revoking and then throwing from the same transaction rolls the
         * revocation back with the exception — the attacker gets an error
         * message and keeps their tokens. Found by the replay test, which is
         * exactly the kind of bug that only ever shows up under test.
         */
        $replayUserId = null;

        $record = DB::transaction(function () use ($code, $client, $redirectUri, $verifier, &$replayUserId): ?OauthAuthCode {
            $record = OauthAuthCode::query()
                ->where('code_hash', hash('sha256', $code))
                ->lockForUpdate()
                ->first();

            if ($record === null) {
                throw OAuthException::invalidGrant();
            }

            // A second redemption means either a replay or a stolen code that
            // beat the real client to it. Both are answered the same way:
            // everything this user holds for this client is revoked, so the
            // attacker's tokens die alongside the legitimate ones.
            if ($record->isUsed()) {
                $replayUserId = $record->user_id;

                return null;
            }

            if ($record->oauth_client_id !== $client->id) {
                throw OAuthException::invalidGrant();
            }

            if ($record->isExpired()) {
                throw OAuthException::invalidGrant();
            }

            if (! hash_equals($record->redirect_uri, $redirectUri)) {
                throw OAuthException::invalidGrant();
            }

            if (! $this->pkce->verify($verifier, $record->code_challenge, $record->code_challenge_method)) {
                throw OAuthException::invalidGrant();
            }

            $record->forceFill(['used_at' => now()])->save();

            return $record;
        });

        if ($replayUserId !== null) {
            $this->revokeEverythingFor($replayUserId, $client->id);

            throw OAuthException::invalidGrant('This authorization code was already used. All tokens for this client have been revoked.');
        }

        // Unreachable in practice — every other path either returns a record or
        // throws — but the compiler cannot know that.
        if ($record === null) {
            throw OAuthException::invalidGrant();
        }

        return $record;
    }

    /** Blanket revocation used when a replay is detected. */
    private function revokeEverythingFor(int $userId, int $clientId): void
    {
        OauthAccessToken::query()
            ->where('user_id', $userId)
            ->where('oauth_client_id', $clientId)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
    }

    /** Housekeeping for the scheduler: expired codes have no further use. */
    public function pruneExpired(): int
    {
        return OauthAuthCode::query()->where('expires_at', '<', now()->subDay())->delete();
    }
}
