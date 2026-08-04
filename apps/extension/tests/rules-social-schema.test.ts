import { describe, expect, it } from 'vitest';
import type { PageExtraction } from '@/audit/types/extraction';
import { extractFixture, findingFor, runRule } from './fixtures/load';

function pageWithSocial(
    og: Record<string, string>,
    twitter: Record<string, string> = {},
    url = 'https://example.com/p',
): PageExtraction {
    const base = extractFixture('empty', url);

    return { ...base, social: { og, twitter } };
}

const FULL_OG = {
    title: 'A good headline',
    description: 'A description of the page that is long enough to be useful.',
    image: 'https://example.com/share.png',
    'image:alt': 'A description of the share image',
    url: 'https://example.com/p',
    type: 'article',
    site_name: 'Example',
};

describe('Open Graph rules', () => {
    it('passes a fully tagged page', () => {
        for (const ruleId of [
            'social.og.title',
            'social.og.description',
            'social.og.image',
            'social.og.url',
            'social.og.type',
            'social.og.site-name',
            'social.completeness',
        ]) {
            expect(runRule(ruleId, pageWithSocial(FULL_OG)).status, ruleId).toBe('passed');
        }
    });

    it('fails every Open Graph check on a page with no social tags', () => {
        for (const ruleId of [
            'social.og.title',
            'social.og.description',
            'social.og.image',
            'social.og.url',
            'social.og.type',
            'social.og.site-name',
        ]) {
            expect(findingFor(ruleId, 'empty').status, ruleId).toBe('failed');
        }
    });

    it('flags a relative og:image, which crawlers do not resolve', () => {
        const finding = runRule('social.og.image', pageWithSocial({ ...FULL_OG, image: '/img/share.png' }));

        expect(finding.status).toBe('failed');
        expect(finding.summary).toMatch(/not an absolute URL/i);
    });

    it('flags an insecure og:image on an https page', () => {
        const finding = runRule(
            'social.og.image',
            pageWithSocial({ ...FULL_OG, image: 'http://example.com/share.png' }, {}, 'https://example.com/p'),
        );

        expect(finding.status).toBe('failed');
        expect(finding.summary).toMatch(/HTTP/);
    });

    it('asks for og:image:alt without pretending the image is missing', () => {
        const noAlt = { ...FULL_OG };
        delete (noAlt as Record<string, string>)['image:alt'];
        const finding = runRule('social.og.image', pageWithSocial(noAlt));

        expect(finding.status).toBe('failed');
        expect(finding.severity).toBe('opportunity');
        expect(finding.summary).toMatch(/og:image:alt/);
    });

    it('flags a long og:title as an opportunity, not a failure of substance', () => {
        const finding = runRule('social.og.title', pageWithSocial({ ...FULL_OG, title: 'x'.repeat(120) }));

        expect(finding.severity).toBe('opportunity');
    });

    it('flags a non-standard og:type', () => {
        expect(findingFor('social.og.type', 'social').status).toBe('failed');
    });
});

describe('Twitter card rules', () => {
    it('falls back to Open Graph rather than reporting a false problem', () => {
        const page = pageWithSocial(FULL_OG, {});

        expect(runRule('social.twitter.title', page).status).toBe('not_applicable');
        expect(runRule('social.twitter.description', page).status).toBe('not_applicable');
        expect(runRule('social.twitter.image', page).status).toBe('not_applicable');
    });

    it('fails when neither Twitter nor Open Graph supplies the field', () => {
        const page = pageWithSocial({}, {});

        expect(runRule('social.twitter.title', page).status).toBe('failed');
        expect(runRule('social.twitter.description', page).status).toBe('failed');
        expect(runRule('social.twitter.image', page).status).toBe('failed');
    });

    it('rejects an unrecognised card type', () => {
        expect(findingFor('social.twitter.card', 'social').status).toBe('failed');
        expect(runRule('social.twitter.card', pageWithSocial(FULL_OG, { card: 'summary_large_image' })).status).toBe('passed');
    });
});

