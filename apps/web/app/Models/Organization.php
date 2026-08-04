<?php

namespace App\Models;

use Database\Factories\OrganizationFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Carbon;

class Organization extends Model
{
    /** @use HasFactory<OrganizationFactory> */
    use HasFactory, SoftDeletes;

    protected $fillable = [
        'name', 'slug', 'owner_user_id', 'plan', 'subscription_status',
        'stripe_id', 'plan_synced_at', 'usage_period_started_at',
    ];

    protected function casts(): array
    {
        return [
            'plan_synced_at' => 'datetime',
            'usage_period_started_at' => 'datetime',
        ];
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_user_id');
    }

    public function invitations(): HasMany
    {
        return $this->hasMany(OrganizationInvitation::class);
    }

    public function projects(): HasMany
    {
        return $this->hasMany(Project::class);
    }

    public function usageCounters(): HasMany
    {
        return $this->hasMany(UsageCounter::class);
    }

    public function entitlementOverrides(): HasMany
    {
        return $this->hasMany(PlanEntitlement::class);
    }

    /** Seats consumed: current members plus invitations still outstanding. */
    public function reservedSeatCount(): int
    {
        return $this->users()->count()
            + $this->invitations()->pendingActive()->count();
    }

    public function usagePeriodStart(): Carbon
    {
        return ($this->usage_period_started_at ?? $this->created_at ?? now())->copy()->startOfMonth();
    }
}
