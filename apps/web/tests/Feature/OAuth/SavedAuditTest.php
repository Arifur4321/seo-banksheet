<?php

namespace Tests\Feature\OAuth;

use App\Models\Audit;
use App\Models\OauthAccessToken;
use App\Models\OauthClient;
use App\Models\Organization;
use App\Models\PlanEntitlement;
use App\Models\Project;
use App\Models\User;
use App\Services\Seo\AuditPayloadValidator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class SavedAuditTest extends TestCase
{
    use RefreshDatabase;

    private function client(): OauthClient
    {
        // firstOrCreate: several helpers need the client and only one row of
        // it may exist.
        return OauthClient::firstOrCreate(['client_id' => 'banksheet-seo-analyzer'], [
            'name' => 'BankSheet SEO Analyzer',
            'redirect_uris' => ['https://abc.chromiumapp.org/'],
            'scopes' => ['profile.read', 'audits.read', 'audits.write'],
            'is_first_party' => true,
            'is_revoked' => false,
        ]);
    }

    /** Mint a usable token directly — the flow itself is covered elsewhere. */
    private function tokenFor(User $user, array $scopes = ['profile.read', 'audits.read', 'audits.write']): string
    {
        $plain = 'bsa_at_'.Str::random(64);

        OauthAccessToken::create([
            'user_id' => $user->id,
            'oauth_client_id' => $this->client()->id,
            'token_hash' => hash('sha256', $plain),
            'scopes' => $scopes,
            'expires_at' => now()->addHour(),
        ]);

        return $plain;
    }

    private function user(?Organization $organization = null): User
    {
        $organization ??= Organization::factory()->create(['plan' => 'free']);

        return User::factory()->create(['organization_id' => $organization->id, 'email_verified_at' => now()]);
    }

    /** @return array<string, mixed> The exact shape the extension uploads. */
    private function payload(array $overrides = []): array
    {
        return array_replace_recursive([
            'url' => 'https://example.com/guides/vat-returns',
            'analyzed_at' => '2026-07-25T09:00:00+00:00',
            'schema_version' => '1.0.0',
            'ruleset_version' => '1.0.0',
            'scoring_version' => '1.0.0',
            'score' => [
                'overall' => 84,
                'total_rules' => 92,
                'categories' => [
                    [
                        'category' => 'metadata', 'score' => 90, 'passed' => 20, 'failed' => 2,
                        'not_applicable' => 5, 'not_checked' => 2, 'evaluated' => 22,
                        'weight' => 0.25, 'applicable' => true,
                    ],
                ],
                'counts' => ['critical' => 1, 'warning' => 3, 'opportunity' => 4, 'passed' => 60, 'informational' => 24],
                'status_counts' => ['failed' => 8, 'passed' => 60, 'not_applicable' => 20, 'not_checked' => 4],
            ],
            'rules' => [
                ['id' => 'meta.title.present', 'category' => 'metadata', 'severity' => 'passed', 'status' => 'passed'],
                ['id' => 'links.status', 'category' => 'links', 'severity' => 'informational', 'status' => 'not_checked'],
            ],
        ], $overrides);
    }

    // ── the privacy guarantee ───────────────────────────────────────────────

    public function test_a_minimal_payload_is_accepted_and_stored(): void
    {
        $user = $this->user();

        $this->withToken($this->tokenFor($user))
            ->postJson(route('api.audits.store'), $this->payload())
            ->assertCreated()
            ->assertJsonPath('audit.overall_score', 84)
            ->assertJsonPath('audit.host', 'example.com');

        $this->assertDatabaseHas('audits', [
            'organization_id' => $user->organization_id,
            'host' => 'example.com',
            'overall_score' => 84,
            'total_rules' => 92,
        ]);
    }

    /**
     * The heart of Slice 3: the server refuses page content even though the
     * client is the one that promised not to send it.
     */
    public function test_every_page_content_field_is_refused(): void
    {
        $user = $this->user();
        $token = $this->tokenFor($user);

        foreach (AuditPayloadValidator::forbiddenExamples() as $field) {
            $payload = $this->payload();
            $payload[$field] = 'The page title said something private';

            $this->withToken($token)
                ->postJson(route('api.audits.store'), $payload)
                ->assertStatus(422)
                ->assertJsonPath('error.code', 'payload_not_minimal');
        }

        $this->assertDatabaseCount('audits', 0);
    }

    public function test_evidence_nested_inside_a_rule_is_refused(): void
    {
        $user = $this->user();
        $payload = $this->payload();
        $payload['rules'][0]['evidence'] = [['label' => 'Title', 'value' => 'Private page title']];

        $this->withToken($this->tokenFor($user))
            ->postJson(route('api.audits.store'), $payload)
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'payload_not_minimal');
    }

    public function test_evidence_nested_inside_a_category_is_refused(): void
    {
        $user = $this->user();
        $payload = $this->payload();
        $payload['score']['categories'][0]['summary'] = 'Metadata: 90/100 — title was "Private"';

        $this->withToken($this->tokenFor($user))
            ->postJson(route('api.audits.store'), $payload)
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'payload_not_minimal');
    }

    public function test_the_error_explains_why_rather_than_just_refusing(): void
    {
        $payload = $this->payload();
        $payload['findings'] = [];

        $this->withToken($this->tokenFor($this->user()))
            ->postJson(route('api.audits.store'), $payload)
            ->assertStatus(422)
            ->assertJsonPath('error.message', fn (string $message): bool => str_contains($message, 'never page content'));
    }

    public function test_the_stored_row_contains_no_page_text(): void
    {
        $user = $this->user();

        $this->withToken($this->tokenFor($user))->postJson(route('api.audits.store'), $this->payload())->assertCreated();

        $stored = json_encode(Audit::first()->toArray());

        // Rule ids and statuses, yes. Anything resembling page prose, no.
        $this->assertStringContainsString('meta.title.present', $stored);
        $this->assertStringNotContainsString('evidence', $stored);
        $this->assertStringNotContainsString('explanation', $stored);
        $this->assertStringNotContainsString('recommendation', $stored);
    }

    public function test_the_audits_table_has_no_column_that_could_hold_page_content(): void
    {
        // Structural, not behavioural: uploading content cannot silently start
        // working later, because there is nowhere to put it.
        $columns = \Schema::getColumnListing('audits');

        foreach (['evidence', 'explanation', 'recommendation', 'summary', 'raw', 'html', 'content', 'title', 'findings'] as $forbidden) {
            $this->assertNotContains($forbidden, $columns);
        }
    }

    // ── validation ──────────────────────────────────────────────────────────

    public function test_a_malformed_payload_is_rejected(): void
    {
        $token = $this->tokenFor($this->user());

        $this->withToken($token)->postJson(route('api.audits.store'), [])->assertStatus(422);

        $this->withToken($token)
            ->postJson(route('api.audits.store'), $this->payload(['score' => ['overall' => 250]]))
            ->assertStatus(422);

        $this->withToken($token)
            ->postJson(route('api.audits.store'), $this->payload(['url' => 'javascript:alert(1)']))
            ->assertStatus(422);
    }

    public function test_an_unknown_rule_id_shape_is_rejected(): void
    {
        $payload = $this->payload();
        $payload['rules'][0]['id'] = 'DROP TABLE audits';

        $this->withToken($this->tokenFor($this->user()))
            ->postJson(route('api.audits.store'), $payload)
            ->assertStatus(422);
    }

    // ── tenancy, scope and quota ────────────────────────────────────────────

    public function test_saving_requires_the_write_scope(): void
    {
        $token = $this->tokenFor($this->user(), ['profile.read', 'audits.read']);

        $this->withToken($token)
            ->postJson(route('api.audits.store'), $this->payload())
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'insufficient_scope');
    }

    public function test_listing_requires_the_read_scope(): void
    {
        $token = $this->tokenFor($this->user(), ['profile.read']);

        $this->withToken($token)->getJson(route('api.audits.index'))->assertStatus(403);
    }

    public function test_one_workspace_never_sees_another_workspaces_audits(): void
    {
        $mine = $this->user();
        $theirs = $this->user();

        $this->withToken($this->tokenFor($theirs))->postJson(route('api.audits.store'), $this->payload())->assertCreated();

        $this->withToken($this->tokenFor($mine))
            ->getJson(route('api.audits.index'))
            ->assertOk()
            ->assertJsonCount(0, 'audits');
    }

    public function test_deleting_another_workspaces_audit_is_forbidden(): void
    {
        $mine = $this->user();
        $theirs = $this->user();

        $this->withToken($this->tokenFor($theirs))->postJson(route('api.audits.store'), $this->payload())->assertCreated();
        $audit = Audit::first();

        $this->withToken($this->tokenFor($mine))
            ->deleteJson(route('api.audits.destroy', $audit))
            ->assertStatus(403);

        $this->assertDatabaseCount('audits', 1);
    }

    public function test_the_saved_audit_limit_is_enforced_through_the_entitlement_resolver(): void
    {
        $organization = Organization::factory()->create(['plan' => 'free']);
        PlanEntitlement::create(['plan' => 'free', 'organization_id' => $organization->id, 'key' => 'saved_audits', 'value' => 2]);

        $user = $this->user($organization);
        $token = $this->tokenFor($user);

        $this->withToken($token)->postJson(route('api.audits.store'), $this->payload())->assertCreated();
        $this->withToken($token)->postJson(route('api.audits.store'), $this->payload())->assertCreated();

        $this->withToken($token)
            ->postJson(route('api.audits.store'), $this->payload())
            ->assertStatus(402)
            ->assertJsonPath('error.code', 'quota_exceeded')
            ->assertJsonPath('error.limit', 2);

        $this->assertDatabaseCount('audits', 2);
    }

    public function test_deleting_an_audit_frees_the_allowance_again(): void
    {
        $organization = Organization::factory()->create(['plan' => 'free']);
        PlanEntitlement::create(['plan' => 'free', 'organization_id' => $organization->id, 'key' => 'saved_audits', 'value' => 1]);

        $user = $this->user($organization);
        $token = $this->tokenFor($user);

        $this->withToken($token)->postJson(route('api.audits.store'), $this->payload())->assertCreated();
        $this->withToken($token)->postJson(route('api.audits.store'), $this->payload())->assertStatus(402);

        $this->withToken($token)->deleteJson(route('api.audits.destroy', Audit::first()))->assertOk();

        // A resource limit, not a metered one: tidying up gives the slot back.
        $this->withToken($token)->postJson(route('api.audits.store'), $this->payload())->assertCreated();
    }

    // ── convenience behaviour ───────────────────────────────────────────────

    public function test_an_audit_is_attached_to_a_matching_project(): void
    {
        $user = $this->user();
        $project = Project::factory()->create([
            'organization_id' => $user->organization_id,
            'site_url' => 'https://example.com',
        ]);

        $this->withToken($this->tokenFor($user))
            ->postJson(route('api.audits.store'), $this->payload())
            ->assertCreated()
            ->assertJsonPath('audit.project_id', $project->id);
    }

    public function test_an_audit_for_an_untracked_host_is_still_saved(): void
    {
        $user = $this->user();

        $this->withToken($this->tokenFor($user))
            ->postJson(route('api.audits.store'), $this->payload(['url' => 'https://somewhere-else.example/page']))
            ->assertCreated()
            ->assertJsonPath('audit.project_id', null);
    }

    public function test_history_can_be_filtered_to_one_url(): void
    {
        $user = $this->user();
        $token = $this->tokenFor($user);

        $this->withToken($token)->postJson(route('api.audits.store'), $this->payload())->assertCreated();
        $this->withToken($token)->postJson(route('api.audits.store'), $this->payload(['url' => 'https://example.com/other']))->assertCreated();

        $this->withToken($token)
            ->getJson(route('api.audits.index', ['url' => 'https://example.com/guides/vat-returns']))
            ->assertOk()
            ->assertJsonCount(1, 'audits');
    }

    public function test_saving_is_recorded_in_the_activity_log(): void
    {
        $user = $this->user();

        $this->withToken($this->tokenFor($user))->postJson(route('api.audits.store'), $this->payload())->assertCreated();

        $this->assertDatabaseHas('activity_logs', ['user_id' => $user->id, 'action' => 'audit.saved']);
    }
}
