<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * OAuth 2.0 authorization-code storage for the browser extension.
 *
 * Built on Laravel core with no additional package. The extension is a single
 * first-party *public* client: it ships to users' machines, so it cannot hold a
 * secret, and PKCE — not a secret — is what binds an authorization code to the
 * client instance that requested it.
 *
 * Nothing here stores a usable credential. Codes and tokens are persisted as
 * SHA-256 hashes, so a database disclosure yields nothing an attacker can
 * present. The plaintext exists only in the response that issues it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('oauth_clients', function (Blueprint $table): void {
            $table->id();
            // Public identifier the extension sends. Not a secret.
            $table->string('client_id', 128)->unique();
            $table->string('name');
            // Exact-match allow-list. Prefix matching on redirect URIs is the
            // classic OAuth open-redirect hole, so it is not offered.
            $table->json('redirect_uris');
            $table->json('scopes');
            // First-party clients skip the consent screen on re-authorization
            // once the user has approved them; third-party ones never would.
            $table->boolean('is_first_party')->default(false);
            $table->boolean('is_revoked')->default(false);
            $table->timestamps();
        });

        Schema::create('oauth_auth_codes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('oauth_client_id')->constrained()->cascadeOnDelete();
            // SHA-256 of the code. The code itself is never stored.
            $table->char('code_hash', 64)->unique();
            // PKCE. Only S256 is accepted; the column records what was used so
            // an audit of historical rows can prove that.
            $table->string('code_challenge', 128);
            $table->string('code_challenge_method', 8);
            $table->string('redirect_uri', 512);
            $table->json('scopes');
            $table->timestamp('expires_at')->index();
            // Single use. A second presentation is a replay and revokes the
            // tokens already issued from this code.
            $table->timestamp('used_at')->nullable();
            $table->timestamps();
        });

        Schema::create('oauth_access_tokens', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('oauth_client_id')->constrained()->cascadeOnDelete();
            $table->char('token_hash', 64)->unique();
            $table->json('scopes');
            $table->timestamp('expires_at')->index();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'revoked_at']);
        });

        Schema::create('oauth_refresh_tokens', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('oauth_access_token_id')->constrained()->cascadeOnDelete();
            $table->char('token_hash', 64)->unique();
            $table->timestamp('expires_at')->index();
            $table->timestamp('revoked_at')->nullable();
            // Rotation chain. Presenting an already-rotated refresh token is
            // the signal that a token was stolen, and the whole chain is then
            // revoked rather than just the one presented.
            $table->foreignId('rotated_to_id')->nullable()->constrained('oauth_refresh_tokens')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('oauth_refresh_tokens');
        Schema::dropIfExists('oauth_access_tokens');
        Schema::dropIfExists('oauth_auth_codes');
        Schema::dropIfExists('oauth_clients');
    }
};
