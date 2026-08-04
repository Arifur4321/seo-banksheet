<?php

namespace App\Http\Middleware;

use App\Services\OAuth\TokenService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Bearer-token authentication for the extension API.
 *
 * Deliberately separate from the session guard: an OAuth-authenticated request
 * carries a *scope*, and a session-authenticated one does not. Letting a
 * browser session through this middleware would mean a CSRF against the web app
 * could reach an API that expects to be called only by an authorized client.
 *
 * Scopes are declared per route — `auth.oauth:audits.write`. A token without
 * the scope gets 403, not 401: the credential is fine, the permission is not,
 * and telling those apart saves a support conversation.
 */
class AuthenticateOAuthToken
{
    public function __construct(private readonly TokenService $tokens) {}

    public function handle(Request $request, Closure $next, string ...$scopes): Response
    {
        $presented = $this->bearerToken($request);

        if ($presented === null) {
            return $this->unauthorized('A bearer token is required.');
        }

        $token = $this->tokens->resolveAccessToken($presented);

        if ($token === null) {
            return $this->unauthorized('The access token is invalid, expired or revoked.');
        }

        foreach ($scopes as $scope) {
            if (! $token->hasScope($scope)) {
                return response()->json([
                    'error' => [
                        'code' => 'insufficient_scope',
                        'message' => sprintf('This token does not carry the "%s" scope.', $scope),
                        'required_scope' => $scope,
                    ],
                ], 403);
            }
        }

        $user = $token->user;

        if ($user === null) {
            return $this->unauthorized('The account for this token no longer exists.');
        }

        // Both of these are needed, and forgetting the second is a quiet trap:
        // `$request->user()` reads the resolver, but `Gate` and `$this->authorize()`
        // read the *guard*. Setting only the resolver produces a controller that
        // can see the user and a policy that cannot, which surfaces as a
        // baffling 403 on a correctly authenticated request.
        //
        // `setUser()` populates the guard for this request only — it writes
        // nothing to the session, so a bearer request stays stateless.
        $request->setUserResolver(fn () => $user);
        auth()->setUser($user);
        $request->attributes->set('oauth_access_token', $token);

        return $next($request);
    }

    private function bearerToken(Request $request): ?string
    {
        $header = (string) $request->header('Authorization', '');

        if (! str_starts_with($header, 'Bearer ')) {
            return null;
        }

        $token = trim(substr($header, 7));

        return $token === '' ? null : $token;
    }

    private function unauthorized(string $message): Response
    {
        return response()->json(['error' => ['code' => 'unauthorized', 'message' => $message]], 401)
            ->header('WWW-Authenticate', 'Bearer');
    }
}
