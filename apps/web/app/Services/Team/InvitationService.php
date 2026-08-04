<?php

namespace App\Services\Team;

use App\Enums\Role;
use App\Mail\OrganizationInvitationMail;
use App\Models\Organization;
use App\Models\OrganizationInvitation;
use App\Models\User;
use App\Services\Seo\QuotaExceededException;
use App\Services\Seo\SeoEntitlementResolver;
use DomainException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

/**
 * Owns the invitation lifecycle: create, resend (rotating the token), revoke and
 * transactional acceptance.
 *
 * Every role, seat and tenancy decision is made here from server-side state —
 * never from request input. Only the SHA-256 hash of a token is stored; the raw
 * value exists solely inside the invitation email.
 */
class InvitationService
{
    /**
     * Whether the last invite/resend handed its mail to the queue successfully.
     * Lets the controller tell the truth when the row was created but delivery
     * could not be scheduled, instead of returning a 500.
     */
    private bool $lastMailQueued = true;

    public function __construct(
        private readonly SeoEntitlementResolver $entitlements,
        private readonly ActivityLogger $activity,
    ) {}

    public function lastMailQueued(): bool
    {
        return $this->lastMailQueued;
    }

    public function normalizeEmail(string $email): string
    {
        return Str::lower(trim($email));
    }

    /**
     * @throws DomainException|QuotaExceededException
     */
    public function invite(User $inviter, Role $role, string $email): OrganizationInvitation
    {
        $organization = $inviter->organization;

        if ($organization === null) {
            throw new DomainException(__('You must belong to an organization to invite teammates.'));
        }

        if (! $inviter->canInviteRole($role)) {
            throw new DomainException(__('You are not allowed to assign that role.'));
        }

        $email = $this->normalizeEmail($email);

        if ($organization->users()->whereRaw('LOWER(email) = ?', [$email])->exists()) {
            throw new DomainException(__('That email already belongs to a member of this organization.'));
        }

        if ($organization->invitations()->pendingActive()->whereRaw('LOWER(email) = ?', [$email])->exists()) {
            throw new DomainException(__('There is already a pending invitation for that email. Resend it instead.'));
        }

        // A user who already belongs to another organization can never accept
        // (see acceptAsExistingUser), so refuse now rather than burning a seat
        // on an invitation guaranteed to dead-end.
        if (User::whereRaw('LOWER(email) = ?', [$email])->whereNotNull('organization_id')
            ->where('organization_id', '!=', $organization->id)->exists()) {
            throw new DomainException(__('That email already belongs to another workspace.'));
        }

        [$raw, $hash] = OrganizationInvitation::newToken();

        $invitation = $this->reserveSeat($organization, null, fn (): OrganizationInvitation => OrganizationInvitation::create([
            'organization_id' => $organization->id,
            'inviter_user_id' => $inviter->id,
            'email' => $email,
            'role' => $role,
            'token_hash' => $hash,
            'status' => OrganizationInvitation::STATUS_PENDING,
            'expires_at' => now()->addDays(OrganizationInvitation::EXPIRY_DAYS),
            'last_sent_at' => now(),
        ]));

        $this->activity->log($inviter, 'invitation.created', $invitation, ['email' => $email, 'role' => $role->value]);
        $this->sendInvitationMail($invitation, $raw);

        return $invitation;
    }

    /** @throws DomainException */
    public function resend(User $actor, OrganizationInvitation $invitation): OrganizationInvitation
    {
        if (! $invitation->isPending()) {
            throw new DomainException(__('Only pending invitations can be resent.'));
        }

        [$raw, $hash] = OrganizationInvitation::newToken();

        // Rotating the hash kills the previous link immediately.
        $invitation->forceFill([
            'token_hash' => $hash,
            'expires_at' => now()->addDays(OrganizationInvitation::EXPIRY_DAYS),
            'last_sent_at' => now(),
        ])->save();

        $this->activity->log($actor, 'invitation.resent', $invitation, ['email' => $invitation->email]);
        $this->sendInvitationMail($invitation, $raw);

        return $invitation;
    }

    /** Returns false when the invitation was not pending, so callers report accurately. */
    public function revoke(User $actor, OrganizationInvitation $invitation): bool
    {
        if (! $invitation->isPending()) {
            return false;
        }

        $invitation->update([
            'status' => OrganizationInvitation::STATUS_REVOKED,
            'token_hash' => null,
        ]);

        $this->activity->log($actor, 'invitation.revoked', $invitation, ['email' => $invitation->email]);

        return true;
    }

    /**
     * Resolve by raw token. Lazily flips an expired pending row so callers and
     * the seat count both see the truth.
     */
    public function findByToken(string $rawToken): ?OrganizationInvitation
    {
        $invitation = OrganizationInvitation::where('token_hash', OrganizationInvitation::hashToken($rawToken))->first();

        if ($invitation === null) {
            return null;
        }

        if ($invitation->isPending() && $invitation->isExpired()) {
            $invitation->update(['status' => OrganizationInvitation::STATUS_EXPIRED, 'token_hash' => null]);
        }

        return $invitation->fresh();
    }

