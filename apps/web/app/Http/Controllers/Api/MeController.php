<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\OauthAccessToken;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Who the token belongs to, and what this workspace is allowed to do.
 *
 * The extension calls this once after signing in so it can show the account and
 * disable the save button before the user hits a 402 rather than after.
 */
class MeController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $user = $request->user();
        $organization = $user->organization;
        $token = $request->attributes->get('oauth_access_token');

        return response()->json([
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
            ],
            'organization' => $organization === null ? null : [
                'id' => $organization->id,
                'name' => $organization->name,
                'plan' => $organization->plan,
            ],
            'scopes' => $token instanceof OauthAccessToken ? $token->scopes : [],
        ]);
    }
}
