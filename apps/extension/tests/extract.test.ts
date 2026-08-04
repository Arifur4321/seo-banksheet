import { describe, expect, it } from 'vitest';
import {
    extractContent,
    extractHeadings,
    extractLinks,
    extractMeta,
    extractPerformance,
    extractSocial,
    extractStructuredData,
    extractTechnical,
} from '@/audit/extractors/extract';
import { DEFAULT_URL, extractFixture, fixtureDocument } from './fixtures/load';

describe('extractMeta', () => {
    it('reads every metadata field from a well-formed page', () => {
        const meta = extractMeta(fixtureDocument('well-optimized'), DEFAULT_URL);

        expect(meta.title).toBe('Filing VAT returns in the UK: a practical 2026 guide');
        expect(meta.titleCount).toBe(1);
        expect(meta.description).toContain('step-by-step walkthrough');
        expect(meta.descriptionCount).toBe(1);
        expect(meta.canonicalResolved).toBe('https://example.com/guides/vat-returns');
        expect(meta.canonicalCount).toBe(1);
        expect(meta.charset).toBe('utf-8');
        expect(meta.viewport).toContain('width=device-width');
        expect(meta.lang).toBe('en-GB');
        expect(meta.favicon).toBe('https://example.com/favicon.ico');
    });

    it('returns nulls rather than guesses when metadata is absent', () => {
        const meta = extractMeta(fixtureDocument('missing-metadata'), DEFAULT_URL);

        expect(meta.title).toBeNull();
        expect(meta.description).toBeNull();
        expect(meta.canonical).toBeNull();
        expect(meta.viewport).toBeNull();
        expect(meta.lang).toBeNull();
        expect(meta.favicon).toBeNull();
        expect(meta.robots).toBe('noindex, nofollow');
        expect(meta.refresh).toBe('5; url=/somewhere-else');
        expect(meta.generator).toBe('ExampleCMS 4.2');
    });

    it('reads hreflang and pagination hints', () => {
        const meta = extractMeta(fixtureDocument('hreflang'), 'https://example.com/intl');

        expect(meta.hreflang).toHaveLength(3);
        expect(meta.hreflang.map((entry) => entry.lang)).toEqual(['en-gb', 'fr-fr', 'x-default']);
        expect(meta.prev).toBe('https://example.com/intl?page=1');
        expect(meta.next).toBe('https://example.com/intl?page=3');
    });

    it('refuses a javascript: canonical', () => {
        const meta = extractMeta(fixtureDocument('malicious'), DEFAULT_URL);

        // sanitizeUrl rejects the scheme; resolution must not produce something
        // the panel would render as a clickable destination.
        expect(meta.canonicalResolved).toBeNull();
        // The raw value is still surfaced, as text, so the problem is visible.
        expect(meta.canonical).toContain('javascript:');
    });
});

describe('extractHeadings', () => {
    it('records level, text and emptiness in document order', () => {
        const headings = extractHeadings(fixtureDocument('multiple-h1'));

        expect(headings.map((heading) => heading.level)).toEqual([1, 1, 1, 4, 2]);
        expect(headings[0]?.text).toBe('First headline');
        expect(headings[4]?.empty).toBe(true);
    });
});

describe('extractContent', () => {
    it('counts only visible words', () => {
        const content = extractContent(fixtureDocument('well-optimized'));

        expect(content.wordCount).toBeGreaterThan(100);
        expect(content.paragraphCount).toBe(6);
        expect(content.sentenceCount).toBeGreaterThan(5);
        expect(content.topTerms.length).toBeGreaterThan(0);
    });

    it('returns zeroes for an empty document without throwing', () => {
        const content = extractContent(fixtureDocument('empty'));

        expect(content.wordCount).toBe(0);
        expect(content.topTerms).toEqual([]);
        expect(content.textSample).toBe('');
    });

    it('ignores script and style text', () => {
        const doc = new DOMParser().parseFromString(
            '<html><body><script>const hidden = "aaaa bbbb cccc";</script><style>.x{color:red}</style><p>Only these five words count</p></body></html>',
            'text/html',
        );

        expect(extractContent(doc).wordCount).toBe(5);
    });
});

