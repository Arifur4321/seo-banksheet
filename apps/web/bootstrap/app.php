<?php

use App\Http\Middleware\AuthenticateOAuthToken;
use App\Http\Middleware\EnsureOrganizationMember;
use App\Http\Middleware\EnsurePlatformAdmin;
use App\Http\Middleware\NoIndex;
use App\Http\Middleware\ResolveApiVersion;
use App\Http\Middleware\SetLocale;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        apiPrefix: 'api/v1',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [
            SetLocale::class,
        ]);

        $middleware->alias([
            'organization' => EnsureOrganizationMember::class,
            'platform-admin' => EnsurePlatformAdmin::class,
            'noindex' => NoIndex::class,
            'api.version' => ResolveApiVersion::class,
            // Bearer-token guard for the extension API. Deliberately not the
            // session guard: an OAuth request carries a scope, a session does not.
            'auth.oauth' => AuthenticateOAuthToken::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
