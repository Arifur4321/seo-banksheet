<?php

namespace Tests\Feature\Team;

use App\Models\Organization;
use App\Models\Project;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TenantIsolationTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_visible_scope_hides_other_organizations_projects(): void
    {
        $mine = Project::factory()->create();
        $theirs = Project::factory()->create();
        $user = User::factory()->create(['organization_id' => $mine->organization_id]);

        $visible = Project::query()->visibleTo($user)->pluck('id');

        $this->assertTrue($visible->contains($mine->id));
        $this->assertFalse($visible->contains($theirs->id));
    }

    public function test_a_user_without_an_organization_sees_nothing(): void
    {
        Project::factory()->count(3)->create();
        $orphan = User::factory()->withoutOrganization()->create();

        $this->assertSame(0, Project::query()->visibleTo($orphan)->count());
    }

    public function test_a_platform_admin_can_see_across_organizations_for_support(): void
    {
        Project::factory()->count(2)->create();
        $admin = User::factory()->platformAdmin()->create();

        $this->assertSame(2, Project::query()->visibleTo($admin)->count());
    }

    public function test_the_policy_refuses_a_project_from_another_organization(): void
    {
        $mine = Project::factory()->create();
        $theirs = Project::factory()->create();
        $user = User::factory()->create(['organization_id' => $mine->organization_id]);

        $this->assertTrue($user->can('view', $mine));
        $this->assertFalse($user->can('view', $theirs));
        $this->assertFalse($user->can('update', $theirs));
        $this->assertFalse($user->can('delete', $theirs));
    }

    public function test_project_hosts_are_unique_per_organization_but_shareable_across_them(): void
    {
        $a = Organization::factory()->create();
        $b = Organization::factory()->create();

        Project::factory()->create(['organization_id' => $a->id, 'site_url' => 'https://banksheet.pro']);
        // A different tenant auditing the same public site is legitimate.
        $other = Project::factory()->create(['organization_id' => $b->id, 'site_url' => 'https://banksheet.pro']);

        $this->assertSame('banksheet.pro', $other->host);

        $this->expectException(QueryException::class);
        Project::factory()->create(['organization_id' => $a->id, 'site_url' => 'https://banksheet.pro']);
    }

    public function test_site_url_is_normalized_on_assignment(): void
    {
        $project = Project::factory()->create(['site_url' => 'HTTPS://WWW.BankSheet.PRO:443/some/path?x=1']);

        $this->assertSame('https://www.banksheet.pro', $project->site_url);
        $this->assertSame('www.banksheet.pro', $project->host);
    }
}
