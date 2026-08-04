/**
 * Download filenames.
 *
 * The filename is the one piece of an export that the operating system
 * interprets rather than merely stores, so it is built from an allow-list
 * rather than by removing known-bad characters. Anything outside
 * `[a-z0-9._-]` is replaced, which rules out path traversal (`../`), NTFS
 * alternate data streams (`:`), shell metacharacters, right-to-left override
 * tricks that disguise an extension, and null bytes — without needing a list of
 * every attack.
 */

/** Names Windows refuses to create, with or without an extension. */
const RESERVED = new Set([
    'con',
    'prn',
    'aux',
    'nul',
    'com1',
    'com2',
    'com3',
    'com4',
    'com5',
    'com6',
    'com7',
    'com8',
    'com9',
    'lpt1',
    'lpt2',
    'lpt3',
    'lpt4',
    'lpt5',
    'lpt6',
    'lpt7',
    'lpt8',
    'lpt9',
]);

const MAX_STEM_LENGTH = 80;

/** Reduce any string to a safe filename fragment. Never returns ''. */
export function safeSlug(value: string, fallback = 'page'): string {
    const slug = value
        .toLowerCase()
        .normalize('NFKD')
        // NFKD splits an accented letter into base + combining mark. Dropping
        // the marks keeps "Prüfung" readable as "prufung" instead of shredding
        // it into "pr-fung".
        .replace(/[\u0300-\u036f]/g, '')
        // Allow-list, not deny-list. Everything else becomes a hyphen.
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);

    return slug === '' ? fallback : slug;
}

/** Host portion of a URL, or 'page' when it cannot be parsed. */
export function hostSlug(url: string): string {
    try {
        return safeSlug(new URL(url).hostname);
    } catch {
        return 'page';
    }
}

/** 2026-07-25T14-03-09Z — sortable, colon-free, filesystem-safe. */
export function timestampSlug(isoDate: string): string {
    const cleaned = isoDate.replace(/\.\d+/, '').replace(/:/g, '-');

    return safeSlug(cleaned, 'timestamp').toUpperCase().toLowerCase();
}

/**
 * Build the download name. `extension` is supplied by us, never by the page.
 */
export function auditFilename(url: string, isoDate: string, extension: 'json' | 'csv'): string {
    const stem = `banksheet-seo-${hostSlug(url)}-${timestampSlug(isoDate)}`.slice(0, MAX_STEM_LENGTH);
    const safeStem = RESERVED.has(stem.toLowerCase()) ? `${stem}-audit` : stem;

    return `${safeStem}.${extension}`;
}
