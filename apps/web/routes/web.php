<?php

use App\Http\Controllers\Auth\AuthenticatedSessionController;
use App\Http\Controllers\Auth\EmailVerificationController;
use App\Http\Controllers\Auth\PasswordResetController;
use App\Http\Controllers\Auth\ProfileController;
use App\Http\Controllers\Auth\RegisteredUserController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\OAuth\AuthorizationController;
use App\Http\Controllers\OnboardingController;
use App\Http\Controllers\OrganizationController;
use App\Http\Controllers\Projects\ProjectController;
use App\Http\Controllers\Projects\SiteVerificationController;
use App\Http\Controllers\Team\InvitationAcceptanceController;
use App\Http\Controllers\Team\TeamController;
use App\Http\Controllers\UsageController;
use Illuminate\Support\Facades\Route;

// ── Public ────────────────────────────────────────────────────────────────
Route::view('/', 'welcome')->name('home');
Route::get('/up', fn () => response()->json(['status' => 'ok', 'time' => now()->toIso8601String()]))->name('health');

// ── Guest auth ────────────────────────────────────────────────────────────
Route::middleware('guest')->group(function (): void {
    Route::get('register', [RegisteredUserController::class, 'create'])->name('register');
    Route::post('register', [RegisteredUserController::class, 'store'])->middleware('throttle:10,1');

    Route::get('login', [AuthenticatedSessionController::class, 'create'])->name('login');
    Route::post('login', [AuthenticatedSessionController::class, 'store']);

    Route::get('forgot-password', [PasswordResetController::class, 'request'])->name('password.request');
    Route::post('forgot-password', [PasswordResetController::class, 'email'])->middleware('throttle:6,1')->name('password.email');
    Route::get('reset-password/{token}', [PasswordResetController::class, 'reset'])->name('password.reset');
    Route::post('reset-password', [PasswordResetController::class, 'update'])->middleware('throttle:6,1')->name('password.update');
});

// ── Invitation acceptance (public: the invitee may be signed out) ─────────
Route::middleware('noindex')->group(function (): void {
    Route::get('invitations/{token}', [InvitationAcceptanceController::class, 'show'])->name('invitations.show');
    Route::post('invitations/{token}/register', [InvitationAcceptanceController::class, 'register'])
        ->middleware('throttle:10,1')->name('invitations.register');
    Route::post('invitations/{token}/accept', [InvitationAcceptanceController::class, 'accept'])
        ->middleware(['auth', 'throttle:10,1'])->name('invitations.accept');
});

// ── Authenticated ─────────────────────────────────────────────────────────
Route::middleware(['auth', 'noindex'])->group(function (): void {
    Route::get('verify-email', [EmailVerificationController::class, 'notice'])->name('verification.notice');
    Route::get('verify-email/{id}/{hash}', [EmailVerificationController::class, 'verify'])
        ->middleware(['signed', 'throttle:6,1'])->name('verification.verify');
    Route::post('email/verification-notification', [EmailVerificationController::class, 'send'])
        ->middleware('throttle:6,1')->name('verification.send');

    Route::post('logout', [AuthenticatedSessionController::class, 'destroy'])->name('logout');

    /*
    | OAuth consent. Behind the session guard on purpose: approving access
    | requires being signed in to this site, in this browser. The extension
    | never handles the password — it opens this page and waits for the
    | redirect. Throttled because it issues authorization codes.
    */
    Route::get('oauth/authorize', [AuthorizationController::class, 'show'])
        ->middleware('throttle:oauth')->name('oauth.authorize');
    Route::post('oauth/authorize', [AuthorizationController::class, 'approve'])
        ->middleware('throttle:oauth')->name('oauth.authorize.approve');

    // Profile is reachable before verification so a wrong address is fixable.
    Route::get('settings/profile', [ProfileController::class, 'edit'])->name('profile.edit');
    Route::patch('settings/profile', [ProfileController::class, 'update'])->name('profile.update');
    Route::put('settings/password', [ProfileController::class, 'updatePassword'])->name('password.change');
    Route::delete('settings/profile', [ProfileController::class, 'destroy'])->name('profile.destroy');

    // Reachable without an organization: this is the way back for a user who
    // was removed from a team.
    Route::get('organizations/create', [OrganizationController::class, 'create'])->name('organizations.create');
    Route::post('organizations', [OrganizationController::class, 'store'])->name('organizations.store');

    Route::get('onboarding', OnboardingController::class)->middleware('organization')->name('onboarding');

    // Everything below needs a verified address AND an organization.
    Route::middleware(['verified', 'organization'])->group(function (): void {
        Route::get('dashboard', DashboardController::class)->name('dashboard');
        Route::get('usage', UsageController::class)->name('usage');

        Route::get('projects', [ProjectController::class, 'index'])->name('projects.index');
        Route::get('projects/create', [ProjectController::class, 'create'])->name('projects.create');
        Route::post('projects', [ProjectController::class, 'store'])->name('projects.store');
        Route::get('projects/{project}', [ProjectController::class, 'show'])->name('projects.show');
        Route::get('projects/{project}/edit', [ProjectController::class, 'edit'])->name('projects.edit');
        Route::patch('projects/{project}', [ProjectController::class, 'update'])->name('projects.update');
        Route::delete('projects/{project}', [ProjectController::class, 'destroy'])->name('projects.destroy');

        Route::post('projects/{project}/verifications', [SiteVerificationController::class, 'store'])->name('projects.verifications.store');
        Route::post('projects/{project}/verifications/{verification}/check', [SiteVerificationController::class, 'check'])
            ->middleware('throttle:10,1')->name('projects.verifications.check');

        Route::get('team', [TeamController::class, 'index'])->name('team.index');
        Route::post('team/invitations', [TeamController::class, 'invite'])->name('team.invite');
        Route::post('team/invitations/{invitation}/resend', [TeamController::class, 'resend'])->name('team.invite.resend');
        Route::patch('team/invitations/{invitation}/revoke', [TeamController::class, 'revoke'])->name('team.invite.revoke');
        Route::patch('team/members/{member}/role', [TeamController::class, 'updateRole'])->name('team.member.role');
        Route::delete('team/members/{member}', [TeamController::class, 'removeMember'])->name('team.member.remove');
    });
});
