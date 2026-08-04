/**
 * URL helpers shared by the extractor and the link rules.
 *
 * Conservative on purpose: scheme and host are lowercased, default ports and
 * fragments dropped, but path casing and query order are preserved because many
 * sites treat them as significant.
 */

export function resolveUrl(href: string, base: string): string {
    try {
        return new URL(href, base).toString();
    } catch {
        return '';
    }
}

export function canonicalizeUrl(value: string): string {
    try {
        const url = new URL(value);
        url.hash = '';

        if (
            (url.protocol === 'http:' && url.port === '80') ||
            (url.protocol === 'https:' && url.port === '443')
        ) {
            url.port = '';
        }

        url.protocol = url.protocol.toLowerCase();
        url.hostname = url.hostname.toLowerCase();

        return url.toString();
    } catch {
        return value;
    }
}

export function hostOf(value: string): string {
    try {
        return new URL(value).hostname.toLowerCase();
    } catch {
        return '';
    }
}

/** www-insensitive comparison, which is what "internal link" actually means. */
export function isSameSite(a: string, b: string): boolean {
    const strip = (host: string): string => host.replace(/^www\./, '');
    const hostA = hostOf(a);
    const hostB = hostOf(b);

    return hostA !== '' && hostB !== '' && strip(hostA) === strip(hostB);
}

/**
 * Pages Chrome forbids extensions from scripting. Detected up-front so the
 * panel can explain the situation instead of surfacing an injection error.
 */
export function isRestrictedUrl(url: string): boolean {
    if (!url) {
        return true;
    }

    const restrictedSchemes = [
        'chrome:',
        'chrome-extension:',
        'edge:',
        'about:',
        'devtools:',
        'view-source:',
        'moz-extension:',
    ];

    try {
        const parsed = new URL(url);

        if (restrictedSchemes.includes(parsed.protocol)) {
            return true;
        }

        // The Web Store blocks extension scripting outright.
        if (/^chromewebstore\.google\.com$/i.test(parsed.hostname)) {
            return true;
        }

        if (/^chrome\.google\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith('/webstore')) {
            return true;
        }

        // file:// needs a permission the user grants in chrome://extensions,
        // so treat it as unsupported rather than failing mid-audit.
        return parsed.protocol !== 'http:' && parsed.protocol !== 'https:';
    } catch {
        return true;
    }
}

/** Human explanation for why a page cannot be analyzed. */
export function restrictionReason(url: string): string {
    if (!url) {
        return 'No page is open in this tab.';
    }

    try {
        const parsed = new URL(url);

        if (parsed.protocol === 'chrome:' || parsed.protocol === 'edge:' || parsed.protocol === 'about:') {
            return 'Browser pages cannot be analyzed. Open a normal website and try again.';
        }

        if (parsed.protocol === 'chrome-extension:' || parsed.protocol === 'moz-extension:') {
            return 'Extension pages cannot be analyzed. Open a normal website and try again.';
        }

        if (parsed.protocol === 'file:') {
            return 'Local files cannot be analyzed unless you allow file access for this extension in chrome://extensions.';
        }

        if (/^chromewebstore\.google\.com$/i.test(parsed.hostname)) {
            return 'Chrome blocks extensions from running on the Web Store. Open a normal website and try again.';
        }

        return 'Only http and https pages can be analyzed.';
    } catch {
        return 'This tab does not have a valid web address.';
    }
}
