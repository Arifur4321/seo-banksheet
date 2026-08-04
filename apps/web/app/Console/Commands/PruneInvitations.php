<?php

namespace App\Console\Commands;

use App\Models\OrganizationInvitation;
use Illuminate\Console\Command;

/**
 * Pending invitations reserve a seat. Once expired they must stop doing so, or
 * an organization slowly loses capacity to invitations nobody will ever accept.
 */
class PruneInvitations extends Command
{
    protected $signature = 'seo:prune-invitations {--dry-run : Report without writing}';

    protected $description = 'Mark expired pending invitations as expired so their reserved seats are released.';

    public function handle(): int
    {
        $query = OrganizationInvitation::query()
            ->where('status', OrganizationInvitation::STATUS_PENDING)
            ->whereNotNull('expires_at')
            ->where('expires_at', '<=', now());

        if ($this->option('dry-run')) {
            $this->info('Would expire '.$query->count().' invitation(s).');

            return self::SUCCESS;
        }

        $count = $query->update([
            'status' => OrganizationInvitation::STATUS_EXPIRED,
            'token_hash' => null,
        ]);

        $this->info('Expired '.$count.' invitation(s).');

        return self::SUCCESS;
    }
}
