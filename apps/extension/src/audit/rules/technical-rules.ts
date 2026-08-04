/**
 * Technical and performance-observation rules.
 *
 * Two categories are populated from this file:
 *
 *  - `technical`   — structural facts about the delivered document.
 *  - `performance` — what a script running inside an already-loaded page can
 *                    observe about its weight and timing.
 *
 * The performance rules are deliberately named "observations" everywhere they
 * appear. They are not Core Web Vitals. Core Web Vitals are field measurements
 * collected from real visitors on real connections over 28 days; what this
 * extension sees is one load, on your machine, on your network, with your
 * extensions and your warm cache. Those two things answer different questions,
 * and treating the second as the first is the most common way an SEO tool
 * misleads someone. The last rule states this in the report itself.
 *
 * Two checks here intentionally look adjacent to metadata rules: the metadata
 * category asks whether `lang` and `viewport` exist, and this file asks whether
 * their values are usable. Presence and correctness are different failures with
 * different fixes, so they are separate findings rather than one merged rule.
 */
import type { Evidence } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import type { Rule } from './registry';

const ev = (label: string, value: string): Evidence => ({ label, value });

/** Loose BCP-47 shape check: primary subtag plus optional subtags. */
const BCP47 = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;

/** Thresholds live here so the whole technical model is readable at once. */
const DOM_NODES_WARN = 1500;
const DOM_NODES_CRITICAL = 3000;
const SCRIPTS_WARN = 15;
const STYLESHEETS_WARN = 8;
const INLINE_STYLES_WARN = 50;
const IFRAMES_WARN = 3;
const RESOURCE_BYTES_WARN = 3_000_000;
const DCL_WARN_MS = 2500;
const LOAD_WARN_MS = 5000;

