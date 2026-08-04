/**
 * Reads a rendered page into a plain, sanitized snapshot.
 *
 * Written as pure functions over a Document so the whole extraction layer is
 * unit-testable in jsdom against fixture HTML — no browser, no extension host.
 *
 * Two rules govern everything here:
 *  1. Nothing leaves this file un-sanitized. The page is untrusted.
 *  2. Nothing is inferred that the browser cannot actually observe. A check we
 *     cannot perform is reported as "not checked", never guessed.
 */
import type {
    ContentSnapshot,
    HeadingRecord,
    MetaSnapshot,
    PageExtraction,
    SocialSnapshot,
    TechnicalSnapshot,
} from '@/audit/types/extraction';
import type { ImageRecord, LinkRecord, PerformanceObservation, StructuredDataRecord } from '@/audit/types/audit';
import { sanitizeCount, sanitizeMultiline, sanitizeText, sanitizeUrl } from '@/shared/sanitize';
import { canonicalizeUrl, isSameSite, resolveUrl } from '@/shared/url';

/** Caps keep a hostile or enormous page from exhausting the panel. */
const MAX_LINKS = 2000;
const MAX_IMAGES = 1000;
const MAX_HEADINGS = 500;
const MAX_JSONLD_BLOCKS = 50;
const MAX_JSONLD_RAW = 20_000;

function attr(element: Element, name: string): string | null {
    const value = element.getAttribute(name);

    return value === null ? null : sanitizeText(value);
}

export function extractMeta(doc: Document, baseUrl: string): MetaSnapshot {
    const titles = doc.querySelectorAll('head title, title');
    const canonicals = doc.querySelectorAll('link[rel~="canonical" i]');
    const descriptions = doc.querySelectorAll('meta[name="description" i]');

    const canonicalHref = canonicals.length > 0 ? attr(canonicals[0] as Element, 'href') : null;
    const baseEl = doc.querySelector('base[href]');
    const baseHref = baseEl ? sanitizeUrl(baseEl.getAttribute('href')) : null;
    const effectiveBase = baseHref ? resolveUrl(baseHref, baseUrl) || baseUrl : baseUrl;

    const iconLink =
        doc.querySelector('link[rel~="icon" i]') ??
        doc.querySelector('link[rel="shortcut icon" i]') ??
        doc.querySelector('link[rel="apple-touch-icon" i]');

    const hreflang = Array.from(doc.querySelectorAll('link[rel~="alternate" i][hreflang]'))
        .slice(0, 100)
        .map((el) => ({
            lang: sanitizeText(el.getAttribute('hreflang')),
            href: sanitizeUrl(el.getAttribute('href')),
        }))
        .filter((entry) => entry.lang !== '');

    const metaContent = (selector: string): string | null => {
        const el = doc.querySelector(selector);

        return el ? sanitizeText(el.getAttribute('content')) : null;
    };

    return {
        title: titles.length > 0 ? sanitizeText(titles[0]?.textContent) : null,
        titleCount: titles.length,
        description: descriptions.length > 0 ? sanitizeText(descriptions[0]?.getAttribute('content')) : null,
        descriptionCount: descriptions.length,
        // The raw value is kept as text so the panel can show a bad canonical
        // rather than silently hiding it, but it is only *resolved* once
        // sanitizeUrl has confirmed the scheme is safe. `new URL()` happily
        // parses `javascript:alert(1)`, which would otherwise travel into the
        // report and the exports as a usable-looking destination.
        canonical: canonicalHref,
        canonicalResolved:
            canonicalHref && sanitizeUrl(canonicalHref) !== ''
                ? canonicalizeUrl(resolveUrl(canonicalHref, effectiveBase))
                : null,
        canonicalCount: canonicals.length,
        robots: metaContent('meta[name="robots" i]'),
        charset:
            doc.querySelector('meta[charset]')?.getAttribute('charset')?.trim().toLowerCase() ??
            (doc.characterSet ? doc.characterSet.toLowerCase() : null),
        viewport: metaContent('meta[name="viewport" i]'),
        lang: sanitizeText(doc.documentElement.getAttribute('lang')) || null,
        favicon: iconLink ? sanitizeUrl(resolveUrl(iconLink.getAttribute('href') ?? '', effectiveBase)) : null,
        baseHref,
        generator: metaContent('meta[name="generator" i]'),
        refresh: metaContent('meta[http-equiv="refresh" i]'),
        hreflang,
        prev: doc.querySelector('link[rel="prev" i]')?.getAttribute('href')
            ? sanitizeUrl(doc.querySelector('link[rel="prev" i]')?.getAttribute('href'))
            : null,
        next: doc.querySelector('link[rel="next" i]')?.getAttribute('href')
            ? sanitizeUrl(doc.querySelector('link[rel="next" i]')?.getAttribute('href'))
            : null,
    };
}

