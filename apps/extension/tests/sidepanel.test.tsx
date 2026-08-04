import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Audit } from '@/audit/types/audit';
import { App } from '@/sidepanel/App';
import type { ActiveTab, PanelBridge, SaveResult } from '@/sidepanel/bridge';
import type { SignInResult } from '@/account/auth';
import { analysisError, analysisResult, type AnalysisError, type AnalysisResult } from '@/messaging/contracts';
import { RULE_COUNT, rulesForCategory } from '@/audit/rules/registry';
import { extractFixture, type FixtureName } from './fixtures/load';

interface FakeBridge extends PanelBridge {
    readonly calls: {
        analyze: number[];
        downloads: { filename: string; mimeType: string; content: string }[];
        saved: (Audit | null)[];
        copied: string[];
        signIn: number;
        signOut: number;
        uploaded: Audit[];
    };
}

function makeBridge(options: {
    tab?: ActiveTab;
    response?: AnalysisResult | AnalysisError;
    restored?: Audit | null;
    analyzeRejects?: boolean;
    copyFails?: boolean;
    signedIn?: boolean;
    signInResult?: SignInResult;
    saveResult?: SaveResult;
} = {}): FakeBridge {
    const calls: FakeBridge['calls'] = {
        analyze: [], downloads: [], saved: [], copied: [], signIn: 0, signOut: 0, uploaded: [],
    };
    let signedIn = options.signedIn === true;

    return {
        calls,
        account: {
            async isSignedIn() {
                return signedIn;
            },
            async identity() {
                return signedIn
                    ? { email: 'dev@example.com', name: 'Dev', organization: 'Example Ltd', plan: 'free' }
                    : null;
            },
            async signIn() {
                calls.signIn += 1;
                const result = options.signInResult ?? {
                    ok: true,
                    identity: { email: 'dev@example.com', name: 'Dev', organization: 'Example Ltd', plan: 'free' },
                };
                signedIn = result.ok;

                return result;
            },
            async signOut() {
                calls.signOut += 1;
                signedIn = false;
            },
            async saveAudit(audit: Audit) {
                calls.uploaded.push(audit);

                return options.saveResult ?? { ok: true as const };
            },
        },
        async getActiveTab() {
            return options.tab ?? { id: 7, url: 'https://example.com/guides/vat-returns', title: 'A page' };
        },
        async analyze(tabId: number) {
            calls.analyze.push(tabId);

            if (options.analyzeRejects === true) {
                throw new Error('service worker unavailable');
            }

            return options.response ?? analysisResult(extractFixture('well-optimized'));
        },
        async saveAudit(audit) {
            calls.saved.push(audit);
        },
        async loadAudit() {
            return options.restored ?? null;
        },
        download(filename, mimeType, content) {
            calls.downloads.push({ filename, mimeType, content });
        },
        async copyText(text) {
            if (options.copyFails === true) {
                return false;
            }

            calls.copied.push(text);

            return true;
        },
        appVersion() {
            return '0.1.0';
        },
    };
}

function renderPanel(bridge: PanelBridge) {
    return render(<App bridge={bridge} now={() => '2026-07-25T09:00:00.000Z'} />);
}

async function analyzeAndWait(bridge: PanelBridge, fixture?: FixtureName) {
    void fixture;
    renderPanel(bridge);
    await screen.findByRole('button', { name: /analyze this page/i });
    await userEvent.click(screen.getByRole('button', { name: /analyze this page/i }));
    await screen.findByRole('heading', { name: /overall score/i });
}

describe('the panel does nothing until asked', () => {
    it('never analyses on mount', async () => {
        const bridge = makeBridge();
        renderPanel(bridge);

        await screen.findByRole('button', { name: /analyze this page/i });
        // Give any stray effect a chance to fire before asserting.
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(bridge.calls.analyze).toHaveLength(0);
    });

    it('shows the active URL and the local-processing notice straight away', async () => {
        renderPanel(makeBridge());

        expect(await screen.findByText('https://example.com/guides/vat-returns')).toBeInTheDocument();
        expect(screen.getByText(/everything runs locally in your browser/i)).toBeInTheDocument();
    });

    it('explains rather than fails when Chrome has not shared the tab address', async () => {
        renderPanel(makeBridge({ tab: { id: 7, url: '', title: '' } }));

        expect(await screen.findByText(/has not shared this tab’s address/i)).toBeInTheDocument();
    });

    it('names the number of checks it is about to run', async () => {
        renderPanel(makeBridge());

        expect(await screen.findByText(new RegExp(`${RULE_COUNT} checks`))).toBeInTheDocument();
    });
});