export const technicalRules: readonly Rule[] = [
    {
        id: 'technical.https',
        category: 'technical',
        severity: 'critical',
        title: 'Page is served over HTTPS',
        evaluate: (page: PageExtraction) => {
            const protocol = page.technical.protocol;

            if (protocol === '') {
                return {
                    status: 'not_checked',
                    summary: 'The page address could not be parsed',
                    explanation: 'Without a parseable URL the transport cannot be determined.',
                };
            }

            if (protocol !== 'https:') {
                return {
                    status: 'failed',
                    summary: `Page is served over ${protocol.replace(':', '')}`,
                    explanation:
                        'HTTPS is a confirmed, if lightweight, ranking signal, and Chrome marks plain HTTP pages as “Not secure” in the address bar. More concretely, anything a visitor types on an HTTP page travels in clear text.',
                    recommendation: {
                        summary: 'Serve the site over HTTPS and redirect HTTP to it with a 301.',
                    },
                    evidence: [ev('Protocol', protocol)],
                };
            }

            return {
                status: 'passed',
                summary: 'Served over HTTPS',
                explanation: 'The connection to this page is encrypted.',
                evidence: [ev('Origin', page.technical.origin)],
            };
        },
    },
    {
        id: 'technical.mixed-content',
        category: 'technical',
        severity: 'critical',
        title: 'No mixed content',
        evaluate: (page: PageExtraction) => {
            if (page.technical.protocol !== 'https:') {
                return {
                    status: 'not_applicable',
                    summary: 'Page is not HTTPS',
                    explanation: 'Mixed content is only meaningful on a secure page.',
                };
            }

            const mixed = page.technical.mixedContent;

            if (mixed.length > 0) {
                return {
                    status: 'failed',
                    summary: `${mixed.length} resource(s) referenced over HTTP`,
                    explanation:
                        'Chrome blocks insecure scripts, stylesheets and frames on a secure page outright, and upgrades or blocks insecure images. The visible result is usually a half-rendered page rather than a warning, which makes this easy to miss in testing.',
                    recommendation: {
                        summary: 'Change these references to https:// (or protocol-relative if the host supports both).',
                    },
                    evidence: mixed.slice(0, 5).map((url, index) => ev(`Resource ${index + 1}`, url)),
                };
            }

            return {
                status: 'passed',
                summary: 'No mixed content',
                explanation: 'Every referenced resource in the markup uses a secure or relative URL.',
            };
        },
    },
    {
        id: 'technical.canonical-consistency',
        category: 'technical',
        severity: 'warning',
        title: 'Canonical is internally consistent',
        evaluate: (page: PageExtraction) => {
            const canonical = page.meta.canonicalResolved;

            if (!canonical) {
                return {
                    status: 'not_applicable',
                    summary: 'No canonical declared',
                    explanation: 'Presence is checked in the Metadata category; this rule checks consistency.',
                };
            }

            const problems: Evidence[] = [];

            if (!/^https?:\/\//i.test(canonical)) {
                problems.push(ev('Not absolute', canonical));
            }

            if (page.technical.protocol === 'https:' && /^http:\/\//i.test(canonical)) {
                problems.push(ev('Protocol downgrade', `HTTPS page canonicalising to ${canonical}`));
            }

            // A self-referencing hreflang that disagrees with the canonical is a
            // classic international-SEO conflict: the two tags nominate
            // different URLs as authoritative for the same content.
            const selfHreflang = page.meta.hreflang.find(
                (entry) => entry.href !== '' && entry.href.replace(/\/$/, '') === page.url.replace(/\/$/, ''),
            );

            if (selfHreflang && canonical.replace(/\/$/, '') !== page.url.replace(/\/$/, '')) {
                problems.push(ev('hreflang conflict', `hreflang "${selfHreflang.lang}" names this URL, canonical names ${canonical}`));
            }

            const ogUrl = page.social.og['url'];

            if (ogUrl && ogUrl.replace(/\/$/, '').toLowerCase() !== canonical.replace(/\/$/, '').toLowerCase()) {
                problems.push(ev('og:url disagrees', ogUrl));
            }

            if (problems.length > 0) {
                return {
                    status: 'failed',
                    summary: `${problems.length} canonical inconsistenc${problems.length === 1 ? 'y' : 'ies'}`,
                    explanation:
                        'The canonical tag only works when everything else on the page agrees with it. Where the tags contradict each other, search engines apply their own judgement and the outcome stops being predictable.',
                    recommendation: {
                        summary: 'Make the canonical an absolute HTTPS URL and align og:url and any self-referencing hreflang with it.',
                    },
                    evidence: [ev('Canonical', canonical), ...problems],
                };
            }

            return {
                status: 'passed',
                summary: 'Canonical is consistent with the rest of the page',
                explanation: 'The canonical is absolute and agrees with og:url and hreflang where those are present.',
                evidence: [ev('Canonical', canonical)],
            };
        },
    },
    {
        id: 'technical.dom-size',
        category: 'technical',
        severity: 'warning',
        title: 'DOM size is reasonable',
        evaluate: (page: PageExtraction) => {
            const nodes = page.performance.domNodes;
            const evidence = [ev('DOM elements', String(nodes))];

            if (nodes >= DOM_NODES_CRITICAL) {
                return {
                    status: 'failed',
                    summary: `Very large DOM — ${nodes} elements`,
                    explanation:
                        'Every element costs memory and has to be walked on each style recalculation and layout. Past roughly three thousand, interaction latency becomes noticeable on mid-range phones even when the page looks fine on a desktop.',
                    recommendation: {
                        summary: 'Reduce nesting, paginate or virtualise long lists, and remove wrapper elements that exist only for styling.',
                    },
                    evidence,
                };
            }

            if (nodes >= DOM_NODES_WARN) {
                return {
                    status: 'failed',
                    summary: `Large DOM — ${nodes} elements`,
                    explanation:
                        'The document is heavier than typical. Not a problem on its own, but it compounds with slow scripts and is worth watching.',
                    recommendation: { summary: 'Look for repeated wrapper elements and unnecessarily deep nesting.' },
                    evidence,
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                summary: `DOM size is reasonable — ${nodes} elements`,
                explanation: 'The document is not unusually heavy.',
                evidence,
            };
        },
    },
    {
        id: 'technical.duplicate-ids',
        category: 'technical',
        severity: 'warning',
        title: 'Element ids are unique',
        evaluate: (page: PageExtraction) => {
            const duplicates = page.technical.duplicateIds;

            if (duplicates.length > 0) {
                return {
                    status: 'failed',
                    summary: `${duplicates.length} duplicated element id(s)`,
                    explanation:
                        'An id must be unique in a document. When it is not, getElementById returns the first match and silently ignores the rest, label/for associations break for assistive technology, and fragment links jump to whichever one the browser found first.',
                    recommendation: {
                        summary: 'Make each id unique, or switch to a class where the value is being used for styling.',
                    },
                    evidence: duplicates.slice(0, 8).map((id, index) => ev(`Duplicate ${index + 1}`, `#${id}`)),
                };
            }

            return {
                status: 'passed',
                summary: 'All element ids are unique',
                explanation: 'No id is used more than once in the document.',
            };
        },
    },
    {
        id: 'technical.lang.valid',
        category: 'technical',
        severity: 'opportunity',
        title: 'Document language is a valid tag',
        evaluate: (page: PageExtraction) => {
            const lang = page.meta.lang;

            if (!lang) {
                return {
                    status: 'not_applicable',
                    summary: 'No lang attribute',
                    explanation: 'Presence is reported in the Metadata category; this rule checks the value.',
                };
            }

            if (!BCP47.test(lang)) {
                return {
                    status: 'failed',
                    summary: `"${lang}" is not a valid language tag`,
                    explanation:
                        'Language tags follow BCP 47: a two- or three-letter language, optionally followed by script and region subtags — "en", "en-GB", "zh-Hant-TW". A malformed value is ignored, leaving the document effectively unlabelled.',
                    recommendation: { summary: 'Use a valid BCP 47 tag such as "en" or "en-GB".' },
                    evidence: [ev('lang', lang)],
                    severity: 'warning',
                };
            }

            return {
                status: 'passed',
                summary: `Language tag "${lang}" is well-formed`,
                explanation: 'The declared language follows the BCP 47 shape.',
                evidence: [ev('lang', lang)],
            };
        },
    },
    {
        id: 'technical.viewport.zoom',
        category: 'technical',
        severity: 'warning',
        title: 'Viewport does not block zooming',
        evaluate: (page: PageExtraction) => {
            const viewport = page.meta.viewport;

            if (!viewport) {
                return {
                    status: 'not_applicable',
                    summary: 'No viewport meta tag',
                    explanation: 'Presence is reported in the Metadata category; this rule checks the value.',
                };
            }

            const normalized = viewport.toLowerCase().replace(/\s+/g, '');
            const blocksZoom = /user-scalable=(no|0)/.test(normalized);
            const capsZoom = /maximum-scale=(1(\.0+)?|0?\.\d+)(,|$)/.test(normalized);

            if (blocksZoom || capsZoom) {
                return {
                    status: 'failed',
                    summary: 'The viewport prevents or caps pinch-zoom',
                    explanation:
                        'Disabling zoom locks out anyone who needs to magnify text — a WCAG 1.4.4 failure and a real barrier, not a theoretical one. Modern iOS and Chrome ignore the directive in many contexts, which means the tag mostly signals intent without achieving anything.',
                    recommendation: {
                        summary: 'Use content="width=device-width, initial-scale=1" and remove user-scalable and maximum-scale.',
                    },
                    evidence: [ev('Viewport', viewport)],
                };
            }

            return {
                status: 'passed',
                summary: 'Zooming is allowed',
                explanation: 'The viewport does not disable or cap pinch-zoom.',
                evidence: [ev('Viewport', viewport)],
            };
        },
    },
    {
        id: 'technical.hreflang',
        category: 'technical',
        severity: 'warning',
        title: 'hreflang annotations are well-formed',
        evaluate: (page: PageExtraction) => {
            const entries = page.meta.hreflang;

            if (entries.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No hreflang annotations',
                    explanation:
                        'hreflang is only needed when the same content exists in several languages or regions. Its absence on a single-language site is correct.',
                };
            }

            const problems: Evidence[] = [];
            const malformed = entries.filter((entry) => entry.lang.toLowerCase() !== 'x-default' && !BCP47.test(entry.lang));
            const relative = entries.filter((entry) => entry.href !== '' && !/^https?:\/\//i.test(entry.href));
            const empty = entries.filter((entry) => entry.href === '');

            for (const entry of malformed.slice(0, 3)) {
                problems.push(ev('Invalid language tag', entry.lang));
            }

            for (const entry of relative.slice(0, 3)) {
                problems.push(ev('Not an absolute URL', `${entry.lang} → ${entry.href}`));
            }

            if (empty.length > 0) {
                problems.push(ev('Missing href', `${empty.length} annotation(s) have no usable href`));
            }

            const hasSelf = entries.some(
                (entry) => entry.href !== '' && entry.href.replace(/\/$/, '') === page.url.replace(/\/$/, ''),
            );

            if (!hasSelf) {
                problems.push(ev('No self-reference', 'None of the annotations points back at this URL'));
            }

            const hasDefault = entries.some((entry) => entry.lang.toLowerCase() === 'x-default');

            if (problems.length > 0) {
                return {
                    status: 'failed',
                    summary: `${problems.length} problem(s) in ${entries.length} hreflang annotation(s)`,
                    explanation:
                        'hreflang is unforgiving: the annotations must be absolute URLs, must use valid language tags, and each page in a set must include a self-reference. Get one wrong and search engines discard the whole set rather than partially applying it.',
                    recommendation: {
                        summary: 'Use absolute URLs and valid BCP 47 tags, and include a self-referencing annotation on every page in the set.',
                        detail: 'Return links matter too: each alternate must point back here. This extension only sees the current page, so it cannot verify the other side of the pair.',
                    },
                    evidence: [ev('Annotations', String(entries.length)), ...problems],
                };
            }

            return {
                status: 'passed',
                summary: `${entries.length} hreflang annotation(s), all well-formed`,
                explanation:
                    'Every annotation uses a valid language tag and an absolute URL, and this page references itself. Whether each alternate links back here cannot be seen from this page alone.',
                evidence: [
                    ev('Languages', entries.map((entry) => entry.lang).slice(0, 12).join(', ')),
                    ev('x-default', hasDefault ? 'declared' : 'not declared'),
                ],
            };
        },
    },
    {
        id: 'technical.prev-next',
        category: 'technical',
        severity: 'informational',
        title: 'Pagination hints',
        evaluate: (page: PageExtraction) => {
            const { prev, next } = page.meta;

            if (!prev && !next) {
                return {
                    status: 'not_applicable',
                    summary: 'No rel="prev" or rel="next"',
                    explanation: 'This page declares no pagination relationship.',
                };
            }

            const evidence: Evidence[] = [];

            if (prev) {
                evidence.push(ev('rel="prev"', prev));
            }

            if (next) {
                evidence.push(ev('rel="next"', next));
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: 'Pagination hints declared',
                explanation:
                    'Google announced in 2019 that it no longer uses rel="prev"/"next" for indexing, so this will not affect Google results. Other search engines and some browsers still read them, and they cost nothing to keep. Make sure each paginated page is reachable by an ordinary link as well.',
                evidence,
            };
        },
    },
    {
        id: 'technical.iframes',
        category: 'technical',
        severity: 'opportunity',
        title: 'Iframe usage',
        evaluate: (page: PageExtraction) => {
            const count = page.performance.iframes;

            if (count === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No iframes',
                    explanation: 'The page embeds no other documents.',
                };
            }

            if (count > IFRAMES_WARN) {
                return {
                    status: 'failed',
                    summary: `${count} iframes on the page`,
                    explanation:
                        'Each iframe is a separate document with its own network, parse and layout cost, and its content is indexed as the framed page rather than as part of this one. A handful is normal for embeds; a large number usually means third-party widgets accumulating.',
                    recommendation: {
                        summary: 'Lazy-load embeds with loading="lazy", or replace them with a click-to-load placeholder.',
                    },
                    evidence: [ev('Iframes', String(count))],
                };
            }

            return {
                status: 'passed',
                summary: `${count} iframe(s)`,
                explanation:
                    'Content inside an iframe belongs to the framed document for indexing purposes, not to this page. That is expected for embeds and worth remembering if you have put page content there.',
                evidence: [ev('Iframes', String(count))],
            };
        },
    },

    // ── performance observations ────────────────────────────────────────────

    {
        id: 'perf.scripts',
        category: 'performance',
        severity: 'opportunity',
        title: 'Script count',
        evaluate: (page: PageExtraction) => {
            const { scripts, moduleScripts, renderBlocking } = page.performance;
            const evidence = [
                ev('External scripts', String(scripts)),
                ev('Module scripts', String(moduleScripts)),
                ev('Render-blocking in <head>', String(renderBlocking)),
            ];

            if (scripts === 0) {
                return {
                    status: 'passed',
                    summary: 'No external scripts',
                    explanation: 'The page loads no external JavaScript, which is as light as it gets.',
                    evidence,
                };
            }

            if (scripts > SCRIPTS_WARN) {
                return {
                    status: 'failed',
                    summary: `${scripts} external scripts`,
                    explanation:
                        'Each script is a request, a parse and an execution on the main thread. Beyond roughly fifteen, the cost is usually third-party tags nobody has audited in a while rather than application code.',
                    recommendation: {
                        summary: 'Audit third-party tags, bundle first-party code, and defer anything not needed for first render.',
                    },
                    evidence,
                };
            }

            return {
                status: 'passed',
                summary: `${scripts} external script(s)`,
                explanation: 'Script count is within a normal range for a modern page.',
                evidence,
            };
        },
    },
    {
        id: 'perf.stylesheets',
        category: 'performance',
        severity: 'opportunity',
        title: 'Stylesheet count',
        evaluate: (page: PageExtraction) => {
            const { stylesheets, renderBlocking } = page.performance;
            const evidence = [ev('Stylesheets', String(stylesheets)), ev('Render-blocking in <head>', String(renderBlocking))];

            if (stylesheets === 0) {
                return {
                    status: 'passed',
                    summary: 'No external stylesheets',
                    explanation: 'Styling is inline or absent, so nothing blocks the first paint on a stylesheet request.',
                    evidence,
                };
            }

            if (stylesheets > STYLESHEETS_WARN) {
                return {
                    status: 'failed',
                    summary: `${stylesheets} stylesheets`,
                    explanation:
                        'A stylesheet in the head blocks first paint until it arrives and parses. Several of them serialise that cost, and the usual cause is a theme plus a stack of plugins each shipping its own file.',
                    recommendation: {
                        summary: 'Combine stylesheets, and gate print or conditional styles behind a media attribute so they stop blocking.',
                    },
                    evidence,
                };
            }

            return {
                status: 'passed',
                summary: `${stylesheets} stylesheet(s)`,
                explanation: 'Stylesheet count is within a normal range.',
                evidence,
            };
        },
    },
    {
        id: 'perf.inline-styles',
        category: 'performance',
        severity: 'opportunity',
        title: 'Inline style attributes',
        evaluate: (page: PageExtraction) => {
            const count = page.performance.inlineStyles;

            if (count === 0) {
                return {
                    status: 'passed',
                    summary: 'No inline style attributes',
                    explanation: 'Presentation is kept out of the markup entirely.',
                };
            }

            if (count > INLINE_STYLES_WARN) {
                return {
                    status: 'failed',
                    summary: `${count} elements carry an inline style attribute`,
                    explanation:
                        'Inline styles inflate the HTML that must be downloaded on every request, cannot be cached separately, and are the usual reason a site has to weaken its Content Security Policy with style-src unsafe-inline.',
                    recommendation: { summary: 'Move repeated inline styles into classes in a stylesheet.' },
                    evidence: [ev('Elements with style=""', String(count))],
                };
            }

            return {
                status: 'passed',
                summary: `${count} inline style attribute(s)`,
                explanation: 'A small number of inline styles is unremarkable.',
                evidence: [ev('Elements with style=""', String(count))],
            };
        },
    },
    {
        id: 'perf.render-blocking',
        category: 'performance',
        severity: 'warning',
        title: 'Render-blocking resources in <head>',
        evaluate: (page: PageExtraction) => {
            const count = page.performance.renderBlocking;

            if (count === 0) {
                return {
                    status: 'passed',
                    summary: 'Nothing in <head> blocks the first paint',
                    explanation: 'Head scripts are async, deferred or modules, and stylesheets are media-gated.',
                };
            }

            if (count > 4) {
                return {
                    status: 'failed',
                    summary: `${count} render-blocking resources in <head>`,
                    explanation:
                        'A synchronous script or an unconditional stylesheet in the head stops the browser painting anything until it has been fetched and processed. This is a structural observation from the markup, not a measurement of how long that actually took here.',
                    recommendation: {
                        summary: 'Add defer or async to head scripts, inline the critical CSS, and load the rest asynchronously.',
                    },
                    evidence: [ev('Render-blocking resources', String(count))],
                };
            }

            return {
                status: 'passed',
                summary: `${count} render-blocking resource(s) in <head>`,
                explanation: 'A small number of blocking resources is normal and usually intentional.',
                evidence: [ev('Render-blocking resources', String(count))],
            };
        },
    },
    {
        id: 'perf.resources',
        category: 'performance',
        severity: 'opportunity',
        title: 'Resource weight observation',
        evaluate: (page: PageExtraction) => {
            const { resourceCount, transferredBytes } = page.performance;

            if (resourceCount === null) {
                return {
                    status: 'not_checked',
                    summary: 'Resource timing was not available',
                    explanation:
                        'The Resource Timing API returned nothing for this page. That happens when the page was restored from the back/forward cache, or when the buffer was cleared before the audit ran. Reload the page and analyze again for a reading.',
                };
            }

            const evidence: Evidence[] = [ev('Resources', String(resourceCount))];

            if (transferredBytes !== null) {
                evidence.push(ev('Transferred', `${(transferredBytes / 1_000_000).toFixed(2)} MB`));
                evidence.push(
                    ev(
                        'Caveat',
                        'Transfer size is 0 for anything served from cache, so this under-reports on a repeat view.',
                    ),
                );
            }

            if (transferredBytes !== null && transferredBytes > RESOURCE_BYTES_WARN) {
                return {
                    status: 'failed',
                    summary: `About ${(transferredBytes / 1_000_000).toFixed(1)} MB transferred across ${resourceCount} resources`,
                    explanation:
                        'This is heavy for a single page view. Measured on your connection with your cache state — a first-time visitor on a phone will experience something different, usually worse.',
                    recommendation: {
                        summary: 'Compress and resize images, serve modern formats, and remove unused JavaScript and CSS.',
                    },
                    evidence,
                };
            }

            return {
                status: 'passed',
                summary: `${resourceCount} resources observed`,
                explanation:
                    'A local observation of what this page loaded on this machine. Useful as a rough sanity check, not as a measurement of what your visitors experience.',
                evidence,
            };
        },
    },
    {
        id: 'perf.navigation-timing',
        category: 'performance',
        severity: 'informational',
        title: 'Navigation timing available',
        evaluate: (page: PageExtraction) => {
            const { domContentLoadedMs, loadEventMs } = page.performance;

            if (domContentLoadedMs === null && loadEventMs === null) {
                return {
                    status: 'not_checked',
                    summary: 'Navigation timing was not available',
                    explanation:
                        'The Navigation Timing API returned no entry. This is normal when a page is restored from the back/forward cache or was never navigated to directly. Reload the page and analyze again to get timings.',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: 'Navigation timing captured',
                explanation:
                    'The browser reported timings for this specific load. Everything derived from them describes this one visit on this one machine.',
                evidence: [
                    ev('DOMContentLoaded', domContentLoadedMs === null ? 'not reported' : `${domContentLoadedMs} ms`),
                    ev('Load event', loadEventMs === null ? 'not reported' : `${loadEventMs} ms`),
                ],
            };
        },
    },
    {
        id: 'perf.dom-content-loaded',
        category: 'performance',
        severity: 'opportunity',
        title: 'DOMContentLoaded observation',
        evaluate: (page: PageExtraction) => {
            const value = page.performance.domContentLoadedMs;

            if (value === null) {
                return {
                    status: 'not_checked',
                    summary: 'DOMContentLoaded was not reported',
                    explanation: 'No navigation timing entry was available for this page. Reload and analyze again.',
                };
            }

            // A zero or negative reading means the API reported before the event
            // fired. Reporting "0 ms — excellent!" would be nonsense.
            if (value <= 0) {
                return {
                    status: 'not_checked',
                    summary: 'DOMContentLoaded had not been recorded yet',
                    explanation:
                        'The timing entry existed but the event had not completed when the snapshot was taken, so there is no meaningful number to report.',
                };
            }

            const evidence = [
                ev('DOMContentLoaded', `${value} ms`),
                ev('Measured on', 'this machine, this network, this cache state'),
            ];

            if (value > DCL_WARN_MS) {
                return {
                    status: 'failed',
                    summary: `DOMContentLoaded at ${value} ms on this load`,
                    explanation:
                        'The HTML finished parsing and blocking scripts finished running later than is comfortable — on this load. Treat it as a prompt to investigate, not as a score: your connection and cache are not your visitors’.',
                    recommendation: {
                        summary: 'Defer non-critical scripts and reduce work done before DOMContentLoaded, then confirm with field data.',
                    },
                    evidence,
                };
            }

            return {
                status: 'passed',
                summary: `DOMContentLoaded at ${value} ms on this load`,
                explanation: 'A healthy reading for this particular load on this machine.',
                evidence,
            };
        },
    },
    {
        id: 'perf.load-event',
        category: 'performance',
        severity: 'opportunity',
        title: 'Load event observation',
        evaluate: (page: PageExtraction) => {
            const value = page.performance.loadEventMs;

            if (value === null) {
                return {
                    status: 'not_checked',
                    summary: 'Load timing was not reported',
                    explanation: 'No navigation timing entry was available for this page. Reload and analyze again.',
                };
            }

            if (value <= 0) {
                return {
                    status: 'not_checked',
                    summary: 'The load event had not completed',
                    explanation:
                        'The page was still loading when the snapshot was taken, so no load time can be reported. Analyze again once the page has settled.',
                };
            }

            const evidence = [
                ev('Load event', `${value} ms`),
                ev('Measured on', 'this machine, this network, this cache state'),
            ];

            if (value > LOAD_WARN_MS) {
                return {
                    status: 'failed',
                    summary: `Load event at ${value} ms on this load`,
                    explanation:
                        'Everything including images and subframes finished late on this load. The load event is a crude signal — it says nothing about when the page became useful — but a number this high is worth chasing.',
                    recommendation: {
                        summary: 'Lazy-load below-the-fold images and defer third-party embeds, then verify with field data.',
                    },
                    evidence,
                };
            }

            return {
                status: 'passed',
                summary: `Load event at ${value} ms on this load`,
                explanation: 'A healthy reading for this particular load on this machine.',
                evidence,
            };
        },
    },
    {
        id: 'perf.field-data',
        category: 'performance',
        severity: 'informational',
        title: 'Core Web Vitals and field data',
        evaluate: () => ({
            status: 'not_checked',
            summary: 'Core Web Vitals — not checked',
            explanation:
                'Nothing in this report is a Core Web Vital. LCP, INP and CLS are assessed by Google from real visitors over a 28-day window, across every device and connection they use. What this extension can see is one load, on your machine, on your network, with your cache warm and your extensions running — which is a useful smoke test and a bad proxy for what your visitors experience. Use PageSpeed Insights or the Chrome UX Report for the real figures, and Search Console’s Core Web Vitals report for how Google is actually assessing your pages.',
            recommendation: {
                summary: 'Check field data in PageSpeed Insights or Search Console before acting on any performance number.',
                reference: 'https://pagespeed.web.dev/',
            },
        }),
    },
];
