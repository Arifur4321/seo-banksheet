<?php

namespace Database\Factories;

use App\Models\Organization;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<Organization> */
class OrganizationFactory extends Factory
{
    protected $model = Organization::class;

    public function definition(): array
    {
        $name = fake()->unique()->company();

        return [
            'name' => $name,
            'slug' => Str::slug($name).'-'.Str::lower(Str::random(6)),
            'plan' => 'free',
            'subscription_status' => 'inactive',
            'usage_period_started_at' => now()->startOfMonth(),
        ];
    }

    public function plan(string $plan): static
    {
        return $this->state(fn () => ['plan' => $plan]);
    }
}