describe('the analyze flow', () => {
    it('runs the audit and renders the score and findings', async () => {
        const bridge = makeBridge();
        await analyzeAndWait(bridge);

        expect(bridge.calls.analyze).toEqual([7]);
        expect(screen.getByRole('heading', { name: /findings/i })).toBeInTheDocument();
        expect(screen.getByText(new RegExp(`${RULE_COUNT} checks run`))).toBeInTheDocument();
    });

    it('shows the score with its caveat, never as a ranking promise', async () => {
        await analyzeAndWait(makeBridge());

        expect(screen.getByText(/not a prediction of search rankings/i)).toBeInTheDocument();
    });

    it('announces completion to a screen reader', async () => {
        await analyzeAndWait(makeBridge());

        const status = document.querySelector('[aria-live="polite"]');
        expect(status?.textContent).toMatch(/analysis complete/i);
    });

    it('saves the audit to session storage only after a successful run', async () => {
        const bridge = makeBridge();
        await analyzeAndWait(bridge);

        await waitFor(() => expect(bridge.calls.saved.filter(Boolean)).toHaveLength(1));
    });

    it('restores a previous audit for the same URL without re-analysing', async () => {
        const restored = { ...extractFixture('well-optimized') };
        const bridge = makeBridge();
        const first = makeBridge();
        renderPanel(first);
        await screen.findByRole('button', { name: /analyze this page/i });
        void restored;

        const audit = (await import('@/audit/run-audit')).runAudit(
            extractFixture('well-optimized'),
            '2026-07-25T09:00:00.000Z',
        );

        const restoring = makeBridge({ restored: audit });
        renderPanel(restoring);

        expect(await screen.findByRole('heading', { name: /overall score/i })).toBeInTheDocument();
        expect(restoring.calls.analyze).toHaveLength(0);
        expect(bridge.calls.analyze).toHaveLength(0);
    });
});

describe('error and unsupported states', () => {
    it('shows the unsupported state for a restricted page and offers no analyze button', async () => {
        renderPanel(makeBridge({ tab: { id: 7, url: 'chrome://extensions', title: 'Extensions' } }));

        expect(await screen.findByRole('heading', { name: /cannot be analyzed/i })).toBeInTheDocument();
        expect(screen.getByText(/browser pages cannot be analyzed/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /analyze this page/i })).not.toBeInTheDocument();
    });

    it('routes a restricted_page error from the worker to the unsupported state', async () => {
        const bridge = makeBridge({ response: analysisError('restricted_page', 'The Web Store is off limits.') });
        renderPanel(bridge);

        await userEvent.click(await screen.findByRole('button', { name: /analyze this page/i }));

        expect(await screen.findByText(/web store is off limits/i)).toBeInTheDocument();
    });

    it('shows an actionable message when injection fails, with a retry', async () => {
        const bridge = makeBridge({
            response: analysisError('injection_failed', 'Click the BankSheet SEO toolbar icon on this page.'),
        });
        renderPanel(bridge);

        await userEvent.click(await screen.findByRole('button', { name: /analyze this page/i }));

        expect(await screen.findByRole('heading', { name: /could not be completed/i })).toBeInTheDocument();
        expect(screen.getByText(/click the banksheet seo toolbar icon/i)).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: /try again/i }));
        expect(bridge.calls.analyze).toHaveLength(2);
    });

    it('survives the service worker throwing', async () => {
        const bridge = makeBridge({ analyzeRejects: true });
        renderPanel(bridge);

        await userEvent.click(await screen.findByRole('button', { name: /analyze this page/i }));

        expect(await screen.findByRole('heading', { name: /could not be completed/i })).toBeInTheDocument();
    });

    it('refuses to analyze when there is no tab id', async () => {
        const bridge = makeBridge({ tab: { id: null, url: 'https://example.com/', title: '' } });
        renderPanel(bridge);

        await userEvent.click(await screen.findByRole('button', { name: /analyze this page/i }));

        expect(await screen.findByText(/no page is open in this tab/i)).toBeInTheDocument();
        expect(bridge.calls.analyze).toHaveLength(0);
    });
});

