<?php

namespace Database\Seeders;

use App\Models\OauthClient;
use Illuminate\Database\Seeder;

/**
 * Registers the browser extension as the one OAuth client.
 *
 * The redirect URIs come from configuration rather than being hard-coded,
 * because the extension's id — and therefore its
 * `https://<id>.chromiumapp.org/` redirect — is only known once the package is
 * keyed or published. Set `SEO_EXTENSION_REDIRECT_URIS` before deploying;
 * without it the client exists but can complete no flow, which fails closed.
 */
class OauthClientSeeder extends Seeder
{
    public function run(): void
    {
        $clientId = (string) config('seo.extension.client_id');
        $redirectUris = array_values(array_filter((array) config('seo.extension.allowed_redirect_uris', [])));

        $client = OauthClient::query()->firstOrNew(['client_id' => $clientId]);

        $client->fill([
            'name' => 'BankSheet SEO Analyzer',
            'redirect_uris' => $redirectUris,
            'scopes' => ['profile.read', 'audits.read', 'audits.write'],
            'is_first_party' => true,
            'is_revoked' => false,
        ])->save();

        if ($redirectUris === []) {
            $this->command?->warn(
                'OAuth client registered with no redirect URIs. Set SEO_EXTENSION_REDIRECT_URIS before the extension can sign in.',
            );
        }
    }
}
