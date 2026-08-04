<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\OauthClient;
use App\Services\OAuth\AuthorizationCodeService;
use App\Services\OAuth\OAuthException;
use App\Services\OAuth\TokenService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The token endpoint: code exchange, refresh, and revocation.
 *
 * Responses carry `Cache-Control: no-store`, which RFC 6749 §5.1 requires — a
 * cached token response is a token sitting in a proxy.
 */
class TokenController extends Controller
{
    public function __construct(
        private readonly AuthorizationCodeService $codes,
        private readonly TokenService $tokens,
    ) {}

    public function issue(Request $request): JsonResponse
    {
        try {
            $client = $this->resolveClient($request);

            $tokens = match ((string) $request->input('grant_type')) {
                'authorization_code' => $this->exchangeCode($request, $client),
                'refresh_token' => $this->tokens->refresh((string) $request->input('refresh_token', ''), $client),
                default => throw OAuthException::unsupportedGrantType(),
            };
        } catch (OAuthException $exception) {
            return $this->noStore(response()->json($exception->toPayload(), $exception->status));
        }

        return $this->noStore(response()->json($tokens));
    }

    /**
     * RFC 7009. Always 200, even for an unknown token — anything else turns
     * this endpoint into an oracle for testing whether a token is real.
     */
    public function revoke(Request $request): JsonResponse
    {
        $token = (string) $request->input('token', '');

        if ($token !== '') {
            $this->tokens->revoke($token);
        }

        return $this->noStore(response()->json(['revoked' => true]));
    }

    /** @return array<string, mixed> */
    private function exchangeCode(Request $request, OauthClient $client): array
    {
        $code = (string) $request->input('code', '');
        $verifier = (string) $request->input('code_verifier', '');
        $redirectUri = (string) $request->input('redirect_uri', '');

        if ($code === '' || $verifier === '' || $redirectUri === '') {
            throw OAuthException::invalidRequest('code, code_verifier and redirect_uri are all required.');
        }

        $authCode = $this->codes->redeem($code, $client, $redirectUri, $verifier);

        return $this->tokens->issueForCode($authCode);
    }

    private function resolveClient(Request $request): OauthClient
    {
        $client = OauthClient::query()
            ->where('client_id', (string) $request->input('client_id', ''))
            ->where('is_revoked', false)
            ->first();

        if ($client === null) {
            throw OAuthException::invalidClient();
        }

        return $client;
    }

    private function noStore(JsonResponse $response): JsonResponse
    {
        return $response->header('Cache-Control', 'no-store')->header('Pragma', 'no-cache');
    }
}
