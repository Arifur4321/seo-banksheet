<?php

namespace App\Http\Controllers\Team;

use App\Http\Controllers\Controller;
use App\Models\OrganizationInvitation;
use App\Models\User;
use App\Services\Seo\QuotaExceededException;
use App\Services\Team\InvitationService;
use DomainException;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules;
use Symfony\Component\HttpFoundation\Response;

class InvitationAcceptanceController extends Controller
{
    public function __construct(private readonly InvitationService $invitations) {}

    public function show(Request $request, string $token): Response
    {
        $invitation = $this->invitations->findByToken($token);
        $user = $request->user();
        $state = $this->resolveState($invitation, $user);

        if ($state === 'guest') {
            // Let them return here after signing in.
            $request->session()->put('url.intended', url()->current());
        }

        return response()->view('team.invitations.accept', [
            'token' => $token,
            'invitation' => $invitation,
            'state' => $state,
            'organizationName' => $invitation?->organization?->name,
            'roleLabel' => $invitation?->role->label(),
            'email' => $invitation?->email,
        ])->header('X-Robots-Tag', 'noindex, nofollow');
    }

    public function register(Request $request, string $token): RedirectResponse
    {
        $invitation = $this->invitations->findByToken($token);

        if ($invitation === null || ! $invitation->isActionable()) {
            return redirect()->route('invitations.show', ['token' => $token])
                ->with('warning', __('This invitation is no longer valid.'));
        }

        // The email is taken from the invitation, never from the request.
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'password' => ['required', 'confirmed', Rules\Password::defaults()],
        ]);

        try {
            $user = $this->invitations->acceptAsNewUser($invitation, $data['name'], $data['password']);
        } catch (QuotaExceededException|DomainException $exception) {
            return back()->with('warning', $exception->getMessage());
        }

        Auth::login($user);
        $request->session()->regenerate();

        return redirect()->route('dashboard')->with('status', __('Welcome to the team.'));
    }

    public function accept(Request $request, string $token): RedirectResponse
    {
        $invitation = $this->invitations->findByToken($token);

        if ($invitation === null) {
            return redirect()->route('invitations.show', ['token' => $token])
                ->with('warning', __('This invitation is no longer valid.'));
        }

        try {
            $this->invitations->acceptAsExistingUser($invitation, $request->user());
        } catch (QuotaExceededException|DomainException $exception) {
            return redirect()->route('invitations.show', ['token' => $token])
                ->with('warning', $exception->getMessage());
        }

        return redirect()->route('dashboard')->with('status', __('Invitation accepted.'));
    }

    private function resolveState(?OrganizationInvitation $invitation, ?User $user): string
    {
        if ($invitation === null) {
            return 'invalid';
        }

        if ($invitation->status === OrganizationInvitation::STATUS_ACCEPTED) {
            return ($user !== null && $user->id === $invitation->accepted_by_user_id) ? 'already_member' : 'invalid';
        }

        if (! $invitation->isActionable()) {
            return 'invalid';
        }

        if ($user === null) {
            return 'guest';
        }

        return Str::lower($user->email) === Str::lower($invitation->email) ? 'ready' : 'mismatch';
    }
}
