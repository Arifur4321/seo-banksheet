import { describe, expect, it } from 'vitest';
import type { PageExtraction } from '@/audit/types/extraction';
import type { PerformanceObservation } from '@/audit/types/audit';
import { extractFixture, findingFor, runRule } from './fixtures/load';

function withPerformance(overrides: Partial<PerformanceObservation>, url = 'https://example.com/p'): PageExtraction {
    const base = extractFixture('empty', url);

    return { ...base, performance: { ...base.performance, ...overrides } };
}

describe('transport rules', () => {
    it('passes an https page and fails an http one', () => {
        expect(findingFor('technical.https', 'well-optimized', 'https://example.com/p').status).toBe('passed');

        const insecure = findingFor('technical.https', 'well-optimized', 'http://example.com/p');
        expect(insecure.status).toBe('failed');
        expect(insecure.severity).toBe('critical');
    });

    it('reports not_checked rather than failing when the URL cannot be parsed', () => {
        expect(findingFor('technical.https', 'empty', 'not a url').status).toBe('not_checked');
    });

    it('flags mixed content on https and skips it on http', () => {
        const finding = findingFor('technical.mixed-content', 'mixed-content', 'https://example.com/p');

        expect(finding.status).toBe('failed');
        expect(finding.severity).toBe('critical');
        expect(findingFor('technical.mixed-content', 'mixed-content', 'http://example.com/p').status).toBe('not_applicable');
    });
});

describe('canonical consistency', () => {
    it('passes a page whose canonical, og:url and hreflang agree', () => {
        expect(
            findingFor('technical.canonical-consistency', 'well-optimized', 'https://example.com/guides/vat-returns')
                .status,
        ).toBe('passed');
    });

    it('flags a disagreement with og:url', () => {
        const finding = findingFor('technical.canonical-consistency', 'social', 'https://example.com/social');

        expect(finding.status).toBe('failed');
        expect(finding.evidence.some((item) => item.label === 'og:url disagrees')).toBe(true);
    });

    it('is not applicable without a canonical', () => {
        expect(findingFor('technical.canonical-consistency', 'empty').status).toBe('not_applicable');
    });
});

describe('document structure rules', () => {
    it('reports DOM size across the thresholds', () => {
        expect(runRule('technical.dom-size', withPerformance({ domNodes: 400 })).status).toBe('passed');

        const large = runRule('technical.dom-size', withPerformance({ domNodes: 2000 }));
        expect(large.status).toBe('failed');
        expect(large.severity).toBe('opportunity');

        const huge = runRule('technical.dom-size', withPerformance({ domNodes: 5000 }));
        expect(huge.status).toBe('failed');
        expect(huge.severity).toBe('warning');
    });

    it('flags the large-dom fixture', () => {
        expect(findingFor('technical.dom-size', 'large-dom').status).toBe('failed');
    });

    it('flags duplicate element ids and lists them', () => {
        const finding = findingFor('technical.duplicate-ids', 'duplicate-ids');

        expect(finding.status).toBe('failed');
        expect(finding.evidence.map((item) => item.value)).toEqual(expect.arrayContaining(['#main', '#other']));
        expect(findingFor('technical.duplicate-ids', 'well-optimized').status).toBe('passed');
    });

    it('validates the language tag separately from its presence', () => {
        expect(findingFor('technical.lang.valid', 'well-optimized').status).toBe('passed');
        expect(findingFor('technical.lang.valid', 'hreflang-broken').status).toBe('failed');
        expect(findingFor('technical.lang.valid', 'missing-metadata').status).toBe('not_applicable');
    });

    it('flags a viewport that blocks zooming', () => {
        const finding = findingFor('technical.viewport.zoom', 'hreflang-broken');

        expect(finding.status).toBe('failed');
        expect(finding.explanation).toMatch(/WCAG/);
        expect(findingFor('technical.viewport.zoom', 'well-optimized').status).toBe('passed');
        expect(findingFor('technical.viewport.zoom', 'missing-metadata').status).toBe('not_applicable');
    });

    it('reports iframes as an observation until there are many', () => {
        expect(findingFor('technical.iframes', 'mixed-content').status).toBe('passed');
        expect(findingFor('technical.iframes', 'well-optimized').status).toBe('not_applicable');
        expect(runRule('technical.iframes', withPerformance({ iframes: 9 })).status).toBe('failed');
    });
});

