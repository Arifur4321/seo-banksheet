<?php

namespace Tests\Feature\Team;

use App\Enums\Role;
use App\Mail\OrganizationInvitationMail;
use App\Models\Organization;
use App\Models\OrganizationInvitation;
use App\Models\User;
use App\Services\Seo\QuotaExceededException;
use App\Services\Team\InvitationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\SendQueuedMailable;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Symfony\Component\Mailer\Exception\TransportException;
use Tests\TestCase;

class InvitationFlowTest extends TestCase
{
    use RefreshDatabase;

    /** Professional gives 10 seats, so seat limits do not mask role tests. */
    private function owner(string $plan = 'professional'): User
    {
        $organization = Organization::factory()->plan($plan)->create();
        $owner = User::factory()->role(Role::Owner)->create(['organization_id' => $organization->id]);
        $organization->forceFill(['owner_user_id' => $owner->id])->save();

        return $owner;
    }

    /** @return array{0: OrganizationInvitation, 1: string} */
    private function pending(Organization $organization, User $inviter, array $overrides = []): array
    {
        $raw = Str::random(64);

        $invitation = OrganizationInvitation::create(array_merge([
            'organization_id' => $organization->id,
            'inviter_user_id' => $inviter->id,
            'email' => 'invitee@example.test',
            'role' => Role::Member,
            'token_hash' => hash('sha256', $raw),
            'status' => OrganizationInvitation::STATUS_PENDING,
            'expires_at' => now()->addDays(14),
        ], $overrides));

        return [$invitation, $raw];
    }

    // ── role ladder ──────────────────────────────────────────────────────

    public function test_owner_can_invite_admin_and_member(): void
    {
        Mail::fake();
        $owner = $this->owner();

        foreach ([Role::Admin, Role::Member] as $role) {
            $this->actingAs($owner)->post(route('team.invite'), [
                'email' => $role->value.'@example.test',
                'role' => $role->value,
            ])->assertSessionHas('status');
        }

        $this->assertSame(2, OrganizationInvitation::count());
    }

    public function test_admin_can_invite_member_but_not_admin(): void
    {
        Mail::fake();
        $owner = $this->owner();
        $admin = User::factory()->role(Role::Admin)->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($admin)->post(route('team.invite'), ['email' => 'ok@example.test', 'role' => 'member'])
            ->assertSessionHas('status');

        $this->actingAs($admin)->post(route('team.invite'), ['email' => 'no@example.test', 'role' => 'admin'])
            ->assertSessionHasErrors('role');

        $this->assertSame(1, OrganizationInvitation::count());
    }

    public function test_a_member_cannot_invite_at_all(): void
    {
        $owner = $this->owner();
        $member = User::factory()->role(Role::Member)->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($member)->get(route('team.index'))->assertOk();
        $this->actingAs($member)->post(route('team.invite'), ['email' => 'x@example.test', 'role' => 'member'])
            ->assertForbidden();

        $this->assertSame(0, OrganizationInvitation::count());
    }

    // ── token security ───────────────────────────────────────────────────

    public function test_only_a_hash_of_the_token_is_stored(): void
    {
        Mail::fake();
        $owner = $this->owner();

        app(InvitationService::class)->invite($owner, Role::Member, 'hash@example.test');
        $invitation = OrganizationInvitation::firstOrFail();

        $this->assertSame(64, strlen((string) $invitation->token_hash));
        $this->assertArrayNotHasKey('token_hash', $invitation->toArray());
    }

    public function test_an_unknown_token_shows_the_invalid_state(): void
    {
        $this->get(route('invitations.show', ['token' => Str::random(64)]))
            ->assertOk()
            ->assertSee('no longer valid');
    }

    public function test_an_expired_invitation_cannot_be_accepted(): void
    {
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner, ['expires_at' => now()->subDay()]);

        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'Late', 'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertRedirect(route('invitations.show', ['token' => $raw]));

