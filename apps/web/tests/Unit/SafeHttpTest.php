<?php

namespace Tests\Unit;

use App\Support\SafeHttp;
use DomainException;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SafeHttpTest extends TestCase
{
    private SafeHttp $http;

    protected function setUp(): void
    {
        parent::setUp();
        $this->http = new SafeHttp;
    }

    public static function blockedIps(): array
    {
        return [
            'loopback' => ['127.0.0.1'],
            'loopback range' => ['127.5.5.5'],
            'private 10/8' => ['10.0.0.5'],
            'private 172.16/12' => ['172.16.0.1'],
            'private 192.168/16' => ['192.168.1.1'],
            'link-local / cloud metadata' => ['169.254.169.254'],
            'carrier-grade NAT' => ['100.64.0.1'],
            'this network' => ['0.0.0.0'],
            'multicast' => ['224.0.0.1'],
            'reserved' => ['240.0.0.1'],
            'ipv6 loopback' => ['::1'],
            'ipv6 unspecified' => ['::'],
            'ipv6 unique-local' => ['fd00::1'],
            'ipv6 link-local' => ['fe80::1'],
            'ipv6 multicast' => ['ff02::1'],
            'ipv4-mapped private' => ['::ffff:10.0.0.1'],
            'garbage' => ['not-an-ip'],
        ];
    }

    #[DataProvider('blockedIps')]
    public function test_dangerous_addresses_are_blocked(string $ip): void
    {
        $this->assertTrue($this->http->isBlockedIp($ip), "{$ip} should be blocked");
    }

    public static function allowedIps(): array
    {
        return [['8.8.8.8'], ['1.1.1.1'], ['93.184.216.34'], ['2606:2800:220:1:248:1893:25c8:1946']];
    }

    #[DataProvider('allowedIps')]
    public function test_public_addresses_are_allowed(string $ip): void
    {
        $this->assertFalse($this->http->isBlockedIp($ip), "{$ip} should be allowed");
    }

    public function test_non_http_schemes_are_rejected(): void
    {
        foreach (['file:///etc/passwd', 'gopher://evil.test/', 'ftp://example.com/'] as $url) {
            try {
                $this->http->assertUrlIsSafe($url);
                $this->fail("{$url} should have been rejected");
            } catch (DomainException) {
                $this->addToAssertionCount(1);
            }
        }
    }

    public function test_credentials_in_the_url_are_rejected(): void
    {
        $this->expectException(DomainException::class);
        $this->http->assertUrlIsSafe('https://user:pass@example.com/');
    }

    public function test_localhost_names_are_rejected(): void
    {
        foreach (['http://localhost/', 'http://api.localhost/', 'http://metadata.internal/'] as $url) {
            try {
                $this->http->assertUrlIsSafe($url);
                $this->fail("{$url} should have been rejected");
            } catch (DomainException) {
                $this->addToAssertionCount(1);
            }
        }
    }

    public function test_a_literal_private_ip_host_is_rejected_without_dns(): void
    {
        $this->expectException(DomainException::class);
        $this->http->assertUrlIsSafe('http://169.254.169.254/latest/meta-data/');
    }

    public function test_a_malformed_url_is_rejected(): void
    {
        $this->expectException(DomainException::class);
        $this->http->assertUrlIsSafe('http://');
    }
}
