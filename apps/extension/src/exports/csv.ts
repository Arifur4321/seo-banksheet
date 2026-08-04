/**
 * CSV export.
 *
 * A CSV file is not inert. Excel, LibreOffice Calc and Google Sheets all treat
 * a cell whose first character is `=`, `+`, `-`, `@`, a tab or a carriage
 * return as the start of a formula, and formulas can invoke DDE, fetch remote
 * content, or leak the contents of other cells to a URL. Since every value in
 * this export originates in a web page we do not control, the page could choose
 * its own title — and that title would land in a spreadsheet on the user's
 * machine.
 *
 * Two independent defences, because either alone has a known bypass:
 *
 *  1. **Prefix guard.** Any value whose first character is one of the six
 *     dangerous ones is prefixed with an apostrophe, which every major
 *     spreadsheet reads as "this cell is text". The check runs on the raw
 *     value, before whitespace normalisation, so a leading tab cannot smuggle
 *     an `=` into first position.
 *
 *  2. **Always quoted.** Every field is wrapped in double quotes with internal
 *     quotes doubled per RFC 4180, and embedded newlines are replaced rather
 *     than quoted, so no value can terminate its field, break the row or inject
 *     a new one.
 *
 * The file is emitted as UTF-8 with a byte-order mark. Excel on Windows assumes
 * the system code page for a BOM-less CSV, which silently mangles every
 * non-ASCII character in the report.
 */
import type { Audit, AuditFinding } from '@/audit/types/audit';
import { categoryLabel, severityLabel } from '@/audit/scoring/weights';

/** Characters a spreadsheet reads as "a formula starts here". */
export const FORMULA_TRIGGERS: readonly string[] = ['=', '+', '-', '@', '\t', '\r'];

/** Excel refuses to detect UTF-8 in a CSV without this. */
export const UTF8_BOM = '\uFEFF';

export const CSV_MIME = 'text/csv;charset=utf-8';

/**
 * Neutralise a single cell.
 *
 * Exported so the guarantee can be tested directly against hostile fixtures
 * rather than only through a whole-file assertion.
 */
export function csvCell(value: unknown): string {
    let text: string;

    if (value === null || value === undefined) {
        text = '';
    } else if (typeof value === 'string') {
        text = value;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
        text = String(value);
    } else {
        // Objects are never emitted raw: a stray [object Object] in a report is
        // a bug, and JSON inside a cell is unreadable.
        text = '';
    }

    // Decide on the ORIGINAL string. A value of "\t=cmd|..." is dangerous even
    // though the '=' is not literally first.
    const dangerous = text.length > 0 && FORMULA_TRIGGERS.includes(text.charAt(0));

    // One row per record: CR/LF/tab become spaces so nothing can forge a row
    // boundary, and remaining control characters are dropped.
    const flattened = text
        .replace(/[\r\n\t]+/g, ' ')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();

    const guarded = dangerous ? `'${flattened}` : flattened;

    // RFC 4180: quote everything, double any internal quote.
    return `"${guarded.replace(/"/g, '""')}"`;
}

export function csvRow(cells: readonly unknown[]): string {
    return cells.map(csvCell).join(',');
}

const FINDING_HEADERS: readonly string[] = [
    'Rule ID',
    'Category',
    'Severity',
    'Status',
    'Summary',
    'Why it matters',
    'Recommendation',
    'Reference',
    'Score impact',
    'Evidence',
];

function evidenceCell(finding: AuditFinding): string {
    return finding.evidence.map((item) => `${item.label}: ${item.value}`).join(' | ');
}

/**
 * The full CSV export: a metadata preamble, the category scores, then one row
 * per finding. `\r\n` line endings per RFC 4180.
 */
export function auditToCsv(audit: Audit): string {
    const lines: string[] = [];

    lines.push(csvRow(['BankSheet SEO Analyzer — page audit']));
    lines.push(csvRow(['Page URL', audit.page.url]));
    lines.push(csvRow(['Page title', audit.page.title]));
    lines.push(csvRow(['Analyzed at (UTC)', audit.page.analyzedAt]));
    lines.push(csvRow(['Schema version', audit.schemaVersion]));
    lines.push(csvRow(['Ruleset version', audit.rulesetVersion]));
    lines.push(csvRow(['Scoring version', audit.score.scoringVersion]));
    lines.push(csvRow(['Overall score', audit.score.overall]));
    lines.push(csvRow(['Score caveat', audit.score.caveat]));
    lines.push(csvRow([]));

    lines.push(csvRow(['Category', 'Score', 'Passed', 'Failed', 'Not applicable', 'Not checked', 'Weight applied']));

    for (const category of audit.score.categories) {
        lines.push(
            csvRow([
                categoryLabel(category.category),
                category.applicable ? category.score : 'not scored',
                category.passed,
                category.failed,
                category.notApplicable,
                category.notChecked,
                category.weight,
            ]),
        );
    }

    lines.push(csvRow([]));
    lines.push(csvRow(FINDING_HEADERS));

    for (const finding of audit.findings) {
        lines.push(
            csvRow([
                finding.ruleId,
                categoryLabel(finding.category),
                severityLabel(finding.severity),
                finding.status,
                finding.summary,
                finding.explanation,
                finding.recommendation?.summary ?? '',
                finding.recommendation?.reference ?? '',
                finding.scoreImpact,
                evidenceCell(finding),
            ]),
        );
    }

    return UTF8_BOM + lines.join('\r\n') + '\r\n';
}
