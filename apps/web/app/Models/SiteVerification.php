<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SiteVerification extends Model
{
    use HasFactory;

    public const METHOD_DNS_TXT = 'dns_txt';

    public const METHOD_HTML_FILE = 'html_file';

    public const METHOD_META_TAG = 'meta_tag';

    public const METHOD_SEARCH_CONSOLE = 'search_console';

    public const METHODS = [self::METHOD_DNS_TXT, self::METHOD_HTML_FILE, self::METHOD_META_TAG, self::METHOD_SEARCH_CONSOLE];

    public const STATUS_PENDING = 'pending';

    public const STATUS_VERIFIED = 'verified';

    public const STATUS_FAILED = 'failed';

    protected $fillable = [
        'project_id', 'method', 'token', 'status', 'verified_at', 'last_checked_at', 'last_error', 'attempts',
    ];

    protected function casts(): array
    {
        return [
            'verified_at' => 'datetime',
            'last_checked_at' => 'datetime',
        ];
    }

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    /** The exact string the customer must publish, per method. */
    public function expectedValue(): string
    {
        return match ($this->method) {
            self::METHOD_META_TAG => '<meta name="banksheet-seo-verification" content="'.$this->token.'">',
            self::METHOD_DNS_TXT => 'banksheet-seo-verification='.$this->token,
            self::METHOD_HTML_FILE => $this->token,
            default => $this->token,
        };
    }

    public function expectedLocation(): string
    {
        $origin = rtrim((string) $this->project?->site_url, '/');

        return match ($this->method) {
            self::METHOD_META_TAG => $origin.'/  (inside <head>)',
            self::METHOD_DNS_TXT => 'TXT record on '.(string) $this->project?->host,
            self::METHOD_HTML_FILE => $origin.'/banksheet-seo-'.$this->token.'.txt',
            default => $origin,
        };
    }
}
