/**
 * The rule registry.
 *
 * Every rule is a pure function of the extraction snapshot returning exactly
 * one finding. That makes the whole engine deterministic — the same page always
 * produces the same audit — and trivially unit-testable.
 *
 * A rule returns `not_applicable` when the page gives it nothing to judge (no
 * images, no JSON-LD). Those are excluded from the score's denominator so a
 * simple page is not punished for being simple.
 *
 * A rule returns `not_checked` when the answer requires something the browser
 * has not been asked to do — notably link status codes and server headers.
 * Guessing there would be worse than admitting the gap.
 */
import type { AuditFinding, CategoryId, Evidence, Severity } from '@/audit/types/audit';
import { RULESET_VERSION } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import { SEVERITY_PENALTY } from '@/audit/scoring/weights';
import { contentRules, imageRules } from './content-rules';
import { linkRules } from './link-rules';
import { socialRules } from './social-rules';
import { structuredDataRules } from './structured-data-rules';
import { technicalRules } from './technical-rules';

export interface Rule {
    readonly id: string;
    readonly category: CategoryId;
    /** Severity applied when the rule fails. */
    readonly severity: Severity;
    readonly title: string;
    readonly evaluate: (page: PageExtraction) => RuleOutcome;
}

export interface RuleOutcome {
    readonly status: AuditFinding['status'];
    readonly summary: string;
    readonly explanation: string;
    readonly evidence?: readonly Evidence[];
    readonly recommendation?: AuditFinding['recommendation'];
    /** Overrides the rule's default severity (e.g. a near-miss downgraded). */
    readonly severity?: Severity;
}

const pass = (summary: string, explanation: string, evidence: readonly Evidence[] = []): RuleOutcome => ({
    status: 'passed',
    summary,
    explanation,
    evidence,
});

const fail = (
    summary: string,
    explanation: string,
    recommendation: AuditFinding['recommendation'],
    evidence: readonly Evidence[] = [],
    severity?: Severity,
): RuleOutcome => ({ status: 'failed', summary, explanation, evidence, recommendation, severity });

const skip = (summary: string, explanation: string): RuleOutcome => ({
    status: 'not_applicable',
    summary,
    explanation,
});

const unchecked = (summary: string, explanation: string): RuleOutcome => ({
    status: 'not_checked',
    summary,
    explanation,
});

// ── metadata ────────────────────────────────────────────────────────────────

