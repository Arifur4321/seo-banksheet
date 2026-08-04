/**
 * Link rules.
 *
 * The hard boundary in this file: **no link is ever called broken.** The
 * extension makes no request of its own, so it has no evidence about any
 * link's status. Every rule that would need a response code reports
 * `not_checked` and says why. Guessing "probably 404" from a URL shape would be
 * worse than useless — it would be a confident lie in an audit report.
 *
 * Same contract as the other rule groups: pure functions of the extraction
 * snapshot, one finding each, deterministic.
 */
import type { Evidence } from '@/audit/types/audit';
import type { LinkRecord } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import type { Rule } from './registry';

const ev = (label: string, value: string): Evidence => ({ label, value });

/** How many offending items we quote before summarising the rest. */
const MAX_EVIDENCE = 5;

/**
 * Anchor text that describes the act of clicking rather than the destination.
 * Lowercased and punctuation-stripped before comparison.
 *
 * Kept as an exact-match set, not a substring match: "read more about VAT
 * thresholds" is a perfectly good anchor and must not be flagged.
 */
const GENERIC_ANCHORS: ReadonlySet<string> = new Set([
    'click here',
    'click',
    'here',
    'read more',
    'more',
    'more info',
    'more information',
    'learn more',
    'find out more',
    'see more',
    'view more',
    'details',
    'more details',
    'this',
    'this page',
    'this link',
    'link',
    'go',
    'go here',
    'continue',
    'continue reading',
    'download',
    'submit',
    'next',
    'previous',
    'page',
    'website',
    'web site',
    'homepage',
    'home page',
    'info',
    'open',
    'start',
    'full story',
    'article',
]);