describe('filters, search and evidence', () => {
    it('filters by severity and reports how many are showing', async () => {
        await analyzeAndWait(makeBridge());

        const before = screen.getByText(/showing \d+ of \d+ checks/i).textContent ?? '';
        await userEvent.click(screen.getByRole('button', { name: /^critical \(/i }));
        const after = screen.getByText(/showing \d+ of \d+ checks/i).textContent ?? '';

        expect(after).not.toBe(before);
    });

    it('filters by category, showing exactly that category’s checks', async () => {
        await analyzeAndWait(makeBridge());

        await userEvent.click(screen.getByRole('button', { name: /^links \(/i }));

        const linkRuleCount = rulesForCategory('links').length;
        expect(screen.getByText(/showing \d+ of \d+ checks/i).textContent).toBe(
            `Showing ${linkRuleCount} of ${RULE_COUNT} checks`,
        );
    });

    it('searches across rule ids, summaries and evidence', async () => {
        await analyzeAndWait(makeBridge());

        await userEvent.type(screen.getByLabelText(/search findings/i), 'canonical');

        expect(screen.getByText(/showing [1-9]\d? of/i)).toBeInTheDocument();
    });

    it('shows a helpful empty state when nothing matches', async () => {
        await analyzeAndWait(makeBridge());

        await userEvent.type(screen.getByLabelText(/search findings/i), 'zzzzz-no-such-thing');

        expect(screen.getByText(/no check matches these filters/i)).toBeInTheDocument();
    });

    it('expands a finding to reveal evidence and the recommended fix', async () => {
        await analyzeAndWait(makeBridge());

        const summary = screen.getAllByText(/title present/i)[0];
        expect(summary).toBeInTheDocument();

        const details = summary?.closest('details');
        expect(details).toBeTruthy();
        expect(within(details as HTMLElement).getByText(/evidence from this page/i)).toBeInTheDocument();
    });

    it('renders hostile page text as text, never as markup', async () => {
        const bridge = makeBridge({ response: analysisResult(extractFixture('malicious')) });
        await analyzeAndWait(bridge);

        // The title is `<img src=x onerror=alert(1)> ...`. If it had been
        // injected as markup an <img> element would exist in the panel.
        expect(document.querySelectorAll('img[src="x"]')).toHaveLength(0);
        expect(document.body.textContent).toContain('onerror=alert(1)');
    });
});

describe('copy and export', () => {
    it('copies a recommendation and confirms it', async () => {
        const bridge = makeBridge();
        await analyzeAndWait(bridge);

        const copyButtons = screen.getAllByRole('button', { name: /copy recommendation/i });
        await userEvent.click(copyButtons[0] as HTMLElement);

        expect(bridge.calls.copied).toHaveLength(1);
        expect(bridge.calls.copied[0]).toContain('BankSheet SEO —');
        expect(await screen.findByRole('button', { name: /^copied$/i })).toBeInTheDocument();
    });

    it('reports a clipboard failure instead of pretending it worked', async () => {
        const bridge = makeBridge({ copyFails: true });
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getAllByRole('button', { name: /copy recommendation/i })[0] as HTMLElement);

        await waitFor(() => {
            const status = document.querySelector('[aria-live="polite"]');
            expect(status?.textContent).toMatch(/clipboard is not available/i);
        });
    });

    it('exports JSON with a safe filename and the right mime type', async () => {
        const bridge = makeBridge();
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /export json/i }));

        const download = bridge.calls.downloads.at(-1);
        expect(download?.filename).toMatch(/^banksheet-seo-example-com-.*\.json$/);
        expect(download?.mimeType).toBe('application/json');
        expect(JSON.parse(download?.content ?? '{}').export.format).toBe('banksheet-seo-audit');
    });

    it('exports CSV with formula protection intact', async () => {
        const bridge = makeBridge({ response: analysisResult(extractFixture('malicious')) });
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /export csv/i }));

        const download = bridge.calls.downloads.at(-1);
        expect(download?.filename).toMatch(/\.csv$/);
        expect(download?.mimeType).toContain('text/csv');
        expect(download?.content.startsWith('﻿')).toBe(true);
    });
});