export function extractHeadings(doc: Document): HeadingRecord[] {
    return Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .slice(0, MAX_HEADINGS)
        .map((el) => {
            const text = sanitizeText(el.textContent, 300);

            return {
                level: Number(el.tagName.slice(1)) as HeadingRecord['level'],
                text,
                empty: text === '',
            };
        });
}

/**
 * Visible words only. Script, style, template, noscript and aria-hidden
 * subtrees are removed first, so markup weight never inflates the word count.
 */
export function extractContent(doc: Document): ContentSnapshot {
    const body = doc.body;

    if (!body) {
        return {
            wordCount: 0,
            paragraphCount: 0,
            sentenceCount: 0,
            syllableCount: 0,
            textSample: '',
            topTerms: [],
        };
    }

    const clone = body.cloneNode(true) as HTMLElement;

    clone
        .querySelectorAll('script, style, template, noscript, svg, [aria-hidden="true"], [hidden]')
        .forEach((el) => el.remove());

    const rawText = clone.textContent ?? '';
    const normalized = rawText.replace(/\s+/g, ' ').trim();

    const words = normalized.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
    const sentences = normalized.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim().length > 0);

    // English-leaning heuristic. The readability rule states this limitation
    // explicitly rather than presenting the number as authoritative.
    const syllables = words.reduce((total, word) => {
        const groups = word.toLowerCase().match(/[aeiouy]+/g);

        return total + Math.max(1, groups ? groups.length : 1);
    }, 0);

    const stopWords = new Set([
        'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was', 'one', 'our',
        'out', 'his', 'has', 'had', 'him', 'she', 'they', 'them', 'this', 'that', 'with', 'from',
        'your', 'have', 'more', 'will', 'been', 'were', 'their', 'what', 'when', 'which', 'about',
    ]);

    const frequency = new Map<string, number>();

    for (const word of words) {
        const term = word.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, '');

        if (term.length < 4 || stopWords.has(term)) {
            continue;
        }

        frequency.set(term, (frequency.get(term) ?? 0) + 1);
    }

    const topTerms = Array.from(frequency.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([term, count]) => ({ term: sanitizeText(term, 60), count }));

    return {
        wordCount: words.length,
        paragraphCount: clone.querySelectorAll('p').length,
        sentenceCount: sentences.length,
        syllableCount: syllables,
        textSample: sanitizeMultiline(normalized, 600),
        topTerms,
    };
}

export function extractImages(doc: Document, baseUrl: string, pageIsHttps: boolean): ImageRecord[] {
    return Array.from(doc.querySelectorAll('img'))
        .slice(0, MAX_IMAGES)
        .map((img) => {
            const rawSrc = img.getAttribute('src') ?? '';
            const resolved = rawSrc ? canonicalizeUrl(resolveUrl(rawSrc, baseUrl)) : '';
            const altAttr = img.getAttribute('alt');

            const naturalWidth = typeof img.naturalWidth === 'number' ? img.naturalWidth : null;
            const naturalHeight = typeof img.naturalHeight === 'number' ? img.naturalHeight : null;

            const extensionMatch = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(resolved);

            return {
                src: sanitizeUrl(rawSrc),
                resolved: sanitizeUrl(resolved),
                // null (attribute absent) and '' (decorative) mean different
                // things and are deliberately kept distinct.
                alt: altAttr === null ? null : sanitizeText(altAttr, 500),
                hasWidthAttr: img.hasAttribute('width'),
                hasHeightAttr: img.hasAttribute('height'),
                loading: attr(img, 'loading'),
                srcset: img.hasAttribute('srcset'),
                sizes: img.hasAttribute('sizes'),
                naturalWidth,
                naturalHeight,
                displayWidth: typeof img.clientWidth === 'number' && img.clientWidth > 0 ? img.clientWidth : null,
                displayHeight: typeof img.clientHeight === 'number' && img.clientHeight > 0 ? img.clientHeight : null,
                format: extensionMatch ? extensionMatch[1]!.toLowerCase() : null,
                insecure: pageIsHttps && /^http:\/\//i.test(resolved),
                // A loaded image reports a non-zero natural width. Zero with a
                // src present is the only broken state the DOM actually exposes.
                broken: rawSrc !== '' && img.complete === true && naturalWidth === 0,
            };
        });
}

