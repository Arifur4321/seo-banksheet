<?php

namespace Tests\Feature\Billing;

use App\Models\Organization;
use App\Models\PlanEntitlement;
use App\Models\Project;
use App\Services\Seo\QuotaExceededException;
use App\Services\Seo\SeoEntitlementResolver;
use App\Services\Seo\SeoPlanCatalog;
use App\Services\Seo\SeoUsageService;
use App\Services\Team\OrganizationProvisioner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class EntitlementsAndUsageTest extends TestCase
{
    use RefreshDatabase;

    public function test_plan_names_match_the_banksheet_family(): void
    {
        $this->assertSame(
            ['free', 'starter', 'professional', 'enterprise'],
            array_keys(app(SeoPlanCatalog::class)->all()),
        );
    }

    public function test_an_unknown_stored_plan_falls_back_to_the_default(): void
    {
        $catalog = app(SeoPlanCatalog::class);

        $this->assertSame('free', $catalog->resolveKey('legacy-tier'));
        $this->assertSame('free', $catalog->resolveKey(null));
        $this->assertSame('professional', $catalog->resolveKey('professional'));
    }

    public function test_limits_come_from_config_when_no_database_row_exists(): void
    {
        $organization = Organization::factory()->plan('starter')->create();

        $this->assertSame(5, app(SeoEntitlementResolver::class)->limit($organization, 'projects'));
    }

    public function test_a_plan_wide_database_row_overrides_config(): void
    {
        $organization = Organization::factory()->plan('starter')->create();
        PlanEntitlement::create(['plan' => 'starter', 'organization_id' => null, 'key' => 'projects', 'value' => 9]);

        $this->assertSame(9, app(SeoEntitlementResolver::class)->limit($organization, 'projects'));
    }

    public function test_an_organization_override_beats_the_plan_wide_row(): void
    {
        $organization = Organization::factory()->plan('starter')->create();
        PlanEntitlement::create(['plan' => 'starter', 'organization_id' => null, 'key' => 'projects', 'value' => 9]);
        PlanEntitlement::create(['plan' => 'starter', 'organization_id' => $organization->id, 'key' => 'projects', 'value' => 40]);

        $this->assertSame(40, app(SeoEntitlementResolver::class)->limit($organization, 'projects'));
    }

    public function test_a_null_value_means_unlimited(): void
    {
        $organization = Organization::factory()->plan('enterprise')->create();
        PlanEntitlement::create(['plan' => 'enterprise', 'organization_id' => null, 'key' => 'projects', 'value' => null]);

        $resolver = app(SeoEntitlementResolver::class);

        $this->assertNull($resolver->limit($organization, 'projects'));
        $this->assertTrue($resolver->isUnlimited($organization, 'projects'));
    }

    public function test_an_unknown_capability_is_denied_rather_than_allowed(): void
    {
        $organization = Organization::factory()->create();

        $this->assertSame(0, app(SeoEntitlementResolver::class)->limit($organization, 'nonexistent_capability'));
    }

    public function test_features_are_plan_gated(): void
    {
        $resolver = app(SeoEntitlementResolver::class);
        $free = Organization::factory()->plan('free')->create();
        $pro = Organization::factory()->plan('professional')->create();

        $this->assertTrue($resolver->hasFeature($free, 'local_audit'));
        $this->assertFalse($resolver->hasFeature($free, 'site_crawl'));
        $this->assertTrue($resolver->hasFeature($pro, 'site_crawl'));
        $this->assertTrue($resolver->hasFeature($pro, 'search_console'));
    }

    public function test_a_resource_limit_blocks_creation_beyond_the_plan(): void
    {
        $organization = Organization::factory()->plan('free')->create(); // 1 project
        $usage = app(SeoUsageService::class);

        $count = fn (): int => Project::where('organization_id', $organization->id)->count();

        $usage->reserveResource($organization, 'projects', $count, fn () => Project::factory()->create([
            'organization_id' => $organization->id,
        ]));

        $this->expectException(QuotaExceededException::class);

        $usage->reserveResource($organization, 'projects', $count, fn () => Project::factory()->create([
            'organization_id' => $organization->id,
        ]));
    }

    public function test_deleting_a_resource_frees_the_slot_immediately(): void
    {
        $organization = Organization::factory()->plan('free')->create();
        $usage = app(SeoUsageService::class);
        $count = fn (): int => Project::where('organization_id', $organization->id)->count();

        $project = $usage->reserveResource($organization, 'projects', $count, fn () => Project::factory()->create([
            'organization_id' => $organization->id,
        ]));

        $project->forceDelete();

        $second = $usage->reserveResource($organization, 'projects', $count, fn () => Project::factory()->create([
            'organization_id' => $organization->id,
        ]));

        $this->assertNotNull($second->id);
    }

    public function test_metered_usage_accumulates_and_is_enforced(): void
    {
        $organization = Organization::factory()->plan('free')->create(); // 100 crawl pages/month
        $usage = app(SeoUsageService::class);

        $usage->meter($organization, 'crawl_pages_per_month', 60, fn () => true);
        $this->assertSame(60, $usage->used($organization, 'crawl_pages_per_month'));
        $this->assertSame(40, $usage->remaining($organization, 'crawl_pages_per_month'));

        $this->expectException(QuotaExceededException::class);
        $usage->meter($organization, 'crawl_pages_per_month', 50, fn () => true);
    }

    public function test_a_failed_callback_does_not_consume_quota(): void
    {
        $organization = Organization::factory()->plan('free')->create();
        $usage = app(SeoUsageService::class);

        try {
            $usage->meter($organization, 'crawl_pages_per_month', 10, function (): void {
                throw new \RuntimeException('job could not be dispatched');
            });
        } catch (\RuntimeException) {
            // expected
        }

        $this->assertSame(0, $usage->used($organization, 'crawl_pages_per_month'));
    }

    public function test_usage_can_be_refunded_without_going_negative(): void
    {
        $organization = Organization::factory()->create();
        $usage = app(SeoUsageService::class);

        $usage->meter($organization, 'crawl_pages_per_month', 10, fn () => true);
        $usage->refund($organization, 'crawl_pages_per_month', 25);

        $this->assertSame(0, $usage->used($organization, 'crawl_pages_per_month'));
    }

    public function test_unlimited_metered_usage_never_throws(): void
    {
        $organization = Organization::factory()->plan('enterprise')->create();
        PlanEntitlement::create(['plan' => 'enterprise', 'organization_id' => null, 'key' => 'crawl_pages_per_month', 'value' => null]);
        $usage = app(SeoUsageService::class);

        $usage->meter($organization, 'crawl_pages_per_month', 1_000_000, fn () => true);

        $this->assertNull($usage->remaining($organization, 'crawl_pages_per_month'));
    }

    public function test_seeded_entitlements_cover_every_plan_and_limit(): void
    {
        $written = app(OrganizationProvisioner::class)->seedPlanEntitlements();
        $catalog = app(SeoPlanCatalog::class);

        $expected = 0;
        foreach ($catalog->all() as $definition) {
            $expected += count($definition['limits']);
        }

        $this->assertSame($expected, $written);
        $this->assertSame($expected, PlanEntitlement::whereNull('organization_id')->count());
    }

    public function test_usage_summary_reports_every_limit(): void
    {
        $organization = Organization::factory()->plan('starter')->create();
        $summary = app(SeoUsageService::class)->summary($organization);

        $this->assertArrayHasKey('projects', $summary);
        $this->assertArrayHasKey('crawl_pages_per_month', $summary);
        $this->assertSame(5, $summary['projects']['limit']);
        $this->assertSame(0, $summary['projects']['used']);
    }
}
