/**
 * Content, image and link rules.
 *
 * Same contract as the metadata rules: pure, deterministic, and explicit about
 * what the browser can and cannot observe.
 */
import type { Evidence } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import type { Rule } from './registry';

const ev = (label: string, value: string): Evidence => ({ label, value });

export const contentRules: readonly Rule[] = [
    {
        id: 'content.h1.present',
        category: 'content',
        severity: 'critical',
        title: 'Page has an H1',
        evaluate: (page: PageExtraction) => {
            const h1s = page.headings.filter((h) => h.level === 1);

            if (h1s.length === 0) {
                return {
                    status: 'failed',
                    summary: 'No H1 heading',
                    explanation:
                        'The H1 is the page’s visible headline. Without one, both readers and search engines have to infer the subject from surrounding text.',
                    recommendation: { summary: 'Add a single H1 that states what the page is about.' },
                };
            }

            return {
                status: 'passed',
                summary: 'H1 present',
                explanation: 'The page has a top-level heading.',
                evidence: [ev('H1', h1s[0]!.text || '(empty)')],
            };
        },
    },
    {
        id: 'content.h1.single',
        category: 'content',
        severity: 'warning',
        title: 'Exactly one H1',
        evaluate: (page) => {
            const h1s = page.headings.filter((h) => h.level === 1);

            if (h1s.length === 0) {
                return { status: 'not_applicable', summary: 'No H1 to compare', explanation: 'Covered by the missing-H1 check.' };
            }

            if (h1s.length > 1) {
                return {
                    status: 'failed',
                    summary: `${h1s.length} H1 headings`,
                    explanation:
                        'Several competing top-level headings dilute the page’s stated subject and usually indicate a template using H1 for styling rather than structure.',
                    recommendation: { summary: 'Keep one H1 and demote the rest to H2.' },
                    evidence: h1s.slice(0, 5).map((h, i) => ev(`H1 #${i + 1}`, h.text || '(empty)')),
                };
            }

            return { status: 'passed', summary: 'One H1', explanation: 'The page has a single top-level heading.' };
        },
    },
    {
        id: 'content.headings.empty',
        category: 'content',
        severity: 'warning',
        title: 'No empty headings',
        evaluate: (page) => {
            if (page.headings.length === 0) {
                return { status: 'not_applicable', summary: 'No headings', explanation: 'The page has no headings to check.' };
            }

            const empty = page.headings.filter((h) => h.empty);

            if (empty.length > 0) {
                return {
                    status: 'failed',
                    summary: `${empty.length} empty heading(s)`,
                    explanation:
                        'An empty heading contributes nothing but still appears in the document outline, which confuses screen-reader navigation.',
                    recommendation: { summary: 'Give each heading text, or remove it and use CSS for the spacing.' },
                    evidence: [ev('Levels', empty.map((h) => `H${h.level}`).join(', '))],
                };
            }

            return { status: 'passed', summary: 'No empty headings', explanation: 'Every heading has text.' };
        },
    },
    {
        id: 'content.headings.hierarchy',
        category: 'content',
        severity: 'opportunity',
        title: 'Heading levels are not skipped',
        evaluate: (page) => {
            if (page.headings.length < 2) {
                return { status: 'not_applicable', summary: 'Too few headings', explanation: 'Hierarchy needs at least two headings.' };
            }

            const skips: string[] = [];
            let previous = page.headings[0]!.level;

            for (const heading of page.headings.slice(1)) {
                if (heading.level > previous + 1) {
                    skips.push(`H${previous} → H${heading.level}`);
                }

                previous = heading.level;
            }

            if (skips.length > 0) {
                return {
                    status: 'failed',
                    summary: `${skips.length} skipped heading level(s)`,
                    explanation:
                        'Jumping a level (H2 straight to H4) breaks the document outline that assistive technology uses to let people navigate by structure.',
                    recommendation: { summary: 'Step heading levels one at a time.' },
                    evidence: skips.slice(0, 5).map((s, i) => ev(`Skip ${i + 1}`, s)),
                };
            }

            return { status: 'passed', summary: 'Heading hierarchy is sequential', explanation: 'No heading level is skipped.' };
        },
    },
    {
        id: 'content.headings.duplicates',
        category: 'content',
        severity: 'opportunity',
        title: 'Headings are distinct',
        evaluate: (page) => {
            const texts = page.headings.filter((h) => !h.empty).map((h) => h.text.toLowerCase());

            if (texts.length < 2) {
                return { status: 'not_applicable', summary: 'Too few headings', explanation: 'Nothing to compare.' };
            }

            const counts = new Map<string, number>();
            texts.forEach((t) => counts.set(t, (counts.get(t) ?? 0) + 1));
            const repeated = Array.from(counts.entries()).filter(([, n]) => n > 1);

            if (repeated.length > 0) {
                return {
                    status: 'failed',
                    summary: `${repeated.length} repeated heading(s)`,
                    explanation:
                        'Identical headings make the outline ambiguous — "Read more" three times tells a screen-reader user nothing about where each section leads.',
                    recommendation: { summary: 'Make each heading describe its own section.' },
                    evidence: repeated.slice(0, 5).map(([text, n]) => ev(`×${n}`, text)),
                };
            }

            return { status: 'passed', summary: 'Headings are distinct', explanation: 'No heading text repeats.' };
        },
    },
    {
        id: 'content.wordcount',
        category: 'content',
        severity: 'warning',
        title: 'Page has substantive content',
        evaluate: (page) => {
            const words = page.content.wordCount;
            const evidence = [ev('Visible words', String(words)), ev('Paragraphs', String(page.content.paragraphCount))];

            if (words < 50) {
                return {
                    status: 'failed',
                    summary: 'Very little visible text',
                    explanation:
                        'Under about 50 visible words there is rarely enough for a search engine to understand the topic, or for a reader to get an answer. Note this counts rendered text only; content injected later by script may not be included.',
                    recommendation: { summary: 'Add substantive copy that answers what the page promises.' },
                    evidence,
                };
            }

            if (words < 250) {
                return {
                    status: 'failed',
                    severity: 'opportunity',
                    summary: 'Thin content',
                    explanation:
                        'Short pages can rank well when they answer a narrow question completely. Below roughly 250 words, check that this page genuinely does.',
                    recommendation: { summary: 'Confirm the page fully answers its topic; expand if it does not.' },
                    evidence,
                };
            }

            return { status: 'passed', summary: 'Sufficient visible content', explanation: 'The page has substantive text.', evidence };
        },
    },
    {
        id: 'content.readability',
        category: 'content',
        severity: 'opportunity',
        title: 'Readability estimate',
        evaluate: (page) => {
            const { wordCount, sentenceCount, syllableCount } = page.content;

            if (wordCount < 100 || sentenceCount === 0) {
                return { status: 'not_applicable', summary: 'Not enough text to estimate', explanation: 'A readability estimate needs at least ~100 words.' };
            }

            // Flesch Reading Ease. Tuned for English prose; the caveat is stated
            // in the explanation rather than hidden.
            const score = Math.round(
                206.835 - 1.015 * (wordCount / sentenceCount) - 84.6 * (syllableCount / wordCount),
            );

            const caveat =
                ' This is a syllable-counting heuristic designed for English prose. It is unreliable for other languages, for technical writing and for pages that are mostly lists or navigation — treat it as a rough signal, not a verdict.';

            const evidence = [
                ev('Flesch Reading Ease', String(score)),
                ev('Avg words per sentence', (wordCount / sentenceCount).toFixed(1)),
            ];

            if (score < 30) {
                return {
                    status: 'failed',
                    summary: 'Text reads as very difficult',
                    explanation: 'Long sentences and long words make the page hard to scan.' + caveat,
                    recommendation: { summary: 'Shorten sentences and prefer plainer words where the meaning allows.' },
                    evidence,
                };
            }

            return { status: 'passed', summary: `Readability estimate: ${score}`, explanation: 'The text is within a typical readability band.' + caveat, evidence };
        },
    },
    {
        id: 'content.terms',
        category: 'content',
        severity: 'informational',
        title: 'Most frequent terms',
        evaluate: (page) => {
            if (page.content.topTerms.length === 0) {
                return { status: 'not_applicable', summary: 'No repeated terms', explanation: 'Not enough text to summarise.' };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: 'Term frequency observed',
                explanation:
                    'The terms this page repeats most. Useful for checking the page is about what you intended. Term frequency is NOT a confirmed Google ranking factor and deliberately repeating words to inflate these counts is counter-productive.',
                evidence: page.content.topTerms.slice(0, 8).map((t) => ev(t.term, `${t.count}×`)),
            };
        },
    },
];