describe('extractLinks', () => {
    const links = extractLinks(fixtureDocument('links-mixed'), DEFAULT_URL, true);

    it('classifies every link kind', () => {
        const kinds = links.map((link) => link.kind);

        expect(kinds).toContain('internal');
        expect(kinds).toContain('external');
        expect(kinds).toContain('same_page');
        expect(kinds).toContain('mailto');
        expect(kinds).toContain('tel');
        expect(kinds).toContain('javascript');
        expect(kinds).toContain('data');
    });

    it('treats a www variant of the page host as internal', () => {
        const wwwLink = links.find((link) => link.resolved.includes('www.example.com'));

        expect(wwwLink?.kind).toBe('internal');
    });

    it('never claims a status it has not observed', () => {
        expect(links.every((link) => link.status === 'not_checked')).toBe(true);
    });

    it('records rel tokens, target and empty hrefs', () => {
        const sponsored = links.find((link) => link.rel.includes('sponsored'));
        const blank = links.find((link) => link.targetBlank);
        const empty = links.filter((link) => link.isEmptyHref);

        expect(sponsored?.rel).toContain('nofollow');
        expect(blank?.resolved).toContain('partner.example.net');
        // href="" and a missing href attribute both count.
        expect(empty).toHaveLength(2);
    });

    it('flags http destinations from an https page', () => {
        expect(links.some((link) => link.insecure)).toBe(true);
    });

    it('marks an image-only link', () => {
        expect(links.some((link) => link.imageOnly)).toBe(true);
    });

    it('never exposes a javascript: href as a resolved destination', () => {
        const js = links.find((link) => link.kind === 'javascript');

        expect(js?.resolved).toBe('');
    });
});

describe('extractSocial', () => {
    it('splits og and twitter namespaces', () => {
        const social = extractSocial(fixtureDocument('well-optimized'));

        expect(social.og['title']).toContain('Filing VAT returns');
        expect(social.og['type']).toBe('article');
        expect(social.og['site_name']).toBe('Example Accounting');
        expect(social.twitter['card']).toBe('summary_large_image');
    });

    it('returns empty maps when no social tags exist', () => {
        const social = extractSocial(fixtureDocument('empty'));

        expect(social.og).toEqual({});
        expect(social.twitter).toEqual({});
    });
});

describe('extractStructuredData', () => {
    const records = extractStructuredData(fixtureDocument('invalid-jsonld'));

    it('separates valid from invalid blocks', () => {
        const jsonLd = records.filter((record) => record.format === 'json-ld');

        expect(jsonLd).toHaveLength(4);
        expect(jsonLd.filter((record) => !record.valid)).toHaveLength(1);
        expect(jsonLd.find((record) => !record.valid)?.error).toBeTruthy();
    });

    it('records context, graph usage and property names', () => {
        const graphBlock = records.find((record) => record.usesGraph === true);

        expect(graphBlock?.types).toEqual(expect.arrayContaining(['Organization', 'WebSite']));
        expect(graphBlock?.hasContext).toBe(true);
        expect(graphBlock?.contextValue).toBe('https://schema.org');
        expect(graphBlock?.properties).toContain('name');
    });

    it('notices a block with no @context and no @type', () => {
        const bare = records.find((record) => record.valid && record.types.length === 0);

        expect(bare?.hasContext).toBe(false);
    });

    it('detects microdata and RDFa', () => {
        expect(records.find((record) => record.format === 'microdata')?.types).toContain('Person');
        expect(records.find((record) => record.format === 'rdfa')?.types).toContain('foaf:Person');
    });

    it('parses JSON without evaluating it', () => {
        // The malicious fixture closes the script tag mid-value; the parser must
        // fail cleanly rather than executing anything.
        const hostile = extractStructuredData(fixtureDocument('malicious'));

        expect(hostile.every((record) => record.format !== 'json-ld' || record.valid === false)).toBe(true);
    });
});

