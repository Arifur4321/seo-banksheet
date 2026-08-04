/**
 * Turns an extraction snapshot into a complete audit.
 *
 * This is the only place rules and scoring are joined, and it is a pure
 * function of its inputs: pass the same extraction and the same timestamp and
 * you get an identical audit back. `analyzedAt` is a parameter rather than a
 * call to the clock so that determinism survives into the tests.
 *
 * A rule that throws must not take the whole report down with it — a hostile or
 * merely strange page should cost you one finding, not the audit. Failures are
 * caught per rule and reported as `not_checked` with the rule named.
 */
import type { Audit, AuditFinding, PageIdentity } from '@/audit/types/audit';
import { RULESET_VERSION, SCHEMA_VERSION } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import { ALL_RULES, toFinding } from '@/audit/rules/registry';
import { computeScore } from '@/audit/scoring/score';

function identity(page: PageExtraction, analyzedAt: string): PageIdentity {
    return {
        url: page.url,
        origin: page.technical.origin,
        protocol: page.technical.protocol,
        title: page.meta.title ?? page.title,
        analyzedAt,
    };
}

export function evaluateRules(page: PageExtraction): AuditFinding[] {
    return ALL_RULES.map((rule) => {
        try {
            return toFinding(rule, rule.evaluate(page));
        } catch (error) {
            // Never surface the raw error text: it can quote page content.
            return toFinding(rule, {
                status: 'not_checked',
                summary: `${rule.title} could not be evaluated`,
                explanation: `This check failed to run against this page and has been skipped. It did not affect the score. Error type: ${
                    error instanceof Error ? error.name : 'unknown'
                }.`,
            });
        }
    });
}

export function runAudit(page: PageExtraction, analyzedAt: string = new Date().toISOString()): Audit {
    const findings = evaluateRules(page);

    return {
        schemaVersion: SCHEMA_VERSION,
        rulesetVersion: RULESET_VERSION,
        page: identity(page, analyzedAt),
        score: computeScore(findings),
        findings,
        links: page.links,
        images: page.images,
        structuredData: page.structuredData,
        performance: page.performance,
    };
}