export const imageRules: readonly Rule[] = [
    {
        id: 'images.alt.missing',
        category: 'content',
        severity: 'critical',
        title: 'Images have alt attributes',
        evaluate: (page) => {
            if (page.images.length === 0) {
                return { status: 'not_applicable', summary: 'No images', explanation: 'The page contains no img elements.' };
            }

            const missing = page.images.filter((i) => i.alt === null);

            if (missing.length > 0) {
                return {
                    status: 'failed',
                    summary: `${missing.length} of ${page.images.length} images have no alt attribute`,
                    explanation:
                        'A missing alt attribute leaves screen-reader users with a filename or nothing at all. This differs from alt="" which deliberately marks an image decorative.',
                    recommendation: { summary: 'Add descriptive alt text, or alt="" if the image is purely decorative.' },
                    evidence: missing.slice(0, 5).map((i, n) => ev(`Image ${n + 1}`, i.resolved || i.src || '(no src)')),
                };
            }

            return { status: 'passed', summary: 'All images have an alt attribute', explanation: 'Every image declares alt.' };
        },
    },
    {
        id: 'images.alt.empty',
        category: 'content',
        severity: 'informational',
        title: 'Decorative images',
        evaluate: (page) => {
            if (page.images.length === 0) {
                return { status: 'not_applicable', summary: 'No images', explanation: 'The page contains no img elements.' };
            }

            const decorative = page.images.filter((i) => i.alt === '');

            if (decorative.length === 0) {
                return { status: 'not_applicable', summary: 'No decorative images', explanation: 'No image declares alt="".' };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: `${decorative.length} image(s) marked decorative`,
                explanation:
                    'These declare alt="" which correctly hides them from screen readers. Confirm none of them actually convey information.',
            };
        },
    },
    {
        id: 'images.dimensions',
        category: 'performance',
        severity: 'warning',
        title: 'Images declare width and height',
        evaluate: (page) => {
            if (page.images.length === 0) {
                return { status: 'not_applicable', summary: 'No images', explanation: 'The page contains no img elements.' };
            }

            const missing = page.images.filter((i) => !i.hasWidthAttr || !i.hasHeightAttr);

            if (missing.length > 0) {
                return {
                    status: 'failed',
                    summary: `${missing.length} image(s) without width/height`,
                    explanation:
                        'Without dimensions the browser cannot reserve space before the image loads, so content jumps as it arrives. That shift is measurable and irritating.',
                    recommendation: { summary: 'Add width and height attributes matching the image’s intrinsic size.' },
                    evidence: missing.slice(0, 5).map((i, n) => ev(`Image ${n + 1}`, i.resolved || i.src)),
                };
            }

            return { status: 'passed', summary: 'Images declare dimensions', explanation: 'Layout space is reserved for every image.' };
        },
    },
    {
        id: 'images.lazy',
        category: 'performance',
        severity: 'opportunity',
        title: 'Below-the-fold images can lazy load',
        evaluate: (page) => {
            if (page.images.length < 5) {
                return { status: 'not_applicable', summary: 'Few images', explanation: 'Lazy loading matters on image-heavy pages.' };
            }

            const lazy = page.images.filter((i) => i.loading === 'lazy').length;

            if (lazy === 0) {
                return {
                    status: 'failed',
                    summary: 'No images use lazy loading',
                    explanation:
                        'With many images, loading every one up front competes for bandwidth with content the visitor can actually see.',
                    recommendation: { summary: 'Add loading="lazy" to images below the fold — but never to the main above-the-fold image.' },
                    evidence: [ev('Images', String(page.images.length)), ev('Lazy', '0')],
                };
            }

            return { status: 'passed', summary: `${lazy} image(s) lazy loaded`, explanation: 'The page defers some image loading.' };
        },
    },
    {
        id: 'images.oversized',
        category: 'performance',
        severity: 'opportunity',
        title: 'Images are not served oversized',
        evaluate: (page) => {
            const measurable = page.images.filter(
                (i) => i.naturalWidth !== null && i.displayWidth !== null && i.naturalWidth > 0 && i.displayWidth > 0,
            );

            if (measurable.length === 0) {
                return {
                    status: 'not_checked',
                    summary: 'Image dimensions were not measurable',
                    explanation:
                        'Comparing natural to displayed size requires the images to have finished loading and been laid out. That was not observable here.',
                };
            }

            const oversized = measurable.filter((i) => i.naturalWidth! > i.displayWidth! * 2);

            if (oversized.length > 0) {
                return {
                    status: 'failed',
                    summary: `${oversized.length} image(s) much larger than displayed`,
                    explanation:
                        'Sending a 2000px image to fill a 400px slot wastes bandwidth on every visit, most painfully on mobile data.',
                    recommendation: { summary: 'Serve appropriately sized images, or use srcset to offer several widths.' },
                    evidence: oversized
                        .slice(0, 5)
                        .map((i) => ev(i.resolved || i.src, `${i.naturalWidth}px natural vs ${i.displayWidth}px displayed`)),
                };
            }

            return { status: 'passed', summary: 'Image sizes are reasonable', explanation: 'No image is dramatically oversized.' };
        },
    },
    {
        id: 'images.modern-format',
        category: 'performance',
        severity: 'opportunity',
        title: 'Modern image formats',
        evaluate: (page) => {
            if (page.images.length === 0) {
                return { status: 'not_applicable', summary: 'No images', explanation: 'The page contains no img elements.' };
            }

            const legacy = page.images.filter((i) => i.format === 'jpg' || i.format === 'jpeg' || i.format === 'png');

            if (legacy.length > 3) {
                return {
                    status: 'failed',
                    summary: `${legacy.length} image(s) in legacy formats`,
                    explanation:
                        'WebP and AVIF typically cut image weight substantially at equivalent quality, and are supported by every current browser.',
                    recommendation: { summary: 'Offer WebP or AVIF via <picture>, keeping JPEG/PNG as a fallback.' },
                    evidence: [ev('Legacy images', String(legacy.length))],
                };
            }

            return { status: 'passed', summary: 'Image formats are reasonable', explanation: 'Few or no legacy-format images.' };
        },
    },
    {
        id: 'images.broken',
        category: 'content',
        severity: 'critical',
        title: 'No broken images',
        evaluate: (page) => {
            if (page.images.length === 0) {
                return { status: 'not_applicable', summary: 'No images', explanation: 'The page contains no img elements.' };
            }

            const broken = page.images.filter((i) => i.broken);

            if (broken.length > 0) {
                return {
                    status: 'failed',
                    summary: `${broken.length} image(s) failed to load`,
                    explanation:
                        'These images finished loading with zero intrinsic width, which means the file is missing or unreadable.',
                    recommendation: { summary: 'Fix or remove the broken image sources.' },
                    evidence: broken.slice(0, 5).map((i, n) => ev(`Broken ${n + 1}`, i.resolved || i.src)),
                };
            }

            return { status: 'passed', summary: 'All images loaded', explanation: 'No image reported a load failure.' };
        },
    },
    {
        id: 'images.insecure',
        category: 'technical',
        severity: 'warning',
        title: 'Images are served over HTTPS',
        evaluate: (page) => {
            const insecure = page.images.filter((i) => i.insecure);

            if (!page.url.startsWith('https://')) {
                return { status: 'not_applicable', summary: 'Page is not HTTPS', explanation: 'Mixed content only applies to HTTPS pages.' };
            }

            if (insecure.length > 0) {
                return {
                    status: 'failed',
                    summary: `${insecure.length} image(s) loaded over HTTP`,
                    explanation:
                        'Browsers block or downgrade insecure images on a secure page, so these may simply not appear for visitors.',
                    recommendation: { summary: 'Serve every image over HTTPS.' },
                    evidence: insecure.slice(0, 5).map((i, n) => ev(`Image ${n + 1}`, i.resolved)),
                };
            }

            return { status: 'passed', summary: 'All images use HTTPS', explanation: 'No insecure image references.' };
        },
    },
];
