<?php

namespace App\Http\Controllers\Team;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\OrganizationInvitation;
use App\Models\User;
use App\Services\Seo\QuotaExceededException;
use App\Services\Seo\SeoEntitlementResolver;
use App\Services\Team\ActivityLogger;
use App\Services\Team\InvitationService;
use DomainException;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class TeamController extends Controller
{
    public function __construct(
        private readonly InvitationService $invitations,
        private readonly SeoEntitlementResolver $entitlements,
        private readonly ActivityLogger $activity,
    ) {}

    public function index(Request $request): View
    {
        $organization = $request->user()->organization;
        $this->authorize('view', $organization);

        return view('team.index', [
            'organization' => $organization,
            'members' => $organization->users()
                ->orderByRaw("CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END")
                ->orderBy('name')
                ->paginate(15, ['*'], 'members_page'),
            'invitations' => $organization->invitations()->latest()->paginate(15, ['*'], 'invitations_page'),
            'invitableRoles' => $request->user()->invitableRoles(),
            'seatLimit' => $this->entitlements->limit($organization, 'team_members'),
            'seatsUsed' => $organization->reservedSeatCount(),
        ]);
    }

    public function invite(Request $request): RedirectResponse
    {
        $user = $request->user();
        $organization = $user->organization;
        $this->authorize('manageMembers', $organization);

        $data = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'role' => ['required', Rule::in(array_map(fn (Role $r): string => $r->value, $user->invitableRoles()))],
        ]);

        $role = Role::from($data['role']);

        // Second, authoritative gate: the validated list above is derived from
        // the same source, but a policy check keeps the rule in one place.
        abort_unless($user->can('grantRole', [$organization, $role]), 403);

        try {
            $this->invitations->invite($user, $role, $data['email']);
        } catch (QuotaExceededException|DomainException $exception) {
            return back()->with('warning', $exception->getMessage());
        }

        if (! $this->invitations->lastMailQueued()) {
            return back()->with('warning', __('The invitation was created, but the email could not be sent. Use Resend once mail delivery is working.'));
        }

        return back()->with('status', __('Invitation sent.'));
    }

    public function resend(Request $request, OrganizationInvitation $invitation): RedirectResponse
    {
        $this->authorizeInvitation($request, $invitation);

        try {
            $this->invitations->resend($request->user(), $invitation);
        } catch (DomainException $exception) {
            return back()->with('warning', $exception->getMessage());
        }

        return back()->with(
            $this->invitations->lastMailQueued() ? 'status' : 'warning',
            $this->invitations->lastMailQueued()
                ? __('Invitation resent. The previous link no longer works.')
                : __('The link was refreshed, but the email could not be sent. Try again shortly.'),
        );
    }

    public function revoke(Request $request, OrganizationInvitation $invitation): RedirectResponse
    {
        $this->authorizeInvitation($request, $invitation);

        return $this->invitations->revoke($request->user(), $invitation)
            ? back()->with('status', __('Invitation revoked and its seat released.'))
            : back()->with('warning', __('Only pending invitations can be revoked.'));
    }

    public function updateRole(Request $request, User $member): RedirectResponse
    {
        abort_unless($request->user()->can('changeRole', $member), 403);

        $data = $request->validate([
            'role' => ['required', Rule::in([Role::Admin->value, Role::Member->value])],
        ]);

        $member->update(['role' => Role::from($data['role'])]);
        $this->activity->log($request->user(), 'member.role_changed', $member, ['role' => $data['role']]);

        return back()->with('status', __('Role updated.'));
    }

    public function removeMember(Request $request, User $member): RedirectResponse
    {
        abort_unless($request->user()->can('removeMember', $member), 403);

        // Detach rather than delete: their audits and activity stay intact.
        $member->forceFill(['organization_id' => null, 'role' => Role::Member])->save();
        $this->activity->log($request->user(), 'member.removed', $member);

        return back()->with('status', __('Member removed from this organization.'));
    }

    private function authorizeInvitation(Request $request, OrganizationInvitation $invitation): void
    {
        $user = $request->user();
        $organization = $user->organization;

        $this->authorize('manageMembers', $organization);
        abort_unless($user->isPlatformAdmin() || $invitation->organization_id === $organization->id, 404);

        // An Admin may only touch invitations for roles they could have granted.
        if (! $user->isPlatformAdmin() && ! $user->isOwner()) {
            abort_unless($user->canInviteRole($invitation->role), 403);
        }
    }
}
