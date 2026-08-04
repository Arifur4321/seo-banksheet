<?php

use App\Http\Controllers\Api\AuditController;
use App\Http\Controllers\Api\MeController;
use App\Http\Controllers\Api\TokenController;
use Illuminate\Support\Facades\Route;

/*
| /api/v1 — every route here is stateless JSON, noindex, and version-gated.
| Slice 3 adds the OAuth + audit endpoints; this file establishes the contract.
*/

Route::middleware(['noindex', 'api.version'])->group(function (): void {
    Route::get('/health', fn () => response()->json([
        'status' => 'ok',
        'api_version' => 'v1',
        'ruleset_version' => config('seo.audit.ruleset_version'),
        'minimum_client_version' => config('seo.extension.minimum_supported_version'),
    ]))->name('api.health');

    /*
    | OAuth token endpoints. Unauthenticated by definition — the grant in the
    | body is the credential — and rate limited by IP, because this is where a
    | brute-force attempt against codes or refresh tokens would land.
    */
    Route::middleware('throttle:oauth')->group(function (): void {
        Route::post('/oauth/token', [TokenController::class, 'issue'])->name('api.oauth.token');
        Route::post('/oauth/revoke', [TokenController::class, 'revoke'])->name('api.oauth.revoke');
    });

    /*
    | Everything below needs a bearer token carrying the named scope. Scopes use
    | dots rather than colons so they survive Laravel's `middleware:arg` syntax
    | intact.
    */
    Route::middleware('auth.oauth:profile.read')->group(function (): void {
        Route::get('/me', MeController::class)->name('api.me');
    });

    Route::middleware(['auth.oauth:audits.read', 'throttle:api'])->group(function (): void {
        Route::get('/audits', [AuditController::class, 'index'])->name('api.audits.index');
    });

    Route::middleware(['auth.oauth:audits.write', 'throttle:audit-upload'])->group(function (): void {
        Route::post('/audits', [AuditController::class, 'store'])->name('api.audits.store');
        Route::delete('/audits/{audit}', [AuditController::class, 'destroy'])->name('api.audits.destroy');
    });
});