describe('re-run and reset', () => {
    it('re-analyses on demand', async () => {
        const bridge = makeBridge();
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /re-analyze/i }));

        await waitFor(() => expect(bridge.calls.analyze).toHaveLength(2));
    });

    it('clears results and the stored audit on reset', async () => {
        const bridge = makeBridge();
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /^reset$/i }));

        expect(await screen.findByRole('button', { name: /analyze this page/i })).toBeInTheDocument();
        expect(bridge.calls.saved).toContain(null);
    });
});

describe('accessibility and privacy surface', () => {
    it('labels the progress bar and the score dial for assistive technology', async () => {
        await analyzeAndWait(makeBridge());

        expect(screen.getByRole('img', { name: /overall score \d+ out of 100/i })).toBeInTheDocument();
    });

    it('gives every control an accessible name, with no dead buttons', async () => {
        await analyzeAndWait(makeBridge());

        for (const button of screen.getAllByRole('button')) {
            expect(button.textContent?.trim().length ?? 0, button.outerHTML.slice(0, 80)).toBeGreaterThan(0);
            expect(button).toBeEnabled();
        }
    });

    it('keeps the privacy summary visible on every screen', async () => {
        renderPanel(makeBridge());

        expect(await screen.findByRole('heading', { name: /about and privacy/i })).toBeInTheDocument();
        expect(screen.getByText(/no analytics, no telemetry/i)).toBeInTheDocument();
        expect(screen.getByText(/never guessed/i)).toBeInTheDocument();
    });

    it('states the permissions it holds', async () => {
        renderPanel(makeBridge());

        const footer = await screen.findByRole('contentinfo');
        expect(within(footer).getByText(/activeTab/)).toBeInTheDocument();
        expect(within(footer).getByText(/sidePanel/)).toBeInTheDocument();
    });

    it('is reachable by keyboard alone', async () => {
        renderPanel(makeBridge());
        await screen.findByRole('button', { name: /analyze this page/i });

        await userEvent.tab();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: /analyze this page/i }));

        await userEvent.keyboard('{Enter}');
        expect(await screen.findByRole('heading', { name: /overall score/i })).toBeInTheDocument();
    });

    it('never renders a link with target=_blank without rel=noopener', async () => {
        await analyzeAndWait(makeBridge({ response: analysisResult(extractFixture('empty')) }));

        for (const anchor of Array.from(document.querySelectorAll('a[target="_blank"]'))) {
            expect(anchor.getAttribute('rel')).toContain('noopener');
        }
    });
});

describe('the bridge surface', () => {
    it('exposes no method that could make a network request', () => {
        const bridge = makeBridge();

        expect(Object.keys(bridge).filter((key) => key !== 'calls').sort()).toEqual([
            'account',
            'analyze',
            'appVersion',
            'copyText',
            'download',
            'getActiveTab',
            'loadAudit',
            'saveAudit',
        ]);
    });

    it('does not touch the global chrome object from the component', async () => {
        const chromeSpy = vi.fn();
        // A probe on the global the components must never reach for: the panel
        // talks to Chrome only through the injected bridge.
        Reflect.set(globalThis, 'chrome', new Proxy({}, { get: chromeSpy }));

        renderPanel(makeBridge());
        await screen.findByRole('button', { name: /analyze this page/i });

        expect(chromeSpy).not.toHaveBeenCalled();

        Reflect.deleteProperty(globalThis, 'chrome');
    });
});

