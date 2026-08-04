<?php

namespace Database\Seeders;

use App\Services\Team\OrganizationProvisioner;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(OrganizationProvisioner $provisioner): void
    {
        // Plan limits live in the database so they are tunable without a deploy.
        $written = $provisioner->seedPlanEntitlements();

        $this->command?->info("Seeded {$written} plan entitlement rows.");

        // The extension's OAuth client. Idempotent, so re-seeding is safe.
        $this->call(OauthClientSeeder::class);
    }
}
