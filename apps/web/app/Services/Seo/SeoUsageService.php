<?php

namespace App\Services\Seo;

use App\Models\Organization;
use App\Models\UsageCounter;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Metered usage with atomic reservation.
 *
 * Two kinds of limit exist:
 *
 *  - *Resource* limits (projects, monitored backlinks) are counted live from
 *    the owning table, so deleting a project frees the slot immediately.
 *  - *Metered* limits (crawl pages per month, API requests per day) accumulate
 *    in usage_counters and roll over on a period boundary.
 *
 * Reservation happens inside a transaction with a row lock, then re-checks
 * under that lock, closing the check-then-act race that lets two concurrent
 * requests both pass a limit.
 */
class SeoUsageService
{
    public function __construct(private readonly SeoEntitlementResolver $entitlements) {}

    public function periodStart(Organization $organization): Carbon
    {
        return now()->startOfMonth();
    }

    public function used(Organization $organization, string $key): int
    {
        return (int) UsageCounter::query()
            ->where('organization_id', $organization->id)
            ->where('key', $key)
            ->whereDate('period_start', $this->periodStart($organization))
            ->value('used');
    }

    public function remaining(Organization $organization, string $key): ?int
    {
        $limit = $this->entitlements->limit($organization, $key);

        if ($limit === null) {
            return null; // unlimited
        }

        return max(0, $limit - $this->used($organization, $key));
    }

    /**
     * Reserve $amount of a metered limit and run $callback inside the same
     * locked transaction. The counter is only incremented if the callback
     * succeeds, so a failure never burns quota.
     *
     * @template TReturn
     *
     * @param  Closure(): TReturn  $callback
     * @return TReturn
     *
     * @throws QuotaExceededException
     */
    public function meter(Organization $organization, string $key, int $amount, Closure $callback): mixed
    {
        $amount = max(0, $amount);
        $limit = $this->entitlements->limit($organization, $key);
        $period = $this->periodStart($organization);

        return DB::transaction(function () use ($organization, $key, $amount, $limit, $period, $callback) {
            $counter = UsageCounter::query()
                ->where('organization_id', $organization->id)
                ->where('key', $key)
                ->whereDate('period_start', $period)
                ->lockForUpdate()
                ->first();

            if ($counter === null) {
                $counter = UsageCounter::create([
                    'organization_id' => $organization->id,
                    'key' => $key,
                    'period_start' => $period,
                    'used' => 0,
                ]);
            }

            if ($limit !== null && $counter->used + $amount > $limit) {
                throw new QuotaExceededException($key, $limit, (int) $counter->used);
            }

            $result = $callback();

            $counter->increment('used', $amount);

            return $result;
        });
    }

    /**
     * Enforce a *resource* limit counted live from its own table.
     *
     * @template TReturn
     *
     * @param  Closure(): int  $currentCount
     * @param  Closure(): TReturn  $callback
     * @return TReturn
     *
     * @throws QuotaExceededException
     */
    public function reserveResource(Organization $organization, string $key, Closure $currentCount, Closure $callback): mixed
    {
        $limit = $this->entitlements->limit($organization, $key);

        return DB::transaction(function () use ($organization, $key, $limit, $currentCount, $callback) {
            // Lock the organization row so two concurrent creates serialize.
            Organization::query()->whereKey($organization->id)->lockForUpdate()->first();

            $used = (int) $currentCount();

            if ($limit !== null && $used >= $limit) {
                throw new QuotaExceededException($key, $limit, $used);
            }

            return $callback();
        });
    }

    /** Refund metered usage, e.g. when a queued job is cancelled before work began. */
    public function refund(Organization $organization, string $key, int $amount): void
    {
        $amount = max(0, $amount);

        if ($amount === 0) {
            return;
        }

        DB::transaction(function () use ($organization, $key, $amount): void {
            $counter = UsageCounter::query()
                ->where('organization_id', $organization->id)
                ->where('key', $key)
                ->whereDate('period_start', $this->periodStart($organization))
                ->lockForUpdate()
                ->first();

            if ($counter === null) {
                return;
            }

            $counter->update(['used' => max(0, $counter->used - $amount)]);
        });
    }

    /** @return array<string, array{limit: int|null, used: int, remaining: int|null}> */
    public function summary(Organization $organization): array
    {
        $out = [];

        foreach ($this->entitlements->limits($organization) as $key => $limit) {
            $used = $this->used($organization, $key);
            $out[$key] = [
                'limit' => $limit === null ? null : (int) $limit,
                'used' => $used,
                'remaining' => $limit === null ? null : max(0, (int) $limit - $used),
            ];
        }

        return $out;
    }
}
