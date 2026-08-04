<?php

namespace App\Support;

use DomainException;
use Illuminate\Support\Facades\Http;

/**
 * Every outbound request the application makes on a customer's behalf goes
 * through here — site verification now, the crawler in Slice 4.
 *
 * The threat is SSRF: a customer controls the URL, so without validation they
 * could make the server fetch `http://169.254.169.254/` (cloud metadata),
 * `http://127.0.0.1:3306` (internal services) or an internal hostname that
 * resolves to a private address.
 *
 * Defence is layered:
 *   1. Scheme allow-list, no credentials in the URL.
 *   2. DNS resolution *before* connecting, with every resolved address checked
 *      against the blocked ranges — a public hostname pointing at 10.0.0.5 is
 *      rejected.
 *   3. Redirects are followed manually so each hop is re-validated. Following
 *      automatically would let a public URL 302 to an internal one.
 *   4. Bounded time, size and redirect count.
 *
 * Point 3 is also the DNS-rebinding defence: the host is re-resolved and
 * re-checked at every hop rather than trusted once.
 */
class SafeHttp
{
    /** @var list<array{0:string,1:int}> CIDR blocks that must never be reached. */
    private const BLOCKED_V4 = [
        ['0.0.0.0', 8],          // "this" network
        ['10.0.0.0', 8],         // RFC1918 private
        ['100.64.0.0', 10],      // carrier-grade NAT
        ['127.0.0.0', 8],        // loopback
        ['169.254.0.0', 16],     // link-local — includes cloud metadata
        ['172.16.0.0', 12],      // RFC1918 private
        ['192.0.0.0', 24],       // IETF protocol assignments
        ['192.0.2.0', 24],       // TEST-NET-1
        ['192.168.0.0', 16],     // RFC1918 private
        ['198.18.0.0', 15],      // benchmarking
        ['198.51.100.0', 24],    // TEST-NET-2
        ['203.0.113.0', 24],     // TEST-NET-3
        ['224.0.0.0', 4],        // multicast
        ['240.0.0.0', 4],        // reserved
    ];

    public function __construct(
        private readonly int $connectTimeout = 10,
        private readonly int $timeout = 15,
        private readonly int $maxRedirects = 5,
        private readonly int $maxBytes = 2_097_152,
    ) {}

    /**
     * Fetch a URL and return its body, following redirects safely.
     *
     * @throws DomainException on any policy violation or transport failure
     */
    public function getBody(string $url): string
    {
        $current = $url;

        for ($hop = 0; $hop <= $this->maxRedirects; $hop++) {
            $this->assertUrlIsSafe($current);

            try {
                $response = Http::withHeaders([
                    'User-Agent' => (string) config('seo.crawler.user_agent', 'BankSheetSEO/1.0'),
                    'Accept' => 'text/html,text/plain;q=0.9,*/*;q=0.8',
                ])
                    ->connectTimeout($this->connectTimeout)
                    ->timeout($this->timeout)
                    ->withoutRedirecting()   // every hop is re-validated by hand
                    ->get($current);
            } catch (\Throwable $throwable) {
                throw new DomainException(__('The site could not be reached.'));
            }

            if ($response->redirect()) {
                $location = (string) $response->header('Location');

                if ($location === '') {
                    throw new DomainException(__('The site returned a redirect without a destination.'));
                }

                // Relative Location headers are legal; resolve against the hop.
                $current = $this->resolveLocation($current, $location);

                continue;
            }

            if (! $response->successful()) {
                throw new DomainException(__('The site responded with status :status.', ['status' => $response->status()]));
            }

            $body = (string) $response->body();

            // Defence in depth: the transport may not have honoured a size cap.
            return strlen($body) > $this->maxBytes ? substr($body, 0, $this->maxBytes) : $body;
        }

        throw new DomainException(__('Too many redirects.'));
    }

