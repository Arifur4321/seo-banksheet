<?php

namespace Database\Factories;

use App\Models\Organization;
use App\Models\Project;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<Project> */
class ProjectFactory extends Factory
{
    protected $model = Project::class;

    public function definition(): array
    {
        $host = Str::lower(Str::random(8)).'.test';

        return [
            'organization_id' => Organization::factory(),
            'name' => fake()->company(),
            // `host` is derived by the site_url mutator — setting it here too
            // would clobber the derived value when a test overrides site_url.
            'site_url' => 'https://'.$host,
            'is_verified' => false,
        ];
    }

    public function verified(string $method = 'meta_tag'): static
    {
        return $this->state(fn () => [
            'is_verified' => true,
            'verified_at' => now(),
            'verification_method' => $method,
        ]);
    }
}