describe('conflicting and incomplete social metadata', () => {
    it('reports disagreements between social and page metadata', () => {
        const finding = findingFor('social.conflicting', 'social');

        expect(finding.status).toBe('failed');
        expect(finding.explanation).toMatch(/legitimate choice/i);
    });

    it('passes when they agree', () => {
        expect(runRule('social.conflicting', pageWithSocial(FULL_OG)).status).toBe('passed');
    });

    it('is not applicable when there is no social metadata at all', () => {
        expect(findingFor('social.conflicting', 'empty').status).toBe('not_applicable');
    });

    it('says plainly that no preview will render when all four core tags are missing', () => {
        const finding = findingFor('social.completeness', 'empty');

        expect(finding.status).toBe('failed');
        expect(finding.severity).toBe('warning');
        expect(finding.summary).toMatch(/no share preview/i);
    });

    it('never claims to predict what a platform will actually render', () => {
        const finding = runRule('social.completeness', pageWithSocial(FULL_OG));

        expect(finding.explanation).toMatch(/still up to that platform/i);
    });
});

describe('structured-data rules', () => {
    it('reports absence of structured data on a bare page', () => {
        expect(findingFor('schema.jsonld.present', 'empty').status).toBe('failed');
    });

    it('finds and counts JSON-LD blocks', () => {
        const finding = findingFor('schema.jsonld.present', 'invalid-jsonld');

        expect(finding.status).toBe('passed');
        expect(finding.summary).toMatch(/4 JSON-LD block/);
    });

    it('fails a block that is not valid JSON, and quotes the parser error', () => {
        const finding = findingFor('schema.jsonld.valid', 'invalid-jsonld');

        expect(finding.status).toBe('failed');
        expect(finding.severity).toBe('critical');
        expect(finding.evidence.length).toBeGreaterThan(0);
    });

    it('passes a page whose single block is valid', () => {
        expect(findingFor('schema.jsonld.valid', 'well-optimized').status).toBe('passed');
    });

    it('flags a missing @context and a missing @type', () => {
        expect(findingFor('schema.jsonld.context', 'invalid-jsonld').status).toBe('failed');
        expect(findingFor('schema.jsonld.type', 'invalid-jsonld').status).toBe('failed');
    });

    it('recognises @graph and reports it as an observation', () => {
        const finding = findingFor('schema.jsonld.graph', 'invalid-jsonld');

        expect(finding.status).toBe('passed');
        expect(finding.severity).toBe('informational');
        expect(finding.summary).toMatch(/@graph used/);
    });

    it('is not applicable when @graph is not used', () => {
        expect(findingFor('schema.jsonld.graph', 'well-optimized').status).toBe('not_applicable');
    });

    it('flags a type declared in two separate blocks', () => {
        const finding = findingFor('schema.duplicate-types', 'invalid-jsonld');

        expect(finding.status).toBe('failed');
        expect(finding.evidence.some((item) => item.label === 'Organization')).toBe(true);
    });

    it('lists observed properties without ruling on which are required', () => {
        const finding = findingFor('schema.properties', 'well-optimized');

        expect(finding.status).toBe('passed');
        expect(finding.explanation).toMatch(/does not decide which are required/i);
        expect(finding.evidence.find((item) => item.label === 'Properties')?.value).toContain('headline');
    });

    it('detects microdata and RDFa', () => {
        expect(findingFor('schema.microdata', 'invalid-jsonld').status).toBe('passed');
        expect(findingFor('schema.rdfa', 'invalid-jsonld').status).toBe('passed');
        expect(findingFor('schema.microdata', 'well-optimized').status).toBe('not_applicable');
        expect(findingFor('schema.rdfa', 'well-optimized').status).toBe('not_applicable');
    });

    it('refuses to claim Rich Results validation', () => {
        const finding = findingFor('schema.rich-results', 'well-optimized');

        expect(finding.status).toBe('not_checked');
        expect(finding.scoreImpact).toBe(0);
        expect(finding.explanation).toMatch(/does not and cannot decide/i);
        expect(finding.recommendation?.reference).toContain('rich-results');
    });

    it('is not applicable when there is no structured data to validate', () => {
        expect(findingFor('schema.rich-results', 'empty').status).toBe('not_applicable');
    });
});
