<?php

namespace App\Services\Projects;

use App\Models\Project;
use App\Models\SiteVerification;
use App\Models\User;
use App\Services\Team\ActivityLogger;
use App\Support\SafeHttp;
use DomainException;
use Illuminate\Support\Str;

/**
 * Proves the customer controls a site before expensive or sensitive features
 * (scheduled crawls, Search Console, long-term monitoring) unlock.
 *
 * Each method is a small branch of check(), so adding a new proof mechanism
 * never touches the HTTP layer. Every outbound request goes through SafeHttp,
 * so verification cannot be turned into an SSRF probe.
 */
class SiteVerificationService
{
    /** Completable with the customer's own DNS or web server, no third party. */
    public const SELF_SERVE_METHODS = [
        SiteVerification::METHOD_META_TAG,
        SiteVerification::METHOD_HTML_FILE,
        SiteVerification::METHOD_DNS_TXT,
    ];

    public function __construct(
        private readonly SafeHttp $http,
        private readonly ActivityLogger $activity,
    ) {}

    public function isAvailable(string $method): bool
    {
        if ($method === SiteVerification::METHOD_SEARCH_CONSOLE) {
            // Hidden, not broken, until Google credentials exist.
            return (bool) config('seo.search_console.enabled')
                && filled(config('seo.search_console.client_id'));
        }

        return in_array($method, self::SELF_SERVE_METHODS, true);
    }

    /** @return list<string> */
    public function availableMethods(): array
    {
        return array_values(array_filter(SiteVerification::METHODS, fn (string $m): bool => $this->isAvailable($m)));
    }

    /** Idempotent: re-requesting a method returns the existing challenge. */
    public function start(Project $project, string $method): SiteVerification
    {
        if (! in_array($method, SiteVerification::METHODS, true)) {
            throw new DomainException(__('Unknown verification method.'));
        }

        if (! $this->isAvailable($method)) {
            throw new DomainException(__('That verification method is not available yet.'));
        }

        $existing = $project->verifications()
            ->where('method', $method)
            ->whereIn('status', [SiteVerification::STATUS_PENDING, SiteVerification::STATUS_FAILED])
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        return $project->verifications()->create([
            'method' => $method,
            'token' => Str::lower(Str::random(32)),
            'status' => SiteVerification::STATUS_PENDING,
        ]);
    }

    /**
     * Run the challenge. Returns true when ownership is proven. An ordinary
     * failure never throws — the reason is stored on the row for the UI.
     */
    public function check(SiteVerification $verification, ?User $actor = null): bool
    {
        $project = $verification->project;
        $verification->increment('attempts');

        try {
            $passed = match ($verification->method) {
                SiteVerification::METHOD_META_TAG => $this->checkMetaTag($project, $verification->token),
                SiteVerification::METHOD_HTML_FILE => $this->checkHtmlFile($project, $verification->token),
                SiteVerification::METHOD_DNS_TXT => $this->checkDnsTxt($project, $verification->token),
                default => throw new DomainException(__('That verification method is not available yet.')),
            };
            $error = null;
        } catch (DomainException $exception) {
            $passed = false;
            $error = $exception->getMessage();
        }

        $verification->forceFill([
            'status' => $passed ? SiteVerification::STATUS_VERIFIED : SiteVerification::STATUS_FAILED,
            'verified_at' => $passed ? now() : null,
            'last_checked_at' => now(),
            'last_error' => $passed ? null : ($error ?? $this->failureHint($verification)),
        ])->save();

        if ($passed) {
            $project->forceFill([
                'is_verified' => true,
                'verified_at' => now(),
                'verification_method' => $verification->method,
            ])->save();

            $this->activity->log($actor, 'project.verified', $project, ['method' => $verification->method]);
        }

        return $passed;
    }

    private function checkMetaTag(Project $project, string $token): bool
    {
        $html = $this->http->getBody($project->site_url.'/');
        $quoted = preg_quote($token, '/');

        // Attribute order and quote style vary between generators.
        return (bool) preg_match('/<meta[^>]+name=["\']banksheet-seo-verification["\'][^>]*content=["\']'.$quoted.'["\']/i', $html)
            || (bool) preg_match('/<meta[^>]+content=["\']'.$quoted.'["\'][^>]*name=["\']banksheet-seo-verification["\']/i', $html);
    }

    private function checkHtmlFile(Project $project, string $token): bool
    {
        return trim($this->http->getBody($project->site_url.'/banksheet-seo-'.$token.'.txt')) === $token;
    }

    private function checkDnsTxt(Project $project, string $token): bool
    {
        $records = @dns_get_record($project->host, DNS_TXT);

        if (! is_array($records)) {
            throw new DomainException(__('The DNS TXT records for this domain could not be read.'));
        }

        foreach ($records as $record) {
            $value = trim((string) ($record['txt'] ?? ''));

            if ($value === 'banksheet-seo-verification='.$token || $value === $token) {
                return true;
            }
        }

        return false;
    }

    private function failureHint(SiteVerification $verification): string
    {
        return match ($verification->method) {
            SiteVerification::METHOD_META_TAG => __('The verification meta tag was not found in the homepage head.'),
            SiteVerification::METHOD_HTML_FILE => __('The verification file was not reachable, or its contents did not match.'),
            SiteVerification::METHOD_DNS_TXT => __('No matching TXT record was found. DNS changes can take time to propagate.'),
            default => __('Verification failed.'),
        };
    }
}
