<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\Project;
use App\Services\Seo\SeoEntitlementResolver;
use App\Services\Seo\SeoUsageService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function __construct(
        private readonly SeoEntitlementResolver $entitlements,
        private readonly SeoUsageService $usage,
    ) {}

    public function __invoke(Request $request): View
    {
        $user = $request->user();
        $organization = $user->organization;

        return view('dashboard', [
            'organization' => $organization,
            'planLabel' => $organization ? $this->entitlements->planLabel($organization) : null,
            'projects' => Project::query()->visibleTo($user)->latest()->limit(5)->get(),
            'projectCount' => Project::query()->visibleTo($user)->count(),
            'verifiedCount' => Project::query()->visibleTo($user)->where('is_verified', true)->count(),
            'usage' => $organization ? $this->usage->summary($organization) : [],
            'recentActivity' => $organization
                ? ActivityLog::where('organization_id', $organization->id)->with('user')->latest()->limit(8)->get()
                : collect(),
        ]);
    }
}
