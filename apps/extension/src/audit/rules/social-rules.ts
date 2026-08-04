/**
 * Open Graph and Twitter/X card rules.
 *
 * These live in the `metadata` category rather than getting one of their own:
 * they are page metadata, and inventing a seventh scoring category for them
 * would change the weight model without changing what is being measured.
 *
 * What these rules can and cannot say: the presence, length and consistency of
 * the tags is fully observable here. Whether a given network will actually
 * render a preview is not — every platform runs its own crawler with its own
 * cache and its own undocumented rules. Nothing in this file claims to predict
 * that; use each platform's own debugger for the final word.
 */
import type { Evidence } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import type { Rule } from './registry';

const ev = (label: string, value: string): Evidence => ({ label, value });

/** Case- and whitespace-insensitive comparison for "do these two agree". */
function equivalent(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a || !b) {
        return false;
    }

    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Every og:* / twitter:* tag we could find, for the "is anything here" checks. */
function hasAnySocial(page: PageExtraction): boolean {
    return Object.keys(page.social.og).length > 0 || Object.keys(page.social.twitter).length > 0;
}

const OG_TYPES: ReadonlySet<string> = new Set([
    'website',
    'article',
    'book',
    'profile',
    'music.song',
    'music.album',
    'music.playlist',
    'music.radio_station',
    'video.movie',
    'video.episode',
    'video.tv_show',
    'video.other',
]);

const TWITTER_CARDS: ReadonlySet<string> = new Set([
    'summary',
    'summary_large_image',
    'app',
    'player',
]);

