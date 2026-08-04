<?php

namespace App\Services\Seo;

use DomainException;

/**
 * Thrown when an action would exceed a plan limit. Carries the limit key so the
 * UI and the API can render a specific, actionable message instead of a
 * generic failure.
 */
class QuotaExceededException extends DomainException
{
    public function __construct(
        public readonly string $limitKey,
        public readonly int $limit,
        public readonly int $used,
        string $message = '',
    ) {
        parent::__construct($message !== '' ? $message : sprintf(
            'Your plan allows %d %s. Upgrade or remove one to continue.',
            $limit,
            str_replace('_', ' ', $limitKey),
        ));
    }
}
