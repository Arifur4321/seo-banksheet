<?php

namespace App\Http\Controllers\OAuth;

use App\Http\Controllers\Controller;
use App\Models\OauthClient;
use App\Services\OAuth\AuthorizationCodeService;
use App\Services\OAuth\OAuthException;
use App\Services\OAuth\PkceService;
use App\Services\Team\ActivityLogger;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

/**
 * The consent screen and code issuance.
 *
 * This is a *web* route behind the session guard on purpose: the user has to be
 * signed in to this site, in this browser, to approve anything. The extension
 * never sees the password — it opens this page in a browser window Chrome
 * controls and waits for the redirect.
 *
 * Every parameter is validated **before** the page renders. An invalid
 * redirect_uri is the one error that must never be answered by redirecting,
 * because doing so is the open-redirect vulnerability itself; it renders an
 * error page instead.
 */
class AuthorizationController extends Controller
{
    public function __construct(
        private readonly AuthorizationCodeService $codes,
        private readonly PkceService $pkce,
        private readonly ActivityLogger $activity,
    ) {}

    public function show(Request $request): View
    {
        $client = $this->resolveClient($request);
        $redirectUri = (string) $request->query('redirect_uri', '');

        // Refusing to redirect on a bad redirect_uri is the whole point.
        if (! $client->allowsRedirectUri($redirectUri)) {
            return view('oauth.error', [
                'title' => 'This sign-in request could not be verified',
                'message' => 'The application asked to be sent somewhere this account does not recognise. Nothing has been shared. If you started this from the BankSheet SEO extension, make sure it is the official build and try again.',
            ]);
        }

        $problem = $this->validateRequestParameters($request, $client);

        if ($problem !== null) {
            // Safe to redirect now: the URI is known-good, so the error goes
            // back to the client as RFC 6749 §4.1.2.1 requires.
            return view('oauth.error', [
                'title' => 'This sign-in request was not valid',
                'message' => $problem,
                'redirectUri' => $this->errorRedirect($redirectUri, 'invalid_request', $problem, (string) $request->query('state', '')),
            ]);
        }

        return view('oauth.authorize', [
            'client' => $client,
            'scopes' => $this->describeScopes($this->requestedScopes($request, $client)),
            'query' => $request->query(),
            'organization' => $request->user()->organization,
        ]);
    }

    public function approve(Request $request): RedirectResponse
    {
        $client = $this->resolveClient($request);
        $redirectUri = (string) $request->input('redirect_uri', '');
        $state = (string) $request->input('state', '');

        abort_unless($client->allowsRedirectUri($redirectUri), 400, 'Unregistered redirect URI.');

        if ($request->input('action') !== 'approve') {
            // RFC 6749 §4.1.2.1 — a refusal is reported, not silently dropped.
            return redirect()->away($this->errorRedirect($redirectUri, 'access_denied', 'The user declined the request.', $state));
        }

        try {
            $code = $this->codes->issue(
                $request->user(),
                $client,
                $redirectUri,
                (string) $request->input('code_challenge', ''),
                (string) $request->input('code_challenge_method', ''),
                $this->requestedScopes($request, $client),
            );
        } catch (OAuthException $exception) {
            return redirect()->away($this->errorRedirect($redirectUri, $exception->error, $exception->description, $state));
        }

        $this->activity->log($request->user(), 'oauth.authorized', $client, ['client' => $client->client_id]);

        $separator = str_contains($redirectUri, '?') ? '&' : '?';
        $query = http_build_query(array_filter(['code' => $code, 'state' => $state], fn ($value) => $value !== ''));

        return redirect()->away($redirectUri.$separator.$query);
    }

    private function resolveClient(Request $request): OauthClient
    {
        $client = OauthClient::query()
            ->where('client_id', (string) $request->input('client_id', ''))
            ->where('is_revoked', false)
            ->first();

        abort_if($client === null, 404, 'Unknown client.');

        return $client;
    }

    private function validateRequestParameters(Request $request, OauthClient $client): ?string
    {
        if ($request->query('response_type') !== 'code') {
            return 'Only the authorization code flow is supported.';
        }

        if (! $this->pkce->isSupportedMethod((string) $request->query('code_challenge_method'))) {
            return 'This server requires PKCE with the S256 challenge method.';
        }

        if (! $this->pkce->isValidChallenge((string) $request->query('code_challenge', ''))) {
            return 'The PKCE code challenge is missing or malformed.';
        }

        if (! $client->allowsScopes($this->requestedScopes($request, $client))) {
            return 'The requested permissions are not available to this application.';
        }

        return null;
    }

    /** @return array<int, string> */
    private function requestedScopes(Request $request, OauthClient $client): array
    {
        $raw = trim((string) ($request->input('scope') ?? ''));

        if ($raw === '') {
            return $client->scopes;
        }

        return array_values(array_unique(preg_split('/\s+/', $raw) ?: []));
    }

    /**
     * @param  array<int, string>  $scopes
     * @return array<int, array{key: string, label: string, detail: string}>
     */
    private function describeScopes(array $scopes): array
    {
        $catalog = [
            'profile.read' => [
                'label' => 'See your name, email address and workspace',
                'detail' => 'So the extension can show which account it is signed in to.',
            ],
            'audits.read' => [
                'label' => 'See audits saved to your workspace',
                'detail' => 'So you can compare a page against its own history.',
            ],
            'audits.write' => [
                'label' => 'Save audit scores to your workspace',
                'detail' => 'Scores and per-check results only. Page content — titles, text, links — is never uploaded.',
            ],
        ];

        return array_values(array_map(
            fn (string $scope): array => [
                'key' => $scope,
                'label' => $catalog[$scope]['label'] ?? $scope,
                'detail' => $catalog[$scope]['detail'] ?? '',
            ],
            $scopes,
        ));
    }

    private function errorRedirect(string $redirectUri, string $error, string $description, string $state): string
    {
        $separator = str_contains($redirectUri, '?') ? '&' : '?';

        return $redirectUri.$separator.http_build_query(array_filter([
            'error' => $error,
            'error_description' => $description,
            'state' => $state,
        ], fn ($value) => $value !== ''));
    }
}
