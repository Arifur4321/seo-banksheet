/**
 * Page content is untrusted input.
 *
 * Everything the extractor returns has passed through here: control characters
 * stripped, length bounded, whitespace collapsed. The UI additionally renders
 * every value as text (React escapes by default and we never use
 * dangerouslySetInnerHTML), so a page whose title is `<img onerror=alert(1)>`
 * is displayed as literal characters and can never execute.
 */

/** Longest single piece of page-derived text we keep. */
export const MAX_TEXT_LENGTH = 2000;

/**
 * C0/C1 controls except tab and newline, plus zero-width and bidi overrides.
 * Stripping control characters is the entire point of this constant, so the
 * no-control-regex lint rule is disabled here deliberately.
 */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\uFEFF]/g;

export function sanitizeText(value: unknown, maxLength: number = MAX_TEXT_LENGTH): string {
    if (typeof value !== 'string') {
        return '';
    }

    return value.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/** As sanitizeText, but keeps paragraph breaks for readable text samples. */
export function sanitizeMultiline(value: unknown, maxLength: number = MAX_TEXT_LENGTH): string {
    if (typeof value !== 'string') {
        return '';
    }

    return value
        .replace(CONTROL_CHARS, '')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, maxLength);
}

/**
 * Keep only URLs that are safe to display and, later, to request.
 * `javascript:`, `data:`, `vbscript:` and `file:` are rejected outright —
 * showing them invites a click that executes or exfiltrates.
 */
export function sanitizeUrl(value: unknown, maxLength = 2048): string {
    const raw = sanitizeText(value, maxLength);

    if (raw === '') {
        return '';
    }

    if (/^\s*(javascript|data|vbscript|file):/i.test(raw)) {
        return '';
    }

    return raw;
}

export function sanitizeStringArray(values: unknown, maxItems = 100): string[] {
    if (!Array.isArray(values)) {
        return [];
    }

    return values
        .slice(0, maxItems)
        .map((value) => sanitizeText(value))
        .filter((value) => value !== '');
}

/** Bounded non-negative integer, for counts coming from the page. */
export function sanitizeCount(value: unknown, max = 1_000_000): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return 0;
    }

    return Math.min(Math.floor(value), max);
}
