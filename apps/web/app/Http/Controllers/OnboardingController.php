<?php

namespace App\Http\Controllers;

use App\Models\Project;
use Illuminate\Contracts\View\View;
use Illuminate\Http\Request;

class OnboardingController extends Controller
{
    public function __invoke(Request $request): View
    {
        $user = $request->user();

        return view('onboarding', [
            'organization' => $user->organization,
            'hasProject' => Project::query()->visibleTo($user)->exists(),
            'hasVerifiedProject' => Project::query()->visibleTo($user)->where('is_verified', true)->exists(),
            'emailVerified' => $user->hasVerifiedEmail(),
        ]);
    }
}