    /**
     * Accept by registering a brand-new account.
     *
     * @throws DomainException|QuotaExceededException
     */
    public function acceptAsNewUser(OrganizationInvitation $invitation, string $name, string $password): User
    {
        [$user, $accepted] = DB::transaction(function () use ($invitation, $name, $password): array {
            $locked = OrganizationInvitation::query()->lockForUpdate()->findOrFail($invitation->id);

            if (! $locked->isActionable()) {
                throw new DomainException(__('This invitation is no longer valid.'));
            }

            if (User::whereRaw('LOWER(email) = ?', [Str::lower($locked->email)])->exists()) {
                throw new DomainException(__('An account already exists for this email. Log in to accept the invitation.'));
            }

            $user = $this->reserveSeat($locked->organization, $locked->id, fn (): User => User::create([
                'organization_id' => $locked->organization_id,
                'name' => trim($name),
                'email' => $locked->email,
                'password' => Hash::make($password),
                'role' => $locked->role,
                // The invitation link proves control of the mailbox.
                'email_verified_at' => now(),
            ]));

            $this->markAccepted($locked, $user);

            return [$user, $locked];
        });

        $this->activity->log($user, 'invitation.accepted', $accepted, ['via' => 'registration']);

        return $user;
    }

    /**
     * Accept as an already-authenticated user whose email matches.
     *
     * @throws DomainException|QuotaExceededException
     */
    public function acceptAsExistingUser(OrganizationInvitation $invitation, User $user): User
    {
        if (Str::lower($user->email) !== Str::lower($invitation->email)) {
            throw new DomainException(__('This invitation was sent to a different email address.'));
        }

        [$result, $accepted] = DB::transaction(function () use ($invitation, $user): array {
            $locked = OrganizationInvitation::query()->lockForUpdate()->findOrFail($invitation->id);
            $fresh = $user->fresh();

            // Already a member → idempotent success.
            if ($fresh->organization_id === $locked->organization_id) {
                if ($locked->isActionable()) {
                    $this->markAccepted($locked, $fresh);

                    return [$fresh, $locked];
                }

                return [$fresh, null];
            }

            if (! $locked->isActionable()) {
                throw new DomainException(__('This invitation is no longer valid.'));
            }

            // One organization per user: moving someone would orphan their data.
            if ($fresh->organization_id !== null) {
                throw new DomainException(__('Your account already belongs to another workspace.'));
            }

            $this->reserveSeat($locked->organization, $locked->id, function () use ($fresh, $locked): void {
                $fresh->forceFill([
                    'organization_id' => $locked->organization_id,
                    'role' => $locked->role,
                ])->save();
            });

            $this->markAccepted($locked, $fresh);

            return [$fresh->fresh(), $locked];
        });

        if ($accepted !== null) {
            $this->activity->log($result, 'invitation.accepted', $accepted, ['via' => 'existing_account']);
        }

        return $result;
    }

    /**
     * Atomically reserve one seat and run $callback inside the same locked
     * transaction.
     *
     * $ignoreInvitationId excludes the invitation currently being accepted: it
     * is still PENDING at this moment and would otherwise count itself, making
     * the last seat of every plan unusable.
     *
     * @template TReturn
     *
     * @param  \Closure(): TReturn  $callback
     * @return TReturn
     *
     * @throws QuotaExceededException
     */
    private function reserveSeat(Organization $organization, ?int $ignoreInvitationId, \Closure $callback): mixed
    {
        $limit = $this->entitlements->limit($organization, 'team_members');

        return DB::transaction(function () use ($organization, $limit, $ignoreInvitationId, $callback) {
            $locked = Organization::query()->lockForUpdate()->findOrFail($organization->id);

            $reserved = $locked->users()->count()
                + $locked->invitations()->pendingActive()
                    ->when($ignoreInvitationId !== null, fn ($q) => $q->whereKeyNot($ignoreInvitationId))
                    ->count();

            if ($limit !== null && $reserved >= $limit) {
                throw new QuotaExceededException('team_members', $limit, $reserved, __(
                    'Your plan includes :limit seat(s). Revoke a pending invitation or upgrade to add more.',
                    ['limit' => $limit],
                ));
            }

            return $callback();
        });
    }

    private function markAccepted(OrganizationInvitation $invitation, User $user): void
    {
        $invitation->forceFill([
            'status' => OrganizationInvitation::STATUS_ACCEPTED,
            'accepted_at' => now(),
            'accepted_by_user_id' => $user->id,
            // Single use: the token dies the moment it is redeemed.
            'token_hash' => null,
        ])->save();
    }

    /**
     * A transport or queue failure must not escape as a 500 — the invitation row
     * and its seat are already committed, and Resend can retry later.
     */
    private function sendInvitationMail(OrganizationInvitation $invitation, string $rawToken): void
    {
        $url = route('invitations.show', ['token' => $rawToken]);

        try {
            Mail::to($invitation->email)->queue(new OrganizationInvitationMail(
                organizationName: (string) ($invitation->organization?->name ?? config('app.name')),
                inviterName: (string) ($invitation->inviter?->name ?? __('A teammate')),
                roleLabel: $invitation->role->label(),
                acceptUrl: $url,
                expiresAt: $invitation->expires_at,
            ));

            $this->lastMailQueued = true;
        } catch (Throwable $throwable) {
            Log::error('Invitation mail could not be queued.', [
                'invitation_id' => $invitation->id,
                'exception' => $throwable::class,
                'message' => $throwable->getMessage(),
            ]);

            $this->lastMailQueued = false;
        }
    }
}
