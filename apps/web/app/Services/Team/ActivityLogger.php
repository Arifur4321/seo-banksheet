<?php

namespace App\Services\Team;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Request;

/**
 * Append-only record of account-significant actions. Context is deliberately
 * small and must never contain tokens, passwords or page content.
 */
class ActivityLogger
{
    public function log(?User $actor, string $action, ?Model $subject = null, array $context = []): ActivityLog
    {
        return ActivityLog::create([
            'organization_id' => $actor?->organization_id,
            'user_id' => $actor?->id,
            'action' => $action,
            'subject_type' => $subject !== null ? $subject::class : null,
            'subject_id' => $subject?->getKey(),
            'context' => $this->scrub($context),
            'ip_address' => Request::ip(),
        ]);
    }

    /** @param array<string, mixed> $context */
    private function scrub(array $context): array
    {
        $forbidden = ['password', 'token', 'token_hash', 'secret', 'access_token', 'refresh_token', 'authorization'];

        foreach (array_keys($context) as $key) {
            foreach ($forbidden as $needle) {
                if (str_contains(strtolower((string) $key), $needle)) {
                    $context[$key] = '[redacted]';
                }
            }
        }

        return $context;
    }
}