export function extractLinks(doc: Document, baseUrl: string, pageIsHttps: boolean): LinkRecord[] {
    return Array.from(doc.querySelectorAll('a'))
        .slice(0, MAX_LINKS)
        .map((anchor) => {
            const rawHref = (anchor.getAttribute('href') ?? '').trim();
            const rel = (anchor.getAttribute('rel') ?? '')
                .toLowerCase()
                .split(/\s+/)
                .filter((token) => token !== '');

            let kind: LinkRecord['kind'] = 'other';
            let resolved = '';

            if (rawHref === '') {
                kind = 'other';
            } else if (/^mailto:/i.test(rawHref)) {
                kind = 'mailto';
            } else if (/^tel:/i.test(rawHref)) {
                kind = 'tel';
            } else if (/^javascript:/i.test(rawHref)) {
                kind = 'javascript';
            } else if (/^data:/i.test(rawHref)) {
                // Kept distinct from "external": a data: URL has no host, so
                // same-site comparison would silently mislabel it.
                kind = 'data';
            } else if (rawHref.startsWith('#')) {
                kind = 'same_page';
            } else {
                resolved = canonicalizeUrl(resolveUrl(rawHref, baseUrl));
                kind = resolved !== '' && isSameSite(resolved, baseUrl) ? 'internal' : 'external';
            }

            const anchorText = sanitizeText(anchor.textContent, 300);

            return {
                href: sanitizeUrl(rawHref) || sanitizeText(rawHref, 200),
                resolved: sanitizeUrl(resolved),
                anchorText,
                kind,
                rel,
                targetBlank: (anchor.getAttribute('target') ?? '').toLowerCase() === '_blank',
                imageOnly: anchorText === '' && anchor.querySelector('img') !== null,
                isEmptyHref: rawHref === '',
                insecure: pageIsHttps && /^http:\/\//i.test(resolved),
                // Nothing has been requested, so nothing is claimed about status.
                status: 'not_checked' as const,
            };
        });
}

export function extractSocial(doc: Document): SocialSnapshot {
    const og: Record<string, string> = {};
    const twitter: Record<string, string> = {};

    doc.querySelectorAll('meta[property], meta[name]').forEach((meta) => {
        const key = (meta.getAttribute('property') ?? meta.getAttribute('name') ?? '').toLowerCase();
        const content = sanitizeText(meta.getAttribute('content'), 500);

        if (content === '') {
            return;
        }

        if (key.startsWith('og:')) {
            og[key.slice(3)] = content;
        } else if (key.startsWith('twitter:')) {
            twitter[key.slice(8)] = content;
        }
    });

    return { og, twitter };
}

