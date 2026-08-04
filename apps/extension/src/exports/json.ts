/**
 * JSON export.
 *
 * Versioned on purpose: an audit saved today has to remain interpretable when
 * the rules and the scoring model have both moved on. Four versions travel with
 * every file — the export envelope, the audit schema, the ruleset and the
 * scoring model — so a consumer can tell exactly what it is holding and refuse
 * to compare two audits that were not produced the same way.
 *
 * What is deliberately **not** in the file:
 *
 *  - **No raw page HTML.** The extractor never captures `innerHTML` or
 *    `outerHTML`, and the one field that could hold arbitrary page text — the
 *    source of a JSON-LD block that failed to parse — is replaced here with the
 *    parser error and a length. Valid JSON-LD is re-serialised from the parsed
 *    object, so it cannot contain markup that was not already valid JSON.
 *  - **No browser identifiers.** No user agent, no extension id, no
 *    installation id, no locale, no screen size, no anything that would let two
 *    exports be linked to the same machine.
 *  - **No secrets and no credentials.** Nothing in this extension holds any.
 *  - **No executable content.** The output is `application/json`; it is never
 *    HTML and contains no script.
 *
 * Everything here is produced locally and handed to the browser's download
 * mechanism. Nothing is uploaded.
 */
import type { Audit, StructuredDataRecord } from '@/audit/types/audit';

export const EXPORT_FORMAT = 'banksheet-seo-audit';
export const EXPORT_FORMAT_VERSION = '1.0.0';
export const JSON_MIME = 'application/json';

export interface ExportOptions {
    /** Extension version, passed in so the export layer stays testable. */
    readonly appVersion: string;
    /** Overridden in tests to keep output byte-stable. */
    readonly generatedAt?: string;
}

/**
 * A JSON-LD block that failed to parse holds arbitrary page text. It is useful
 * on screen and has no place in a file that gets shared, so the export keeps
 * the diagnosis and drops the payload.
 */
function redactStructuredData(record: StructuredDataRecord): StructuredDataRecord {
    if (record.valid) {
        return record;
    }

    const { raw, ...rest } = record;

    return {
        ...rest,
        raw: undefined,
        error: record.error ?? 'Invalid JSON',
        // Length is the useful part of the omitted payload.
        ...(raw ? { properties: [`omitted-source-length:${raw.length}`] } : {}),
    };
}

export interface AuditExport {
    readonly export: {
        readonly format: string;
        readonly formatVersion: string;
        readonly generatedAt: string;
        readonly generator: { readonly name: string; readonly version: string };
        readonly processing: string;
    };
    readonly schemaVersion: string;
    readonly rulesetVersion: string;
    readonly scoringVersion: string;
    readonly page: Audit['page'];
    readonly score: Audit['score'];
    readonly findings: Audit['findings'];
    readonly links: Audit['links'];
    readonly images: Audit['images'];
    readonly structuredData: readonly StructuredDataRecord[];
    readonly performance: Audit['performance'];
    readonly disclaimer: string;
}

export function buildAuditExport(audit: Audit, options: ExportOptions): AuditExport {
    return {
        export: {
            format: EXPORT_FORMAT,
            formatVersion: EXPORT_FORMAT_VERSION,
            generatedAt: options.generatedAt ?? audit.page.analyzedAt,
            generator: { name: 'BankSheet SEO Analyzer', version: options.appVersion },
            processing: 'Analyzed entirely in the browser. No page data was transmitted anywhere.',
        },
        schemaVersion: audit.schemaVersion,
        rulesetVersion: audit.rulesetVersion,
        scoringVersion: audit.score.scoringVersion,
        page: audit.page,
        score: audit.score,
        findings: audit.findings,
        links: audit.links,
        images: audit.images,
        structuredData: audit.structuredData.map(redactStructuredData),
        performance: audit.performance,
        disclaimer: audit.score.caveat,
    };
}

export function auditToJson(audit: Audit, options: ExportOptions): string {
    return JSON.stringify(buildAuditExport(audit, options), null, 2);
}