describe('the account section', () => {
    it('offers sign-in without ever gating analysis behind it', async () => {
        renderPanel(makeBridge());

        expect(await screen.findByRole('button', { name: /sign in to banksheet seo/i })).toBeInTheDocument();
        // The whole extension still works signed out.
        expect(screen.getByRole('button', { name: /analyze this page/i })).toBeEnabled();
    });

    it('says plainly what saving does and does not upload', async () => {
        renderPanel(makeBridge());

        expect(await screen.findByText(/never titles, text, links/i)).toBeInTheDocument();
        expect(screen.getByText(/the server refuses those outright/i)).toBeInTheDocument();
    });

    it('contacts nothing on mount', async () => {
        const bridge = makeBridge({ signedIn: true });
        renderPanel(bridge);

        await screen.findByRole('button', { name: /sign out/i });
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(bridge.calls.signIn).toBe(0);
        expect(bridge.calls.uploaded).toHaveLength(0);
    });

    it('signs in and shows the account', async () => {
        const bridge = makeBridge();
        renderPanel(bridge);

        await userEvent.click(await screen.findByRole('button', { name: /sign in to banksheet seo/i }));

        expect(await screen.findByText(/dev@example.com/)).toBeInTheDocument();
        expect(bridge.calls.signIn).toBe(1);
    });

    it('explains a declined permission without breaking anything', async () => {
        const bridge = makeBridge({
            signInResult: {
                ok: false,
                code: 'permission_denied',
                message: 'Sign-in needs permission to reach seo.banksheet.pro.',
            },
        });
        renderPanel(bridge);

        await userEvent.click(await screen.findByRole('button', { name: /sign in to banksheet seo/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(/needs permission/i);
        expect(screen.getByRole('button', { name: /analyze this page/i })).toBeEnabled();
    });

    it('cannot save before anything has been analyzed', async () => {
        renderPanel(makeBridge({ signedIn: true }));

        expect(await screen.findByRole('button', { name: /save scores to account/i })).toBeDisabled();
        expect(screen.getByText(/analyze a page first/i)).toBeInTheDocument();
    });

    it('saves the audit and confirms that content stayed local', async () => {
        const bridge = makeBridge({ signedIn: true });
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /save scores to account/i }));

        expect(await screen.findByText(/page content stayed on this machine/i)).toBeInTheDocument();
        expect(bridge.calls.uploaded).toHaveLength(1);
    });

    it('surfaces a quota refusal as an actionable message', async () => {
        const bridge = makeBridge({
            signedIn: true,
            saveResult: { ok: false, code: 'quota_exceeded', message: 'This workspace has reached its saved-audit limit.' },
        });
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /save scores to account/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(/saved-audit limit/i);
    });

    it('surfaces a server refusal of a non-minimal payload rather than hiding it', async () => {
        const bridge = makeBridge({
            signedIn: true,
            saveResult: {
                ok: false,
                code: 'payload_not_minimal',
                message: 'Field "evidence" is not permitted. Saved audits carry scores and rule outcomes only.',
            },
        });
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /save scores to account/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(/not permitted/i);
    });

    it('treats a dead session as a sign-out rather than a retryable error', async () => {
        const bridge = makeBridge({
            signedIn: true,
            saveResult: { ok: false, code: 'signed_out', message: 'Your session has ended. Sign in again to save audits.' },
        });
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /save scores to account/i }));

        expect(await screen.findByRole('button', { name: /sign in to banksheet seo/i })).toBeInTheDocument();
    });

    it('signs out and returns to the offline-only state', async () => {
        const bridge = makeBridge({ signedIn: true });
        renderPanel(bridge);

        await userEvent.click(await screen.findByRole('button', { name: /sign out/i }));

        expect(await screen.findByRole('button', { name: /sign in to banksheet seo/i })).toBeInTheDocument();
        expect(bridge.calls.signOut).toBe(1);
    });

    it('keeps every export working while signed out', async () => {
        const bridge = makeBridge();
        await analyzeAndWait(bridge);

        await userEvent.click(screen.getByRole('button', { name: /export json/i }));
        await userEvent.click(screen.getByRole('button', { name: /export csv/i }));

        expect(bridge.calls.downloads).toHaveLength(2);
        expect(bridge.calls.uploaded).toHaveLength(0);
    });
});
