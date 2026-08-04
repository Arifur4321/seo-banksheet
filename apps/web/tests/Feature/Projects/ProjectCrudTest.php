<?php

namespace Tests\Feature\Projects;

use App\Enums\Role;
use App\Models\Organization;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProjectCrudTest extends TestCase
{
    use RefreshDatabase;

    private function owner(string $plan = 'professional'): User
    {
        $organization = Organization::factory()->plan($plan)->create();

        return User::factory()->role(Role::Owner)->create(['organization_id' => $organization->id]);
    }

    public function test_the_index_lists_only_this_organizations_projects(): void
    {
        $owner = $this->owner();
        $mine = Project::factory()->create(['organization_id' => $owner->organization_id, 'name' => 'My Site']);
        $theirs = Project::factory()->create(['name' => 'Their Site']);

        $this->actingAs($owner)->get(route('projects.index'))
            ->assertOk()
            ->assertSee('My Site')
            ->assertDontSee('Their Site');
    }

    public function test_a_project_can_be_created(): void
    {
        $owner = $this->owner();

        $this->actingAs($owner)->post(route('projects.store'), [
            'name' => 'BankSheet Pro',
            'site_url' => 'banksheet.pro',
        ])->assertRedirect();

        $project = Project::firstOrFail();
        $this->assertSame('https://banksheet.pro', $project->site_url);
        $this->assertSame('banksheet.pro', $project->host);
        $this->assertSame($owner->organization_id, $project->organization_id);
        $this->assertFalse($project->is_verified);
        $this->assertDatabaseHas('activity_logs', ['action' => 'project.created']);
    }

    public function test_the_site_address_is_normalized_before_storage(): void
    {
        $owner = $this->owner();

        $this->actingAs($owner)->post(route('projects.store'), [
            'name' => 'Mixed case',
            'site_url' => 'HTTPS://WWW.BankSheet.PRO:443/pricing?a=1#top',
        ])->assertRedirect();

        $this->assertSame('https://www.banksheet.pro', Project::firstOrFail()->site_url);
    }

    public function test_duplicate_sites_are_rejected_within_an_organization(): void
    {
        $owner = $this->owner();
        Project::factory()->create(['organization_id' => $owner->organization_id, 'site_url' => 'https://banksheet.pro']);

        $this->actingAs($owner)->post(route('projects.store'), [
            'name' => 'Duplicate',
            // Same host, different spelling — normalization makes them equal.
            'site_url' => 'http://BankSheet.pro/',
        ])->assertSessionHasErrors('host');

        $this->assertSame(1, Project::where('organization_id', $owner->organization_id)->count());
    }

    public function test_two_organizations_may_each_track_the_same_public_site(): void
    {
        $a = $this->owner();
        $b = $this->owner();
        Project::factory()->create(['organization_id' => $a->organization_id, 'site_url' => 'https://banksheet.pro']);

        $this->actingAs($b)->post(route('projects.store'), [
            'name' => 'Same site, other tenant',
            'site_url' => 'https://banksheet.pro',
        ])->assertRedirect();

        $this->assertSame(2, Project::count());
    }

    public function test_an_invalid_address_is_rejected(): void
    {
        $this->actingAs($this->owner())->post(route('projects.store'), [
            'name' => 'Bad', 'site_url' => 'not a url at all',
        ])->assertSessionHasErrors();

        $this->assertSame(0, Project::count());
    }

    public function test_the_plan_project_limit_is_enforced(): void
    {
        $owner = $this->owner('free'); // 1 project
        Project::factory()->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($owner)->post(route('projects.store'), [
            'name' => 'Second', 'site_url' => 'https://second.test',
        ])->assertSessionHas('warning');

        $this->assertSame(1, Project::where('organization_id', $owner->organization_id)->count());
    }

    public function test_a_project_can_be_viewed_and_renamed(): void
    {
        $owner = $this->owner();
        $project = Project::factory()->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($owner)->get(route('projects.show', $project))->assertOk();
        $this->actingAs($owner)->get(route('projects.edit', $project))->assertOk();

        $this->actingAs($owner)->patch(route('projects.update', $project), ['name' => 'Renamed'])
            ->assertRedirect(route('projects.show', $project));

        $this->assertSame('Renamed', $project->fresh()->name);
    }

    public function test_the_site_address_cannot_be_changed_after_creation(): void
    {
        $owner = $this->owner();
        $project = Project::factory()->create(['organization_id' => $owner->organization_id, 'site_url' => 'https://original.test']);

        $this->actingAs($owner)->patch(route('projects.update', $project), [
            'name' => 'Renamed', 'site_url' => 'https://hijacked.test',
        ])->assertRedirect();

        $this->assertSame('https://original.test', $project->fresh()->site_url);
    }

    public function test_a_project_is_archived_rather_than_hard_deleted(): void
    {
        $owner = $this->owner();
        $project = Project::factory()->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($owner)->delete(route('projects.destroy', $project))
            ->assertRedirect(route('projects.index'));

        $this->assertSoftDeleted('projects', ['id' => $project->id]);
    }

    public function test_a_member_cannot_archive_a_project(): void
    {
        $owner = $this->owner();
        $member = User::factory()->role(Role::Member)->create(['organization_id' => $owner->organization_id]);
        $project = Project::factory()->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($member)->delete(route('projects.destroy', $project))->assertForbidden();
        $this->assertDatabaseHas('projects', ['id' => $project->id, 'deleted_at' => null]);
    }

    public function test_a_member_can_still_create_and_view_projects(): void
    {
        $owner = $this->owner();
        $member = User::factory()->role(Role::Member)->create(['organization_id' => $owner->organization_id]);

        $this->actingAs($member)->post(route('projects.store'), [
            'name' => 'Member site', 'site_url' => 'https://member.test',
        ])->assertRedirect();

        $this->assertSame(1, Project::count());
    }

    public function test_another_organizations_project_is_not_reachable(): void
    {
        $owner = $this->owner();
        $foreign = Project::factory()->create();

        $this->actingAs($owner)->get(route('projects.show', $foreign))->assertForbidden();
        $this->actingAs($owner)->get(route('projects.edit', $foreign))->assertForbidden();
        $this->actingAs($owner)->patch(route('projects.update', $foreign), ['name' => 'x'])->assertForbidden();
        $this->actingAs($owner)->delete(route('projects.destroy', $foreign))->assertForbidden();
    }

    public function test_the_index_supports_search_and_status_filters(): void
    {
        $owner = $this->owner();
        Project::factory()->create(['organization_id' => $owner->organization_id, 'name' => 'Alpha', 'site_url' => 'https://alpha.test']);
        Project::factory()->verified()->create(['organization_id' => $owner->organization_id, 'name' => 'Beta', 'site_url' => 'https://beta.test']);

        $this->actingAs($owner)->get(route('projects.index', ['q' => 'Alpha']))
            ->assertOk()->assertSee('Alpha')->assertDontSee('Beta');

        $this->actingAs($owner)->get(route('projects.index', ['status' => 'verified']))
            ->assertOk()->assertSee('Beta')->assertDontSee('Alpha');
    }
}
