/**
 * The panel's only door to the browser.
 *
 * Every Chrome API call the UI needs is behind this interface, for two reasons.
 * First, the components stay testable in jsdom against a plain object instead
 * of a hand-rolled global `chrome` mock threaded through every test. Second —
 * and more useful — the entire surface the extension touches is visible on one
 * screen, so "does this thing phone home?" is answerable by reading one file
 * rather than auditing a component tree.
 *
 * There is no network method here, and there is nowhere else in the panel that
 * a request could be made from.
 */
import type { Audit } from '@/audit/types/audit';
import { analysisError, analyzeRequest, isAnalysisResult, type AnalysisError, type AnalysisResult } from '@/messaging/contracts';
import { AccountService, type AccountIdentity, type SignInResult } from '@/account/auth';

export interface ActiveTab {
    readonly id: number | null;
    /** '' when Chrome has not granted visibility of this tab's address. */
    readonly url: string;
    readonly title: string;
}

/**
 * The account surface, kept behind its own interface so the panel can be tested
 * without a server and so the reachable API stays enumerable on one screen.
 */
export interface AccountBridge {
    isSignedIn(): Promise<boolean>;
    identity(): Promise<AccountIdentity | null>;
    signIn(): Promise<SignInResult>;
    signOut(): Promise<void>;
    saveAudit(audit: Audit): Promise<SaveResult>;
}

export type SaveResult = { readonly ok: true } | { readonly ok: false; readonly code: string; readonly message: string };

export interface PanelBridge {
    readonly account: AccountBridge;
    getActiveTab(): Promise<ActiveTab>;
    analyze(tabId: number): Promise<AnalysisResult | AnalysisError>;
    /** Session-scoped, in memory only. Never written to disk. */
    saveAudit(audit: Audit | null): Promise<void>;
    loadAudit(): Promise<Audit | null>;
    download(filename: string, mimeType: string, content: string): void;
    copyText(text: string): Promise<boolean>;
    appVersion(): string;
}

const AUDIT_KEY = 'lastAudit';

function hasChrome(): boolean {
    return typeof chrome !== 'undefined' && typeof chrome.runtime !== 'undefined';
}

export function createChromeBridge(): PanelBridge {
    const appVersion = hasChrome() ? (chrome.runtime.getManifest().version ?? '0.0.0') : '0.0.0';
    const account = new AccountService(appVersion);

    return {
        account: {
            isSignedIn: () => account.isSignedIn(),
            identity: () => account.storedIdentity(),
            signIn: () => account.signIn(),
            signOut: () => account.signOut(),
            async saveAudit(audit: Audit) {
                const result = await account.saveAudit(audit);

                return result.ok ? { ok: true as const } : { ok: false as const, code: result.code, message: result.message };
            },
        },

        async getActiveTab(): Promise<ActiveTab> {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

            return {
                id: tab?.id ?? null,
                // `url` is undefined unless activeTab has been granted for this
                // tab. Empty string means "not visible", never "no page".
                url: tab?.url ?? '',
                title: tab?.title ?? '',
            };
        },

        async analyze(tabId: number): Promise<AnalysisResult | AnalysisError> {
            const response: unknown = await chrome.runtime.sendMessage(analyzeRequest(tabId));

            if (isAnalysisResult(response)) {
                return response;
            }

            if (
                typeof response === 'object' &&
                response !== null &&
                (response as AnalysisError).type === 'ANALYSIS_ERROR'
            ) {
                return response as AnalysisError;
            }

            return analysisError('unknown', 'The extension did not respond. Reload the page and try again.');
        },

        async saveAudit(audit: Audit | null): Promise<void> {
            // storage.session is memory-backed and cleared when Chrome closes.
            // Page-derived content never reaches the disk.
            if (audit === null) {
                await chrome.storage.session.remove(AUDIT_KEY);

                return;
            }

            await chrome.storage.session.set({ [AUDIT_KEY]: audit });
        },

        async loadAudit(): Promise<Audit | null> {
            const stored = await chrome.storage.session.get(AUDIT_KEY);
            const value = stored[AUDIT_KEY] as Audit | undefined;

            return value ?? null;
        },

        download(filename: string, mimeType: string, content: string): void {
            // A Blob URL, not a data: URL: data: URLs are size-limited and are
            // blocked for top-level navigation, and this keeps the payload out
            // of the URL entirely.
            const blob = new Blob([content], { type: mimeType });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');

            anchor.href = url;
            anchor.download = filename;
            anchor.rel = 'noopener';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();

            // Revoke on the next task so the download has started reading.
            setTimeout(() => URL.revokeObjectURL(url), 0);
        },

        async copyText(text: string): Promise<boolean> {
            try {
                await navigator.clipboard.writeText(text);

                return true;
            } catch {
                return false;
            }
        },

        appVersion(): string {
            return hasChrome() ? (chrome.runtime.getManifest().version ?? '0.0.0') : '0.0.0';
        },
    };
}
