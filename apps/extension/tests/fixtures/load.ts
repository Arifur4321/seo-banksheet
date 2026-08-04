/**
 * Fixture loading and extraction helpers.
 *
 * The extractor and the rules are tested against **real fixture DOM**, parsed
 * from the HTML files next to this one, not against hand-built objects. That is
 * deliberate: a mock of the DOM would only ever prove that the rules agree with
 * my assumptions about the DOM, which is the thing most likely to be wrong.
 *
 * Chrome APIs get mocks, because there is no alternative. Extraction and
 * scoring do not.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractPage } from '@/audit/extractors/extract';
import type { PageExtraction } from '@/audit/types/extraction';
import type { AuditFinding } from '@/audit/types/audit';
import { runAudit } from '@/audit/run-audit';
import { ALL_RULES, toFinding, type Rule } from '@/audit/rules/registry';

/**
 * Resolved from the process working directory rather than `import.meta.url`:
 * under the jsdom test environment `import.meta.url` is not a file: URL, and
 * Vitest always runs with the package root as cwd.
 */
const FIXTURE_DIR = join(process.cwd(), 'tests', 'fixtures');

export type FixtureName =
    | 'well-optimized'
    | 'missing-metadata'
    | 'multiple-h1'
    | 'invalid-jsonld'
    | 'images-no-alt'
    | 'links-mixed'
    | 'empty'
    | 'large-dom'
    | 'social'
    | 'hreflang'
    | 'hreflang-broken'
    | 'mixed-content'
    | 'duplicate-ids'
    | 'malicious';

export function fixtureHtml(name: FixtureName): string {
    return readFileSync(join(FIXTURE_DIR, `${name}.html`), 'utf8');
}

/** Parse fixture HTML into a real Document. */
export function fixtureDocument(name: FixtureName): Document {
    return new DOMParser().parseFromString(fixtureHtml(name), 'text/html');
}

export const DEFAULT_URL = 'https://example.com/guides/vat-returns';

export function extractFixture(name: FixtureName, url: string = DEFAULT_URL): PageExtraction {
    return extractPage(fixtureDocument(name), url, null);
}

export function auditFixture(name: FixtureName, url: string = DEFAULT_URL) {
    return runAudit(extractFixture(name, url), '2026-07-25T09:00:00.000Z');
}

/** Run a single rule by id and return its finding. Throws if the id is unknown. */
export function runRule(ruleId: string, page: PageExtraction): AuditFinding {
    const rule: Rule | undefined = ALL_RULES.find((candidate) => candidate.id === ruleId);

    if (rule === undefined) {
        throw new Error(`No such rule: ${ruleId}`);
    }

    return toFinding(rule, rule.evaluate(page));
}

export function findingFor(ruleId: string, name: FixtureName, url: string = DEFAULT_URL): AuditFinding {
    return runRule(ruleId, extractFixture(name, url));
}
