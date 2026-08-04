import { describe, expect, it } from 'vitest';
import type { AuditFinding, CategoryId, Severity } from '@/audit/types/audit';
import { RULESET_VERSION } from '@/audit/types/audit';
import { CATEGORY_ORDER, clampScore, computeScore, scoreBand, scoreCategory } from '@/audit/scoring/score';
import { CATEGORY_BASE, CATEGORY_WEIGHTS, SCORING_VERSION, SEVERITY_PENALTY } from '@/audit/scoring/weights';
import { runAudit } from '@/audit/run-audit';
import { auditFixture, extractFixture } from './fixtures/load';

let counter = 0;

function finding(
    category: CategoryId,
    status: AuditFinding['status'],
    severity: Severity = 'warning',
): AuditFinding {
    counter += 1;

    return {
        ruleId: `test.rule.${counter}`,
        ruleVersion: RULESET_VERSION,
        category,
        severity: status === 'failed' ? severity : status === 'passed' ? 'passed' : 'informational',
        status,
        summary: 'summary',
        explanation: 'explanation',
        evidence: [],
        scoreImpact: status === 'failed' ? SEVERITY_PENALTY[severity] : 0,
    };
}

describe('the weight model itself', () => {
    it('sums the category weights to exactly 1', () => {
        const total = Object.values(CATEGORY_WEIGHTS).reduce((sum, weight) => sum + weight, 0);

        expect(total).toBeCloseTo(1, 10);
    });

    it('covers every category exactly once, in a fixed order', () => {
        expect([...CATEGORY_ORDER].sort()).toEqual(Object.keys(CATEGORY_WEIGHTS).sort());
        expect(CATEGORY_ORDER).toHaveLength(new Set(CATEGORY_ORDER).size);
    });

    it('makes a critical failure cost four times an opportunity', () => {
        expect(SEVERITY_PENALTY.critical).toBe(SEVERITY_PENALTY.opportunity * 4);
        expect(SEVERITY_PENALTY.passed).toBe(0);
        expect(SEVERITY_PENALTY.informational).toBe(0);
    });
});

describe('clampScore', () => {
    it.each([
        [150, 100],
        [100, 100],
        [50.4, 50],
        [50.5, 51],
        [0, 0],
        [-40, 0],
        // A non-finite score means something upstream is broken. Reporting 0 is
        // the honest failure mode; reporting 100 would flatter a broken audit.
        [Number.NaN, 0],
        [Number.POSITIVE_INFINITY, 0],
        [Number.NEGATIVE_INFINITY, 0],
    ])('clamps %s to %s', (input, expected) => {
        expect(clampScore(input)).toBe(expected);
    });
});

describe('scoreCategory', () => {
    it('starts at the base and deducts by severity', () => {
        const result = scoreCategory('metadata', [
            finding('metadata', 'passed'),
            finding('metadata', 'failed', 'critical'),
            finding('metadata', 'failed', 'opportunity'),
        ]);

        expect(result.maxPoints).toBe(CATEGORY_BASE);
        expect(result.deducted).toBe(SEVERITY_PENALTY.critical + SEVERITY_PENALTY.opportunity);
        expect(result.score).toBe(CATEGORY_BASE - 25);
        expect(result.evaluated).toBe(3);
    });

    it('never goes below zero however many failures there are', () => {
        const failures = Array.from({ length: 20 }, () => finding('content', 'failed', 'critical'));
        const result = scoreCategory('content', failures);

        expect(result.score).toBe(0);
        // The raw deduction stays visible even though the score is clamped.
        expect(result.deducted).toBe(400);
    });

    it('excludes not-applicable and not-checked rules from the denominator', () => {
        const result = scoreCategory('links', [
            finding('links', 'not_applicable'),
            finding('links', 'not_applicable'),
            finding('links', 'not_checked'),
            finding('links', 'passed'),
        ]);

        expect(result.score).toBe(100);
        expect(result.evaluated).toBe(1);
        expect(result.notApplicable).toBe(2);
        expect(result.notChecked).toBe(1);
        expect(result.applicable).toBe(true);
    });

    it('marks a category with nothing to judge as not applicable, not as zero', () => {
        const result = scoreCategory('structured_data', [
            finding('structured_data', 'not_applicable'),
            finding('structured_data', 'not_checked'),
        ]);

        expect(result.applicable).toBe(false);
        expect(result.score).toBe(100);
        expect(result.summary).toMatch(/nothing to score/i);
        expect(result.summary).toMatch(/excluded from the overall score/i);
    });

    it('ignores findings belonging to other categories', () => {
        const result = scoreCategory('metadata', [finding('links', 'failed', 'critical'), finding('metadata', 'passed')]);

        expect(result.score).toBe(100);
        expect(result.failed).toBe(0);
    });

    it('produces a summary naming the counts', () => {
        const result = scoreCategory('content', [finding('content', 'passed'), finding('content', 'failed', 'warning')]);

        expect(result.summary).toMatch(/1 passed, 1 failed/);
    });
});

