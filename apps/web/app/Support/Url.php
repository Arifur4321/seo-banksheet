<?php

namespace App\Support;

/**
 * URL normalization shared by projects, the crawler and the audit engine.
 *
 * Normalization is deliberately conservative: it lowercases the scheme and
 * host, strips default ports, removes fragments, and drops a trailing slash on
 * the root path only. It never rewrites the path casing or query order, because
 * those are meaningful to many sites.
 */
final class Url
{
    /** Scheme + host (+ non-default port). No path, no query, no fragment. */
    public static function normalizeOrigin(string $url): string
    {
        $url = trim($url);

        if ($url === '') {
            return '';
        }

        if (! preg_match('~^https?://~i', $url)) {
            $url = 'https://'.ltrim($url, '/');
        }

        $parts = parse_url($url);

        if ($parts === false || ! isset($parts['host'])) {
            return '';
        }

        $scheme = strtolower($parts['scheme'] ?? 'https');
        $host = strtolower($parts['host']);
        $port = $parts['port'] ?? null;

        if (($scheme === 'http' && $port === 80) || ($scheme === 'https' && $port === 443)) {
            $port = null;
        }

        return $scheme.'://'.$host.($port !== null ? ':'.$port : '');
    }

    public static function host(string $url): ?string
    {
        $host = parse_url($url, PHP_URL_HOST);

        return is_string($host) && $host !== '' ? strtolower($host) : null;
    }

    /** Full canonical form used for crawl-queue deduplication. */
    public static function canonicalize(string $url): string
    {
        $parts = parse_url(trim($url));

        if ($parts === false || ! isset($parts['host'])) {
            return '';
        }

        $scheme = strtolower($parts['scheme'] ?? 'https');
        $host = strtolower($parts['host']);
        $port = $parts['port'] ?? null;

        if (($scheme === 'http' && $port === 80) || ($scheme === 'https' && $port === 443)) {
            $port = null;
        }

        $path = $parts['path'] ?? '/';
        if ($path === '') {
            $path = '/';
        }

        $query = isset($parts['query']) && $parts['query'] !== '' ? '?'.$parts['query'] : '';

        return $scheme.'://'.$host.($port !== null ? ':'.$port : '').$path.$query;
    }

    public static function isSameRegistrableHost(string $a, string $b): bool
    {
        $ha = self::host($a);
        $hb = self::host($b);

        if ($ha === null || $hb === null) {
            return false;
        }

        $strip = static fn (string $h): string => preg_replace('/^www\./', '', $h) ?? $h;

        return $strip($ha) === $strip($hb);
    }
}
