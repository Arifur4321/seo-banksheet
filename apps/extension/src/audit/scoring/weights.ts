/**
 * Centralized, versioned scoring configuration.
 *
 * Every weight lives here so the whole scoring model can be read on one screen
 * and reviewed as a unit. Nothing in the rules hard-codes a number.
 *
 * Bump SCORING_VERSION whenever a weight changes: two audits are only
 * comparable if they were scored by the same model, and the version travels
 * with every exported audit so that stays checkable.
 */
import type { CategoryId, Severity } from '@/audit/types/audit';

export const SCORING_VERSION = '1.0.0';

/** How much each category contributes to the overall score. Must sum to 1. */
export const CATEGORY_WEIGHTS: Readonly<Record<CategoryId, number>> = {
    metadata: 0.25,
    content: 0.2,
    technical: 0.2,
    links: 0.15,
    structured_data: 0.1,
    performance: 0.1,
};

/**
 * Points deducted per failed rule, by severity.
 *
 * A critical finding costs four times an opportunity, so a page with one broken
 * fundamental cannot out-score a page with a handful of nice-to-haves.
 * `passed`, `informational` and skipped rules never deduct.
 */
export const SEVERITY_PENALTY: Readonly<Record<Severity, number>> = {
    critical: 20,
    warning: 10,
    opportunity: 5,
    passed: 0,
    informational: 0,
};

/**
 * Baseline points a category starts from. A category whose rules are all
 * not-applicable scores 100 rather than 0 — an image rule cannot punish a page
 * that legitimately has no images.
 */
export const CATEGORY_BASE = 100;

export function categoryLabel(category: CategoryId): string {
    switch (category) {
        case 'metadata':
            return 'Metadata';
        case 'content':
            return 'Content';
        case 'technical':
            return 'Technical';
        case 'links':
            return 'Links';
        case 'structured_data':
            return 'Structured data';
        case 'performance':
            return 'Performance observations';
    }
}

export function severityLabel(severity: Severity): string {
    switch (severity) {
        case 'critical':
            return 'Critical';
        case 'warning':
            return 'Warning';
        case 'opportunity':
            return 'Opportunity';
        case 'passed':
            return 'Passed';
        case 'informational':
            return 'Informational';
    }
}
