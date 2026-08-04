import { describe, expect, it } from 'vitest';
import type { LinkRecord } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import { extractFixture, findingFor, runRule } from './fixtures/load';

/** Build a page whose only interesting property is its link list. */
function pageWithLinks(links: readonly Partial<LinkRecord>[], url = 'https://example.com/p'): PageExtraction {
    const base = extractFixture('empty', url);

    const full: LinkRecord[] = links.map((link) => ({
        href: '/x',
        resolved: 'https://example.com/x',
        anchorText: 'Something descriptive',
        kind: 'internal',
        rel: [],
        targetBlank: false,
        imageOnly: false,
        isEmptyHref: false,
        insecure: false,
        status: 'not_checked',
        ...link,
    }));

    return { ...base, links: full };
}

describe('link classification', () => {
    it('summarises the mix without prescribing a ratio', () => {
        const finding = findingFor('links.classification', 'links-mixed');

        expect(finding.status).toBe('passed');
        expect(finding.severity).toBe('informational');
        expect(finding.explanation).toMatch(/no correct ratio/i);
        expect(finding.evidence.find((item) => item.label === 'Internal')?.value).not.toBe('0');
        expect(finding.evidence.find((item) => item.label === 'External')?.value).not.toBe('0');
    });

    it('is not applicable to a page with no links', () => {
        expect(findingFor('links.classification', 'empty').status).toBe('not_applicable');
    });
});

describe('link status honesty', () => {
    it('reports not_checked rather than broken, and explains why', () => {
        const finding = findingFor('links.status', 'links-mixed');

        expect(finding.status).toBe('not_checked');
        expect(finding.scoreImpact).toBe(0);
        expect(finding.summary).toMatch(/not checked/i);
        expect(finding.explanation).toMatch(/never “broken”/);
    });

    it('never uses the word broken about a link anywhere in the links category', () => {
        const audit = extractFixture('links-mixed');
        const linkFindings = ['links.status', 'links.invalid-url', 'links.empty-href', 'links.classification'].map(
            (ruleId) => runRule(ruleId, audit),
        );

        for (const finding of linkFindings) {
            expect(`${finding.summary}`.toLowerCase(), finding.ruleId).not.toContain('broken');
        }
    });

    it('does report a status when one was actually recorded by a completed check', () => {
        const page = pageWithLinks([{ resolved: 'https://example.com/gone', status: 404 }]);
        const finding = runRule('links.status', page);

        expect(finding.status).toBe('failed');
        expect(finding.evidence[0]?.value).toContain('404');
    });
});

describe('empty and invalid links', () => {
    it('flags anchors with an empty or absent href', () => {
        const finding = findingFor('links.empty-href', 'links-mixed');

        expect(finding.status).toBe('failed');
        expect(finding.summary).toMatch(/^2 anchor/);
    });

    it('flags an href the URL parser rejects', () => {
        const page = pageWithLinks([{ href: 'https://example.com/ a b', resolved: '', kind: 'external' }]);

        expect(runRule('links.invalid-url', page).status).toBe('failed');
    });

    it('passes when every navigational link resolves', () => {
        expect(runRule('links.invalid-url', pageWithLinks([{}, {}])).status).toBe('passed');
    });
});

describe('dangerous schemes', () => {
    it('flags javascript: and data: links separately', () => {
        expect(findingFor('links.javascript-url', 'links-mixed').status).toBe('failed');
        expect(findingFor('links.data-url', 'links-mixed').status).toBe('failed');
    });

    it('passes a page with neither', () => {
        expect(runRule('links.javascript-url', pageWithLinks([{}])).status).toBe('passed');
        expect(runRule('links.data-url', pageWithLinks([{}])).status).toBe('passed');
    });
});

describe('anchor text', () => {
    it('flags generic anchors and bare URLs', () => {
        const finding = findingFor('links.generic-anchor', 'links-mixed');

        expect(finding.status).toBe('failed');
        expect(finding.evidence.map((item) => item.value).join(' ')).toMatch(/click here|read more/i);
    });

    it.each(['Click here', 'READ MORE', 'here.', 'more »', 'https://example.com/page', 'www.example.com/x'])(
        'treats %s as generic',
        (anchorText) => {
            expect(runRule('links.generic-anchor', pageWithLinks([{ anchorText }])).status).toBe('failed');
        },
    );

    it.each(['read more about VAT thresholds', 'our pricing page', 'download the 2026 filing calendar'])(
        'does not flag the descriptive anchor %s',
        (anchorText) => {
            expect(runRule('links.generic-anchor', pageWithLinks([{ anchorText }])).status).toBe('passed');
        },
    );

    it('flags a link with no text, but not an image-only link', () => {
        expect(runRule('links.empty-anchor', pageWithLinks([{ anchorText: '' }])).status).toBe('failed');
        expect(runRule('links.empty-anchor', pageWithLinks([{ anchorText: '', imageOnly: true }])).status).toBe('passed');
    });

    it('routes image-only links to their own rule', () => {
        const finding = findingFor('links.image-only', 'links-mixed');

        expect(finding.status).toBe('failed');
        expect(finding.severity).toBe('opportunity');
    });
});

