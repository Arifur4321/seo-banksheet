<?php

namespace Tests\Feature\Auth;

use App\Enums\Role;
use App\Models\Organization;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProfileAndAccountTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_profile_screen_renders(): void
    {
        $this->actingAs(User::factory()->create())->get(route('profile.edit'))->assertOk();
    }

    public function test_the_profile_can_be_updated(): void
    {
        $user = User::factory()->create(['name' => 'Old Name']);

        $this->actingAs($user)->patch(route('profile.update'), [
            'name' => 'New Name',
            'email' => $user->email,
        ])->assertSessionHas('status');

        $this->assertSame('New Name', $user->fresh()->name);
        $this->assertDatabaseHas('activity_logs', ['action' => 'profile.updated', 'user_id' => $user->id]);
    }

    public function test_changing_the_email_clears_verification(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->patch(route('profile.update'), [
            'name' => $user->name,
            'email' => 'changed@example.test',
        ])->assertSessionHas('status');

        $this->assertNull($user->fresh()->email_verified_at);
    }

    public function test_the_password_can_be_updated_with_the_current_one(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->put(route('password.change'), [
            'current_password' => 'password',
            'password' => 'a-much-better-password',
            'password_confirmation' => 'a-much-better-password',
        ])->assertSessionHas('status');

        $this->assertTrue(password_verify('a-much-better-password', $user->fresh()->password));
    }

    public function test_the_password_is_not_updated_with_a_wrong_current_password(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->put(route('password.change'), [
            'current_password' => 'nope',
            'password' => 'a-much-better-password',
            'password_confirmation' => 'a-much-better-password',
        ])->assertSessionHasErrors('current_password');
    }

    public function test_a_sole_owner_can_delete_their_account_and_the_organization_goes_with_it(): void
    {
        $organization = Organization::factory()->create();
        $user = User::factory()->role(Role::Owner)->create(['organization_id' => $organization->id]);
        Project::factory()->create(['organization_id' => $organization->id]);

        $this->actingAs($user)->delete(route('profile.destroy'), ['password' => 'password'])
            ->assertRedirect(route('home'));

        $this->assertGuest();
        $this->assertDatabaseMissing('users', ['id' => $user->id]);
        $this->assertSoftDeleted('organizations', ['id' => $organization->id]);
    }

    public function test_the_last_owner_of_a_populated_organization_cannot_delete_their_account(): void
    {
        $organization = Organization::factory()->create();
        $owner = User::factory()->role(Role::Owner)->create(['organization_id' => $organization->id]);
        User::factory()->role(Role::Member)->create(['organization_id' => $organization->id]);

        $this->actingAs($owner)->delete(route('profile.destroy'), ['password' => 'password'])
            ->assertSessionHasErrors('password');

        $this->assertDatabaseHas('users', ['id' => $owner->id]);
    }

    public function test_a_member_can_delete_their_own_account_without_touching_the_organization(): void
    {
        $organization = Organization::factory()->create();
        User::factory()->role(Role::Owner)->create(['organization_id' => $organization->id]);
        $member = User::factory()->role(Role::Member)->create(['organization_id' => $organization->id]);

        $this->actingAs($member)->delete(route('profile.destroy'), ['password' => 'password'])
            ->assertRedirect(route('home'));

        $this->assertDatabaseMissing('users', ['id' => $member->id]);
        $this->assertDatabaseHas('organizations', ['id' => $organization->id, 'deleted_at' => null]);
    }

    public function test_account_deletion_requires_the_password(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->delete(route('profile.destroy'), ['password' => 'wrong'])
            ->assertSessionHasErrors('password');

        $this->assertDatabaseHas('users', ['id' => $user->id]);
    }
}
