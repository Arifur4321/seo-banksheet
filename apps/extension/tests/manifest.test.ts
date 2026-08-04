import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const dist = join(root, 'dist');
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')) as Record<string, unknown>;
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Record<string, unknown>;

/**
 * The dist-dependent assertions need a production build. They are skipped
 * rather than failed on a clean checkout, so `npm run test` works before
 * `npm run build` — a skip is reported as a skip and never counted as a pass.
 */
const built = existsSync(join(dist, 'manifest.json'));

describe('manifest permissions', () => {
    it('requests exactly the five permissions the extension needs', () => {
        // `identity` arrived with Slice 3: it is what lets Chrome, rather than
        // this extension, own the sign-in window.
        expect(manifest.permissions).toEqual(['activeTab', 'scripting', 'storage', 'sidePanel', 'identity']);
    });

    it('holds no standing host permission', () => {
        // Still the Slice 2 guarantee. The API host is *optional*: Chrome asks
        // for it when the user signs in, and never before.
        expect(manifest.host_permissions).toBeUndefined();
        expect(JSON.stringify(manifest)).not.toContain('<all_urls>');
        expect(JSON.stringify(manifest)).not.toContain('*://*/*');
    });

    it('requests the API host only as an optional permission', () => {
        expect(manifest.optional_host_permissions).toEqual(['https://seo.banksheet.pro/*']);
    });

    it('declares no content script, so nothing runs until the user asks', () => {
        expect(manifest.content_scripts).toBeUndefined();
    });

    it('exposes no web-accessible resource to arbitrary pages', () => {
        expect(manifest.web_accessible_resources).toBeUndefined();
    });

    it('declares no externally connectable surface', () => {
        expect(manifest.externally_connectable).toBeUndefined();
    });
});

describe('manifest structure', () => {
    it('is Manifest V3 with a module service worker', () => {
        expect(manifest.manifest_version).toBe(3);
        expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
    });

    it('registers a toolbar action and a side panel', () => {
        expect((manifest.action as Record<string, unknown>).default_title).toMatch(/analyze/i);
        expect(manifest.side_panel).toEqual({ default_path: 'sidepanel.html' });
    });

    it('requires a Chrome version that actually has the side panel API', () => {
        expect(Number(manifest.minimum_chrome_version)).toBeGreaterThanOrEqual(114);
    });

    it('keeps the manifest version in step with package.json', () => {
        expect(manifest.version).toBe(packageJson.version);
    });

    it('describes itself without promising rankings', () => {
        expect(String(manifest.description).toLowerCase()).not.toMatch(/rank|#1|guarantee/);
        expect(String(manifest.description)).toMatch(/browser/i);
    });
});

describe('content security policy', () => {
    const csp = String((manifest.content_security_policy as Record<string, unknown>).extension_pages);

    it('allows scripts only from the extension package', () => {
        expect(csp).toContain("script-src 'self'");
        expect(csp).toContain("object-src 'self'");
    });

    it('forbids every relaxation that would permit remote or inline code', () => {
        expect(csp).not.toContain('unsafe-eval');
        expect(csp).not.toContain('unsafe-inline');
        expect(csp).not.toContain('wasm-unsafe-eval');
        // No scheme-wide source anywhere: the one https origin below is named
        // in full, and a bare `https:` would permit every host on the web.
        expect(csp).not.toMatch(/(script|object|default)-src[^;]*https?:/);
    });

    it('permits outbound connections to exactly one origin', () => {
        // Slice 3 opened this from 'none' to one named host — the narrowest
        // value that permits sign-in and saved audits.
        expect(csp).toContain('connect-src https://seo.banksheet.pro');
        expect(csp).not.toMatch(/connect-src[^;]*\*/);
    });
});

describe('icon assets', () => {
    it.each(['16', '32', '48', '128'])('declares and ships icon %s', (size) => {
        const iconPath = (manifest.icons as Record<string, string>)[size];
        const actionIcon = ((manifest.action as Record<string, unknown>).default_icon as Record<string, string>)[size];

        expect(iconPath).toBeTruthy();
        expect(actionIcon).toBe(iconPath);
        expect(existsSync(join(root, 'public', iconPath ?? '')), iconPath).toBe(true);
    });

    it('keeps the source SVG the PNGs were drawn from', () => {
        expect(existsSync(join(root, 'public/icons/icon.svg'))).toBe(true);
        expect(existsSync(join(root, 'public/icons/logo.svg'))).toBe(true);
    });
});

describe.skipIf(!built)('the production build', () => {
    it('copies the manifest into dist unchanged', () => {
        expect(JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))).toEqual(manifest);
    });

    it('emits every file the manifest points at', () => {
        expect(existsSync(join(dist, 'background.js'))).toBe(true);
        expect(existsSync(join(dist, 'sidepanel.html'))).toBe(true);
        // Injected on demand by the service worker rather than declared.
        expect(existsSync(join(dist, 'content.js'))).toBe(true);

        for (const iconPath of Object.values(manifest.icons as Record<string, string>)) {
            expect(existsSync(join(dist, iconPath)), iconPath).toBe(true);
        }
    });

    it('ships no source map', () => {
        expect(existsSync(join(dist, 'assets'))).toBe(true);
        const html = readFileSync(join(dist, 'sidepanel.html'), 'utf8');

        expect(html).not.toContain('sourceMappingURL');
    });

    it('has no inline script or style in the side panel document', () => {
        const html = readFileSync(join(dist, 'sidepanel.html'), 'utf8');

        // Every <script> must have a src; an inline block would be dropped by
        // the CSP and would break the panel silently.
        for (const match of html.matchAll(/<script\b[^>]*>/gi)) {
            expect(match[0]).toContain('src=');
        }

        expect(html).not.toMatch(/<style\b/i);
        expect(html).not.toMatch(/\son\w+=/i);
    });

    it('references its assets relatively, so any extension id works', () => {
        const html = readFileSync(join(dist, 'sidepanel.html'), 'utf8');

        expect(html).toContain('./assets/');
        expect(html).not.toContain('src="/assets/');
    });

    it('builds the injected extractor as a classic script with no imports', () => {
        const content = readFileSync(join(dist, 'content.js'), 'utf8');

        expect(content).not.toMatch(/^\s*import[\s{'"]/m);
        expect(content).not.toMatch(/\bexport\s*[{*]/);
    });
});
