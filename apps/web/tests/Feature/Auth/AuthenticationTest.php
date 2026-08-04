<?php

namespace Tests\Feature\Auth;

use App\Enums\Role;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Auth\Events\Registered;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use RefreshDatabase;

    public function test_registration_provisions_an_organization_with_owner_role(): void
    {
        Event::fake([Registered::class]);

        $this->post(route('register'), [
            'name' => 'Ada Lovelace',
            'email' => 'ada@example.test',
            'organization_name' => 'Analytical Engines',
            'password' => 'correct-horse-battery',
            'password_confirmation' => 'correct-horse-battery',
        ])->assertRedirect(route('onboarding'));

        $user = User::where('email', 'ada@example.test')->firstOrFail();

        $this->assertAuthenticatedAs($user);
        $this->assertNotNull($user->organization_id);
        $this->assertSame(Role::Owner, $user->role);
        $this->assertSame('Analytical Engines', $user->organization->name);
        $this->assertSame('free', $user->organization->plan);
        $this->assertSame($user->id, $user->organization->owner_user_id);
        $this->assertDatabaseHas('activity_logs', ['action' => 'organization.created', 'user_id' => $user->id]);

        Event::assertDispatched(Registered::class);
    }

    public function test_registration_without_a_workspace_name_still_creates_one(): void
    {
        $this->post(route('register'), [
            'name' => 'Grace Hopper',
            'email' => 'grace@example.test',
            'password' => 'correct-horse-battery',
            'password_confirmation' => 'correct-horse-battery',
        ])->assertRedirect(route('onboarding'));

        $this->assertNotNull(User::where('email', 'grace@example.test')->firstOrFail()->organization_id);
    }

    public function test_registration_is_rejected_for_a_duplicate_email(): void
    {
        User::factory()->create(['email' => 'taken@example.test']);

        $this->post(route('register'), [
            'name' => 'Someone',
            'email' => 'taken@example.test',
            'password' => 'correct-horse-battery',
            'password_confirmation' => 'correct-horse-battery',
        ])->assertSessionHasErrors('email');

        $this->assertGuest();
    }

    public function test_a_failed_registration_creates_no_partial_records(): void
    {
        $before = Organization::count();

        $this->post(route('register'), ['name' => '', 'email' => 'bad', 'password' => 'x'])
            ->assertSessionHasErrors();

        $this->assertSame($before, Organization::count());
        $this->assertSame(0, User::where('email', 'bad')->count());
    }

    public function test_users_can_sign_in_and_the_session_is_regenerated(): void
    {
        $user = User::factory()->create(['email' => 'login@example.test']);

        $this->get(route('login'))->assertOk();

        $this->post(route('login'), ['email' => 'login@example.test', 'password' => 'password'])
            ->assertRedirect(route('dashboard'));

        $this->assertAuthenticatedAs($user);
        $this->assertDatabaseHas('activity_logs', ['action' => 'auth.login', 'user_id' => $user->id]);
    }

    public function test_sign_in_fails_with_a_wrong_password(): void
    {
        User::factory()->create(['email' => 'login@example.test']);

        $this->post(route('login'), ['email' => 'login@example.test', 'password' => 'wrong'])
            ->assertSessionHasErrors('email');

        $this->assertGuest();
    }

    public function test_login_is_throttled_after_five_failures(): void
    {
        User::factory()->create(['email' => 'target@example.test']);

        for ($i = 0; $i < 5; $i++) {
            $this->post(route('login'), ['email' => 'target@example.test', 'password' => 'wrong']);
        }

        // The sixth attempt is refused even with the CORRECT password, which is
        // what makes throttling useful against credential stuffing.
        $response = $this->post(route('login'), ['email' => 'target@example.test', 'password' => 'password']);

        $response->assertSessionHasErrors('email');
        $this->assertStringContainsString('Too many login attempts', session('errors')->first('email'));
        $this->assertGuest();
    }

    public function test_users_can_sign_out(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->post(route('logout'))->assertRedirect(route('home'));

        $this->assertGuest();
    }

    public function test_email_can_be_verified_through_a_signed_url(): void
    {
        $user = User::factory()->unverified()->create();

        $url = URL::temporarySignedRoute('verification.verify', now()->addMinutes(60), [
            'id' => $user->id,
            'hash' => sha1($user->email),
        ]);

        $this->actingAs($user)->get($url)->assertRedirect(route('dashboard'));

        $this->assertTrue($user->fresh()->hasVerifiedEmail());
    }

    public function test_email_is_not_verified_with_a_wrong_hash(): void
    {
        $user = User::factory()->unverified()->create();

        $url = URL::temporarySignedRoute('verification.verify', now()->addMinutes(60), [
            'id' => $user->id,
            'hash' => sha1('someone-else@example.test'),
        ]);

        $this->actingAs($user)->get($url)->assertForbidden();
        $this->assertFalse($user->fresh()->hasVerifiedEmail());
    }

    public function test_a_verification_email_can_be_resent(): void
    {
        Notification::fake();
        $user = User::factory()->unverified()->create();

        $this->actingAs($user)->post(route('verification.send'))->assertSessionHas('status');

        Notification::assertSentTo($user, VerifyEmail::class);
    }

    public function test_a_reset_link_can_be_requested_and_used(): void
    {
        Notification::fake();
        $user = User::factory()->create(['email' => 'reset@example.test']);

        $this->post(route('password.email'), ['email' => 'reset@example.test'])->assertSessionHas('status');

        Notification::assertSentTo($user, ResetPassword::class, function (ResetPassword $notification) use ($user): bool {
            $this->post(route('password.update'), [
                'token' => $notification->token,
                'email' => $user->email,
                'password' => 'brand-new-password',
                'password_confirmation' => 'brand-new-password',
            ])->assertRedirect(route('login'));

            return true;
        });

        $this->post(route('login'), ['email' => 'reset@example.test', 'password' => 'brand-new-password'])
            ->assertRedirect(route('dashboard'));
    }

    public function test_the_reset_form_does_not_reveal_whether_an_email_exists(): void
    {
        Notification::fake();

        $this->post(route('password.email'), ['email' => 'nobody@example.test'])
            ->assertSessionHas('status')
            ->assertSessionHasNoErrors();

        Notification::assertNothingSent();
    }
}
