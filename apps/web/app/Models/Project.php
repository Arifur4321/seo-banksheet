<?php

namespace App\Models;

use App\Support\Url;
use Database\Factories\ProjectFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Project extends Model
{
    /** @use HasFactory<ProjectFactory> */
    use HasFactory, SoftDeletes;

    protected $fillable = [
        'organization_id', 'created_by_user_id', 'name', 'site_url', 'host',
        'is_verified', 'verified_at', 'verification_method',
    ];

    protected function casts(): array
    {
        return [
            'is_verified' => 'boolean',
            'verified_at' => 'datetime',
        ];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function verifications(): HasMany
    {
        return $this->hasMany(SiteVerification::class);
    }

    /**
     * Tenant isolation. Every project query in the application goes through
     * here — a platform admin is the only exception, and only for support.
     */
    public function scopeVisibleTo(Builder $query, User $user): void
    {
        if ($user->isPlatformAdmin()) {
            return;
        }

        // A user with no organization can see nothing, rather than everything.
        $query->where('organization_id', $user->organization_id ?? 0);
    }

    public function setSiteUrlAttribute(string $value): void
    {
        $normalized = Url::normalizeOrigin($value);

        $this->attributes['site_url'] = $normalized;
        $this->attributes['host'] = Url::host($normalized) ?? '';
    }
}
