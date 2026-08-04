<?php

namespace Tests\Feature\OAuth;

use App\Models\OauthAccessToken;
use App\Models\OauthAuthCode;
use App\Models\OauthClient;
use App\Models\OauthRefreshToken;
use App\Models\Organization;
use App\Models\User;
use App\Services\OAuth\PkceService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AuthorizationFlowTest extends TestCase
{
    use RefreshDatabase;

    private const REDIRECT = 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/';

    private const VERIFIER = 'Xy3kL9pQ2rT7vW1zA4bC6dE8fG0hJ5kM7nP9qR2sT4uV6wX8y';

    private function client(array $overrides = []): OauthClient
    {
        return OauthClient::create(array_merge([
            'client_id' => 'banksheet-seo-analyzer',
            'name' => 'BankSheet SEO Analyzer',
            'redirect_uris' => [self::REDIRECT],
            'scopes' => ['profile.read', 'audits.read', 'audits.write'],
            'is_first_party' => true,
            'is_revoked' => false,
        ], $overrides));
    }

    private function user(): User
    {
        $organization = Organization::factory()->create();

        return User::factory()->create([
            'organization_id' => $organization->id,
            'email_verified_at' => now(),
        ]);
    }

    private function challenge(): string
    {
        return app(PkceService::class)->challengeFor(self::VERIFIER);
    }

    /** @return array<string, string> */
    private function authorizeQuery(array $overrides = []): array
    {
        return array_merge([
            'client_id' => 'banksheet-seo-analyzer',
            'redirect_uri' => self::REDIRECT,
            'response_type' => 'code',
            'scope' => 'profile.read audits.write',
            'state' => 'opaque-state-value',
            'code_challenge' => $this->challenge(),
            'code_challenge_method' => 'S256',
        ], $overrides);
    }

    /** Drive the consent screen and return the issued code. */
    private function obtainCode(User $user, array $overrides = []): string
    {
        $query = $this->authorizeQuery($overrides);

        $response = $this->actingAs($user)->post(route('oauth.authorize.approve'), $query + ['action' => 'approve']);

        $response->assertRedirect();
        parse_str((string) parse_url($response->headers->get('Location'), PHP_URL_QUERY), $params);

        return (string) ($params['code'] ?? '');
    }

    // ── PKCE ────────────────────────────────────────────────────────────────

    public function test_pkce_challenge_matches_the_rfc_7636_example(): void
    {
        // RFC 7636 Appendix B: the canonical verifier/challenge pair.
        $this->assertSame(
            'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
            app(PkceService::class)->challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
        );
    }

    public function test_the_plain_challenge_method_is_rejected(): void
    {
        $pkce = app(PkceService::class);

        $this->assertFalse($pkce->isSupportedMethod('plain'));
        $this->assertFalse($pkce->isSupportedMethod('S1'));
        $this->assertFalse($pkce->isSupportedMethod(null));
        $this->assertTrue($pkce->isSupportedMethod('S256'));
    }

    public function test_a_verifier_outside_the_permitted_length_is_rejected(): void
    {
        $pkce = app(PkceService::class);

        $this->assertFalse($pkce->isValidVerifier(str_repeat('a', 42)));
        $this->assertTrue($pkce->isValidVerifier(str_repeat('a', 43)));
        $this->assertTrue($pkce->isValidVerifier(str_repeat('a', 128)));
        $this->assertFalse($pkce->isValidVerifier(str_repeat('a', 129)));
        $this->assertFalse($pkce->isValidVerifier('contains spaces and+slashes/'));
    }

    // ── the consent screen ──────────────────────────────────────────────────

    public function test_the_consent_screen_requires_authentication(): void
    {
        $this->client();

        $this->get(route('oauth.authorize', $this->authorizeQuery()))->assertRedirect(route('login'));
    }

    public function test_the_consent_screen_names_the_scopes_and_the_privacy_position(): void
    {
        $this->client();

        $this->actingAs($this->user())
            ->get(route('oauth.authorize', $this->authorizeQuery()))
            ->assertOk()
            ->assertSee('Save audit scores to your workspace')
            ->assertSee('never uploaded', false)
            ->assertSee('stays on your machine', false);
    }

    public function test_an_unregistered_redirect_uri_is_never_redirected_to(): void
    {
        $this->client();

        $response = $this->actingAs($this->user())
            ->get(route('oauth.authorize', $this->authorizeQuery(['redirect_uri' => 'https://evil.example/steal'])));

        // The whole point: an open redirect here would hand the code away.
        $response->assertOk();
        $response->assertSee('could not be verified');
        $response->assertDontSee('evil.example');
    }

    public function test_a_prefix_of_a_registered_redirect_uri_is_not_accepted(): void
    {
        $client = $this->client();

        $this->assertFalse($client->allowsRedirectUri(self::REDIRECT.'../evil'));
        $this->assertFalse($client->allowsRedirectUri(rtrim(self::REDIRECT, '/')));
        $this->assertTrue($client->allowsRedirectUri(self::REDIRECT));
    }

    public function test_a_missing_pkce_challenge_is_refused(): void
    {
        $this->client();

        $this->actingAs($this->user())
            ->get(route('oauth.authorize', $this->authorizeQuery(['code_challenge' => ''])))
            ->assertOk()
            ->assertSee('code challenge is missing or malformed');
    }

    public function test_a_plain_challenge_method_is_refused_at_the_consent_screen(): void
    {
        $this->client();

        $this->actingAs($this->user())
            ->get(route('oauth.authorize', $this->authorizeQuery(['code_challenge_method' => 'plain'])))
            ->assertOk()
            ->assertSee('requires PKCE with the S256');
    }

    public function test_declining_returns_access_denied_with_the_state(): void
    {
        $this->client();

        $response = $this->actingAs($this->user())
            ->post(route('oauth.authorize.approve'), $this->authorizeQuery() + ['action' => 'deny']);

        $response->assertRedirect();
        $location = (string) $response->headers->get('Location');

        $this->assertStringContainsString('error=access_denied', $location);
        $this->assertStringContainsString('state=opaque-state-value', $location);
        $this->assertDatabaseCount('oauth_auth_codes', 0);
    }

    public function test_approving_issues_a_code_and_echoes_the_state(): void
    {
        $this->client();
        $user = $this->user();

        $response = $this->actingAs($user)
            ->post(route('oauth.authorize.approve'), $this->authorizeQuery() + ['action' => 'approve']);

        $response->assertRedirect();
        $location = (string) $response->headers->get('Location');

        $this->assertStringStartsWith(self::REDIRECT, $location);
        $this->assertStringContainsString('state=opaque-state-value', $location);
        $this->assertDatabaseCount('oauth_auth_codes', 1);

        // Only the hash is stored; the code itself must not be recoverable.
        parse_str((string) parse_url($location, PHP_URL_QUERY), $params);
        $this->assertNotEmpty($params['code']);
        $this->assertDatabaseMissing('oauth_auth_codes', ['code_hash' => $params['code']]);
        $this->assertDatabaseHas('oauth_auth_codes', ['code_hash' => hash('sha256', $params['code'])]);
    }

    public function test_authorization_is_recorded_in_the_activity_log(): void
    {
        $this->client();
        $user = $this->user();

        $this->obtainCode($user);

        $this->assertDatabaseHas('activity_logs', ['user_id' => $user->id, 'action' => 'oauth.authorized']);
    }

    // ── the token endpoint ──────────────────────────────────────────────────

    public function test_a_code_exchanges_for_a_token_pair(): void
    {
        $this->client();
        $code = $this->obtainCode($this->user());

        $response = $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'authorization_code',
            'client_id' => 'banksheet-seo-analyzer',
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'redirect_uri' => self::REDIRECT,
        ]);

        $response->assertOk()
            ->assertJsonStructure(['access_token', 'refresh_token', 'token_type', 'expires_in', 'scope'])
            ->assertJsonPath('token_type', 'Bearer');

        // RFC 6749 §5.1: a cached token response is a token in a proxy.
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));

        // Neither token is stored in the clear.
        $this->assertDatabaseMissing('oauth_access_tokens', ['token_hash' => $response->json('access_token')]);
        $this->assertDatabaseHas('oauth_access_tokens', ['token_hash' => hash('sha256', $response->json('access_token'))]);
    }

    public function test_the_wrong_verifier_is_refused(): void
    {
        $this->client();
        $code = $this->obtainCode($this->user());

        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'authorization_code',
            'client_id' => 'banksheet-seo-analyzer',
            'code' => $code,
            'code_verifier' => str_repeat('z', 64),
            'redirect_uri' => self::REDIRECT,
        ])->assertStatus(400)->assertJsonPath('error.code', 'invalid_grant');

        $this->assertDatabaseCount('oauth_access_tokens', 0);
    }

    public function test_a_mismatched_redirect_uri_at_exchange_is_refused(): void
    {
        $this->client();
        $code = $this->obtainCode($this->user());

        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'authorization_code',
            'client_id' => 'banksheet-seo-analyzer',
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'redirect_uri' => 'https://other.chromiumapp.org/',
        ])->assertStatus(400)->assertJsonPath('error.code', 'invalid_grant');
    }

    public function test_replaying_a_code_revokes_every_token_it_produced(): void
    {
        $this->client();
        $code = $this->obtainCode($this->user());

        $body = [
            'grant_type' => 'authorization_code',
            'client_id' => 'banksheet-seo-analyzer',
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'redirect_uri' => self::REDIRECT,
        ];

        $this->postJson(route('api.oauth.token'), $body)->assertOk();

        // The second presentation is a replay: the safe response is to assume
        // the code leaked and destroy what it produced.
        $this->postJson(route('api.oauth.token'), $body)
            ->assertStatus(400)
            ->assertJsonPath('error.code', 'invalid_grant');

        $this->assertSame(0, OauthAccessToken::query()->whereNull('revoked_at')->count());
    }

    public function test_an_expired_code_is_refused(): void
    {
        $this->client();
        $code = $this->obtainCode($this->user());

        OauthAuthCode::query()->update(['expires_at' => now()->subMinute()]);

        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'authorization_code',
            'client_id' => 'banksheet-seo-analyzer',
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'redirect_uri' => self::REDIRECT,
        ])->assertStatus(400)->assertJsonPath('error.code', 'invalid_grant');
    }

    public function test_another_client_cannot_redeem_a_code(): void
    {
        $this->client();
        $code = $this->obtainCode($this->user());

        $this->client(['client_id' => 'someone-else', 'redirect_uris' => [self::REDIRECT]]);

        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'authorization_code',
            'client_id' => 'someone-else',
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'redirect_uri' => self::REDIRECT,
        ])->assertStatus(400)->assertJsonPath('error.code', 'invalid_grant');
    }

    public function test_an_unknown_client_is_refused(): void
    {
        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'authorization_code',
            'client_id' => 'nobody',
            'code' => 'x',
            'code_verifier' => self::VERIFIER,
            'redirect_uri' => self::REDIRECT,
        ])->assertStatus(401)->assertJsonPath('error.code', 'invalid_client');
    }

    public function test_an_unsupported_grant_type_is_refused(): void
    {
        $this->client();

        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'password',
            'client_id' => 'banksheet-seo-analyzer',
        ])->assertStatus(400)->assertJsonPath('error.code', 'unsupported_grant_type');
    }

    // ── refresh rotation ────────────────────────────────────────────────────

    private function tokenPair(User $user): array
    {
        $code = $this->obtainCode($user);

        return $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'authorization_code',
            'client_id' => 'banksheet-seo-analyzer',
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'redirect_uri' => self::REDIRECT,
        ])->json();
    }

    public function test_a_refresh_token_rotates_and_the_old_pair_dies(): void
    {
        $this->client();
        $first = $this->tokenPair($this->user());

        $second = $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'refresh_token',
            'client_id' => 'banksheet-seo-analyzer',
            'refresh_token' => $first['refresh_token'],
        ]);

        $second->assertOk();
        $this->assertNotSame($first['access_token'], $second->json('access_token'));
        $this->assertNotSame($first['refresh_token'], $second->json('refresh_token'));

        // The superseded access token stops working immediately.
        $this->withToken($first['access_token'])->getJson(route('api.me'))->assertStatus(401);
        $this->withToken($second->json('access_token'))->getJson(route('api.me'))->assertOk();
    }

    public function test_reusing_a_rotated_refresh_token_revokes_the_whole_chain(): void
    {
        $this->client();
        $first = $this->tokenPair($this->user());

        $second = $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'refresh_token',
            'client_id' => 'banksheet-seo-analyzer',
            'refresh_token' => $first['refresh_token'],
        ])->json();

        // Presenting the old one means it leaked. Both parties lose the session.
        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'refresh_token',
            'client_id' => 'banksheet-seo-analyzer',
            'refresh_token' => $first['refresh_token'],
        ])->assertStatus(400)->assertJsonPath('error.code', 'invalid_grant');

        $this->withToken($second['access_token'])->getJson(route('api.me'))->assertStatus(401);
        $this->assertSame(0, OauthAccessToken::query()->whereNull('revoked_at')->count());
    }

    public function test_an_expired_refresh_token_is_refused(): void
    {
        $this->client();
        $pair = $this->tokenPair($this->user());

        OauthRefreshToken::query()->update(['expires_at' => now()->subDay()]);

        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'refresh_token',
            'client_id' => 'banksheet-seo-analyzer',
            'refresh_token' => $pair['refresh_token'],
        ])->assertStatus(400);
    }

    // ── revocation ──────────────────────────────────────────────────────────

    public function test_revoking_an_access_token_kills_its_refresh_token_too(): void
    {
        $this->client();
        $pair = $this->tokenPair($this->user());

        $this->postJson(route('api.oauth.revoke'), ['token' => $pair['access_token']])->assertOk();

        $this->withToken($pair['access_token'])->getJson(route('api.me'))->assertStatus(401);

        $this->postJson(route('api.oauth.token'), [
            'grant_type' => 'refresh_token',
            'client_id' => 'banksheet-seo-analyzer',
            'refresh_token' => $pair['refresh_token'],
        ])->assertStatus(400);
    }

    public function test_revoking_an_unknown_token_still_returns_success(): void
    {
        // RFC 7009: anything else makes this endpoint a token-guessing oracle.
        $this->postJson(route('api.oauth.revoke'), ['token' => 'not-a-real-token'])->assertOk();
    }

    // ── bearer authentication ───────────────────────────────────────────────

    public function test_the_api_requires_a_bearer_token(): void
    {
        $this->getJson(route('api.me'))->assertStatus(401);
        $this->withToken('nonsense')->getJson(route('api.me'))->assertStatus(401);
    }

    public function test_a_session_cookie_does_not_authenticate_the_extension_api(): void
    {
        $this->client();

        // A session is not a scoped credential; letting it through would put the
        // API behind CSRF rather than behind an authorization decision.
        $this->actingAs($this->user())->getJson(route('api.me'))->assertStatus(401);
    }

    public function test_a_revoked_or_expired_token_is_refused(): void
    {
        $this->client();
        $pair = $this->tokenPair($this->user());

        OauthAccessToken::query()->update(['expires_at' => now()->subMinute()]);
        $this->withToken($pair['access_token'])->getJson(route('api.me'))->assertStatus(401);

        OauthAccessToken::query()->update(['expires_at' => now()->addHour(), 'revoked_at' => now()]);
        $this->withToken($pair['access_token'])->getJson(route('api.me'))->assertStatus(401);
    }

    public function test_a_token_without_the_scope_is_forbidden_not_unauthorized(): void
    {
        $this->client();
        $pair = $this->tokenPair($this->user());

        OauthAccessToken::query()->update(['scopes' => json_encode(['profile.read'])]);

        $this->withToken($pair['access_token'])
            ->postJson(route('api.audits.store'), [])
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'insufficient_scope');
    }

    public function test_me_returns_the_account_and_workspace(): void
    {
        $this->client();
        $user = $this->user();
        $pair = $this->tokenPair($user);

        $this->withToken($pair['access_token'])
            ->getJson(route('api.me'))
            ->assertOk()
            ->assertJsonPath('user.email', $user->email)
            ->assertJsonPath('organization.id', $user->organization_id);
    }

    public function test_no_plaintext_token_is_ever_written_to_the_database(): void
    {
        $this->client();
        $pair = $this->tokenPair($this->user());

        foreach (['oauth_auth_codes' => 'code_hash', 'oauth_access_tokens' => 'token_hash', 'oauth_refresh_tokens' => 'token_hash'] as $table => $column) {
            $values = DB::table($table)->pluck($column)->all();

            foreach ($values as $value) {
                $this->assertSame(64, strlen((string) $value), "{$table}.{$column} is not a SHA-256 hash");
                $this->assertNotSame($pair['access_token'], $value);
                $this->assertNotSame($pair['refresh_token'], $value);
            }
        }
    }
}