describe('computeScore', () => {
    it('is a perfect score when everything passes', () => {
        const findings = CATEGORY_ORDER.map((category) => finding(category, 'passed'));

        expect(computeScore(findings).overall).toBe(100);
    });

    it('is zero when every category fails hard', () => {
        const findings = CATEGORY_ORDER.flatMap((category) =>
            Array.from({ length: 6 }, () => finding(category, 'failed', 'critical')),
        );

        expect(computeScore(findings).overall).toBe(0);
    });

    it('redistributes the weight of a category that had nothing to judge', () => {
        // Only metadata applies. Its score must become the whole overall score,
        // rather than being capped at its 0.25 share.
        const findings = [
            finding('metadata', 'failed', 'warning'),
            ...CATEGORY_ORDER.filter((category) => category !== 'metadata').map((category) =>
                finding(category, 'not_applicable'),
            ),
        ];

        const score = computeScore(findings);

        expect(score.overall).toBe(90);
        expect(score.categories.find((category) => category.category === 'metadata')?.weight).toBe(1);
        expect(score.categories.find((category) => category.category === 'links')?.weight).toBe(0);
    });

    it('weights categories according to the model when all apply', () => {
        // metadata 0 (five criticals), everything else perfect.
        const findings = [
            ...Array.from({ length: 5 }, () => finding('metadata', 'failed', 'critical')),
            ...CATEGORY_ORDER.filter((category) => category !== 'metadata').map((category) =>
                finding(category, 'passed'),
            ),
        ];

        // 0 * 0.25 + 100 * 0.75 = 75.
        expect(computeScore(findings).overall).toBe(75);
    });

    it('returns zero rather than a flattering number when nothing at all could be judged', () => {
        const findings = CATEGORY_ORDER.map((category) => finding(category, 'not_checked'));
        const score = computeScore(findings);

        expect(score.overall).toBe(0);
        expect(score.categories.every((category) => !category.applicable)).toBe(true);
    });

    it('counts severities and statuses', () => {
        const findings = [
            finding('metadata', 'failed', 'critical'),
            finding('metadata', 'failed', 'warning'),
            finding('content', 'passed'),
            finding('links', 'not_applicable'),
            finding('technical', 'not_checked'),
        ];

        const score = computeScore(findings);

        expect(score.counts.critical).toBe(1);
        expect(score.counts.warning).toBe(1);
        expect(score.statusCounts.failed).toBe(2);
        expect(score.statusCounts.passed).toBe(1);
        expect(score.statusCounts.not_applicable).toBe(1);
        expect(score.statusCounts.not_checked).toBe(1);
        expect(score.totalRules).toBe(5);
    });

    it('carries the scoring version and both explanations', () => {
        const score = computeScore([finding('metadata', 'passed')]);

        expect(score.scoringVersion).toBe(SCORING_VERSION);
        expect(score.explanation).toMatch(/never deduct points/);
        expect(score.caveat).toMatch(/not a prediction of search rankings/i);
    });

    it('names the excluded categories in the explanation', () => {
        const findings = [
            finding('metadata', 'passed'),
            ...CATEGORY_ORDER.filter((category) => category !== 'metadata').map((category) =>
                finding(category, 'not_applicable'),
            ),
        ];

        expect(computeScore(findings).explanation).toMatch(/excluded from the overall score/);
    });
});

describe('scoreBand', () => {
    it.each([
        [100, 'strong'],
        [80, 'strong'],
        [79, 'fair'],
        [50, 'fair'],
        [49, 'weak'],
        [0, 'weak'],
    ])('puts %s in the %s band', (score, band) => {
        expect(scoreBand(score)).toBe(band);
    });
});

describe('determinism', () => {
    it('produces an identical audit for the same page and timestamp', () => {
        const page = extractFixture('well-optimized');
        const first = runAudit(page, '2026-07-25T09:00:00.000Z');
        const second = runAudit(page, '2026-07-25T09:00:00.000Z');

        expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    });

    it('produces an identical score across repeated extractions of the same fixture', () => {
        const scores = Array.from({ length: 5 }, () => auditFixture('links-mixed').score.overall);

        expect(new Set(scores).size).toBe(1);
    });

    it('keeps categories in the declared order regardless of finding order', () => {
        const shuffled = [...CATEGORY_ORDER].reverse().map((category) => finding(category, 'passed'));

        expect(computeScore(shuffled).categories.map((category) => category.category)).toEqual(CATEGORY_ORDER);
    });
});

describe('a real audit', () => {
    it('never reports a score outside 0–100 for any fixture', () => {
        for (const name of ['well-optimized', 'missing-metadata', 'empty', 'malicious', 'links-mixed', 'large-dom'] as const) {
            const score = auditFixture(name).score;

            expect(score.overall, name).toBeGreaterThanOrEqual(0);
            expect(score.overall, name).toBeLessThanOrEqual(100);

            for (const category of score.categories) {
                expect(category.score, `${name}/${category.category}`).toBeGreaterThanOrEqual(0);
                expect(category.score, `${name}/${category.category}`).toBeLessThanOrEqual(100);
            }
        }
    });

    it('never deducts for a not_checked finding in a real audit', () => {
        const audit = auditFixture('well-optimized');
        const unchecked = audit.findings.filter((item) => item.status === 'not_checked');

        expect(unchecked.length).toBeGreaterThan(0);
        expect(unchecked.every((item) => item.scoreImpact === 0)).toBe(true);
    });

    it('does not punish an empty page for the categories it cannot exercise', () => {
        const audit = auditFixture('empty', 'https://example.com/');
        const structured = audit.score.categories.find((category) => category.category === 'structured_data');

        // No structured data at all: the discovery rule fails, so the category
        // is scored — but the ten dependent rules are excluded, not counted as
        // failures.
        expect(structured?.notApplicable).toBeGreaterThan(5);
    });
});
