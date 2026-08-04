import { describe, expect, it } from 'vitest';
import {
    MAX_TEXT_LENGTH,
    sanitizeCount,
    sanitizeMultiline,
    sanitizeStringArray,
    sanitizeText,
    sanitizeUrl,
} from '@/shared/sanitize';
import { canonicalizeUrl, hostOf, isRestrictedUrl, isSameSite, resolveUrl, restrictionReason } from '@/shared/url';

describe('sanitizeText', () => {
    it('strips control, zero-width and bidi characters', () => {
        expect(sanitizeText('a\u0000b\u200Bc\u202Ed')).toBe('abcd');
    });

    it('collapses whitespace and trims', () => {
        expect(sanitizeText('  a   \n b  ')).toBe('a b');
    });

    it('bounds length', () => {
        expect(sanitizeText('x'.repeat(5000))).toHaveLength(MAX_TEXT_LENGTH);
        expect(sanitizeText('x'.repeat(50), 10)).toHaveLength(10);
    });

    it('returns an empty string for anything that is not a string', () => {
        expect(sanitizeText(null)).toBe('');
        expect(sanitizeText(undefined)).toBe('');
        expect(sanitizeText(42)).toBe('');
        expect(sanitizeText({ toString: () => 'nope' })).toBe('');
    });
});

describe('sanitizeMultiline', () => {
    it('keeps paragraph breaks but caps runs of blank lines', () => {
        expect(sanitizeMultiline('a\n\n\n\n\nb')).toBe('a\n\nb');
    });
});

describe('sanitizeUrl', () => {
    it.each(['javascript:alert(1)', 'JavaScript:alert(1)', '  javascript:alert(1)', 'data:text/html,<b>x', 'vbscript:x', 'file:///etc/passwd'])(
        'rejects %s',
        (value) => {
            expect(sanitizeUrl(value)).toBe('');
        },
    );

    it.each(['https://example.com/a?b=c#d', 'http://example.com', '/relative/path', 'mailto:a@example.com'])(
        'keeps %s',
        (value) => {
            expect(sanitizeUrl(value)).toBe(value);
        },
    );
});

describe('sanitizeStringArray and sanitizeCount', () => {
    it('bounds arrays and drops non-strings', () => {
        expect(sanitizeStringArray(['a', 1, null, 'b'])).toEqual(['a', 'b']);
        expect(sanitizeStringArray(Array.from({ length: 500 }, () => 'a'), 3)).toHaveLength(3);
        expect(sanitizeStringArray('not an array')).toEqual([]);
    });

    it('bounds counts and rejects nonsense', () => {
        expect(sanitizeCount(5.9)).toBe(5);
        expect(sanitizeCount(-1)).toBe(0);
        expect(sanitizeCount(Number.NaN)).toBe(0);
        expect(sanitizeCount(Number.POSITIVE_INFINITY)).toBe(0);
        expect(sanitizeCount(10, 5)).toBe(5);
    });
});

describe('resolveUrl and canonicalizeUrl', () => {
    it('resolves relative addresses against a base', () => {
        expect(resolveUrl('/a', 'https://example.com/b/c')).toBe('https://example.com/a');
        expect(resolveUrl('d', 'https://example.com/b/c')).toBe('https://example.com/b/d');
    });

    it('returns an empty string rather than throwing on a malformed address', () => {
        expect(resolveUrl('http://[bad', 'https://example.com')).toBe('');
    });

    it('drops fragments and default ports, and lowercases the host', () => {
        expect(canonicalizeUrl('https://EXAMPLE.com:443/Path?q=1#frag')).toBe('https://example.com/Path?q=1');
        expect(canonicalizeUrl('http://example.com:80/')).toBe('http://example.com/');
    });

    it('preserves path case and query order, which many sites treat as significant', () => {
        expect(canonicalizeUrl('https://example.com/A/B?z=1&a=2')).toBe('https://example.com/A/B?z=1&a=2');
    });
});

describe('isSameSite', () => {
    it('ignores a www prefix', () => {
        expect(isSameSite('https://www.example.com/a', 'https://example.com/b')).toBe(true);
    });

    it('does not treat a different host as the same site', () => {
        expect(isSameSite('https://other.com', 'https://example.com')).toBe(false);
        expect(isSameSite('', 'https://example.com')).toBe(false);
    });
});

describe('isRestrictedUrl', () => {
    it.each([
        'chrome://extensions',
        'chrome-extension://abc/page.html',
        'edge://settings',
        'about:blank',
        'devtools://devtools/bundled/x.html',
        'view-source:https://example.com',
        'moz-extension://abc/x',
        'file:///C:/tmp/page.html',
        'https://chromewebstore.google.com/detail/x',
        'https://chrome.google.com/webstore/detail/x',
        'ftp://example.com/file',
        '',
        'not a url',
    ])('treats %s as restricted', (url) => {
        expect(isRestrictedUrl(url)).toBe(true);
    });

    it.each(['https://example.com/page', 'http://example.com/page', 'https://chrome.google.com/other'])(
        'treats %s as analyzable',
        (url) => {
            expect(isRestrictedUrl(url)).toBe(false);
        },
    );
});

describe('restrictionReason', () => {
    it('explains each restricted case in plain language', () => {
        expect(restrictionReason('chrome://extensions')).toMatch(/browser pages/i);
        expect(restrictionReason('chrome-extension://abc/x')).toMatch(/extension pages/i);
        expect(restrictionReason('file:///tmp/a.html')).toMatch(/file access/i);
        expect(restrictionReason('https://chromewebstore.google.com/x')).toMatch(/web store/i);
        expect(restrictionReason('')).toMatch(/no page/i);
        expect(restrictionReason('nonsense')).toMatch(/valid web address/i);
    });
});

describe('hostOf', () => {
    it('lowercases and returns an empty string for a malformed URL', () => {
        expect(hostOf('https://EXAMPLE.com/x')).toBe('example.com');
        expect(hostOf('nope')).toBe('');
    });
});
