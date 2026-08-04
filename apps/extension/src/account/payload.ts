/**
 * Builds the only thing the extension ever uploads.
 *
 * The rule, stated once so it can be checked in one place: **scores and rule
 * outcomes, never page content.** A finding's `summary`, `explanation`,
 * `evidence` and `recommendation` all quote or describe the page, and none of
 * them appears below. What survives is the rule's identity and what it decided:
 * "meta.title.length failed" — never what the title said.
 *
 * This is written as an explicit construction rather than as a filter over the
 * audit object. A filter has to be updated when a new field appears, and
 * forgetting is silent; an explicit build has to be updated to leak, and
 * forgetting is safe. The server independently refuses anything outside this
 * shape, so a mistake here fails loudly rather than quietly succeeding.
 */
import type { Audit, CategoryId, FindingStatus, Severity } from '@/audit/types/audit';

export interface UploadCategory {
    readonly category: CategoryId;
    readonly score: number;
    readonly passed: number;
    readonly failed: number;
    readonly not_applicable: number;
    readonly not_checked: number;
    readonly evaluated: number;
    readonly weight: number;
    readonly applicable: boolean;
}

export interface UploadRule {
    readonly id: string;
    readonly category: CategoryId;
    readonly severity: Severity;
    readonly status: FindingStatus;
}

export interface AuditUploadPayload {
    readonly url: string;
    readonly analyzed_at: string;
    readonly schema_version: string;
    readonly ruleset_version: string;
    readonly scoring_version: string;
    readonly score: {
        readonly overall: number;
        readonly total_rules: number;
        readonly categories: readonly UploadCategory[];
        readonly counts: Readonly<Record<Severity, number>>;
        readonly status_counts: Readonly<Record<FindingStatus, number>>;
    };
    readonly rules: readonly UploadRule[];
}

export function buildUploadPayload(audit: Audit): AuditUploadPayload {
    return {
        // The URL is the one page-derived value that is uploaded, and it has to
        // be: without it a saved audit cannot be matched to the page it
        // describes. It is what the user typed into the address bar, not
        // content extracted from the document.
        url: audit.page.url,
        analyzed_at: audit.page.analyzedAt,
        schema_version: audit.schemaVersion,
        ruleset_version: audit.rulesetVersion,
        scoring_version: audit.score.scoringVersion,
        score: {
            overall: audit.score.overall,
            total_rules: audit.score.totalRules,
            categories: audit.score.categories.map((category) => ({
                category: category.category,
                score: category.score,
                passed: category.passed,
                failed: category.failed,
                not_applicable: category.notApplicable,
                not_checked: category.notChecked,
                evaluated: category.evaluated,
                weight: category.weight,
                applicable: category.applicable,
                // `summary` is deliberately absent: it is generated prose, and
                // prose is where page text ends up by accident.
            })),
            counts: audit.score.counts,
            status_counts: audit.score.statusCounts,
        },
        rules: audit.findings.map((finding) => ({
            id: finding.ruleId,
            category: finding.category,
            severity: finding.severity,
            status: finding.status,
        })),
    };
}

/**
 * Field names that would carry page content. Exported so the same list drives
 * both the test that proves they are absent and the reader's understanding of
 * what "minimal" means here.
 */
export const FORBIDDEN_UPLOAD_FIELDS: readonly string[] = [
    'evidence',
    'explanation',
    'recommendation',
    'summary',
    'raw',
    'html',
    'text',
    'anchorText',
    'title',
    'description',
    'content',
    'snippet',
    'links',
    'images',
    'structuredData',
    'performance',
    'findings',
];
