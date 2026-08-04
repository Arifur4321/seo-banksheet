<?php

namespace App\Http\Controllers;

use App\Services\Team\OrganizationProvisioner;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

/**
 * A user normally gets an organization at registration. This screen exists for
 * the one case that leaves them without one: being removed from a team. Without
 * it they would be redirected in a loop with no way out.
 */
class OrganizationController extends Controller
{
    public function __construct(private readonly OrganizationProvisioner $provisioner) {}

    public function create(Request $request): RedirectResponse|View
    {
        if ($request->user()->organization_id !== null) {
            return redirect()->route('dashboard');
        }

        return view('organizations.create');
    }

    public function store(Request $request): RedirectResponse
    {
        $user = $request->user();

        if ($user->organization_id !== null) {
            return redirect()->route('dashboard');
        }

        $data = $request->validate(['name' => ['required', 'string', 'max:255']]);

        $this->provisioner->createForOwner($user, $data['name']);

        return redirect()->route('onboarding')->with('status', __('Workspace created.'));
    }
}