const metadataRules: Rule[] = [
    {
        id: 'meta.title.present',
        category: 'metadata',
        severity: 'critical',
        title: 'Page has a title',
        evaluate: (page) => {
            const title = page.meta.title;

            if (!title) {
                return fail(
                    'The page has no title',
                    'The title element is the single strongest on-page signal of what a page is about, and it is what searchers see as the clickable headline in results.',
                    { summary: 'Add a unique <title> describing this page in 50–60 characters.' },
                );
            }

            return pass('Title present', 'The page declares a title element.', [
                { label: 'Title', value: title },
            ]);
        },
    },
    {
        id: 'meta.title.single',
        category: 'metadata',
        severity: 'warning',
        title: 'Exactly one title element',
        evaluate: (page) => {
            if (page.meta.titleCount === 0) {
                return skip('No title to compare', 'Covered by the missing-title check.');
            }

            if (page.meta.titleCount > 1) {
                return fail(
                    `${page.meta.titleCount} title elements found`,
                    'When several title elements exist, which one search engines use is undefined and may differ from what you expect.',
                    { summary: 'Remove the extra <title> elements so exactly one remains.' },
                    [{ label: 'Count', value: String(page.meta.titleCount) }],
                );
            }

            return pass('One title element', 'The document declares a single title.');
        },
    },
    {
        id: 'meta.title.length',
        category: 'metadata',
        severity: 'warning',
        title: 'Title length is reasonable',
        evaluate: (page) => {
            const title = page.meta.title;

            if (!title) {
                return skip('No title to measure', 'Covered by the missing-title check.');
            }

            const length = title.length;
            const evidence: Evidence[] = [
                { label: 'Title', value: title },
                { label: 'Length', value: `${length} characters` },
            ];

            if (length < 15) {
                return fail(
                    'The title is very short',
                    'A very short title wastes the most prominent piece of text a searcher sees and often fails to distinguish the page from others on the site.',
                    { summary: 'Expand the title to roughly 50–60 characters, leading with the page topic.' },
                    evidence,
                );
            }

            if (length > 65) {
                return fail(
                    'The title may be truncated in results',
                    'Search engines truncate long titles by pixel width. Anything past roughly 60 characters is at risk of being cut, and cut text cannot persuade anyone to click.',
                    { summary: 'Shorten the title to about 60 characters and put the distinguishing words first.' },
                    evidence,
                    'opportunity',
                );
            }

            return pass('Title length is in a good range', 'The title fits comfortably in a result listing.', evidence);
        },
    },
    {
        id: 'meta.description.present',
        category: 'metadata',
        severity: 'warning',
        title: 'Meta description present',
        evaluate: (page) => {
            if (!page.meta.description) {
                return fail(
                    'No meta description',
                    'Without a description, search engines assemble a snippet from page text. That snippet is often an unhelpful fragment, and you have no control over it.',
                    { summary: 'Add a meta description of roughly 120–160 characters summarising the page.' },
                );
            }

            return pass('Meta description present', 'The page supplies its own snippet text.', [
                { label: 'Description', value: page.meta.description },
            ]);
        },
    },
    {
        id: 'meta.description.length',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Meta description length is reasonable',
        evaluate: (page) => {
            const description = page.meta.description;

            if (!description) {
                return skip('No description to measure', 'Covered by the missing-description check.');
            }

            const length = description.length;
            const evidence: Evidence[] = [{ label: 'Length', value: `${length} characters` }];

            if (length < 70) {
                return fail(
                    'The description is short',
                    'A short description leaves usable snippet space unused.',
                    { summary: 'Expand to roughly 120–160 characters.' },
                    evidence,
                );
            }

            if (length > 165) {
                return fail(
                    'The description may be truncated',
                    'Descriptions beyond roughly 160 characters are usually cut off mid-sentence.',
                    { summary: 'Trim to about 155 characters, front-loading the important part.' },
                    evidence,
                );
            }

            return pass('Description length is in a good range', 'The description fits a typical snippet.', evidence);
        },
    },
    {
        id: 'meta.description.single',
        category: 'metadata',
        severity: 'warning',
        title: 'Only one meta description',
        evaluate: (page) => {
            if (page.meta.descriptionCount === 0) {
                return skip('No description present', 'Covered by the missing-description check.');
            }

            if (page.meta.descriptionCount > 1) {
                return fail(
                    `${page.meta.descriptionCount} meta descriptions found`,
                    'Conflicting descriptions leave the choice of snippet undefined.',
                    { summary: 'Keep a single meta description element.' },
                    [{ label: 'Count', value: String(page.meta.descriptionCount) }],
                );
            }

            return pass('One meta description', 'Exactly one description is declared.');
        },
    },
    {
        id: 'meta.canonical.present',
        category: 'metadata',
        severity: 'warning',
        title: 'Canonical URL declared',
        evaluate: (page) => {
            if (!page.meta.canonical) {
                return fail(
                    'No canonical URL',
                    'Without a canonical, near-duplicate URLs (tracking parameters, trailing slashes, http/https) can be treated as separate pages, splitting their signals.',
                    { summary: 'Add <link rel="canonical"> pointing at the preferred absolute URL for this page.' },
                );
            }

            // A canonical the extractor refused to resolve is one whose scheme
            // is unsafe (javascript:, data:) or which cannot be parsed at all.
            // Present-but-unusable is a worse state than absent, because it
            // looks correct in a template review.
            if (!page.meta.canonicalResolved) {
                return fail(
                    'The canonical link is not a usable URL',
                    'A canonical element exists, but its value is not an address a browser or crawler can follow. Search engines ignore it, so this page behaves as though it declared no canonical at all — while looking correct in the markup.',
                    { summary: 'Replace it with the absolute https:// URL of the preferred version of this page.' },
                    [{ label: 'Declared value', value: page.meta.canonical }],
                );
            }

            return pass('Canonical declared', 'The page names its preferred URL.', [
                { label: 'Canonical', value: page.meta.canonicalResolved ?? page.meta.canonical },
            ]);
        },
    },
    {
        id: 'meta.canonical.single',
        category: 'metadata',
        severity: 'critical',
        title: 'Only one canonical URL',
        evaluate: (page) => {
            if (page.meta.canonicalCount === 0) {
                return skip('No canonical present', 'Covered by the missing-canonical check.');
            }

            if (page.meta.canonicalCount > 1) {
                return fail(
                    `${page.meta.canonicalCount} canonical links found`,
                    'Multiple canonicals conflict with each other. Search engines commonly ignore all of them, which is the opposite of what the tag is for.',
                    { summary: 'Keep exactly one canonical link element.' },
                    [{ label: 'Count', value: String(page.meta.canonicalCount) }],
                );
            }

            return pass('One canonical link', 'Exactly one canonical is declared.');
        },
    },
    {
        id: 'meta.canonical.self',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Canonical matches this URL',
        evaluate: (page) => {
            const canonical = page.meta.canonicalResolved;

            if (!canonical) {
                return skip('No canonical to compare', 'Covered by the missing-canonical check.');
            }

            const current = page.url.split('#')[0] ?? page.url;

            if (canonical.replace(/\/$/, '') !== current.replace(/\/$/, '')) {
                return fail(
                    'The canonical points at a different URL',
                    'This page is telling search engines to index a different address instead. That is correct for a deliberate duplicate, and a serious mistake otherwise.',
                    { summary: 'Confirm this page is intended to be a duplicate. If not, point the canonical at this URL.' },
                    [
                        { label: 'This page', value: current },
                        { label: 'Canonical', value: canonical },
                    ],
                );
            }

            return pass('Canonical is self-referencing', 'The canonical matches the current URL.');
        },
    },
    {
        id: 'meta.robots.indexable',
        category: 'metadata',
        severity: 'critical',
        title: 'Page is indexable',
        evaluate: (page) => {
            const robots = (page.meta.robots ?? '').toLowerCase();

            if (robots.includes('noindex')) {
                return fail(
                    'This page is set to noindex',
                    'A noindex directive removes the page from search results entirely. On a page meant to attract traffic this is usually an accident left over from staging.',
                    { summary: 'Remove noindex from the robots meta tag if this page should be findable.' },
                    [{ label: 'Robots', value: page.meta.robots ?? '' }],
                );
            }

            if (robots.includes('nofollow')) {
                return fail(
                    'All links on this page are nofollow',
                    'A page-level nofollow stops search engines following any link here, isolating everything this page links to.',
                    { summary: 'Remove the page-level nofollow unless the isolation is deliberate.' },
                    [{ label: 'Robots', value: page.meta.robots ?? '' }],
                    'warning',
                );
            }

            return pass(
                'No blocking robots directive',
                'Nothing in the page markup prevents indexing.',
                robots ? [{ label: 'Robots', value: page.meta.robots ?? '' }] : [],
            );
        },
    },
    {
        id: 'meta.robots.header',
        category: 'metadata',
        severity: 'informational',
        title: 'X-Robots-Tag response header',
        evaluate: () =>
            unchecked(
                'Response headers were not inspected',
                'An X-Robots-Tag header can block indexing without any sign in the HTML. The extension analyses the rendered page and does not make its own request for this page, so it cannot see response headers. Check them in DevTools → Network, or with curl -I.',
            ),
    },
    {
        id: 'meta.charset',
        category: 'metadata',
        severity: 'warning',
        title: 'Character encoding declared',
        evaluate: (page) => {
            if (!page.meta.charset) {
                return fail(
                    'No character encoding declared',
                    'Without a declared charset the browser guesses, and a wrong guess turns accented and non-Latin text into mojibake.',
                    { summary: 'Add <meta charset="utf-8"> as the first element in <head>.' },
                );
            }

            if (page.meta.charset !== 'utf-8') {
                return fail(
                    `Encoding is ${page.meta.charset}`,
                    'UTF-8 is the universal default and avoids an entire class of encoding bugs.',
                    { summary: 'Serve the page as UTF-8.' },
                    [{ label: 'Charset', value: page.meta.charset }],
                    'opportunity',
                );
            }

            return pass('UTF-8 declared', 'The page declares a modern character encoding.');
        },
    },
    {
        id: 'meta.viewport',
        category: 'metadata',
        severity: 'critical',
        title: 'Mobile viewport configured',
        evaluate: (page) => {
            if (!page.meta.viewport) {
                return fail(
                    'No viewport meta tag',
                    'Without a viewport tag mobile browsers render the page at desktop width and zoom out, which is unusable on a phone and treated as not mobile-friendly.',
                    { summary: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.' },
                );
            }

            if (!page.meta.viewport.includes('width=')) {
                return fail(
                    'The viewport tag does not set a width',
                    'A viewport without a width directive does not achieve responsive rendering.',
                    { summary: 'Use content="width=device-width, initial-scale=1".' },
                    [{ label: 'Viewport', value: page.meta.viewport }],
                    'warning',
                );
            }

            return pass('Viewport configured', 'The page is set up to render responsively.', [
                { label: 'Viewport', value: page.meta.viewport },
            ]);
        },
    },
    {
        id: 'meta.lang',
        category: 'metadata',
        severity: 'warning',
        title: 'Document language declared',
        evaluate: (page) => {
            if (!page.meta.lang) {
                return fail(
                    'No lang attribute on <html>',
                    'Screen readers use this to choose a voice, and search engines use it to decide which audience a page serves. Missing, both have to guess.',
                    { summary: 'Add a lang attribute, for example <html lang="en">.' },
                );
            }

            return pass('Language declared', 'The document states its language.', [
                { label: 'Language', value: page.meta.lang },
            ]);
        },
    },
    {
        id: 'meta.favicon',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Favicon declared',
        evaluate: (page) => {
            if (!page.meta.favicon) {
                return fail(
                    'No favicon link found',
                    'A favicon appears in tabs, bookmarks and increasingly in mobile search results. Its absence looks unfinished.',
                    { summary: 'Add <link rel="icon"> pointing at an icon file.' },
                );
            }

            return pass('Favicon declared', 'The page references an icon.', [
                { label: 'Favicon', value: page.meta.favicon },
            ]);
        },
    },
    {
        id: 'meta.refresh',
        category: 'metadata',
        severity: 'warning',
        title: 'No meta refresh redirect',
        evaluate: (page) => {
            if (page.meta.refresh) {
                return fail(
                    'The page uses a meta refresh redirect',
                    'Meta refresh is a client-side redirect that search engines handle inconsistently and that breaks the back button for users.',
                    { summary: 'Replace it with a server-side 301 or 302 redirect.' },
                    [{ label: 'Refresh', value: page.meta.refresh }],
                );
            }

            return pass('No meta refresh', 'The page does not client-side redirect.');
        },
    },
    {
        id: 'meta.generator',
        category: 'metadata',
        severity: 'informational',
        title: 'Generator metadata',
        evaluate: (page) => {
            if (!page.meta.generator) {
                return skip('No generator tag', 'The page does not advertise the software that produced it.');
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: 'Generator tag present',
                explanation:
                    'This is informational only. It reveals the platform that built the page, which some teams prefer to remove.',
                evidence: [{ label: 'Generator', value: page.meta.generator }],
            };
        },
    },
];

/**
 * Every rule the engine knows about, in report order.
 *
 * The rule modules import only the `Rule` *type* from this file, so the cycle
 * is erased at compile time and there is no runtime import loop.
 */
export const ALL_RULES: readonly Rule[] = [
    ...metadataRules,
    ...socialRules,
    ...contentRules,
    ...imageRules,
    ...linkRules,
    ...structuredDataRules,
    ...technicalRules,
];

/**
 * Duplicate ids would silently corrupt the report: two findings with the same
 * `ruleId` cannot be told apart in an export or a filter. Checked once at module
 * load so a mistake fails loudly in the first test that imports the registry,
 * rather than producing a plausible-looking but wrong audit.
 */
const seenRuleIds = new Set<string>();

for (const rule of ALL_RULES) {
    if (seenRuleIds.has(rule.id)) {
        throw new Error(`Duplicate rule id in the registry: ${rule.id}`);
    }

    seenRuleIds.add(rule.id);
}

export const RULE_COUNT = ALL_RULES.length;

export function rulesForCategory(category: CategoryId): readonly Rule[] {
    return ALL_RULES.filter((rule) => rule.category === category);
}

/** Convert a rule outcome into a finding, applying the severity penalty. */
export function toFinding(rule: Rule, outcome: RuleOutcome): AuditFinding {
    // A passing outcome may still declare itself informational — that is how a
    // rule says "this is an observation, not a check you passed". `meta.generator`
    // and the link rel rules rely on it, and the panel's Informational filter is
    // only meaningful if the distinction survives. Both buckets deduct nothing,
    // so this affects presentation and never the score.
    const severity: Severity =
        outcome.status === 'passed'
            ? outcome.severity === 'informational'
                ? 'informational'
                : 'passed'
            : outcome.status === 'failed'
              ? (outcome.severity ?? rule.severity)
              : 'informational';

    return {
        ruleId: rule.id,
        ruleVersion: RULESET_VERSION,
        category: rule.category,
        severity,
        status: outcome.status,
        summary: outcome.summary,
        explanation: outcome.explanation,
        evidence: outcome.evidence ?? [],
        recommendation: outcome.recommendation,
        scoreImpact: outcome.status === 'failed' ? SEVERITY_PENALTY[severity] : 0,
    };
}