function normalizeAnchor(text: string): string {
    return text
        .toLowerCase()
        .replace(/[.,:;!?…»«"'’“”()[\]{}<>]/g, '')
        .replace(/[→←➔▸►·|—–-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** A bare URL used as its own anchor text tells the reader nothing extra. */
function looksLikeBareUrl(text: string): boolean {
    return /^(https?:\/\/|www\.)\S+$/i.test(text.trim());
}

function evidenceFor(links: readonly LinkRecord[], label: (link: LinkRecord, index: number) => string): Evidence[] {
    const shown = links.slice(0, MAX_EVIDENCE).map((link, index) => ev(`Link ${index + 1}`, label(link, index)));

    if (links.length > MAX_EVIDENCE) {
        shown.push(ev('And more', `${links.length - MAX_EVIDENCE} further link(s) not listed`));
    }

    return shown;
}

/** Anchor text or a stand-in that never renders as empty in the panel. */
function describe(link: LinkRecord): string {
    const target = link.resolved || link.href || '(no href)';
    const text = link.anchorText || (link.imageOnly ? '(image only)' : '(no text)');

    return `${text} → ${target}`;
}

const navigational = (link: LinkRecord): boolean => link.kind === 'internal' || link.kind === 'external';

export const linkRules: readonly Rule[] = [
    {
        id: 'links.classification',
        category: 'links',
        severity: 'informational',
        title: 'Internal and external link mix',
        evaluate: (page: PageExtraction) => {
            const links = page.links;

            if (links.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No links on this page',
                    explanation: 'There are no anchor elements to classify.',
                };
            }

            const counts = {
                internal: links.filter((l) => l.kind === 'internal').length,
                external: links.filter((l) => l.kind === 'external').length,
                samePage: links.filter((l) => l.kind === 'same_page').length,
                mailto: links.filter((l) => l.kind === 'mailto').length,
                tel: links.filter((l) => l.kind === 'tel').length,
                other: links.filter((l) => l.kind === 'other' || l.kind === 'javascript' || l.kind === 'data').length,
            };

            return {
                status: 'passed',
                severity: 'informational',
                summary: `${links.length} link(s): ${counts.internal} internal, ${counts.external} external`,
                explanation:
                    'Internal links spread context around your own site; external links point elsewhere. This is a description of what is on the page, not a target to hit — there is no correct ratio.',
                evidence: [
                    ev('Total', String(links.length)),
                    ev('Internal', String(counts.internal)),
                    ev('External', String(counts.external)),
                    ev('Same-page anchors', String(counts.samePage)),
                    ev('Mail / telephone', `${counts.mailto} / ${counts.tel}`),
                    ev('Other schemes', String(counts.other)),
                ],
            };
        },
    },
    {
        id: 'links.empty-href',
        category: 'links',
        severity: 'warning',
        title: 'No empty links',
        evaluate: (page: PageExtraction) => {
            if (page.links.length === 0) {
                return { status: 'not_applicable', summary: 'No links on this page', explanation: 'Nothing to check.' };
            }

            const empty = page.links.filter((link) => link.isEmptyHref);

            if (empty.length > 0) {
                return {
                    status: 'failed',
                    summary: `${empty.length} anchor(s) with an empty or absent href`,
                    explanation:
                        'An anchor with no destination is not a link. Keyboard users can still focus it and get nowhere, and crawlers follow nothing. It is usually a placeholder that was never filled in, or an element that should be a button.',
                    recommendation: {
                        summary: 'Give each anchor a real href, or use a <button> if it triggers an action instead of navigating.',
                    },
                    evidence: evidenceFor(empty, (link) => link.anchorText || '(no text)'),
                };
            }

            return {
                status: 'passed',
                summary: 'Every anchor has a destination',
                explanation: 'No anchor elements with an empty or missing href were found.',
            };
        },
    },
    {
        id: 'links.invalid-url',
        category: 'links',
        severity: 'warning',
        title: 'Link URLs are resolvable',
        evaluate: (page: PageExtraction) => {
            const candidates = page.links.filter((link) => !link.isEmptyHref && navigational(link));

            if (candidates.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No navigational links to resolve',
                    explanation: 'This page has no http(s) or relative links.',
                };
            }

            // resolved === '' means the URL parser rejected it against this
            // page's base — a malformed address, not a missing server.
            const invalid = candidates.filter((link) => link.resolved === '');

            if (invalid.length > 0) {
                return {
                    status: 'failed',
                    summary: `${invalid.length} link(s) have an address the browser cannot parse`,
                    explanation:
                        'These hrefs could not be resolved into a valid URL against this page. That is a markup fault visible without any network request — a stray space, an unencoded character, or a template variable that was never substituted.',
                    recommendation: {
                        summary: 'Fix or URL-encode these hrefs so they parse as valid absolute or relative URLs.',
                    },
                    evidence: evidenceFor(invalid, (link) => `${link.anchorText || '(no text)'} → ${link.href || '(unparseable)'}`),
                };
            }

            return {
                status: 'passed',
                summary: 'All link addresses parse correctly',
                explanation: `${candidates.length} navigational link(s) resolved to a valid URL.`,
            };
        },
    },
    {
        id: 'links.javascript-url',
        category: 'links',
        severity: 'warning',
        title: 'No javascript: links',
        evaluate: (page: PageExtraction) => {
            if (page.links.length === 0) {
                return { status: 'not_applicable', summary: 'No links on this page', explanation: 'Nothing to check.' };
            }

            const js = page.links.filter((link) => link.kind === 'javascript');

            if (js.length > 0) {
                return {
                    status: 'failed',
                    summary: `${js.length} javascript: link(s)`,
                    explanation:
                        'A javascript: href is a script disguised as a destination. Crawlers cannot follow it, it breaks middle-click and "open in new tab", and it fails outright under a strict Content Security Policy.',
                    recommendation: {
                        summary: 'Use a <button> with an event listener for actions, or a real href for navigation.',
                    },
                    evidence: evidenceFor(js, (link) => link.anchorText || '(no text)'),
                };
            }

            return {
                status: 'passed',
                summary: 'No javascript: links',
                explanation: 'No anchor uses a javascript: href.',
            };
        },
    },
    {
        id: 'links.data-url',
        category: 'links',
        severity: 'warning',
        title: 'No data: links',
        evaluate: (page: PageExtraction) => {
            if (page.links.length === 0) {
                return { status: 'not_applicable', summary: 'No links on this page', explanation: 'Nothing to check.' };
            }

            const data = page.links.filter((link) => link.kind === 'data');

            if (data.length > 0) {
                return {
                    status: 'failed',
                    summary: `${data.length} data: link(s)`,
                    explanation:
                        'A data: URL embeds its own content instead of pointing anywhere. Chrome blocks top-level navigation to data: URLs, so these links do nothing for a visitor, and there is no address for a search engine to index.',
                    recommendation: {
                        summary: 'Host the content at a real URL and link to that instead.',
                    },
                    evidence: evidenceFor(data, (link) => link.anchorText || '(no text)'),
                };
            }

            return {
                status: 'passed',
                summary: 'No data: links',
                explanation: 'No anchor uses a data: href.',
            };
        },
    },
    {
        id: 'links.empty-anchor',
        category: 'links',
        severity: 'warning',
        title: 'Links have anchor text',
        evaluate: (page: PageExtraction) => {
            const candidates = page.links.filter((link) => !link.isEmptyHref);

            if (candidates.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No links with a destination',
                    explanation: 'Nothing to check for anchor text.',
                };
            }

            // Image-only links are handled by their own rule: they do have a
            // label, it just lives in the image's alt attribute.
            const empty = candidates.filter((link) => link.anchorText === '' && !link.imageOnly);

            if (empty.length > 0) {
                return {
                    status: 'failed',
                    summary: `${empty.length} link(s) with no text`,
                    explanation:
                        'A link with no text gives a screen-reader user nothing to announce and gives a search engine nothing to associate with the destination. It is also invisible to a sighted user unless styled deliberately.',
                    recommendation: {
                        summary: 'Add visible text, or an aria-label if the link is intentionally icon-only.',
                    },
                    evidence: evidenceFor(empty, (link) => link.resolved || link.href),
                };
            }

            return {
                status: 'passed',
                summary: 'Every link has text',
                explanation: 'No text-less anchors were found.',
            };
        },
    },
    {
        id: 'links.generic-anchor',
        category: 'links',
        severity: 'opportunity',
        title: 'Anchor text describes the destination',
        evaluate: (page: PageExtraction) => {
            const candidates = page.links.filter((link) => navigational(link) && link.anchorText !== '');

            if (candidates.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No links with text to assess',
                    explanation: 'This page has no navigational links carrying anchor text.',
                };
            }

            const generic = candidates.filter((link) => {
                const normalized = normalizeAnchor(link.anchorText);

                return GENERIC_ANCHORS.has(normalized) || looksLikeBareUrl(link.anchorText);
            });

            if (generic.length > 0) {
                return {
                    status: 'failed',
                    summary: `${generic.length} link(s) use generic anchor text`,
                    explanation:
                        'Text like “click here” or a raw URL describes the mechanism, not the destination. Screen-reader users often navigate by listing links out of context, where a page of “read more” is unusable, and the text is the clearest description a search engine has of what you are pointing at.',
                    recommendation: {
                        summary: 'Replace with text naming the destination, for example “read the 2026 filing guide”.',
                    },
                    evidence: evidenceFor(generic, (link) => describe(link)),
                };
            }

            return {
                status: 'passed',
                summary: 'Anchor text is descriptive',
                explanation: `None of the ${candidates.length} labelled link(s) use a generic phrase.`,
            };
        },
    },
    {
        id: 'links.image-only',
        category: 'links',
        severity: 'opportunity',
        title: 'Image-only links carry a text alternative',
        evaluate: (page: PageExtraction) => {
            const imageOnly = page.links.filter((link) => link.imageOnly);

            if (imageOnly.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No image-only links',
                    explanation: 'Every link on this page contains text.',
                };
            }

            return {
                status: 'failed',
                summary: `${imageOnly.length} link(s) wrap an image with no surrounding text`,
                explanation:
                    'When a link contains only an image, the image’s alt attribute becomes the link text for both assistive technology and search engines. Check each of these images has descriptive alt text — an empty alt here leaves the link unlabelled.',
                recommendation: {
                    summary: 'Give the image inside each of these links alt text that describes where the link goes.',
                    detail: 'The image alt rules in the Content category list which images are missing alt text.',
                },
                evidence: evidenceFor(imageOnly, (link) => link.resolved || link.href),
                severity: 'opportunity',
            };
        },
    },
    {
        id: 'links.duplicate',
        category: 'links',
        severity: 'opportunity',
        title: 'The same destination is not linked with conflicting text',
        evaluate: (page: PageExtraction) => {
            const candidates = page.links.filter((link) => navigational(link) && link.resolved !== '');

            if (candidates.length < 2) {
                return {
                    status: 'not_applicable',
                    summary: 'Too few resolvable links to compare',
                    explanation: 'Duplicate detection needs at least two links with a real destination.',
                };
            }

            const byTarget = new Map<string, Set<string>>();

            for (const link of candidates) {
                const texts = byTarget.get(link.resolved) ?? new Set<string>();
                texts.add(normalizeAnchor(link.anchorText));
                byTarget.set(link.resolved, texts);
            }

            // Repeating a link is normal (a logo, a nav item). Repeating it with
            // *different* descriptions is the part worth surfacing.
            const conflicting = Array.from(byTarget.entries()).filter(([, texts]) => {
                const meaningful = Array.from(texts).filter((text) => text !== '');

                return meaningful.length > 1;
            });

            if (conflicting.length > 0) {
                const evidence: Evidence[] = conflicting.slice(0, MAX_EVIDENCE).map(([target, texts]) =>
                    ev(target, Array.from(texts).filter((t) => t !== '').join(' | ')),
                );

                if (conflicting.length > MAX_EVIDENCE) {
                    evidence.push(ev('And more', `${conflicting.length - MAX_EVIDENCE} further destination(s)`));
                }

                return {
                    status: 'failed',
                    summary: `${conflicting.length} destination(s) linked with different anchor text`,
                    explanation:
                        'The same URL is described several different ways on this page. That is not an error, but it splits the description a search engine builds of the destination and can confuse a reader scanning for the right link.',
                    recommendation: {
                        summary: 'Settle on one description per destination unless the variations are deliberately contextual.',
                    },
                    evidence,
                };
            }

            const duplicateCount = candidates.length - byTarget.size;

            return {
                status: 'passed',
                summary: 'Repeated links use consistent text',
                explanation:
                    duplicateCount > 0
                        ? `${duplicateCount} repeated link(s) found, each described the same way every time.`
                        : 'Every link points at a distinct destination.',
            };
        },
    },
    {
        id: 'links.http-on-https',
        category: 'links',
        severity: 'warning',
        title: 'No HTTP links from an HTTPS page',
        evaluate: (page: PageExtraction) => {
            if (page.technical.protocol !== 'https:') {
                return {
                    status: 'not_applicable',
                    summary: 'Page is not served over HTTPS',
                    explanation: 'This check only applies to a secure page.',
                };
            }

            const insecure = page.links.filter((link) => link.insecure);

            if (insecure.length > 0) {
                return {
                    status: 'failed',
                    summary: `${insecure.length} link(s) point at http://`,
                    explanation:
                        'Sending a visitor from a secure page to an insecure one exposes that request to anyone on the network, and browsers increasingly interrupt the journey with a warning. Note this is about the destination address, not about resources this page loads.',
                    recommendation: {
                        summary: 'Update these links to https:// where the destination supports it.',
                    },
                    evidence: evidenceFor(insecure, (link) => link.resolved),
                };
            }

            return {
                status: 'passed',
                summary: 'All links use HTTPS',
                explanation: 'No http:// destinations are linked from this secure page.',
            };
        },
    },
    {
        id: 'links.target-blank-rel',
        category: 'links',
        severity: 'warning',
        title: 'target="_blank" links are opener-safe',
        evaluate: (page: PageExtraction) => {
            const blank = page.links.filter((link) => link.targetBlank && navigational(link));

            if (blank.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No links open in a new tab',
                    explanation: 'No navigational link uses target="_blank".',
                };
            }

            // Modern Chrome, Firefox and Safari imply noopener for target=_blank,
            // so this is a compatibility and intent issue rather than the
            // critical vulnerability it was before 2021. Severity reflects that.
            const unsafe = blank.filter(
                (link) => link.kind === 'external' && !link.rel.includes('noopener') && !link.rel.includes('noreferrer'),
            );

            if (unsafe.length > 0) {
                return {
                    status: 'failed',
                    summary: `${unsafe.length} external new-tab link(s) without rel="noopener"`,
                    explanation:
                        'A page opened with target="_blank" receives a window.opener handle back to yours unless rel="noopener" is set. Current browsers imply noopener, but older ones and embedded webviews do not, and the destination can use that handle to navigate your tab elsewhere.',
                    recommendation: {
                        summary: 'Add rel="noopener" (or "noopener noreferrer") to external links that open in a new tab.',
                    },
                    evidence: evidenceFor(unsafe, (link) => describe(link)),
                };
            }

            return {
                status: 'passed',
                summary: 'New-tab links are opener-safe',
                explanation: `All ${blank.length} target="_blank" link(s) are internal or carry rel="noopener"/"noreferrer".`,
            };
        },
    },
    {
        id: 'links.rel-nofollow',
        category: 'links',
        severity: 'informational',
        title: 'rel="nofollow" usage',
        evaluate: (page: PageExtraction) => {
            const nofollow = page.links.filter((link) => link.rel.includes('nofollow'));

            if (nofollow.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No nofollow links',
                    explanation: 'No link on this page carries rel="nofollow".',
                };
            }

            const internalNofollow = nofollow.filter((link) => link.kind === 'internal');

            if (internalNofollow.length > 0) {
                return {
                    status: 'failed',
                    summary: `${internalNofollow.length} internal link(s) marked nofollow`,
                    explanation:
                        'nofollow on a link to your own site tells search engines not to pass signals through it. That is occasionally deliberate (a login or filter URL) and much more often left over from a misunderstanding of how crawl budget works.',
                    recommendation: {
                        summary: 'Confirm each internal nofollow is intentional; remove the ones that are not.',
                    },
                    evidence: evidenceFor(internalNofollow, (link) => describe(link)),
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: `${nofollow.length} nofollow link(s), all external`,
                explanation:
                    'nofollow signals that you do not vouch for a destination. Applied to external links only, which is its intended use.',
                evidence: evidenceFor(nofollow, (link) => describe(link)),
            };
        },
    },
    {
        id: 'links.rel-sponsored',
        category: 'links',
        severity: 'informational',
        title: 'rel="sponsored" usage',
        evaluate: (page: PageExtraction) => {
            const sponsored = page.links.filter((link) => link.rel.includes('sponsored'));

            if (sponsored.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No sponsored links declared',
                    explanation:
                        'No link carries rel="sponsored". This extension cannot tell whether any link is in fact paid — only you know that.',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: `${sponsored.length} link(s) declared as sponsored`,
                explanation:
                    'rel="sponsored" marks paid or advertising links. Declaring them is what Google asks for and is the safe position if any link on this page is compensated.',
                evidence: evidenceFor(sponsored, (link) => describe(link)),
            };
        },
    },
    {
        id: 'links.rel-ugc',
        category: 'links',
        severity: 'informational',
        title: 'rel="ugc" usage',
        evaluate: (page: PageExtraction) => {
            const ugc = page.links.filter((link) => link.rel.includes('ugc'));

            if (ugc.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No user-generated-content links declared',
                    explanation:
                        'No link carries rel="ugc". If this page renders comments or forum posts, links inside them should carry it.',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: `${ugc.length} link(s) declared as user-generated`,
                explanation:
                    'rel="ugc" marks links inside comments, reviews or forum posts, distinguishing what your visitors published from what you did.',
                evidence: evidenceFor(ugc, (link) => describe(link)),
            };
        },
    },
    {
        id: 'links.same-page',
        category: 'links',
        severity: 'opportunity',
        title: 'Same-page anchors point at something',
        evaluate: (page: PageExtraction) => {
            const samePage = page.links.filter((link) => link.kind === 'same_page');

            if (samePage.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No same-page anchors',
                    explanation: 'This page has no in-page fragment links.',
                };
            }

            // href="#" is the classic "I needed a clickable thing" placeholder.
            const placeholders = samePage.filter((link) => link.href.trim() === '#');
            const targets = new Set(page.technical.duplicateIds);

            if (placeholders.length > 0) {
                return {
                    status: 'failed',
                    summary: `${placeholders.length} placeholder link(s) with href="#"`,
                    explanation:
                        'href="#" jumps to the top of the page and adds a history entry. It is almost always an element that should be a <button>, and it leaves keyboard users with a control that appears to do nothing.',
                    recommendation: {
                        summary: 'Use <button type="button"> for actions, or point the fragment at a real element id.',
                    },
                    evidence: evidenceFor(placeholders, (link) => link.anchorText || '(no text)'),
                };
            }

            return {
                status: 'passed',
                summary: `${samePage.length} in-page anchor(s)`,
                explanation:
                    targets.size > 0
                        ? 'In-page anchors are present. Note this page also has duplicate element ids, which makes some fragment targets ambiguous — see the Technical category.'
                        : 'In-page anchors are present and none is a bare href="#" placeholder. Whether each fragment matches an existing id is checked by the duplicate-id rule.',
            };
        },
    },
    {
        id: 'links.mail-tel',
        category: 'links',
        severity: 'informational',
        title: 'Mail and telephone links',
        evaluate: (page: PageExtraction) => {
            const mail = page.links.filter((link) => link.kind === 'mailto');
            const tel = page.links.filter((link) => link.kind === 'tel');

            if (mail.length === 0 && tel.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No mailto: or tel: links',
                    explanation: 'This page publishes no clickable contact address.',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: `${mail.length} mail link(s), ${tel.length} telephone link(s)`,
                explanation:
                    'Clickable contact details help visitors and can support local search results. They are also visible to address harvesters — a fact, not a fault, and worth knowing before you publish a personal address.',
                evidence: [
                    ...mail.slice(0, 3).map((link, index) => ev(`Mail ${index + 1}`, link.href)),
                    ...tel.slice(0, 3).map((link, index) => ev(`Telephone ${index + 1}`, link.href)),
                ],
            };
        },
    },
    {
        id: 'links.status',
        category: 'links',
        severity: 'informational',
        title: 'Link status codes',
        evaluate: (page: PageExtraction) => {
            const checkable = page.links.filter((link) => navigational(link) && link.resolved !== '');

            if (checkable.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No links with a resolvable destination',
                    explanation: 'There is nothing whose status could be checked.',
                };
            }

            // The single most important honesty guarantee in this file.
            const claimed = checkable.filter((link) => typeof link.status === 'number' || link.status === 'unreachable');

            if (claimed.length > 0) {
                return {
                    status: 'failed',
                    summary: `${claimed.length} link(s) carry a status from a completed check`,
                    explanation:
                        'These links were checked by a component that actually completed a request, and the recorded status is reported here as evidence.',
                    recommendation: { summary: 'Review the destinations that did not return a success status.' },
                    evidence: evidenceFor(claimed, (link) => `${link.resolved} → ${String(link.status)}`),
                };
            }

            return {
                status: 'not_checked',
                summary: `${checkable.length} link(s) — not checked`,
                explanation:
                    'No link was requested, so none can be described as working or broken. Checking status codes means making a request to every destination, which would need permission to reach any host on the web and would send this page’s outbound links to third-party servers. That is a deliberate trade this extension does not make on your behalf; the hosted crawler will offer it as an explicit, opt-in step. Until then every link here is “not checked”, never “broken”.',
            };
        },
    },
];
