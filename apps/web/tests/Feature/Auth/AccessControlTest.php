<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class AccessControlTest extends TestCase
{
    use RefreshDatabase;

    public static function protectedRoutes(): array
    {
        return [
            'dashboard' => ['dashboard'],
            'projects' => ['projects.index'],
            'team' => ['team.index'],
            'usage' => ['usage'],
        ];
    }

    #[DataProvider('protectedRoutes')]
    public function test_guests_are_redirected_to_login(string $route): void
    {
        $this->get(route($route))->assertRedirect(route('login'));
    }

    #[DataProvider('protectedRoutes')]
    public function test_unverified_users_are_sent_to_the_verification_notice(string $route): void
    {
        $user = User::factory()->unverified()->create();

        $this->actingAs($user)->get(route($route))->assertRedirect(route('verification.notice'));
    }

    #[DataProvider('protectedRoutes')]
    public function test_verified_members_may_enter(string $route): void
    {
        $this->actingAs(User::factory()->create())->get(route($route))->assertOk();
    }

    public function test_a_user_without_an_organization_is_sent_to_create_one(): void
    {
        $user = User::factory()->withoutOrganization()->create();

        $this->actingAs($user)->get(route('dashboard'))->assertRedirect(route('organizations.create'));
    }

    public function test_private_pages_are_noindex(): void
    {
        $this->actingAs(User::factory()->create())
            ->get(route('dashboard'))
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow');
    }

    public function test_the_public_home_page_is_indexable(): void
    {
        $response = $this->get(route('home'));

        $response->assertOk();
        $this->assertNull($response->headers->get('X-Robots-Tag'));
    }

    public function test_the_health_endpoint_answers(): void
    {
        $this->get('/up')->assertOk();
        $this->getJson('/api/v1/health')->assertOk()->assertJsonPath('status', 'ok');
    }

    public function test_an_outdated_extension_client_is_told_to_update(): void
    {
        $this->getJson('/api/v1/health', ['X-BankSheet-SEO-Client' => '0.1.0'])
            ->assertStatus(426)
            ->assertJsonPath('error.code', 'client_outdated');
    }

    public function test_a_current_extension_client_is_accepted(): void
    {
        $this->getJson('/api/v1/health', ['X-BankSheet-SEO-Client' => '1.0.0'])->assertOk();
    }
}
