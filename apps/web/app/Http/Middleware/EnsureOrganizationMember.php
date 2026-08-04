<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Every tenant-scoped route sits behind this. A signed-in user with no
 * organization is sent to create one rather than seeing a broken dashboard.
 */
class EnsureOrganizationMember
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user === null) {
            return redirect()->guest(route('login'));
        }

        if ($user->organization_id === null && ! $user->isPlatformAdmin()) {
            if ($request->expectsJson()) {
                abort(403, 'This account does not belong to an organization.');
            }

            return redirect()->route('organizations.create');
        }

        return $next($request);
    }
}