export const socialRules: readonly Rule[] = [
    {
        id: 'social.og.title',
        category: 'metadata',
        severity: 'warning',
        title: 'Open Graph title',
        evaluate: (page: PageExtraction) => {
            const value = page.social.og['title'];

            if (!value) {
                return {
                    status: 'failed',
                    summary: 'No og:title',
                    explanation:
                        'Without og:title, sharing platforms fall back to the <title> element, or to whatever heading they find first. The fallback is often the site-wide suffix rather than the part that would make someone click.',
                    recommendation: {
                        summary: 'Add <meta property="og:title" content="…"> with the headline you want shared.',
                    },
                };
            }

            if (value.length > 95) {
                return {
                    status: 'failed',
                    summary: 'og:title is long enough to be truncated',
                    explanation:
                        'Most platforms cut the shared title at roughly 60–90 characters. Anything past that is hidden in the preview card.',
                    recommendation: { summary: 'Shorten og:title to about 60 characters.' },
                    evidence: [ev('og:title', value), ev('Length', `${value.length} characters`)],
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                summary: 'og:title present',
                explanation: 'The page states the title it wants shown when shared.',
                evidence: [ev('og:title', value)],
            };
        },
    },
    {
        id: 'social.og.description',
        category: 'metadata',
        severity: 'warning',
        title: 'Open Graph description',
        evaluate: (page: PageExtraction) => {
            const value = page.social.og['description'];

            if (!value) {
                return {
                    status: 'failed',
                    summary: 'No og:description',
                    explanation:
                        'The preview card falls back to the meta description or to scraped body text. Scraped text is frequently a navigation fragment or a cookie notice.',
                    recommendation: {
                        summary: 'Add <meta property="og:description"> with a 2–4 line summary of the page.',
                    },
                };
            }

            if (value.length > 200) {
                return {
                    status: 'failed',
                    summary: 'og:description is long enough to be truncated',
                    explanation:
                        'Preview cards typically show around 150–200 characters, and less on mobile.',
                    recommendation: { summary: 'Trim og:description to about 150 characters.' },
                    evidence: [ev('Length', `${value.length} characters`)],
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                summary: 'og:description present',
                explanation: 'The page supplies its own share summary.',
                evidence: [ev('og:description', value)],
            };
        },
    },
    {
        id: 'social.og.image',
        category: 'metadata',
        severity: 'warning',
        title: 'Open Graph image',
        evaluate: (page: PageExtraction) => {
            const value = page.social.og['image'] ?? page.social.og['image:url'] ?? page.social.og['image:secure_url'];

            if (!value) {
                return {
                    status: 'failed',
                    summary: 'No og:image',
                    explanation:
                        'A shared link with no image is a plain text row in a feed of picture cards. This is the single tag with the largest effect on whether a share gets clicked.',
                    recommendation: {
                        summary: 'Add <meta property="og:image"> pointing at an absolute HTTPS URL, ideally 1200×630.',
                    },
                };
            }

            const evidence: Evidence[] = [ev('og:image', value)];
            const alt = page.social.og['image:alt'];

            if (alt) {
                evidence.push(ev('og:image:alt', alt));
            }

            // Relative og:image URLs are a real and common failure: most
            // crawlers do not resolve them against the page.
            if (!/^https?:\/\//i.test(value)) {
                return {
                    status: 'failed',
                    summary: 'og:image is not an absolute URL',
                    explanation:
                        'Sharing crawlers generally do not resolve a relative og:image against the page URL. A relative path here usually means no image appears at all.',
                    recommendation: { summary: 'Use the full absolute URL, including https://.' },
                    evidence,
                };
            }

            if (/^http:\/\//i.test(value) && page.technical.protocol === 'https:') {
                return {
                    status: 'failed',
                    summary: 'og:image is served over HTTP from an HTTPS page',
                    explanation:
                        'Several platforms refuse to fetch an insecure image referenced from a secure page, which leaves the card blank.',
                    recommendation: { summary: 'Serve the share image over HTTPS.' },
                    evidence,
                    severity: 'warning',
                };
            }

            if (!alt) {
                return {
                    status: 'failed',
                    summary: 'og:image has no og:image:alt',
                    explanation:
                        'og:image:alt is the text alternative for the share card image. Without it, the card is unlabelled for anyone using a screen reader in their feed.',
                    recommendation: { summary: 'Add <meta property="og:image:alt"> describing the image.' },
                    evidence,
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                summary: 'og:image present with alt text',
                explanation: 'The page declares an absolute share image and a text alternative for it.',
                evidence,
            };
        },
    },
    {
        id: 'social.og.url',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Open Graph canonical URL',
        evaluate: (page: PageExtraction) => {
            const value = page.social.og['url'];

            if (!value) {
                return {
                    status: 'failed',
                    summary: 'No og:url',
                    explanation:
                        'og:url is the address platforms treat as this content’s identity. Without it, the same page shared with different tracking parameters can accumulate separate share counts.',
                    recommendation: {
                        summary: 'Add <meta property="og:url"> containing the absolute canonical URL of this page.',
                    },
                };
            }

            if (!/^https?:\/\//i.test(value)) {
                return {
                    status: 'failed',
                    summary: 'og:url is not absolute',
                    explanation: 'og:url must be a full URL; a relative value cannot identify the page.',
                    recommendation: { summary: 'Use the complete https:// address.' },
                    evidence: [ev('og:url', value)],
                    severity: 'warning',
                };
            }

            return {
                status: 'passed',
                summary: 'og:url present',
                explanation: 'The page declares its identity for sharing platforms.',
                evidence: [ev('og:url', value)],
            };
        },
    },
    {
        id: 'social.og.type',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Open Graph type',
        evaluate: (page: PageExtraction) => {
            const value = page.social.og['type'];

            if (!value) {
                return {
                    status: 'failed',
                    summary: 'No og:type',
                    explanation:
                        'og:type tells a platform what kind of thing this is. Most default to "website" when it is missing, which is wrong for an article and loses the author and publication date fields that go with it.',
                    recommendation: { summary: 'Add <meta property="og:type" content="website"> or "article".' },
                };
            }

            if (!OG_TYPES.has(value.toLowerCase())) {
                return {
                    status: 'failed',
                    summary: `og:type "${value}" is not a standard value`,
                    explanation:
                        'Non-standard types are usually ignored and the platform falls back to its default. Custom namespaced types are valid in the Open Graph specification but are supported by very few consumers.',
                    recommendation: { summary: 'Use a documented og:type such as website, article or profile.' },
                    evidence: [ev('og:type', value)],
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                summary: `og:type is "${value}"`,
                explanation: 'The page declares a recognised content type.',
                evidence: [ev('og:type', value)],
            };
        },
    },
    {
        id: 'social.og.site-name',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Open Graph site name',
        evaluate: (page: PageExtraction) => {
            const value = page.social.og['site_name'];

            if (!value) {
                return {
                    status: 'failed',
                    summary: 'No og:site_name',
                    explanation:
                        'og:site_name is the brand line on the share card. Without it, platforms show the bare domain, which is less recognisable.',
                    recommendation: { summary: 'Add <meta property="og:site_name" content="Your brand">.' },
                };
            }

            return {
                status: 'passed',
                summary: 'og:site_name present',
                explanation: 'Share cards can show the brand rather than the raw domain.',
                evidence: [ev('og:site_name', value)],
            };
        },
    },
    {
        id: 'social.twitter.card',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Twitter/X card type',
        evaluate: (page: PageExtraction) => {
            const value = page.social.twitter['card'];

            if (!value) {
                if (!hasAnySocial(page)) {
                    return {
                        status: 'failed',
                        summary: 'No twitter:card and no Open Graph tags',
                        explanation:
                            'X falls back to Open Graph when twitter:card is absent. This page has neither, so a shared link renders as a bare URL.',
                        recommendation: {
                            summary: 'Add <meta name="twitter:card" content="summary_large_image"> and the Open Graph tags.',
                        },
                    };
                }

                return {
                    status: 'failed',
                    summary: 'No twitter:card declared',
                    explanation:
                        'X reads Open Graph tags as a fallback, so a preview will usually still appear — but the card layout is then chosen for you, and a large-image card generally performs better than the small default.',
                    recommendation: {
                        summary: 'Add <meta name="twitter:card" content="summary_large_image">.',
                    },
                    severity: 'opportunity',
                };
            }

            if (!TWITTER_CARDS.has(value.toLowerCase())) {
                return {
                    status: 'failed',
                    summary: `twitter:card "${value}" is not a recognised type`,
                    explanation: 'An unrecognised card type is ignored and the platform falls back to its own choice.',
                    recommendation: { summary: 'Use summary, summary_large_image, app or player.' },
                    evidence: [ev('twitter:card', value)],
                    severity: 'warning',
                };
            }

            return {
                status: 'passed',
                summary: `twitter:card is "${value}"`,
                explanation: 'The page declares how it wants to appear when shared on X.',
                evidence: [ev('twitter:card', value)],
            };
        },
    },
    {
        id: 'social.twitter.title',
        category: 'metadata',
        severity: 'informational',
        title: 'Twitter/X title',
        evaluate: (page: PageExtraction) => {
            const value = page.social.twitter['title'];

            if (!value) {
                if (page.social.og['title']) {
                    return {
                        status: 'not_applicable',
                        summary: 'No twitter:title — og:title will be used',
                        explanation:
                            'X falls back to og:title, which this page provides. A separate twitter:title is only needed when you want different wording there.',
                    };
                }

                return {
                    status: 'failed',
                    summary: 'No twitter:title and no og:title',
                    explanation: 'Neither tag is present, so X has nothing to use as the card headline.',
                    recommendation: { summary: 'Add og:title, and twitter:title only if you want different wording.' },
                    severity: 'warning',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: 'twitter:title present',
                explanation: 'A dedicated X headline is declared.',
                evidence: [ev('twitter:title', value)],
            };
        },
    },
    {
        id: 'social.twitter.description',
        category: 'metadata',
        severity: 'informational',
        title: 'Twitter/X description',
        evaluate: (page: PageExtraction) => {
            const value = page.social.twitter['description'];

            if (!value) {
                if (page.social.og['description']) {
                    return {
                        status: 'not_applicable',
                        summary: 'No twitter:description — og:description will be used',
                        explanation: 'X falls back to og:description, which this page provides.',
                    };
                }

                return {
                    status: 'failed',
                    summary: 'No twitter:description and no og:description',
                    explanation: 'Neither tag is present, so the card body is left to whatever X scrapes.',
                    recommendation: { summary: 'Add og:description.' },
                    severity: 'warning',
                };
            }

            if (value.length > 200) {
                return {
                    status: 'failed',
                    summary: 'twitter:description is long enough to be truncated',
                    explanation: 'X truncates card descriptions at around 200 characters.',
                    recommendation: { summary: 'Trim to about 150 characters.' },
                    evidence: [ev('Length', `${value.length} characters`)],
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: 'twitter:description present',
                explanation: 'A dedicated X summary is declared.',
                evidence: [ev('twitter:description', value)],
            };
        },
    },
    {
        id: 'social.twitter.image',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Twitter/X image',
        evaluate: (page: PageExtraction) => {
            const value = page.social.twitter['image'];
            const card = (page.social.twitter['card'] ?? '').toLowerCase();

            if (!value) {
                if (page.social.og['image']) {
                    return {
                        status: 'not_applicable',
                        summary: 'No twitter:image — og:image will be used',
                        explanation: 'X falls back to og:image, which this page provides.',
                    };
                }

                return {
                    status: 'failed',
                    summary: 'No twitter:image and no og:image',
                    explanation:
                        card === 'summary_large_image'
                            ? 'The page asks for a large-image card but supplies no image, so X will fall back to a text-only card.'
                            : 'No share image is declared for X.',
                    recommendation: { summary: 'Add og:image with an absolute HTTPS URL.' },
                    severity: 'warning',
                };
            }

            if (!/^https?:\/\//i.test(value)) {
                return {
                    status: 'failed',
                    summary: 'twitter:image is not an absolute URL',
                    explanation: 'A relative image path is not resolved by the X crawler.',
                    recommendation: { summary: 'Use the full absolute HTTPS URL.' },
                    evidence: [ev('twitter:image', value)],
                    severity: 'warning',
                };
            }

            return {
                status: 'passed',
                summary: 'twitter:image present',
                explanation: 'A dedicated X card image is declared.',
                evidence: [ev('twitter:image', value)],
            };
        },
    },
    {
        id: 'social.conflicting',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Social metadata agrees with page metadata',
        evaluate: (page: PageExtraction) => {
            if (!hasAnySocial(page)) {
                return {
                    status: 'not_applicable',
                    summary: 'No social metadata to compare',
                    explanation: 'The page declares no Open Graph or Twitter tags.',
                };
            }

            const conflicts: Evidence[] = [];
            const ogTitle = page.social.og['title'];
            const ogDescription = page.social.og['description'];
            const ogUrl = page.social.og['url'];
            const twitterTitle = page.social.twitter['title'];

            if (ogTitle && page.meta.title && !equivalent(ogTitle, page.meta.title)) {
                conflicts.push(ev('Title', `<title>: ${page.meta.title}`));
                conflicts.push(ev('', `og:title: ${ogTitle}`));
            }

            if (ogDescription && page.meta.description && !equivalent(ogDescription, page.meta.description)) {
                conflicts.push(ev('Description', `meta: ${page.meta.description}`));
                conflicts.push(ev('', `og:description: ${ogDescription}`));
            }

            if (ogUrl && page.meta.canonicalResolved && !equivalent(ogUrl.replace(/\/$/, ''), page.meta.canonicalResolved.replace(/\/$/, ''))) {
                conflicts.push(ev('Canonical', page.meta.canonicalResolved));
                conflicts.push(ev('', `og:url: ${ogUrl}`));
            }

            if (twitterTitle && ogTitle && !equivalent(twitterTitle, ogTitle)) {
                conflicts.push(ev('og:title', ogTitle));
                conflicts.push(ev('', `twitter:title: ${twitterTitle}`));
            }

            if (conflicts.length > 0) {
                return {
                    status: 'failed',
                    summary: `${conflicts.length / 2} disagreement(s) between social and page metadata`,
                    explanation:
                        'Deliberately different wording for social is a legitimate choice — a punchier headline for a feed is normal. Accidental drift is not: it usually means one of the two was updated and the other was forgotten. Only you can tell which of these this is.',
                    recommendation: {
                        summary: 'Confirm each difference is intentional; align the ones that are not.',
                    },
                    evidence: conflicts.slice(0, 8),
                };
            }

            return {
                status: 'passed',
                summary: 'Social and page metadata agree',
                explanation: 'The declared social tags match the page title, description and canonical URL.',
            };
        },
    },
    {
        id: 'social.completeness',
        category: 'metadata',
        severity: 'opportunity',
        title: 'Share preview completeness',
        evaluate: (page: PageExtraction) => {
            // The four tags that decide whether a preview card renders at all.
            const required: readonly { readonly key: string; readonly present: boolean }[] = [
                { key: 'og:title', present: Boolean(page.social.og['title']) },
                { key: 'og:description', present: Boolean(page.social.og['description']) },
                { key: 'og:image', present: Boolean(page.social.og['image'] ?? page.social.og['image:url']) },
                { key: 'og:url', present: Boolean(page.social.og['url']) },
            ];

            const missing = required.filter((entry) => !entry.present);
            const evidence = required.map((entry) => ev(entry.key, entry.present ? 'present' : 'missing'));

            if (missing.length === required.length) {
                return {
                    status: 'failed',
                    summary: 'No share preview will render',
                    explanation:
                        'None of the four core Open Graph tags is present. A link to this page shares as a bare URL on every major platform.',
                    recommendation: {
                        summary: 'Add og:title, og:description, og:image and og:url.',
                        detail: 'Verify the result in each platform’s own debugger — every network caches previews independently and this extension cannot see those caches.',
                    },
                    evidence,
                    severity: 'warning',
                };
            }

            if (missing.length > 0) {
                return {
                    status: 'failed',
                    summary: `Share preview incomplete — ${missing.length} of 4 core tags missing`,
                    explanation:
                        'A partial card still renders, but the missing pieces are filled by whatever the platform scrapes, which is outside your control.',
                    recommendation: {
                        summary: `Add ${missing.map((entry) => entry.key).join(', ')}.`,
                    },
                    evidence,
                };
            }

            return {
                status: 'passed',
                summary: 'All four core share tags present',
                explanation:
                    'og:title, og:description, og:image and og:url are all declared. Whether a given platform renders the card is still up to that platform and its cache — check its debugger before a launch.',
                evidence,
            };
        },
    },
];