    /** @throws DomainException */
    public function assertUrlIsSafe(string $url): void
    {
        $parts = parse_url($url);

        if ($parts === false || ! isset($parts['scheme'], $parts['host'])) {
            throw new DomainException(__('That URL is not valid.'));
        }

        if (! in_array(strtolower($parts['scheme']), ['http', 'https'], true)) {
            throw new DomainException(__('Only http and https URLs can be fetched.'));
        }

        // user:pass@host would leak credentials and is never legitimate here.
        if (isset($parts['user']) || isset($parts['pass'])) {
            throw new DomainException(__('URLs containing credentials are not allowed.'));
        }

        $host = strtolower($parts['host']);

        if ($host === '' || $host === 'localhost' || str_ends_with($host, '.localhost') || str_ends_with($host, '.internal')) {
            throw new DomainException(__('That host is not allowed.'));
        }

        foreach ($this->resolve($host) as $ip) {
            if ($this->isBlockedIp($ip)) {
                throw new DomainException(__('That host resolves to a private or reserved address.'));
            }
        }
    }

    /**
     * Resolve a hostname to every address it points at. A literal IP is
     * returned as-is so `http://10.0.0.1/` is caught without a DNS lookup.
     *
     * @return list<string>
     */
    public function resolve(string $host): array
    {
        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            return [$host];
        }

        $addresses = [];

        foreach (['A' => DNS_A, 'AAAA' => DNS_AAAA] as $key => $type) {
            $records = @dns_get_record($host, $type);

            if (! is_array($records)) {
                continue;
            }

            foreach ($records as $record) {
                $ip = $record['ip'] ?? $record['ipv6'] ?? null;

                if (is_string($ip) && $ip !== '') {
                    $addresses[] = $ip;
                }
            }
        }

        if ($addresses === []) {
            throw new DomainException(__('That host name could not be resolved.'));
        }

        return array_values(array_unique($addresses));
    }

    public function isBlockedIp(string $ip): bool
    {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            foreach (self::BLOCKED_V4 as [$subnet, $bits]) {
                if ($this->inCidr($ip, $subnet, $bits)) {
                    return true;
                }
            }

            return false;
        }

        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) !== false) {
            $normalized = strtolower((string) inet_ntop((string) inet_pton($ip)));

            // ::, ::1 loopback, fc00::/7 unique-local, fe80::/10 link-local,
            // ff00::/8 multicast.
            if ($normalized === '::' || $normalized === '::1') {
                return true;
            }

            $first = substr($normalized, 0, 2);

            if (in_array($first, ['fc', 'fd', 'ff'], true)) {
                return true;
            }

            if (str_starts_with($normalized, 'fe8') || str_starts_with($normalized, 'fe9')
                || str_starts_with($normalized, 'fea') || str_starts_with($normalized, 'feb')) {
                return true;
            }

            // IPv4-mapped (::ffff:10.0.0.1) must be judged by its v4 address.
            if (str_starts_with($normalized, '::ffff:')) {
                $mapped = substr($normalized, 7);

                return filter_var($mapped, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false
                    && $this->isBlockedIp($mapped);
            }

            return false;
        }

        // Unparseable: refuse rather than guess.
        return true;
    }

    private function inCidr(string $ip, string $subnet, int $bits): bool
    {
        $ipLong = ip2long($ip);
        $subnetLong = ip2long($subnet);

        if ($ipLong === false || $subnetLong === false) {
            return false;
        }

        $mask = $bits === 0 ? 0 : (-1 << (32 - $bits));

        return ($ipLong & $mask) === ($subnetLong & $mask);
    }

    private function resolveLocation(string $base, string $location): string
    {
        if (preg_match('~^https?://~i', $location)) {
            return $location;
        }

        $parts = parse_url($base);
        $origin = ($parts['scheme'] ?? 'https').'://'.($parts['host'] ?? '')
            .(isset($parts['port']) ? ':'.$parts['port'] : '');

        return $origin.'/'.ltrim($location, '/');
    }
}
