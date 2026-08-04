/**
 * Privacy verification.
 *
 * Two layers, because each catches what the other cannot:
 *
 *  1. **Source scan.** Every file under `src/` is read and checked for a
 *     network primitive or a tracker reference. This catches a mistake the
 *     moment it is written, before anyone builds.
 *  2. **Bundle scan.** The same check is applied to the built output by
 *     `scripts/check-no-network.mjs`, which `npm run build` runs. That is what
 *     Chrome actually executes and what a store reviewer actually reads, and it
 *     also covers anything a dependency contributed.
 *
 * The bundle assertions here are skipped rather than failed when `dist/` is
 * absent, so `npm run test` works on a clean checkout.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const srcDir = join(root, 'src');
const distDir = join(root, 'dist');
const built = existsSync(join(distDir, 'manifest.json'));

function walk(dir: string, extensions: readonly string[]): string[] {
    const out: string[] = [];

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

const sourceFiles = walk(srcDir, ['.ts', '.tsx', '.css']);

const BANNED_HOSTS: readonly (readonly [string, RegExp])[] = [
    ['Google Analytics', /google-analytics\.com|googletagmanager\.com|\bgtag\s*\(/i],
    ['advertising systems', /doubleclick\.net|googlesyndication\.com|adservice\./i],
    ['Meta Pixel', /connect\.facebook|facebook\.net/i],
    ['OpenAI', /api\.openai\.com|openai\.com\/v1/i],
    ['other AI providers', /api\.anthropic\.com|generativelanguage\.googleapis\.com/i],
    ['third-party analytics', /segment\.(io|com)|mixpanel\.com|amplitude\.com|posthog\.com|hotjar\.com|sentry\.io/i],
];

/**
 * `fetch` is no longer banned outright — Slice 3 added sign-in and saved
 * audits. It is confined to one file instead, checked below. Everything else
 * remains forbidden everywhere.
 */
const NETWORK_MODULE = 'src/account/api.ts';
const CONFIG_MODULE = 'src/account/config.ts';