describe('extractTechnical', () => {
    it('collects duplicate ids', () => {
        const technical = extractTechnical(fixtureDocument('duplicate-ids'), DEFAULT_URL);

        expect(technical.duplicateIds).toEqual(expect.arrayContaining(['main', 'other']));
    });

    it('collects mixed content only on https pages', () => {
        const secure = extractTechnical(fixtureDocument('mixed-content'), 'https://example.com/p');
        const insecure = extractTechnical(fixtureDocument('mixed-content'), 'http://example.com/p');

        expect(secure.mixedContent.length).toBeGreaterThan(2);
        expect(insecure.mixedContent).toEqual([]);
        expect(secure.robotsTxtUrl).toBe('https://example.com/robots.txt');
    });

    it('leaves fields empty rather than inventing values for an unparseable URL', () => {
        const technical = extractTechnical(fixtureDocument('empty'), 'not a url');

        expect(technical.origin).toBe('');
        expect(technical.protocol).toBe('');
    });
});

describe('extractPerformance', () => {
    it('counts DOM weight and reports unobserved timings as null', () => {
        const performance = extractPerformance(fixtureDocument('mixed-content'), null);

        expect(performance.domNodes).toBeGreaterThan(5);
        expect(performance.scripts).toBe(3);
        expect(performance.stylesheets).toBe(1);
        expect(performance.inlineStyles).toBe(2);
        expect(performance.iframes).toBe(1);
        // Not observed is null, never 0 — those are different facts.
        expect(performance.domContentLoadedMs).toBeNull();
        expect(performance.loadEventMs).toBeNull();
        expect(performance.resourceCount).toBeNull();
    });

    it('counts render-blocking head resources', () => {
        const performance = extractPerformance(fixtureDocument('mixed-content'), null);

        // Two head scripts without async/defer, plus one unconditional stylesheet.
        expect(performance.renderBlocking).toBe(4);
    });

    it('reports a large DOM', () => {
        expect(extractPerformance(fixtureDocument('large-dom'), null).domNodes).toBeGreaterThan(3000);
    });
});

describe('extractPage', () => {
    it('produces a fully serializable snapshot', () => {
        const page = extractFixture('well-optimized');

        expect(() => structuredClone(page)).not.toThrow();
        expect(JSON.parse(JSON.stringify(page)).url).toBe(DEFAULT_URL);
    });

    it('never returns a DOM node or a function', () => {
        const serialized = JSON.stringify(extractFixture('links-mixed'));

        expect(serialized).not.toContain('[object HTMLAnchorElement]');
        expect(serialized).not.toContain('function');
    });

    it('handles a completely empty document', () => {
        const page = extractFixture('empty', 'https://example.com/');

        expect(page.headings).toEqual([]);
        expect(page.links).toEqual([]);
        expect(page.images).toEqual([]);
        expect(page.content.wordCount).toBe(0);
    });

    it('strips control characters from page-derived text', () => {
        const page = extractFixture('malicious');

        // Checked by code point rather than by regex: a literal control-character
        // class is exactly what the no-control-regex lint rule exists to stop.
        const hasControlChars = (value: string): boolean =>
            Array.from(value).some((char) => {
                const code = char.codePointAt(0) ?? 0;

                return code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f) || code === 0xfeff;
            });

        expect(hasControlChars(page.meta.description ?? '')).toBe(false);
        expect(hasControlChars(page.meta.title ?? '')).toBe(false);
    });

    it('keeps hostile markup as inert text', () => {
        const page = extractFixture('malicious');

        // The title is the literal characters the page wrote, not markup that
        // could ever be interpreted.
        expect(page.meta.title).toContain('<img src=x onerror=alert(1)>');
    });
});
