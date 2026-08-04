import { describe, expect, it } from 'vitest';
import { ALL_RULES, RULE_COUNT, rulesForCategory, toFinding } from '@/audit/rules/registry';
import { auditFixture, findingFor } from './fixtures/load';

describe('the registry itself', () => {
    it('has no duplicate rule ids', () => {
        const ids = ALL_RULES.map((rule) => rule.id);

        expect(new Set(ids).size).toBe(ids.length);
    });

    it('exposes every category', () => {
        for (const category of ['metadata', 'content', 'technical', 'links', 'structured_data', 'performance'] as const) {
            expect(rulesForCategory(category).length).toBeGreaterThan(0);
        }
    });

    it('reports a rule count that matches the registry', () => {
        expect(RULE_COUNT).toBe(ALL_RULES.length);
    });

    it('gives every rule a namespaced id and a title', () => {
        for (const rule of ALL_RULES) {
            expect(rule.id).toMatch(/^[a-z][a-z-]*(\.[a-z0-9-]+)+$/);
            expect(rule.title.length).toBeGreaterThan(3);
        }
    });
});

describe('toFinding', () => {
    const rule = ALL_RULES[0]!;

    it('deducts only for failures, using the severity penalty', () => {
        const failed = toFinding(rule, { status: 'failed', summary: 's', explanation: 'e' });
        const passed = toFinding(rule, { status: 'passed', summary: 's', explanation: 'e' });
        const skipped = toFinding(rule, { status: 'not_applicable', summary: 's', explanation: 'e' });
        const unchecked = toFinding(rule, { status: 'not_checked', summary: 's', explanation: 'e' });

        expect(failed.scoreImpact).toBeGreaterThan(0);
        expect(passed.scoreImpact).toBe(0);
        expect(skipped.scoreImpact).toBe(0);
        expect(unchecked.scoreImpact).toBe(0);
    });

    it('honours a per-outcome severity downgrade', () => {
        const downgraded = toFinding(rule, {
            status: 'failed',
            summary: 's',
            explanation: 'e',
            severity: 'opportunity',
        });

        expect(downgraded.severity).toBe('opportunity');
        expect(downgraded.scoreImpact).toBe(5);
    });

    it('labels non-failures as passed or informational, never as critical', () => {
        expect(toFinding(rule, { status: 'not_checked', summary: 's', explanation: 'e' }).severity).toBe('informational');
        expect(toFinding(rule, { status: 'not_applicable', summary: 's', explanation: 'e' }).severity).toBe('informational');
    });
});

describe('metadata rules', () => {
    it('passes a well-optimized page', () => {
        for (const ruleId of [
            'meta.title.present',
            'meta.title.single',
            'meta.title.length',
            'meta.description.present',
            'meta.canonical.present',
            'meta.canonical.single',
            'meta.canonical.self',
            'meta.robots.indexable',
            'meta.charset',
            'meta.viewport',
            'meta.lang',
            'meta.favicon',
            'meta.refresh',
        ]) {
            expect(findingFor(ruleId, 'well-optimized').status, ruleId).toBe('passed');
        }
    });

    it('fails every core check on a page with no metadata', () => {
        for (const ruleId of ['meta.title.present', 'meta.description.present', 'meta.canonical.present', 'meta.viewport', 'meta.lang', 'meta.favicon', 'meta.refresh']) {
            expect(findingFor(ruleId, 'missing-metadata').status, ruleId).toBe('failed');
        }
    });

    it('reports noindex as critical', () => {
        const finding = findingFor('meta.robots.indexable', 'missing-metadata');

        expect(finding.status).toBe('failed');
        expect(finding.severity).toBe('critical');
        expect(finding.summary).toMatch(/noindex/i);
    });

    it('skips dependent checks instead of double-penalising a missing title', () => {
        expect(findingFor('meta.title.length', 'missing-metadata').status).toBe('not_applicable');
        expect(findingFor('meta.title.single', 'missing-metadata').status).toBe('not_applicable');
        expect(findingFor('meta.description.length', 'missing-metadata').status).toBe('not_applicable');
        expect(findingFor('meta.canonical.self', 'missing-metadata').status).toBe('not_applicable');
    });

    it('never claims to have read a response header', () => {
        const finding = findingFor('meta.robots.header', 'well-optimized');

        expect(finding.status).toBe('not_checked');
        expect(finding.scoreImpact).toBe(0);
        expect(finding.explanation).toMatch(/does not make its own request/i);
    });

    it('flags a canonical that is present but not a usable URL', () => {
        const finding = findingFor('meta.canonical.present', 'malicious');

        expect(finding.status).toBe('failed');
        expect(finding.summary).toMatch(/not a usable URL/i);
    });
});

