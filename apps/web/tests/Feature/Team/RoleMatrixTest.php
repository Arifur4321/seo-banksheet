<?php

namespace Tests\Feature\Team;

use App\Enums\Role;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RoleMatrixTest extends TestCase
{
    use RefreshDatabase;

    /** @return array{0: Organization, 1: User, 2: User, 3: User} */
    private function team(): array
    {
        $organization = Organization::factory()->create();
        $owner = User::factory()->role(Role::Owner)->create(['organization_id' => $organization->id]);
        $admin = User::factory()->role(Role::Admin)->create(['organization_id' => $organization->id]);
        $member = User::factory()->role(Role::Member)->create(['organization_id' => $organization->id]);
        $organization->forceFill(['owner_user_id' => $owner->id])->save();

        return [$organization, $owner, $admin, $member];
    }

    public function test_owner_may_invite_admin_and_member(): void
    {
        [, $owner] = $this->team();

        $this->assertTrue($owner->canInviteRole(Role::Admin));
        $this->assertTrue($owner->canInviteRole(Role::Member));
        $this->assertFalse($owner->canInviteRole(Role::Owner));
    }

    public function test_admin_may_invite_member_only(): void
    {
        [, , $admin] = $this->team();

        $this->assertTrue($admin->canInviteRole(Role::Member));
        $this->assertFalse($admin->canInviteRole(Role::Admin));
        $this->assertFalse($admin->canInviteRole(Role::Owner));
    }

    public function test_member_may_invite_nobody(): void
    {
        [$organization, , , $member] = $this->team();

        $this->assertSame([], $member->invitableRoles());
        $this->assertFalse($member->can('manageMembers', $organization));
        $this->assertFalse($member->can('update', $organization));
    }

    public function test_only_the_owner_manages_billing(): void
    {
        [$organization, $owner, $admin, $member] = $this->team();

        $this->assertTrue($owner->can('manageBilling', $organization));
        $this->assertFalse($admin->can('manageBilling', $organization));
        $this->assertFalse($member->can('manageBilling', $organization));
    }

    public function test_only_the_owner_deletes_the_organization(): void
    {
        [$organization, $owner, $admin] = $this->team();

        $this->assertTrue($owner->can('delete', $organization));
        $this->assertFalse($admin->can('delete', $organization));
    }

    public function test_the_owner_can_never_be_removed_or_self_removed(): void
    {
        [$organization, $owner, $admin] = $this->team();

        $this->assertFalse($admin->can('removeMember', $owner));
        $this->assertFalse($owner->can('removeMember', $owner));
    }

    public function test_admin_removes_members_but_not_other_admins(): void
    {
        [$organization, , $admin, $member] = $this->team();
        $otherAdmin = User::factory()->role(Role::Admin)->create(['organization_id' => $organization->id]);

        $this->assertTrue($admin->can('removeMember', $member));
        $this->assertFalse($admin->can('removeMember', $otherAdmin));
    }

    public function test_owner_removes_admins_and_members(): void
    {
        [, $owner, $admin, $member] = $this->team();

        $this->assertTrue($owner->can('removeMember', $admin));
        $this->assertTrue($owner->can('removeMember', $member));
    }

    public function test_roles_never_reach_across_organizations(): void
    {
        [, $owner] = $this->team();
        $stranger = User::factory()->role(Role::Member)->create();

        $this->assertFalse($owner->can('removeMember', $stranger));
    }

    public function test_role_ranking_is_ordered(): void
    {
        $this->assertTrue(Role::Owner->atLeast(Role::Admin));
        $this->assertTrue(Role::Admin->atLeast(Role::Member));
        $this->assertFalse(Role::Member->atLeast(Role::Admin));
    }
}
