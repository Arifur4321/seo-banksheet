<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreAuditRequest;
use App\Models\Audit;
use App\Services\Seo\AuditStorageService;
use App\Services\Seo\QuotaExceededException;
use App\Services\Team\ActivityLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

/**
 * Saving and listing audits.
 *
 * Every read goes through `visibleTo()` **and** a policy, per the project's
 * standing rule — one of the two being forgotten should not be enough to leak
 * another organization's data.
 */
class AuditController extends Controller
{
    public function __construct(
        private readonly AuditStorageService $storage,
        private readonly ActivityLogger $activity,
    ) {}

    public function store(StoreAuditRequest $request): JsonResponse
    {
        $user = $request->user();
        $organization = $user->organization;

        if ($organization === null) {
            return response()->json([
                'error' => ['code' => 'no_organization', 'message' => 'This account is not part of a workspace yet.'],
            ], 409);
        }

        try {
            // The raw input, not the validated subset: the allow-list check has
            // to see the keys the client actually sent, including the ones
            // validation would have quietly dropped.
            $audit = $this->storage->store($user, $organization, $request->all());
        } catch (InvalidArgumentException $exception) {
            return response()->json([
                'error' => [
                    'code' => 'payload_not_minimal',
                    'message' => $exception->getMessage(),
                ],
            ], 422);
        } catch (QuotaExceededException $exception) {
            return response()->json([
                'error' => [
                    'code' => 'quota_exceeded',
                    'message' => 'This workspace has reached its saved-audit limit. Delete an audit or upgrade the plan.',
                    'limit' => $exception->limit,
                    'used' => $exception->used,
                ],
            ], 402);
        }

        $this->activity->log($user, 'audit.saved', $audit, ['host' => $audit->host]);

        return response()->json(['audit' => $this->present($audit)], 201);
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();

        $this->authorize('viewAny', Audit::class);

        $query = Audit::query()->visibleTo($user)->latest('analyzed_at');

        if ($request->filled('url')) {
            $query->where('url_hash', hash('sha256', (string) $request->query('url')));
        }

        if ($request->filled('host')) {
            $query->where('host', mb_strtolower((string) $request->query('host')));
        }

        $retention = $this->storage->retentionDays($user->organization);

        if ($retention !== null) {
            $query->where('analyzed_at', '>=', now()->subDays($retention));
        }

        $audits = $query->limit(min(100, max(1, (int) $request->query('limit', 25))))->get();

        return response()->json([
            'audits' => $audits->map(fn (Audit $audit): array => $this->present($audit))->all(),
            'retention_days' => $retention,
        ]);
    }

    public function destroy(Request $request, Audit $audit): JsonResponse
    {
        $this->authorize('delete', $audit);

        $audit->delete();

        return response()->json(['deleted' => true]);
    }

    /** @return array<string, mixed> */
    private function present(Audit $audit): array
    {
        return [
            'id' => $audit->id,
            'url' => $audit->url,
            'host' => $audit->host,
            'project_id' => $audit->project_id,
            'overall_score' => $audit->overall_score,
            'category_scores' => $audit->category_scores,
            'severity_counts' => $audit->severity_counts,
            'status_counts' => $audit->status_counts,
            'total_rules' => $audit->total_rules,
            'ruleset_version' => $audit->ruleset_version,
            'scoring_version' => $audit->scoring_version,
            'analyzed_at' => $audit->analyzed_at->toIso8601String(),
        ];
    }
}
