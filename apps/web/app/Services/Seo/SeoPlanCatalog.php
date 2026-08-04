<?php

namespace App\Services\Seo;

use Illuminate\Support\Facades\Log;
use InvalidArgumentException;

/**
 * Read-only view over config/seo.php's plan definitions.
 *
 * Nothing else in the application is allowed to read config('seo.plans')
 * directly, so plan shape stays changeable in one place.
 */
class SeoPlanCatalog
{
    /** @return array<string, array<string, mixed>> */
    public function all(): array
    {
        return (array) config('seo.plans', []);
    }

    public function defaultKey(): string
    {
        return (string) config('seo.default_plan', 'free');
    }

    public function has(string $plan): bool
    {
        return array_key_exists($plan, $this->all());
    }

    /** @return array<string, mixed> */
    public function get(string $plan): array
    {
        $definition = $this->all()[$plan] ?? null;

        if ($definition === null) {
            throw new InvalidArgumentException("Unknown SEO plan [{$plan}].");
        }

        return $definition;
    }

    /**
     * Never throws: an unknown stored plan (legacy value, manual edit) falls
     * back to the default instead of breaking every request that touches
     * entitlements.
     */
    public function resolveKey(?string $plan): string
    {
        if ($plan !== null && $plan !== '' && ! $this->has($plan)) {
            Log::warning('Unknown SEO plan key; falling back to the default plan.', ['stored_plan' => $plan]);
            $plan = null;
        }

        return $plan !== null && $plan !== '' ? $plan : $this->defaultKey();
    }

    public function label(string $plan): string
    {
        return (string) ($this->all()[$plan]['label'] ?? ucfirst($plan));
    }

    /** @return array<string, int|null> */
    public function limits(string $plan): array
    {
        return (array) ($this->get($this->resolveKey($plan))['limits'] ?? []);
    }

    /** @return list<string> */
    public function features(string $plan): array
    {
        return array_values((array) ($this->get($this->resolveKey($plan))['features'] ?? []));
    }

    public function planForStripePrice(?string $priceId): ?string
    {
        if ($priceId === null || $priceId === '') {
            return null;
        }

        foreach ($this->all() as $key => $definition) {
            if (($definition['stripe_price_id'] ?? null) === $priceId) {
                return $key;
            }
        }

        return null;
    }
}