const NETWORK_PRIMITIVES: readonly (readonly [string, RegExp])[] = [
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['WebSocket', /\bnew\s+WebSocket\b/],
    ['EventSource', /\bEventSource\b/],
    ['sendBeacon', /sendBeacon/],
    ['importScripts', /importScripts\s*\(/],
    ['chrome.downloads', /chrome\.downloads/],
    ['chrome.webRequest', /chrome\.webRequest/],
];

const CODE_EXECUTION: readonly (readonly [string, RegExp])[] = [
    ['eval()', /\beval\s*\(/],
    ['the Function constructor', /new\s+Function\s*\(/],
    ['a remote dynamic import', /import\s*\(\s*['"`]https?:/i],
    // Matched in its usage form (`dangerouslySetInnerHTML={...}`) rather than
    // as a bare word: the sanitizer and the findings list both explain in
    // comments that they never use it, and a comment saying "we don't do this"
    // must not be mistaken for doing it.
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML\s*[=:]/],
    ['innerHTML assignment', /\.innerHTML\s*=/],
    ['outerHTML assignment', /\.outerHTML\s*=/],
    ['document.write', /document\.write\s*\(/],
];

describe('source contains no network primitive', () => {
    it('scans a non-trivial number of files', () => {
        expect(sourceFiles.length).toBeGreaterThan(15);
    });

    it('confines fetch to exactly one file', () => {
        const callers = sourceFiles
            .filter((file) => /\bfetch\s*\(/.test(readFileSync(file, 'utf8')))
            .map((file) => relative(root, file).split(sep).join('/'));

        // The narrowing, asserted rather than assumed: one chokepoint, and the
        // whole question "does this phone home?" is one file wide.
        expect(callers).toEqual([NETWORK_MODULE]);
    });

    it('declares the API origin in exactly one file', () => {
        const definers = sourceFiles
            .filter((file) => /["'`]https:\/\/seo\.banksheet\.pro/.test(readFileSync(file, 'utf8')))
            .map((file) => relative(root, file).split(sep).join('/'));

        expect(definers).toEqual([CONFIG_MODULE]);
    });

    it('never sends cookies with an API request', () => {
        const api = readFileSync(join(srcDir, 'account/api.ts'), 'utf8');

        // Cookies would let a signed-in browser session act through the API,
        // which is the CSRF shape the bearer-token design exists to avoid.
        expect(api).toContain("credentials: 'omit'");
        expect(api).not.toContain("credentials: 'include'");
    });

    it.each(NETWORK_PRIMITIVES)('never uses %s', (_label, pattern) => {
        for (const file of sourceFiles) {
            expect(readFileSync(file, 'utf8'), relative(root, file)).not.toMatch(pattern);
        }
    });
});

describe('source references no tracker, backend or AI provider', () => {
    it.each(BANNED_HOSTS)('never references %s', (_label, pattern) => {
        for (const file of sourceFiles) {
            expect(readFileSync(file, 'utf8'), relative(root, file)).not.toMatch(pattern);
        }
    });
});

describe('source executes no constructed or remote code', () => {
    it.each(CODE_EXECUTION)('never uses %s', (_label, pattern) => {
        for (const file of sourceFiles) {
            expect(readFileSync(file, 'utf8'), relative(root, file)).not.toMatch(pattern);
        }
    });
});

describe('the extension reads pages but never writes to them', () => {
    it('has an injected extractor that only reads', () => {
        const extractor = readFileSync(join(srcDir, 'audit/extractors/extract.ts'), 'utf8');

        expect(extractor).not.toMatch(/\.setAttribute\s*\(/);
        expect(extractor).not.toMatch(/\.removeAttribute\s*\(/);
        expect(extractor).not.toMatch(/document\.createElement/);
        // The one mutation is on a detached clone, never on the live document.
        expect(extractor).toContain('body.cloneNode(true)');
    });

    it('stores page-derived data only in session storage, never on disk', () => {
        const bridge = readFileSync(join(srcDir, 'sidepanel/bridge.ts'), 'utf8');

        expect(bridge).toContain('chrome.storage.session');
        expect(bridge).not.toContain('chrome.storage.local');
        expect(bridge).not.toContain('chrome.storage.sync');
        expect(bridge).not.toContain('localStorage');
        expect(bridge).not.toContain('indexedDB');
    });

    it('writes only credentials to disk, never page data', () => {
        // The account module is the one place that touches storage.local, and
        // it may keep a refresh token there so a session survives a restart.
        // No audit, extraction or finding may go with it.
        const auth = readFileSync(join(srcDir, 'account/auth.ts'), 'utf8');

        for (const forbidden of ['audit', 'extraction', 'finding', 'evidence']) {
            const localWrites = auth.match(/chrome\.storage\.local\.set\([^)]*\)/g) ?? [];

            for (const write of localWrites) {
                expect(write.toLowerCase()).not.toContain(forbidden);
            }
        }
    });

    it('uploads scores and rule outcomes only', () => {
        const payload = readFileSync(join(srcDir, 'account/payload.ts'), 'utf8');
        const builder = payload.slice(payload.indexOf('export function buildUploadPayload'));

        // The builder must not reach for any field that quotes the page.
        for (const forbidden of ['finding.evidence', 'finding.summary', 'finding.explanation', 'finding.recommendation', 'audit.links', 'audit.images', 'audit.structuredData']) {
            expect(builder).not.toContain(forbidden);
        }
    });
});

describe.skipIf(!built)('the production bundle', () => {
    // `describe.skipIf` still runs this callback to collect the test names, so
    // the directory walk has to be guarded rather than assumed.
    const bundleFiles = built ? walk(distDir, ['.js', '.html', '.css', '.json']) : [];

    it('scans every built JavaScript and markup file', () => {
        expect(bundleFiles.length).toBeGreaterThan(4);
    });

    it.each(BANNED_HOSTS)('contains no reference to %s', (_label, pattern) => {
        for (const file of bundleFiles) {
            expect(readFileSync(file, 'utf8'), relative(root, file)).not.toMatch(pattern);
        }
    });

    it.each([
        // `fetch` is deliberately absent from this list: Slice 3 permits it,
        // confined to one source file and to one origin. Everything else that
        // could open a connection or run constructed code stays banned.
        ['XMLHttpRequest', /\bXMLHttpRequest\b/],
        ['WebSocket', /\bnew\s+WebSocket\b/],
        ['EventSource', /\bEventSource\b/],
        ['sendBeacon', /sendBeacon/],
        ['importScripts', /importScripts\s*\(/],
        ['eval()', /\beval\s*\(/],
        ['the Function constructor', /new\s+Function\s*\(/],
    ] as const)('contains no %s', (_label, pattern) => {
        for (const file of bundleFiles) {
            expect(readFileSync(file, 'utf8'), relative(root, file)).not.toMatch(pattern);
        }
    });

    it('contains no absolute URL except the API origin and documentation links', () => {
        const allowed = [
            'https://seo.banksheet.pro',
            'developers.google.com',
            'search.google.com',
            'pagespeed.web.dev',
            'www.w3.org',
            'schema.org',
            'react.dev',
        ];

        for (const file of bundleFiles) {
            const source = readFileSync(file, 'utf8');

            for (const match of source.matchAll(/https?:\/\/[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)*\.[a-z]{2,}[^\s"'`)\\]*/gi)) {
                expect(allowed.some((host) => match[0].includes(host)), `${relative(root, file)}: ${match[0]}`).toBe(true);
            }
        }
    });

    it('reaches the API origin over https only', () => {
        for (const file of bundleFiles) {
            expect(readFileSync(file, 'utf8'), relative(root, file)).not.toContain('http://seo.banksheet.pro');
        }
    });
});
