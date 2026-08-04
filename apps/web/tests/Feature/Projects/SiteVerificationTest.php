<?php

namespace Tests\Feature\Projects;

use App\Enums\Role;
use App\Models\Organization;
use App\Models\Project;
use App\Models\SiteVerification;
use App\Models\User;
use App\Services\Projects\SiteVerificationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SiteVerificationTest extends TestCase
{
    use RefreshDatabase;

    private function ownerWithProject(): array
    {
        $organization = Organization::factory()->plan('professional')->create();
        $owner = User::factory()->role(Role::Owner)->create(['organization_id' => $organization->id]);
        $project = Project::factory()->create([
            'organization_id' => $organization->id,
            'site_url' => 'https://example.com',
        ]);

        return [$owner, $project];
    }

    public function test_a_verification_challenge_can_be_started(): void
    {
        [$owner, $project] = $this->ownerWithProject();

        $this->actingAs($owner)->post(route('projects.verifications.store', $project), ['method' => 'meta_tag'])
            ->assertRedirect();

        $verification = SiteVerification::firstOrFail();
        $this->assertSame('meta_tag', $verification->method);
        $this->assertSame('pending', $verification->status);
        $this->assertSame(32, strlen($verification->token));
    }

    public function test_starting_the_same_method_twice_reuses_the_challenge(): void
    {
        [$owner, $project] = $this->ownerWithProject();
        $service = app(SiteVerificationService::class);

        $first = $service->start($project, 'meta_tag');
        $second = $service->start($project, 'meta_tag');

        $this->assertSame($first->id, $second->id);
    }

    public function test_meta_tag_verification_passes_when_the_tag_is_present(): void
    {
        [$owner, $project] = $this->ownerWithProject();
        $verification = app(SiteVerificationService::class)->start($project, 'meta_tag');

        Http::fake(['https://example.com/*' => Http::response(
            '<html><head><meta name="banksheet-seo-verification" content="'.$verification->token.'"></head><body>Hi</body></html>',
        )]);

        $this->actingAs($owner)->post(route('projects.verifications.check', [$project, $verification]))
            ->assertSessionHas('status');

        $this->assertTrue($project->fresh()->is_verified);
        $this->assertSame('meta_tag', $project->fresh()->verification_method);
        $this->assertSame('verified', $verification->fresh()->status);
    }

    public function test_meta_tag_verification_fails_cleanly_when_the_tag_is_absent(): void
    {
        [$owner, $project] = $this->ownerWithProject();
        $verification = app(SiteVerificationService::class)->start($project, 'meta_tag');

        Http::fake(['https://example.com/*' => Http::response('<html><head></head><body>Nothing here</body></html>')]);

        $this->actingAs($owner)->post(route('projects.verifications.check', [$project, $verification]))
            ->assertSessionHas('warning');

        $this->assertFalse($project->fresh()->is_verified);
        $this->assertSame('failed', $verification->fresh()->status);
        $this->assertNotNull($verification->fresh()->last_error);
    }

    public function test_html_file_verification_passes_on_exact_content(): void
    {
        [$owner, $project] = $this->ownerWithProject();
        $verification = app(SiteVerificationService::class)->start($project, 'html_file');

        Http::fake(['https://example.com/*' => Http::response($verification->token."\n")]);

        $this->assertTrue(app(SiteVerificationService::class)->check($verification->fresh(), $owner));
        $this->assertTrue($project->fresh()->is_verified);
    }

    public function test_search_console_verification_is_hidden_while_credentials_are_absent(): void
    {
        config(['seo.search_console.enabled' => false, 'seo.search_console.client_id' => null]);
        $service = app(SiteVerificationService::class);

        $this->assertFalse($service->isAvailable('search_console'));
        $this->assertNotContains('search_console', $service->availableMethods());
        $this->assertContains('meta_tag', $service->availableMethods());
    }

    public function test_starting_search_console_verification_is_refused_while_disabled(): void
    {
        [$owner, $project] = $this->ownerWithProject();

        $this->actingAs($owner)->post(route('projects.verifications.store', $project), ['method' => 'search_console'])
            ->assertSessionHas('warning');

        $this->assertSame(0, SiteVerification::count());
    }

    public function test_verification_of_another_organizations_project_is_forbidden(): void
    {
        [$owner] = $this->ownerWithProject();
        $foreign = Project::factory()->create();

        $this->actingAs($owner)->post(route('projects.verifications.store', $foreign), ['method' => 'meta_tag'])
            ->assertForbidden();
    }

    public function test_a_verification_from_another_project_cannot_be_checked(): void
    {
        [$owner, $project] = $this->ownerWithProject();
        $other = Project::factory()->create(['organization_id' => $owner->organization_id]);
        $verification = app(SiteVerificationService::class)->start($other, 'meta_tag');

        $this->actingAs($owner)->post(route('projects.verifications.check', [$project, $verification]))
            ->assertNotFound();
    }
}