describe('content rules', () => {
    it('passes headings and word count on a well-optimized page', () => {
        expect(findingFor('content.h1.present', 'well-optimized').status).toBe('passed');
        expect(findingFor('content.h1.single', 'well-optimized').status).toBe('passed');
        expect(findingFor('content.headings.hierarchy', 'well-optimized').status).toBe('passed');
        expect(findingFor('content.wordcount', 'well-optimized').status).toBe('passed');
    });

    it('catches multiple H1s, a skipped level, an empty heading and a duplicate', () => {
        expect(findingFor('content.h1.single', 'multiple-h1').status).toBe('failed');
        expect(findingFor('content.headings.hierarchy', 'multiple-h1').status).toBe('failed');
        expect(findingFor('content.headings.empty', 'multiple-h1').status).toBe('failed');
        expect(findingFor('content.headings.duplicates', 'multiple-h1').status).toBe('failed');
    });

    it('reports a missing H1 on an empty page', () => {
        expect(findingFor('content.h1.present', 'empty').status).toBe('failed');
    });

    it('states the limits of its readability estimate rather than presenting a verdict', () => {
        const finding = findingFor('content.readability', 'well-optimized');

        expect(finding.explanation.length).toBeGreaterThan(40);
        expect(finding.status).not.toBe('not_checked');
    });

    it('never presents term frequency as a ranking factor', () => {
        const finding = findingFor('content.terms', 'well-optimized');

        expect(`${finding.summary} ${finding.explanation}`.toLowerCase()).not.toMatch(/keyword density/);
    });
});

describe('image rules', () => {
    it('flags images with no alt attribute', () => {
        const finding = findingFor('images.alt.missing', 'images-no-alt');

        expect(finding.status).toBe('failed');
        expect(finding.summary).toMatch(/2/);
    });

    it('treats an empty alt as decorative rather than missing', () => {
        expect(findingFor('images.alt.empty', 'images-no-alt').status).not.toBe('not_applicable');
        expect(findingFor('images.alt.missing', 'well-optimized').status).toBe('passed');
    });

    it('skips image rules entirely on a page with no images', () => {
        for (const ruleId of ['images.alt.missing', 'images.alt.empty', 'images.dimensions', 'images.lazy']) {
            expect(findingFor(ruleId, 'empty').status, ruleId).toBe('not_applicable');
        }
    });

    it('flags an insecure image on an https page and skips the check on http', () => {
        expect(findingFor('images.insecure', 'images-no-alt', 'https://example.com/p').status).toBe('failed');
        expect(findingFor('images.insecure', 'images-no-alt', 'http://example.com/p').status).toBe('not_applicable');
    });
});

describe('a full audit of each fixture', () => {
    it('produces one finding per registered rule, every time', () => {
        for (const name of ['well-optimized', 'missing-metadata', 'empty', 'malicious', 'large-dom'] as const) {
            expect(auditFixture(name).findings, name).toHaveLength(RULE_COUNT);
        }
    });

    it('never throws, even on a hostile document', () => {
        expect(() => auditFixture('malicious')).not.toThrow();
    });

    it('scores a well-optimized page above a page with no metadata', () => {
        expect(auditFixture('well-optimized').score.overall).toBeGreaterThan(
            auditFixture('missing-metadata').score.overall,
        );
    });
});
