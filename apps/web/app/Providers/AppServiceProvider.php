<?php

namespace App\Providers;

use App\Models\Audit;
use App\Models\Organization;
use App\Models\Project;
use App\Models\User;
use App\Policies\AuditPolicy;
use App\Policies\OrganizationPolicy;
use App\Policies\ProjectPolicy;
use App\Policies\UserPolicy;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void {}

    public function boot(): void
    {
        Gate::policy(Audit::class, AuditPolicy::class);
        Gate::policy(Project::class, ProjectPolicy::class);
        Gate::policy(Organization::class, OrganizationPolicy::class);
        Gate::policy(User::class, UserPolicy::class);

        // Production runs behind Cloudflare + Nginx TLS; force scheme so signed
        // URLs (email verification, invitations) validate correctly.
        if ($this->app->environment('production')) {
            URL::forceScheme('https');
        }

        RateLimiter::for('login', fn (Request $request): Limit => Limit::perMinute(5)
            ->by(strtolower((string) $request->input('email')).'|'.$request->ip()));

        RateLimiter::for('api', fn (Request $request): Limit => $request->user()
            ? Limit::perMinute(120)->by('user:'.$request->user()->id)
            : Limit::perMinute(30)->by('ip:'.$request->ip()));

        // Audit uploads are larger and rarer than ordinary reads.
        RateLimiter::for('audit-upload', fn (Request $request): Limit => Limit::perMinute(20)
            ->by('org:'.($request->user()?->organization_id ?: $request->ip())));

        RateLimiter::for('oauth', fn (Request $request): Limit => Limit::perMinute(20)->by($request->ip()));
    }
}
