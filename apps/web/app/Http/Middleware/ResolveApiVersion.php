<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Extension compatibility gate. The extension sends its version in
 * X-BankSheet-SEO-Client; anything older than the configured minimum is told to
 * update rather than failing in a confusing way deeper in the stack.
 */
class ResolveApiVersion
{
    public function handle(Request $request, Closure $next): Response
    {
        $client = (string) $request->header('X-BankSheet-SEO-Client', '');
        $minimum = (string) config('seo.extension.minimum_supported_version', '1.0.0');

        if ($client !== '' && version_compare($client, $minimum, '<')) {
            return response()->json([
                'error' => [
                    'code' => 'client_outdated',
                    'message' => 'This version of the BankSheet SEO Analyzer is no longer supported. Please update the extension.',
                    'minimum_version' => $minimum,
                ],
            ], 426);
        }

        $response = $next($request);
        $response->headers->set('X-Request-Id', $request->attributes->get('request_id', (string) Str::uuid()));

        return $response;
    }
}