        $this->assertSame(OrganizationInvitation::STATUS_EXPIRED, $invitation->fresh()->status);
        $this->assertSame(0, User::where('email', 'invitee@example.test')->count());
    }

    public function test_a_revoked_invitation_cannot_be_accepted(): void
    {
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner);

        app(InvitationService::class)->revoke($owner, $invitation);

        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'Nope', 'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertRedirect();

        $this->assertSame(0, User::where('email', 'invitee@example.test')->count());
    }

    public function test_an_invitation_is_single_use(): void
    {
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner);

        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'First', 'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertRedirect(route('dashboard'));

        $this->assertNull($invitation->fresh()->token_hash);
        $this->post('/logout');

        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'Second', 'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertRedirect(route('invitations.show', ['token' => $raw]));

        $this->assertSame(1, User::where('email', 'invitee@example.test')->count());
    }

    public function test_resending_rotates_the_token_and_kills_the_old_link(): void
    {
        Mail::fake();
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner);

        $this->actingAs($owner)->post(route('team.invite.resend', $invitation))->assertSessionHas('status');

        $this->assertNotSame(hash('sha256', $raw), $invitation->fresh()->token_hash);
        $this->get(route('invitations.show', ['token' => $raw]))->assertSee('no longer valid');
    }

    public function test_duplicate_pending_invitations_are_prevented(): void
    {
        Mail::fake();
        $owner = $this->owner();

        $this->actingAs($owner)->post(route('team.invite'), ['email' => 'dupe@example.test', 'role' => 'member']);
        $this->actingAs($owner)->post(route('team.invite'), ['email' => 'dupe@example.test', 'role' => 'member'])
            ->assertSessionHas('warning');

        $this->assertSame(1, OrganizationInvitation::count());
    }

    public function test_inviting_an_existing_member_is_prevented(): void
    {
        Mail::fake();
        $owner = $this->owner();
        $member = User::factory()->role(Role::Member)->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($owner)->post(route('team.invite'), ['email' => $member->email, 'role' => 'member'])
            ->assertSessionHas('warning');

        $this->assertSame(0, OrganizationInvitation::count());
    }

    public function test_inviting_someone_from_another_workspace_is_refused_up_front(): void
    {
        Mail::fake();
        $owner = $this->owner();
        $stranger = User::factory()->create();

        $this->actingAs($owner)->post(route('team.invite'), ['email' => $stranger->email, 'role' => 'member'])
            ->assertSessionHas('warning');

        $this->assertSame(0, OrganizationInvitation::count());
        Mail::assertNotQueued(OrganizationInvitationMail::class);
    }

    // ── seats ────────────────────────────────────────────────────────────

    public function test_pending_invitations_reserve_seats(): void
    {
        Mail::fake();
        $owner = $this->owner('starter'); // 3 seats
        $service = app(InvitationService::class);

        $service->invite($owner, Role::Member, 'a@example.test');
        $service->invite($owner, Role::Member, 'b@example.test');

        // 1 member + 2 pending = 3 of 3.
        $this->expectException(QuotaExceededException::class);
        $service->invite($owner, Role::Member, 'c@example.test');
    }

    public function test_revoking_releases_the_reserved_seat(): void
    {
        Mail::fake();
        $owner = $this->owner('starter');
        $service = app(InvitationService::class);

        $service->invite($owner, Role::Member, 'a@example.test');
        $second = $service->invite($owner, Role::Member, 'b@example.test');
        $service->revoke($owner, $second);

        $third = $service->invite($owner, Role::Member, 'c@example.test');
        $this->assertNotNull($third->id);
    }

    public function test_an_expired_invitation_stops_reserving_its_seat(): void
    {
        Mail::fake();
        $owner = $this->owner('starter');
        $service = app(InvitationService::class);

        $service->invite($owner, Role::Member, 'a@example.test');
        $service->invite($owner, Role::Member, 'b@example.test')
            ->forceFill(['expires_at' => now()->subDay()])->save();

        $this->assertNotNull($service->invite($owner, Role::Member, 'c@example.test')->id);
    }

    public function test_the_last_seat_of_a_plan_can_actually_be_filled(): void
    {
        Mail::fake();
        $owner = $this->owner('starter'); // 3 seats
        $service = app(InvitationService::class);

        $service->invite($owner, Role::Member, 'a@example.test');
        [$invitation, $raw] = $this->pending($owner->organization, $owner, ['email' => 'b@example.test']);

        // 1 member + 2 pending = 3. Accepting one must not count itself.
        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'Last Seat', 'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertRedirect(route('dashboard'));

        $this->assertSame(OrganizationInvitation::STATUS_ACCEPTED, $invitation->fresh()->status);
        $this->assertSame(2, $owner->organization->users()->count());
    }

    public function test_acceptance_beyond_the_seat_limit_is_refused(): void
    {
        $owner = $this->owner('free'); // 1 seat, already used by the owner
        [$invitation, $raw] = $this->pending($owner->organization, $owner);

        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'Too Many', 'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertSessionHas('warning');

        $this->assertSame(0, User::where('email', 'invitee@example.test')->count());
    }

    // ── acceptance paths ─────────────────────────────────────────────────

    public function test_a_new_user_accepts_and_joins_with_the_invited_role(): void
    {
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner, ['role' => Role::Admin]);

        $this->get(route('invitations.show', ['token' => $raw]))->assertOk()->assertSee('Admin');

        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'New Admin', 'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertRedirect(route('dashboard'));

        $user = User::where('email', 'invitee@example.test')->firstOrFail();
        $this->assertSame(Role::Admin, $user->role);
        $this->assertSame($owner->organization_id, $user->organization_id);
        // The link proves the mailbox, so no second verification round-trip.
        $this->assertTrue($user->hasVerifiedEmail());
    }

    public function test_the_role_comes_from_the_invitation_not_the_request(): void
    {
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner, ['role' => Role::Member]);

        $this->post(route('invitations.register', ['token' => $raw]), [
            'name' => 'Sneaky', 'role' => 'owner',
            'password' => 'a-good-password-1', 'password_confirmation' => 'a-good-password-1',
        ])->assertRedirect(route('dashboard'));

        $this->assertSame(Role::Member, User::where('email', 'invitee@example.test')->firstOrFail()->role);
    }

    public function test_an_existing_account_without_an_organization_can_accept(): void
    {
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner, ['email' => 'solo@example.test']);
        $existing = User::factory()->withoutOrganization()->create(['email' => 'solo@example.test']);

        $this->actingAs($existing)->post(route('invitations.accept', ['token' => $raw]))
            ->assertRedirect(route('dashboard'));

        $this->assertSame($owner->organization_id, $existing->fresh()->organization_id);
    }

    public function test_a_user_from_another_workspace_is_not_moved(): void
    {
        $owner = $this->owner();
        $other = User::factory()->role(Role::Owner)->create();
        [$invitation, $raw] = $this->pending($owner->organization, $owner, ['email' => $other->email]);

        $this->actingAs($other)->post(route('invitations.accept', ['token' => $raw]))
            ->assertRedirect(route('invitations.show', ['token' => $raw]));

        $this->assertNotSame($owner->organization_id, $other->fresh()->organization_id);
        $this->assertSame(OrganizationInvitation::STATUS_PENDING, $invitation->fresh()->status);
    }

    public function test_a_mismatched_email_cannot_accept(): void
    {
        $owner = $this->owner();
        [$invitation, $raw] = $this->pending($owner->organization, $owner);
        $someoneElse = User::factory()->withoutOrganization()->create(['email' => 'different@example.test']);

        $this->actingAs($someoneElse)->get(route('invitations.show', ['token' => $raw]))
            ->assertOk()->assertSee('Different email address');

        $this->actingAs($someoneElse)->post(route('invitations.accept', ['token' => $raw]))
            ->assertRedirect(route('invitations.show', ['token' => $raw]));

        $this->assertNull($someoneElse->fresh()->organization_id);
    }

    // ── mail behaviour ───────────────────────────────────────────────────

    public function test_the_invitation_email_is_queued_not_sent_inline(): void
    {
        Mail::fake();
        $owner = $this->owner();

        $this->actingAs($owner)->post(route('team.invite'), ['email' => 'q@example.test', 'role' => 'member']);

        Mail::assertQueued(OrganizationInvitationMail::class, fn ($m) => $m->hasTo('q@example.test'));
        Mail::assertNothingSent();
    }

    public function test_the_invitation_job_reaches_the_queue(): void
    {
        Queue::fake();
        $owner = $this->owner();

        $this->actingAs($owner)->post(route('team.invite'), ['email' => 'q2@example.test', 'role' => 'member']);

        Queue::assertPushed(SendQueuedMailable::class);
    }

    public function test_a_mail_failure_warns_instead_of_returning_a_500(): void
    {
        Mail::shouldReceive('to->queue')->andThrow(new TransportException('SMTP is down'));
        $owner = $this->owner();

        $response = $this->actingAs($owner)->post(route('team.invite'), [
            'email' => 'broken@example.test', 'role' => 'member',
        ]);

        $response->assertRedirect()->assertSessionHas('warning')->assertSessionMissing('status');

        // The row survives so Resend can retry once mail is healthy.
        $this->assertDatabaseHas('organization_invitations', [
            'email' => 'broken@example.test',
            'status' => OrganizationInvitation::STATUS_PENDING,
        ]);
    }

    // ── isolation ────────────────────────────────────────────────────────

    public function test_an_invitation_from_another_organization_cannot_be_managed(): void
    {
        $owner = $this->owner();
        $otherOwner = $this->owner();
        [$foreign] = $this->pending($otherOwner->organization, $otherOwner);

        $this->actingAs($owner)->post(route('team.invite.resend', $foreign))->assertNotFound();
        $this->actingAs($owner)->patch(route('team.invite.revoke', $foreign))->assertNotFound();
    }

    public function test_the_prune_command_expires_stale_invitations(): void
    {
        $owner = $this->owner();
        [$stale] = $this->pending($owner->organization, $owner, ['expires_at' => now()->subDay()]);
        [$fresh] = $this->pending($owner->organization, $owner, ['email' => 'fresh@example.test']);

        $this->artisan('seo:prune-invitations')->assertSuccessful();

        $this->assertSame(OrganizationInvitation::STATUS_EXPIRED, $stale->fresh()->status);
        $this->assertNull($stale->fresh()->token_hash);
        $this->assertSame(OrganizationInvitation::STATUS_PENDING, $fresh->fresh()->status);
    }
}
