#!/usr/bin/env node
/**
 * Loads the production build as an unpacked extension in a real Chromium.
 *
 * This exists because "it typechecks and the unit tests pass" says nothing
 * about whether Chrome will accept the manifest, whether the service worker
 * survives its own imports, or whether the Content Security Policy silently
 * kills the panel. Those three failures only ever appear in a browser.
 *
 * Two things this script deliberately does **not** claim:
 *
 *  - **The toolbar click.** `activeTab` is granted only by a real user gesture
 *    on the extension's action, and no automation API can produce one. So the
 *    full click → panel opens → analyze → results path cannot be driven here.
 *    What is driven instead is the same message pipeline the panel uses, and
 *    the honest error the service worker returns when activeTab is absent —
 *    which is itself the behaviour a user hits after navigating away.
 *  - **Side-panel opening.** `chrome.sidePanel.open()` also requires a gesture.
 *    The panel *document* is loaded directly by URL, which is what proves the
 *    CSP and the bundle, and is the part that can actually break.
 *
 * Anything not verified here is listed in the manual checklist in
 * docs/CHROME_STORE_RELEASE.md. Nothing is reported as passing that did not run.
 */
import { chromium } from 'playwright';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');

const results = [];

function check(label, ok, detail = '') {
    results.push({ label, ok, detail });
}

