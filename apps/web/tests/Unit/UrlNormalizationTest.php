<?php

namespace Tests\Unit;

use App\Support\Url;
use PHPUnit\Framework\TestCase;

class UrlNormalizationTest extends TestCase
{
    public function test_origin_normalization(): void
    {
        $this->assertSame('https://banksheet.pro', Url::normalizeOrigin('banksheet.pro'));
        $this->assertSame('https://banksheet.pro', Url::normalizeOrigin('HTTPS://BankSheet.PRO/'));
        $this->assertSame('https://banksheet.pro', Url::normalizeOrigin('https://banksheet.pro:443/a/b?c=1#frag'));
        $this->assertSame('http://banksheet.pro', Url::normalizeOrigin('http://banksheet.pro:80'));
        $this->assertSame('https://banksheet.pro:8443', Url::normalizeOrigin('https://banksheet.pro:8443'));
        $this->assertSame('', Url::normalizeOrigin(''));
    }

    public function test_canonicalization_keeps_path_and_query_but_drops_fragment(): void
    {
        $this->assertSame('https://a.test/p?x=1', Url::canonicalize('HTTPS://A.test/p?x=1#top'));
        $this->assertSame('https://a.test/', Url::canonicalize('https://a.test'));
    }

    public function test_same_registrable_host_ignores_www(): void
    {
        $this->assertTrue(Url::isSameRegistrableHost('https://banksheet.pro/a', 'https://www.banksheet.pro/b'));
        $this->assertFalse(Url::isSameRegistrableHost('https://banksheet.pro', 'https://example.com'));
    }
}