describe('hreflang and pagination', () => {
    it('passes a well-formed hreflang set with a self-reference', () => {
        const finding = findingFor('technical.hreflang', 'hreflang', 'https://example.com/intl');

        expect(finding.status).toBe('passed');
        expect(finding.evidence.find((item) => item.label === 'x-default')?.value).toBe('declared');
    });

    it('admits it cannot verify the return links', () => {
        const finding = findingFor('technical.hreflang', 'hreflang', 'https://example.com/intl');

        expect(finding.explanation).toMatch(/cannot be seen from this page alone/i);
    });

    it('flags invalid tags, relative URLs and a missing self-reference', () => {
        const finding = findingFor('technical.hreflang', 'hreflang-broken', 'https://example.com/intl');

        expect(finding.status).toBe('failed');
        const labels = finding.evidence.map((item) => item.label);
        expect(labels).toEqual(expect.arrayContaining(['Invalid language tag', 'Not an absolute URL', 'No self-reference']));
    });

    it('is not applicable on a single-language page', () => {
        expect(findingFor('technical.hreflang', 'well-optimized').status).toBe('not_applicable');
    });

    it('reports prev/next honestly about Google no longer using them', () => {
        const finding = findingFor('technical.prev-next', 'hreflang', 'https://example.com/intl');

        expect(finding.status).toBe('passed');
        expect(finding.severity).toBe('informational');
        expect(finding.explanation).toMatch(/no longer uses/i);
        expect(findingFor('technical.prev-next', 'empty').status).toBe('not_applicable');
    });
});

describe('performance observation rules', () => {
    it('counts scripts, stylesheets and inline styles', () => {
        expect(findingFor('perf.scripts', 'mixed-content').status).toBe('passed');
        expect(runRule('perf.scripts', withPerformance({ scripts: 40 })).status).toBe('failed');
        expect(runRule('perf.stylesheets', withPerformance({ stylesheets: 20 })).status).toBe('failed');
        expect(runRule('perf.inline-styles', withPerformance({ inlineStyles: 200 })).status).toBe('failed');
        expect(findingFor('perf.inline-styles', 'well-optimized').status).toBe('passed');
    });

    it('flags many render-blocking head resources', () => {
        expect(runRule('perf.render-blocking', withPerformance({ renderBlocking: 9 })).status).toBe('failed');
        expect(findingFor('perf.render-blocking', 'well-optimized').status).toBe('passed');
    });

    it('reports not_checked when resource timing is unavailable', () => {
        const finding = runRule('perf.resources', withPerformance({ resourceCount: null }));

        expect(finding.status).toBe('not_checked');
        expect(finding.scoreImpact).toBe(0);
    });

    it('states the cache caveat when it does report transfer size', () => {
        const finding = runRule('perf.resources', withPerformance({ resourceCount: 40, transferredBytes: 500_000 }));

        expect(finding.status).toBe('passed');
        expect(finding.evidence.some((item) => item.value.includes('cache'))).toBe(true);
    });

    it('flags a heavy page', () => {
        expect(
            runRule('perf.resources', withPerformance({ resourceCount: 200, transferredBytes: 9_000_000 })).status,
        ).toBe('failed');
    });

    it('never reports a timing it did not observe', () => {
        expect(runRule('perf.navigation-timing', withPerformance({})).status).toBe('not_checked');
        expect(runRule('perf.dom-content-loaded', withPerformance({})).status).toBe('not_checked');
        expect(runRule('perf.load-event', withPerformance({})).status).toBe('not_checked');
    });

    it('refuses to call a zero reading a good result', () => {
        expect(runRule('perf.dom-content-loaded', withPerformance({ domContentLoadedMs: 0 })).status).toBe('not_checked');
        expect(runRule('perf.load-event', withPerformance({ loadEventMs: 0 })).status).toBe('not_checked');
    });

    it('reports observed timings with the machine caveat attached', () => {
        const fast = runRule('perf.dom-content-loaded', withPerformance({ domContentLoadedMs: 800 }));
        const slow = runRule('perf.dom-content-loaded', withPerformance({ domContentLoadedMs: 9000 }));

        expect(fast.status).toBe('passed');
        expect(fast.evidence.some((item) => item.value.includes('this machine'))).toBe(true);
        expect(slow.status).toBe('failed');
        expect(slow.explanation).toMatch(/not as a score/i);
    });

    it('reports load timing across the threshold', () => {
        expect(runRule('perf.load-event', withPerformance({ loadEventMs: 1200 })).status).toBe('passed');
        expect(runRule('perf.load-event', withPerformance({ loadEventMs: 12_000 })).status).toBe('failed');
    });

    it('states plainly that nothing here is a Core Web Vital', () => {
        const finding = findingFor('perf.field-data', 'well-optimized');

        expect(finding.status).toBe('not_checked');
        expect(finding.scoreImpact).toBe(0);
        expect(finding.explanation).toMatch(/Nothing in this report is a Core Web Vital/);
        expect(finding.explanation).toMatch(/28-day/);
    });
});