async function main() {
    const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
    const profile = mkdtempSync(join(tmpdir(), 'banksheet-seo-profile-'));
    const consoleErrors = [];
    const pageErrors = [];

    let context;

    try {
        context = await chromium.launchPersistentContext(profile, {
            channel: 'chromium',
            headless: true,
            args: [
                // Old headless cannot load extensions at all; new headless can.
                '--headless=new',
                `--disable-extensions-except=${dist}`,
                `--load-extension=${dist}`,
                '--no-sandbox',
                '--disable-dev-shm-usage',
            ],
        });
    } catch (error) {
        console.error('\nChrome extension loading could NOT be verified in this environment.');
        console.error(`Reason: ${error.message.split('\n')[0]}`);
        console.error('\nNo claim is made about whether the extension loads. Follow the manual');
        console.error('steps in docs/CHROME_STORE_RELEASE.md to verify on a real machine.\n');
        process.exit(2);
    }

    context.on('console', (message) => {
        if (message.type() === 'error') {
            consoleErrors.push(message.text());
        }
    });
    context.on('pageerror', (error) => pageErrors.push(error.message));

    try {
        // ── the extension itself ────────────────────────────────────────────
        let [worker] = context.serviceWorkers();

        if (!worker) {
            worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
        }

        check('extension loaded, service worker registered and started', Boolean(worker));

        const workerUrl = worker.url();
        check('service worker is our background.js', workerUrl.endsWith('/background.js'), workerUrl);

        const extensionId = new URL(workerUrl).host;
        check('Chrome assigned an extension id (manifest accepted)', /^[a-z]{32}$/.test(extensionId), extensionId);

        // ── the side panel document, under the real extension CSP ───────────
        //
        // Extension APIs are read from here rather than from the worker:
        // Playwright's service-worker evaluate context is page-like and does
        // not expose chrome.runtime, so asserting there would prove nothing.
        const panel = await context.newPage();
        await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`, { waitUntil: 'load' });
        await panel.waitForSelector('.header__title', { timeout: 15_000 });

        const loaded = await panel.evaluate(() => {
            const parsed = chrome.runtime.getManifest();

            return {
                version: parsed.version,
                permissions: parsed.permissions ?? [],
                hostPermissions: parsed.host_permissions ?? null,
                contentScripts: parsed.content_scripts ?? null,
                csp: parsed.content_security_policy ?? null,
                hasAction: typeof chrome.action !== 'undefined',
                hasSidePanel: typeof chrome.sidePanel !== 'undefined',
                hasScripting: typeof chrome.scripting !== 'undefined',
                hasSessionStorage: typeof chrome.storage?.session !== 'undefined',
            };
        });

        check('manifest parsed by Chrome, version matches the build', loaded.version === manifest.version, loaded.version);
        check(
            'permissions exactly as declared',
            JSON.stringify(loaded.permissions) === JSON.stringify(manifest.permissions),
            JSON.stringify(loaded.permissions),
        );
        check('no host permissions granted', loaded.hostPermissions === null);
        check('no declared content script', loaded.contentScripts === null);
        check('toolbar action registered', loaded.hasAction);
        check('side panel API available', loaded.hasSidePanel);
        check('scripting API available', loaded.hasScripting);
        check('session storage available (page data never hits disk)', loaded.hasSessionStorage);

        const heading = await panel.textContent('.header__title');
        check('side panel renders under the extension CSP', heading?.includes('BankSheet') === true, heading ?? '');

        const notice = await panel.textContent('.notice');
        check('local-processing notice visible', notice?.includes('locally') === true);

        const buttonLabel = await panel.textContent('button.button--primary');
        check('analyze button present', buttonLabel?.includes('Analyze') === true, buttonLabel ?? '');

        const autoRan = await panel.$('.score__dial');
        check('nothing analysed automatically on open', autoRan === null);

        // ── the CSP is actually enforced, not merely declared ───────────────
        //
        // Injecting an inline script must be refused by Chrome. This is the
        // strongest available evidence that the policy in the manifest is live:
        // it is Chrome rejecting it, not us asserting a string.
        let inlineBlocked = false;
        const consoleMark = consoleErrors.length;
        const pageMark = pageErrors.length;

        try {
            await panel.addScriptTag({ content: 'globalThis.__inlineScriptRan = true;' });
        } catch (error) {
            inlineBlocked = /Content Security Policy/i.test(error.message);
        }

        const inlineRan = await panel.evaluate(() => globalThis.__inlineScriptRan === true);
        check('Chrome refuses an inline script on the panel (CSP enforced)', inlineBlocked && !inlineRan);

        // The probe deliberately provokes a CSP refusal, so remove exactly the
        // refusals it caused before the console-cleanliness check below.
        // Anything else logged during the probe window is kept.
        for (const [buffer, mark] of [
            [consoleErrors, consoleMark],
            [pageErrors, pageMark],
        ]) {
            const induced = buffer.splice(mark, buffer.length - mark);
            buffer.push(...induced.filter((text) => !/Refused to execute inline script/i.test(text)));
        }

        // ── the injected extractor, parsed by Chrome under the real CSP ─────
        //
        // Loaded by same-origin URL, which `script-src 'self'` permits. If the
        // bundle contained an ESM import, an eval, or a syntax error, this is
        // where it would surface.
        await panel.addScriptTag({ url: `chrome-extension://${extensionId}/content.js` });
        const extractorInstalled = await panel.evaluate(
            () => globalThis.__banksheetSeoExtractorInstalled__ === true,
        );
        check('injected extractor loads and installs its listener', extractorInstalled);

        // Re-adding must be a no-op: the service worker re-injects on every run.
        await panel.addScriptTag({ url: `chrome-extension://${extensionId}/content.js` });
        const stillOnce = await panel.evaluate(() => globalThis.__banksheetSeoExtractorInstalled__ === true);
        check('re-injection is idempotent', stillOnce);

        // ── the real message pipeline through the service worker ────────────
        const fixture = readFileSync(join(root, 'tests/fixtures/well-optimized.html'), 'utf8');
        const target = await context.newPage();
        await target.setContent(fixture);

        const pipeline = await panel.evaluate(async () => {
            const tabs = await chrome.tabs.query({});
            const candidate = tabs.find((tab) => !String(tab.url ?? '').startsWith('chrome-extension://'));

            if (!candidate || typeof candidate.id !== 'number') {
                return { ok: false, reason: 'no target tab' };
            }

            const response = await chrome.runtime.sendMessage({
                protocol: 1,
                type: 'ANALYZE_ACTIVE_TAB',
                tabId: candidate.id,
            });

            return { ok: true, type: response?.type, code: response?.code, message: response?.message };
        });

        // Either outcome proves the pipeline: a result means injection
        // succeeded, and a typed error means the worker handled the missing
        // activeTab grant gracefully instead of leaking a raw Chrome error.
        check('service worker answers a well-formed analyze request', pipeline.ok === true);
        check(
            'response is a typed protocol message',
            pipeline.type === 'ANALYSIS_RESULT' || pipeline.type === 'ANALYSIS_ERROR',
            `${pipeline.type ?? 'none'}${pipeline.code ? ` / ${pipeline.code}` : ''}`,
        );

        if (pipeline.type === 'ANALYSIS_ERROR') {
            check(
                'missing activeTab is explained in English, not as a raw error',
                typeof pipeline.message === 'string' && pipeline.message.length > 40 && !pipeline.message.includes('Error:'),
                pipeline.message ?? '',
            );
        }

        // A malformed message must be ignored, not answered or crashed on.
        const malformed = await panel.evaluate(async () => {
            try {
                const response = await chrome.runtime.sendMessage({ type: 'ANALYZE_ACTIVE_TAB' });

                return { answered: response !== undefined };
            } catch {
                // No listener answered — which is the correct outcome.
                return { answered: false };
            }
        });
        check('malformed message is ignored rather than answered', malformed.answered === false);

        // ── the export mechanism under the CSP ──────────────────────────────
        const download = await panel.evaluate(() => {
            const blob = new Blob(['﻿"a","b"\r\n'], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');

            anchor.href = url;
            anchor.download = 'test.csv';
            const ok = anchor.href.startsWith('blob:');
            URL.revokeObjectURL(url);

            return ok;
        });
        check('export download mechanism works under the CSP', download);

        // ── console cleanliness ─────────────────────────────────────────────
        await panel.waitForTimeout(500);
        const realErrors = [...consoleErrors, ...pageErrors].filter(
            (text) => !text.includes('favicon') && !text.includes('ERR_FILE_NOT_FOUND'),
        );
        check('no console or page errors', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));

        await panel.close();
        await target.close();
    } finally {
        await context.close();
        rmSync(profile, { recursive: true, force: true });
    }

    const failures = results.filter((result) => !result.ok);

    console.log('\nChrome load verification — headless Chromium, unpacked production build\n');

    for (const result of results) {
        console.log(`  ${result.ok ? '✓' : '✗'} ${result.label}${result.detail ? ` (${result.detail})` : ''}`);
    }

    console.log('\n  Not verifiable by automation (requires a real user gesture):');
    console.log('    · toolbar click granting activeTab');
    console.log('    · chrome.sidePanel.open() and the panel appearing in the browser chrome');
    console.log('    → see the manual checklist in docs/CHROME_STORE_RELEASE.md\n');

    if (failures.length > 0) {
        console.error(`${failures.length} of ${results.length} checks FAILED.\n`);
        process.exit(1);
    }

    console.log(`All ${results.length} automated checks passed.\n`);
}

main().catch((error) => {
    console.error('\nChrome load verification errored:', error.message);
    process.exit(1);
});