describe('duplicate links', () => {
    it('flags one destination described two different ways', () => {
        const finding = findingFor('links.duplicate', 'links-mixed');

        expect(finding.status).toBe('failed');
        expect(finding.evidence.length).toBeGreaterThan(0);
    });

    it('accepts a repeated link described consistently', () => {
        const page = pageWithLinks([
            { resolved: 'https://example.com/a', anchorText: 'Our pricing' },
            { resolved: 'https://example.com/a', anchorText: 'Our pricing' },
        ]);

        expect(runRule('links.duplicate', page).status).toBe('passed');
    });
});

describe('security-related link rules', () => {
    it('flags http destinations from an https page and skips the check on http', () => {
        expect(findingFor('links.http-on-https', 'links-mixed', 'https://example.com/p').status).toBe('failed');
        expect(findingFor('links.http-on-https', 'links-mixed', 'http://example.com/p').status).toBe('not_applicable');
    });

    it('flags an external new-tab link with no rel', () => {
        const page = pageWithLinks([
            { kind: 'external', resolved: 'https://other.example/x', targetBlank: true, rel: [] },
        ]);

        expect(runRule('links.target-blank-rel', page).status).toBe('failed');
    });

    it('accepts a new-tab link carrying noopener, and an internal one without it', () => {
        const withRel = pageWithLinks([
            { kind: 'external', resolved: 'https://other.example/x', targetBlank: true, rel: ['noopener'] },
        ]);
        const internal = pageWithLinks([{ kind: 'internal', targetBlank: true, rel: [] }]);

        expect(runRule('links.target-blank-rel', withRel).status).toBe('passed');
        expect(runRule('links.target-blank-rel', internal).status).toBe('passed');
    });
});

describe('rel attributes', () => {
    it('treats external nofollow as informational and internal nofollow as a problem', () => {
        const external = pageWithLinks([{ kind: 'external', resolved: 'https://other.example/x', rel: ['nofollow'] }]);
        const internal = pageWithLinks([{ kind: 'internal', rel: ['nofollow'] }]);

        expect(runRule('links.rel-nofollow', external).status).toBe('passed');
        expect(runRule('links.rel-nofollow', internal).status).toBe('failed');
    });

    it('reports sponsored and ugc when present, and is not applicable otherwise', () => {
        expect(findingFor('links.rel-sponsored', 'links-mixed').status).toBe('passed');
        expect(findingFor('links.rel-ugc', 'links-mixed').status).toBe('passed');
        expect(runRule('links.rel-sponsored', pageWithLinks([{}])).status).toBe('not_applicable');
        expect(runRule('links.rel-ugc', pageWithLinks([{}])).status).toBe('not_applicable');
    });

    it('does not claim to know whether an undeclared link is paid', () => {
        const finding = runRule('links.rel-sponsored', pageWithLinks([{}]));

        expect(finding.explanation).toMatch(/cannot tell/i);
    });
});

describe('same-page, mail and telephone links', () => {
    it('flags a bare href="#" placeholder', () => {
        expect(findingFor('links.same-page', 'links-mixed').status).toBe('failed');
    });

    it('accepts a real fragment link', () => {
        const page = pageWithLinks([{ kind: 'same_page', href: '#section-two', resolved: '' }]);

        expect(runRule('links.same-page', page).status).toBe('passed');
    });

    it('reports contact links as informational, noting harvesting as a fact not a fault', () => {
        const finding = findingFor('links.mail-tel', 'links-mixed');

        expect(finding.status).toBe('passed');
        expect(finding.severity).toBe('informational');
        expect(finding.explanation).toMatch(/a fact, not a fault/i);
    });

    it('is not applicable when there are no contact links', () => {
        expect(runRule('links.mail-tel', pageWithLinks([{}])).status).toBe('not_applicable');
    });
});
