#!/usr/bin/env node
/**
 * Build-time privacy verification.
 *
 * Slice 2 could state this simply: the extension made no requests at all, and
 * the check banned every network primitive outright. Slice 3 adds sign-in and
 * saved audits, so exactly one hole now exists in that wall. The check was
 * **narrowed rather than removed** — which is the whole point, because a check
 * deleted the moment it becomes inconvenient was never a check.
 *
 * What is still forbidden, everywhere, without exception:
 *   - XMLHttpRequest, WebSocket, EventSource, sendBeacon, importScripts
 *   - eval, the Function constructor, remote dynamic import
 *   - any analytics, advertising, tracking or AI-provider reference
 *   - any absolute URL other than the API origin and a short documentation list
 *
 * What changed, precisely:
 *   - `fetch` is permitted in **one file**, `src/account/api.ts`, and nowhere
 *     else in the source tree. Pass 1 below enforces that per file, before
 *     bundling merges everything together.
 *   - The built bundle may therefore contain `fetch`, but pass 2 still proves
 *     it can only ever reach `API_ORIGIN`, because every absolute URL in the
 *     output is checked against the allow-list.
 *
 * The extension-page CSP (`connect-src https://seo.banksheet.pro`) enforces the
 * same boundary at runtime, independently of anything here.
 *
 * Run by `npm run build`, and separately as `npm run verify:privacy`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'src');
const dist = join(root, 'dist');

/** The single file permitted to make a request. */
const NETWORK_MODULE = join('src', 'account', 'api.ts');

/** Read the permitted origin from the source of truth rather than repeating it. */
function apiOrigin() {
    const config = readFileSync(join(src, 'account', 'config.ts'), 'utf8');
    const match = /export const API_ORIGIN = '([^']+)'/.exec(config);

    if (match === null) {
        console.error('privacy check: could not read API_ORIGIN from src/account/config.ts');
        process.exit(1);
    }

    return match[1];
}

const API_ORIGIN = apiOrigin();

/** Documentation links a human clicks. Never fetched. */
const ALLOWED_URL_HOSTS = [
    'developers.google.com',
    'search.google.com',
    'pagespeed.web.dev',
    'www.w3.org',
    'schema.org',
    // React's production build embeds this in error *message strings* — the
    // minified error decoder. Text in a console message, never a request.
    'react.dev',
];

