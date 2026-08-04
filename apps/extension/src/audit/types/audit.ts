/**
 * Versioned audit data model.
 *
 * SCHEMA_VERSION changes whenever the exported shape changes in a way a
 * consumer could not tolerate. RULESET_VERSION changes whenever a rule's
 * meaning changes, and SCORING_VERSION whenever weights change — so a stored
 * audit stays interpretable and comparisons between two audits stay honest.
 */
export const SCHEMA_VERSION = '1.0.0';
export const RULESET_VERSION = '1.0.0';
export const SCORING_VERSION = '1.0.0';

export type Severity = 'critical' | 'warning' | 'opportunity' | 'passed' | 'informational';

export type FindingStatus = 'failed' | 'passed' | 'not_applicable' | 'not_checked';

export type CategoryId =
    | 'metadata'
    | 'content'
    | 'technical'
    | 'links'
    | 'structured_data'
    | 'performance';

export interface Evidence {
    /** Short label describing what the value is. */
    readonly label: string;
    /** Page-derived text. Always rendered as text, never as HTML. */
    readonly value: string;
    /** Optional CSS-ish locator to help the user find the element. */
    readonly selector?: string;
}

export interface Recommendation {
    readonly summary: string;
    readonly detail?: string;
    /** Documentation the user can read; omitted when no authoritative one exists. */
    readonly reference?: string;
}

export interface AuditFinding {
    readonly ruleId: string;
    readonly ruleVersion: string;
    readonly category: CategoryId;
    readonly severity: Severity;
    readonly status: FindingStatus;
    readonly summary: string;
    /** Why this matters, in plain language. */
    readonly explanation: string;
    readonly evidence: readonly Evidence[];
    readonly recommendation?: Recommendation;
    /** Points deducted from the category score. 0 for passed / not applicable. */
    readonly scoreImpact: number;
}

export interface CategoryScore {
    readonly category: CategoryId;
    readonly score: number;
    readonly maxPoints: number;
    /** Raw penalty total before clamping, so a badly failing page stays visible. */
    readonly deducted: number;
    /** Rules that could not apply to this page, excluded from the maximum. */
    readonly notApplicable: number;
    /** Rules that could not be answered without evidence the extension lacks. */
    readonly notChecked: number;
    readonly passed: number;
    readonly failed: number;
    /** passed + failed: the rules this category's score is actually based on. */
    readonly evaluated: number;
    /**
     * Share of the overall score this category carried for this page, after
     * redistributing the weight of any category that had nothing to judge.
     */
    readonly weight: number;
    /** False when every rule in the category was skipped or unchecked. */
    readonly applicable: boolean;
    readonly summary: string;
}

export interface Score {
    readonly overall: number;
    readonly categories: readonly CategoryScore[];
    readonly scoringVersion: string;
    readonly counts: Readonly<Record<Severity, number>>;
    readonly statusCounts: Readonly<Record<FindingStatus, number>>;
    readonly totalRules: number;
    /** How this number was produced, in plain language. */
    readonly explanation: string;
    /** What the number does not mean. Always shown next to it. */
    readonly caveat: string;
}

export interface PageIdentity {
    readonly url: string;
    readonly origin: string;
    readonly protocol: string;
    readonly title: string;
    readonly analyzedAt: string;
}

export interface LinkRecord {
    readonly href: string;
    readonly resolved: string;
    readonly anchorText: string;
    readonly kind:
        | 'internal'
        | 'external'
        | 'same_page'
        | 'mailto'
        | 'tel'
        | 'javascript'
        | 'data'
        | 'other';
    readonly rel: readonly string[];
    readonly targetBlank: boolean;
    readonly imageOnly: boolean;
    readonly isEmptyHref: boolean;
    /** http:// target referenced from an https:// page. */
    readonly insecure: boolean;
    /**
     * Populated only when the user explicitly runs a link check.
     *
     * `not_checked` is the only value this extension ever produces: no request
     * is made, so no link is ever described as broken. A number or
     * `unreachable` can only come from a checker that actually completed a
     * request, which is server-side work deferred to a later slice.
     */
    readonly status?: number | 'unreachable' | 'not_checked';
}

export interface ImageRecord {
    readonly src: string;
    readonly resolved: string;
    /** null = the alt attribute is absent; '' = present but empty (decorative). */
    readonly alt: string | null;
    readonly hasWidthAttr: boolean;
    readonly hasHeightAttr: boolean;
    readonly loading: string | null;
    readonly srcset: boolean;
    readonly sizes: boolean;
    readonly naturalWidth: number | null;
    readonly naturalHeight: number | null;
    readonly displayWidth: number | null;
    readonly displayHeight: number | null;
    readonly format: string | null;
    readonly insecure: boolean;
    readonly broken: boolean;
}

export interface StructuredDataRecord {
    readonly format: 'json-ld' | 'microdata' | 'rdfa';
    readonly types: readonly string[];
    readonly valid: boolean;
    readonly error?: string;
    /** Pretty-printed for display. Never evaluated, never rendered as HTML. */
    readonly raw?: string;
    /**
     * Observations recorded while parsing, so rules never have to re-parse the
     * truncated display copy. JSON-LD only; absent for microdata and RDFa.
     */
    readonly hasContext?: boolean;
    readonly contextValue?: string;
    readonly usesGraph?: boolean;
    /** Objects carrying an @type, including inside @graph. */
    readonly nodeCount?: number;
    /** Property names seen on the top-level node(s), sorted, bounded. */
    readonly properties?: readonly string[];
}

export interface PerformanceObservation {
    readonly domContentLoadedMs: number | null;
    readonly loadEventMs: number | null;
    readonly domNodes: number;
    readonly scripts: number;
    readonly moduleScripts: number;
    readonly stylesheets: number;
    readonly inlineStyles: number;
    readonly iframes: number;
    readonly resourceCount: number | null;
    readonly transferredBytes: number | null;
    readonly renderBlocking: number;
}

export interface Audit {
    readonly schemaVersion: string;
    readonly rulesetVersion: string;
    readonly page: PageIdentity;
    readonly score: Score;
    readonly findings: readonly AuditFinding[];
    readonly links: readonly LinkRecord[];
    readonly images: readonly ImageRecord[];
    readonly structuredData: readonly StructuredDataRecord[];
    readonly performance: PerformanceObservation;
}