export function extractStructuredData(doc: Document): StructuredDataRecord[] {
    const records: StructuredDataRecord[] = [];

    /** Facts gathered in the same walk that collects types. */
    interface JsonLdScan {
        readonly types: Set<string>;
        readonly properties: Set<string>;
        nodeCount: number;
        usesGraph: boolean;
    }

    const collectTypes = (node: unknown, scan: JsonLdScan, depth = 0): void => {
        if (depth > 12) {
            // Bounded: a hostile document could nest arbitrarily deep.
            return;
        }

        if (Array.isArray(node)) {
            node.forEach((child) => collectTypes(child, scan, depth + 1));

            return;
        }

        if (typeof node !== 'object' || node === null) {
            return;
        }

        const record = node as Record<string, unknown>;
        const type = record['@type'];

        if (typeof type === 'string') {
            scan.types.add(sanitizeText(type, 80));
            scan.nodeCount += 1;
        } else if (Array.isArray(type)) {
            type.forEach((value) => {
                if (typeof value === 'string') {
                    scan.types.add(sanitizeText(value, 80));
                }
            });
            scan.nodeCount += 1;
        }

        if (type !== undefined) {
            for (const key of Object.keys(record)) {
                if (!key.startsWith('@') && scan.properties.size < 200) {
                    scan.properties.add(sanitizeText(key, 80));
                }
            }
        }

        if (Array.isArray(record['@graph'])) {
            scan.usesGraph = true;
            collectTypes(record['@graph'], scan, depth + 1);
        }
    };

    /** @context can be a string, an object, or an array of either. */
    const contextOf = (parsed: unknown): { present: boolean; value: string } => {
        const read = (node: unknown): string | null => {
            if (typeof node !== 'object' || node === null) {
                return null;
            }

            const context = (node as Record<string, unknown>)['@context'];

            if (typeof context === 'string') {
                return sanitizeText(context, 200);
            }

            if (Array.isArray(context)) {
                const first = context.find((entry) => typeof entry === 'string');

                return typeof first === 'string' ? sanitizeText(first, 200) : '(object)';
            }

            if (typeof context === 'object' && context !== null) {
                return '(object)';
            }

            return null;
        };

        if (Array.isArray(parsed)) {
            for (const entry of parsed) {
                const value = read(entry);

                if (value !== null) {
                    return { present: true, value };
                }
            }

            return { present: false, value: '' };
        }

        const value = read(parsed);

        return value === null ? { present: false, value: '' } : { present: true, value };
    };

    doc.querySelectorAll('script[type="application/ld+json" i]')
        .forEach((script, index) => {
            if (index >= MAX_JSONLD_BLOCKS) {
                return;
            }

            const raw = script.textContent ?? '';

            try {
                // JSON.parse only — never eval, never Function.
                const parsed: unknown = JSON.parse(raw);
                const scan: JsonLdScan = {
                    types: new Set<string>(),
                    properties: new Set<string>(),
                    nodeCount: 0,
                    usesGraph: false,
                };
                collectTypes(parsed, scan);

                const context = contextOf(parsed);

                records.push({
                    format: 'json-ld',
                    types: Array.from(scan.types),
                    valid: true,
                    raw: sanitizeMultiline(JSON.stringify(parsed, null, 2), MAX_JSONLD_RAW),
                    hasContext: context.present,
                    contextValue: context.value,
                    usesGraph: scan.usesGraph,
                    nodeCount: scan.nodeCount,
                    properties: Array.from(scan.properties).sort(),
                });
            } catch (error) {
                records.push({
                    format: 'json-ld',
                    types: [],
                    valid: false,
                    error: sanitizeText(error instanceof Error ? error.message : 'Invalid JSON', 200),
                    raw: sanitizeMultiline(raw, 500),
                });
            }
        });

    const microdataTypes = new Set<string>();
    doc.querySelectorAll('[itemscope][itemtype]').forEach((el) => {
        const itemtype = sanitizeText(el.getAttribute('itemtype'), 200);
        const name = itemtype.split('/').pop();

        if (name) {
            microdataTypes.add(name);
        }
    });

    if (microdataTypes.size > 0) {
        records.push({ format: 'microdata', types: Array.from(microdataTypes), valid: true });
    }

    const rdfaTypes = new Set<string>();
    doc.querySelectorAll('[typeof]').forEach((el) => {
        const value = sanitizeText(el.getAttribute('typeof'), 120);

        if (value) {
            rdfaTypes.add(value);
        }
    });

    if (rdfaTypes.size > 0) {
        records.push({ format: 'rdfa', types: Array.from(rdfaTypes), valid: true });
    }

    return records;
}