/** Forbidden everywhere, in source and in the bundle. */
const ALWAYS_FORBIDDEN = [
    { pattern: /XMLHttpRequest/, label: 'XMLHttpRequest' },
    { pattern: /\bnew\s+WebSocket\b/, label: 'WebSocket' },
    { pattern: /\bEventSource\b/, label: 'EventSource' },
    { pattern: /sendBeacon/, label: 'navigator.sendBeacon' },
    { pattern: /importScripts\s*\(/, label: 'importScripts()' },
    { pattern: /\beval\s*\(/, label: 'eval()' },
    { pattern: /new\s+Function\s*\(/, label: 'Function constructor' },
    { pattern: /import\s*\(\s*['"`]https?:/i, label: 'dynamic import of a remote module' },

    { pattern: /google-analytics\.com/i, label: 'Google Analytics' },
    { pattern: /googletagmanager\.com/i, label: 'Google Tag Manager' },
    { pattern: /\bgtag\s*\(/, label: 'gtag()' },
    { pattern: /doubleclick\.net/i, label: 'DoubleClick' },
    { pattern: /googlesyndication\.com/i, label: 'Google Ads' },
    { pattern: /facebook\.net|connect\.facebook/i, label: 'Meta Pixel' },
    { pattern: /segment\.(io|com)/i, label: 'Segment' },
    { pattern: /mixpanel\.com/i, label: 'Mixpanel' },
    { pattern: /sentry\.io/i, label: 'Sentry' },
    { pattern: /hotjar\.com/i, label: 'Hotjar' },
    { pattern: /amplitude\.com/i, label: 'Amplitude' },
    { pattern: /posthog\.com/i, label: 'PostHog' },
    { pattern: /api\.openai\.com/i, label: 'OpenAI API' },
    { pattern: /api\.anthropic\.com/i, label: 'Anthropic API' },
    { pattern: /generativelanguage\.googleapis\.com/i, label: 'Google Generative AI API' },
];

/** Requires a plausible hostname, so prose like "including https://." is not a URL. */
const URL_PATTERN = /https?:\/\/[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)*\.[a-z]{2,}[^\s"'`)\\]*/gi;

function walk(dir, extensions) {
    const out = [];

    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);

        if (statSync(full).isDirectory()) {
            out.push(...walk(full, extensions));
        } else if (extensions.includes(extname(full))) {
            out.push(full);
        }
    }

    return out;
}

function main() {
    const violations = [];

    // ── pass 1: the source tree, file by file ──────────────────────────────
    const sourceFiles = walk(src, ['.ts', '.tsx', '.css']);

    for (const file of sourceFiles) {
        const relativePath = relative(root, file);
        const source = readFileSync(file, 'utf8');

        for (const { pattern, label } of ALWAYS_FORBIDDEN) {
            if (pattern.test(source)) {
                violations.push(`${relativePath}: contains ${label}`);
            }
        }

        // The narrowing, stated as code: one file, no others.
        if (/\bfetch\s*\(/.test(source) && relativePath !== NETWORK_MODULE.split(sep).join(sep)) {
            violations.push(
                `${relativePath}: calls fetch(). Only ${NETWORK_MODULE} may make a request — route it through apiRequest().`,
            );
        }
    }

    if (!sourceFiles.some((file) => relative(root, file) === NETWORK_MODULE)) {
        violations.push(`${NETWORK_MODULE} is missing: the network chokepoint must exist for this check to mean anything.`);
    }

    // ── pass 2: the built bundle ───────────────────────────────────────────
    let bundleFiles = [];

    try {
        bundleFiles = walk(dist, ['.js', '.mjs', '.html', '.css', '.json']);
    } catch {
        console.error('privacy check: dist/ not found. Run `npm run build` first.');
        process.exit(1);
    }

    for (const file of bundleFiles) {
        const relativePath = relative(root, file);
        const source = readFileSync(file, 'utf8');

        for (const { pattern, label } of ALWAYS_FORBIDDEN) {
            if (pattern.test(source)) {
                violations.push(`${relativePath}: contains ${label}`);
            }
        }

        for (const match of source.matchAll(URL_PATTERN)) {
            const url = match[0];

            if (url.startsWith(API_ORIGIN)) {
                continue;
            }

            if (!ALLOWED_URL_HOSTS.some((host) => url.includes(host))) {
                violations.push(`${relativePath}: unexpected absolute URL ${url.slice(0, 120)}`);
            }
        }
    }

    // ── pass 3: the manifest still constrains connect-src ──────────────────
    const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
    const csp = String(manifest.content_security_policy?.extension_pages ?? '');

    if (!csp.includes(`connect-src ${API_ORIGIN}`)) {
        violations.push(`dist/manifest.json: connect-src must be exactly "${API_ORIGIN}" — it is the runtime half of this guarantee.`);
    }

    if (manifest.host_permissions !== undefined) {
        violations.push('dist/manifest.json: standing host_permissions are not allowed; the API host is an optional permission.');
    }

    if (violations.length > 0) {
        console.error('\nPrivacy verification FAILED:\n');

        for (const violation of violations) {
            console.error(`  ✗ ${violation}`);
        }

        console.error('');
        process.exit(1);
    }

    console.log(
        `privacy check: OK — ${sourceFiles.length} source and ${bundleFiles.length} built file(s) scanned.\n` +
            `  · fetch appears only in ${NETWORK_MODULE}\n` +
            `  · the only reachable origin is ${API_ORIGIN}\n` +
            '  · no tracker, remote code, eval or other network primitive found',
    );
}

main();
