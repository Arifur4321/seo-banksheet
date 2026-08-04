/**
 * The deterministic scoring engine.
 *
 * Design commitments, in order of importance:
 *
 * 1. **Deterministic.** Same findings in, same score out. No clock, no random
 *    source, no iteration over an unordered structure. Two runs on the same
 *    page produce byte-identical scores, which is what makes "did my change
 *    help?" a meaningful question.
 *
 * 2. **Fair to simple pages.** A rule that had nothing to judge —
 *    `not_applicable` — never costs points. A page with no images is not a page
 *    with bad images. A whole category with nothing to judge is dropped from
 *    the overall average and its weight is redistributed across the categories
 *    that did apply, so an empty category cannot quietly cap the total.
 *
 * 3. **Honest about the unknown.** `not_checked` never deducts either. The
 *    extension not having looked is not evidence of a problem. Those findings
 *    are counted and surfaced separately so the gap stays visible instead of
 *    being laundered into a good score.
 *
 * 4. **Severity-aware.** Deductions come from `SEVERITY_PENALTY` in
 *    `weights.ts`; nothing here hard-codes a number. Four opportunities cost
 *    exactly what one critical costs, deliberately.
 *
 * What this score is not: a prediction of rankings. Nothing in it is calibrated
 * against search results, because no such calibration is possible from a single
 * page's markup. It measures how well this page follows widely-agreed technical
 * practice, and that is all it claims.
 */
import type {
    AuditFinding,
    CategoryId,
    CategoryScore,
    FindingStatus,
    Score,
    Severity,
} from '@/audit/types/audit';
import { CATEGORY_BASE, CATEGORY_WEIGHTS, SCORING_VERSION, categoryLabel } from './weights';

/** Fixed order. Report order must not depend on Object.keys iteration. */
export const CATEGORY_ORDER: readonly CategoryId[] = [
    'metadata',
    'content',
    'technical',
    'links',
    'structured_data',
    'performance',
];

const SEVERITIES: readonly Severity[] = ['critical', 'warning', 'opportunity', 'passed', 'informational'];
const STATUSES: readonly FindingStatus[] = ['failed', 'passed', 'not_applicable', 'not_checked'];

export function clampScore(value: number): number {
    if (!Number.isFinite(value)) {
        return 0;
    }

    return Math.max(0, Math.min(100, Math.round(value)));
}

function summarize(
    category: CategoryId,
    score: number,
    passed: number,
    failed: number,
    notApplicable: number,
    notChecked: number,
): string {
    const label = categoryLabel(category);

    if (passed + failed === 0) {
        const reason =
            notChecked > 0
                ? `${notChecked} check(s) could not be performed and ${notApplicable} did not apply`
                : `all ${notApplicable} check(s) were not applicable to this page`;

        return `${label}: nothing to score — ${reason}. Excluded from the overall score.`;
    }

    const evaluated = passed + failed;
    const tail = [
        notApplicable > 0 ? `${notApplicable} not applicable` : '',
        notChecked > 0 ? `${notChecked} not checked` : '',
    ]
        .filter((part) => part !== '')
        .join(', ');

    const base = `${label}: ${score}/100 from ${evaluated} applicable check(s) — ${passed} passed, ${failed} failed`;

    return tail === '' ? `${base}.` : `${base} (${tail}).`;
}

/**
 * Score one category. The base is a flat 100 rather than a per-rule maximum:
 * adding a rule should not silently deflate every existing page's score, and a
 * flat base keeps the model readable on one screen.
 */
export function scoreCategory(category: CategoryId, findings: readonly AuditFinding[]): Omit<CategoryScore, 'weight'> {
    const mine = findings.filter((finding) => finding.category === category);

    const failed = mine.filter((finding) => finding.status === 'failed');
    const passed = mine.filter((finding) => finding.status === 'passed');
    const notApplicable = mine.filter((finding) => finding.status === 'not_applicable');
    const notChecked = mine.filter((finding) => finding.status === 'not_checked');

    // Only failures deduct. passed, not_applicable and not_checked never do.
    const deducted = failed.reduce((total, finding) => total + finding.scoreImpact, 0);
    const evaluated = passed.length + failed.length;
    const applicable = evaluated > 0;
    const score = applicable ? clampScore(CATEGORY_BASE - deducted) : CATEGORY_BASE;

    return {
        category,
        score,
        maxPoints: CATEGORY_BASE,
        deducted,
        notApplicable: notApplicable.length,
        notChecked: notChecked.length,
        passed: passed.length,
        failed: failed.length,
        evaluated,
        applicable,
        summary: summarize(category, score, passed.length, failed.length, notApplicable.length, notChecked.length),
    };
}

function countBy<T extends string>(keys: readonly T[], values: readonly T[]): Record<T, number> {
    const counts = {} as Record<T, number>;

    for (const key of keys) {
        counts[key] = 0;
    }

    for (const value of values) {
        if (value in counts) {
            counts[value] += 1;
        }
    }

    return counts;
}

export function computeScore(findings: readonly AuditFinding[]): Score {
    const partials = CATEGORY_ORDER.map((category) => scoreCategory(category, findings));

    // Redistribute the weight of any category that had nothing to judge, so the
    // remaining categories still add up to a full 100 rather than to a ceiling
    // the page could never reach.
    const applicableWeight = partials
        .filter((partial) => partial.applicable)
        .reduce((total, partial) => total + CATEGORY_WEIGHTS[partial.category], 0);

    const categories: CategoryScore[] = partials.map((partial) => ({
        ...partial,
        weight:
            partial.applicable && applicableWeight > 0
                ? Number((CATEGORY_WEIGHTS[partial.category] / applicableWeight).toFixed(6))
                : 0,
    }));

    const weighted = categories.reduce((total, category) => total + category.score * category.weight, 0);
    const overall = applicableWeight > 0 ? clampScore(weighted) : 0;

    const counts = countBy(
        SEVERITIES,
        findings.map((finding) => finding.severity),
    );
    const statusCounts = countBy(
        STATUSES,
        findings.map((finding) => finding.status),
    );

    const excluded = categories.filter((category) => !category.applicable).map((category) => categoryLabel(category.category));

    const explanation = [
        `Each category starts at ${CATEGORY_BASE} and loses points for every failed check, weighted by how serious that failure is.`,
        'Checks that did not apply to this page, and checks the extension could not perform, never deduct points.',
        excluded.length > 0
            ? `${excluded.join(' and ')} had nothing to judge on this page and ${excluded.length === 1 ? 'was' : 'were'} excluded from the overall score; the remaining categories were re-weighted to still total 100.`
            : 'Every category had something to judge on this page.',
        `Overall is the weighted average of the category scores, using scoring model ${SCORING_VERSION}.`,
    ].join(' ');

    const caveat =
        'This score measures how well the page follows widely-agreed technical practice. It is not a prediction of search rankings and is not calibrated against any search engine — no tool can do that from a single page’s markup. Two audits are only comparable if they share the same scoring version.';

    return {
        overall,
        categories,
        scoringVersion: SCORING_VERSION,
        counts,
        statusCounts,
        totalRules: findings.length,
        explanation,
        caveat,
    };
}

/** Bands used for the panel's colour and wording. Never called a grade. */
export function scoreBand(score: number): 'strong' | 'fair' | 'weak' {
    if (score >= 80) {
        return 'strong';
    }

    if (score >= 50) {
        return 'fair';
    }

    return 'weak';
}