export function extractTechnical(doc: Document, url: string): TechnicalSnapshot {
    let origin = '';
    let protocol = '';
    let robotsTxtUrl = '';

    try {
        const parsed = new URL(url);
        origin = parsed.origin;
        protocol = parsed.protocol;
        robotsTxtUrl = `${parsed.origin}/robots.txt`;
    } catch {
        // Leave the fields empty rather than inventing values.
    }

    const seenIds = new Set<string>();
    const duplicateIds = new Set<string>();

    doc.querySelectorAll('[id]').forEach((el) => {
        const id = el.getAttribute('id') ?? '';

        if (id === '') {
            return;
        }

        if (seenIds.has(id)) {
            duplicateIds.add(sanitizeText(id, 100));
        }

        seenIds.add(id);
    });

    const isHttps = protocol === 'https:';
    const mixedContent: string[] = [];

    if (isHttps) {
        doc.querySelectorAll('img[src], script[src], link[href], iframe[src], video[src], audio[src]').forEach(
            (el) => {
                const value = el.getAttribute('src') ?? el.getAttribute('href') ?? '';

                if (/^http:\/\//i.test(value) && mixedContent.length < 50) {
                    mixedContent.push(sanitizeUrl(value));
                }
            },
        );
    }

    const sitemapHints = Array.from(doc.querySelectorAll('link[rel="sitemap" i]'))
        .map((el) => sanitizeUrl(el.getAttribute('href')))
        .filter((value) => value !== '');

    return {
        url: sanitizeUrl(url),
        origin,
        protocol,
        duplicateIds: Array.from(duplicateIds).slice(0, 50),
        // Counted only. Field names and values are never read.
        forms: doc.querySelectorAll('form').length,
        mixedContent,
        robotsTxtUrl,
        sitemapHints,
    };
}

export function extractPerformance(doc: Document, win: Window | null): PerformanceObservation {
    let domContentLoadedMs: number | null = null;
    let loadEventMs: number | null = null;
    let resourceCount: number | null = null;
    let transferredBytes: number | null = null;

    try {
        const navEntries = win?.performance?.getEntriesByType?.('navigation') as
            | PerformanceNavigationTiming[]
            | undefined;
        const nav = navEntries?.[0];

        if (nav) {
            domContentLoadedMs = Math.round(nav.domContentLoadedEventEnd);
            loadEventMs = Math.round(nav.loadEventEnd);
        }

        const resources = win?.performance?.getEntriesByType?.('resource') as
            | PerformanceResourceTiming[]
            | undefined;

        if (resources) {
            resourceCount = resources.length;
            transferredBytes = resources.reduce(
                (total, entry) => total + (typeof entry.transferSize === 'number' ? entry.transferSize : 0),
                0,
            );
        }
    } catch {
        // Performance API unavailable: report null rather than zero, because
        // "not observed" and "observed as zero" are different facts.
    }

    const scripts = doc.querySelectorAll('script[src]');
    const moduleScripts = doc.querySelectorAll('script[type="module"]');
    const stylesheets = doc.querySelectorAll('link[rel~="stylesheet" i]');

    // Blocking = in <head>, no async/defer (scripts) and no media/print gate.
    let renderBlocking = 0;

    doc.querySelectorAll('head script[src]').forEach((el) => {
        if (!el.hasAttribute('async') && !el.hasAttribute('defer') && el.getAttribute('type') !== 'module') {
            renderBlocking += 1;
        }
    });

    doc.querySelectorAll('head link[rel~="stylesheet" i]').forEach((el) => {
        const media = (el.getAttribute('media') ?? '').toLowerCase();

        if (media === '' || media === 'all' || media === 'screen') {
            renderBlocking += 1;
        }
    });

    return {
        domContentLoadedMs,
        loadEventMs,
        domNodes: sanitizeCount(doc.querySelectorAll('*').length),
        scripts: scripts.length,
        moduleScripts: moduleScripts.length,
        stylesheets: stylesheets.length,
        inlineStyles: doc.querySelectorAll('[style]').length,
        iframes: doc.querySelectorAll('iframe').length,
        resourceCount,
        transferredBytes,
        renderBlocking,
    };
}

/** Full snapshot. `win` is optional so the extractor is testable in jsdom. */
export function extractPage(doc: Document, url: string, win: Window | null = null): PageExtraction {
    const pageIsHttps = url.startsWith('https://');
    const meta = extractMeta(doc, url);
    const effectiveBase = meta.baseHref ? resolveUrl(meta.baseHref, url) || url : url;

    return {
        url: sanitizeUrl(url),
        title: sanitizeText(doc.title),
        meta,
        headings: extractHeadings(doc),
        content: extractContent(doc),
        images: extractImages(doc, effectiveBase, pageIsHttps),
        links: extractLinks(doc, effectiveBase, pageIsHttps),
        social: extractSocial(doc),
        structuredData: extractStructuredData(doc),
        technical: extractTechnical(doc, url),
        performance: extractPerformance(doc, win),
    };
}
