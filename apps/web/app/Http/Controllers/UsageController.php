<?php

namespace App\Http\Controllers;

use App\Services\Seo\SeoEntitlementResolver;
use App\Services\Seo\SeoPlanCatalog;
use App\Services\Seo\SeoUsageService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\Request;

class UsageController extends Controller
{
    public function __construct(
        private readonly SeoUsageService $usage,
        private readonly SeoEntitlementResolver $entitlements,
        private readonly SeoPlanCatalog $catalog,
    ) {}

    public function __invoke(Request $request): View
    {
        $organization = $request->user()->organization;
        $this->authorize('view', $organization);

        return view('settings.usage', [
            'organization' => $organization,
            'planKey' => $this->entitlements->planKey($organization),
            'planLabel' => $this->entitlements->planLabel($organization),
            'usage' => $this->usage->summary($organization),
            'plans' => $this->catalog->all(),
            'features' => $this->catalog->features($this->entitlements->planKey($organization)),
        ]);
    }
}
