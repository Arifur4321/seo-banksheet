/**
 * The side panel.
 *
 * One explicit state machine, because the alternative — a handful of booleans —
 * is how a panel ends up showing a spinner and an error at the same time.
 *
 *   loading → ready ─┬─► analyzing ─┬─► results ──► (re-run) ──► analyzing
 *                    │              └─► error ──► (retry) ────► analyzing
 *                    └─► unsupported
 *
 * The rule that matters most: **nothing is read from the page until the user
 * presses Analyze.** Mounting the panel queries the active tab for its address
 * and restores any audit from this browser session. It does not inject
 * anything, and there is a test asserting exactly that.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Audit, AuditFinding } from '@/audit/types/audit';
import { RULESET_VERSION } from '@/audit/types/audit';
import { RULE_COUNT } from '@/audit/rules/registry';
import { SCORING_VERSION } from '@/audit/scoring/weights';
import { runAudit } from '@/audit/run-audit';
import { auditToCsv, CSV_MIME } from '@/exports/csv';
import { auditToJson, JSON_MIME } from '@/exports/json';
import { auditFilename } from '@/exports/filename';
import { isRestrictedUrl, restrictionReason } from '@/shared/url';
import type { AccountIdentity, SignInResult } from '@/account/auth';
import type { ActiveTab, PanelBridge } from './bridge';
import { ScorePanel } from './components/ScorePanel';
import { FindingList } from './components/FindingList';
import { AboutSection } from './components/AboutSection';
import { AccountPanel, type SaveState } from './components/AccountPanel';

type PanelState =
    | { readonly kind: 'loading' }
    | { readonly kind: 'ready' }
    | { readonly kind: 'unsupported'; readonly reason: string }
    | { readonly kind: 'analyzing'; readonly stage: string; readonly percent: number }
    | { readonly kind: 'results'; readonly audit: Audit }
    | { readonly kind: 'error'; readonly message: string };

interface AppProps {
    readonly bridge: PanelBridge;
    /** Injected in tests so audit output stays byte-stable. */
    readonly now?: () => string;
}

function recommendationText(finding: AuditFinding): string {
    const lines = [
        `BankSheet SEO — ${finding.summary}`,
        `Rule: ${finding.ruleId} (${finding.severity}, ${finding.status})`,
        '',
        finding.explanation,
    ];

    if (finding.recommendation) {
        lines.push('', `Fix: ${finding.recommendation.summary}`);

        if (finding.recommendation.detail) {
            lines.push(finding.recommendation.detail);
        }

        if (finding.recommendation.reference) {
            lines.push(`Reference: ${finding.recommendation.reference}`);
        }
    }

    if (finding.evidence.length > 0) {
        lines.push('', 'Evidence:');

        for (const item of finding.evidence) {
            lines.push(`- ${item.label}: ${item.value}`);
        }
    }

    return lines.join('\n');
}

export function App({ bridge, now = () => new Date().toISOString() }: AppProps): React.JSX.Element {
    const [state, setState] = useState<PanelState>({ kind: 'loading' });
    const [tab, setTab] = useState<ActiveTab | null>(null);
    const [copiedRuleId, setCopiedRuleId] = useState<string | null>(null);
    const [statusMessage, setStatusMessage] = useState('');
    const [signedIn, setSignedIn] = useState(false);
    const [identity, setIdentity] = useState<AccountIdentity | null>(null);
    const [accountBusy, setAccountBusy] = useState(false);
    const [signInError, setSignInError] = useState<string | null>(null);
    const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });
    const mounted = useRef(true);

    useEffect(() => {
        mounted.current = true;

        return () => {
            mounted.current = false;
        };
    }, []);

    // Mount: read the tab address and restore this session's audit. No page is
    // touched here — no injection, no extraction, no analysis.
    useEffect(() => {
        let cancelled = false;

        const load = async (): Promise<void> => {
            let activeTab: ActiveTab = { id: null, url: '', title: '' };

            try {
                activeTab = await bridge.getActiveTab();
            } catch {
                // Fall through to the unsupported state below.
            }

            let restored: Audit | null = null;

            try {
                restored = await bridge.loadAudit();
            } catch {
                restored = null;
            }

            if (cancelled) {
                return;
            }

            setTab(activeTab);

            if (restored && restored.page.url === activeTab.url && activeTab.url !== '') {
                setState({ kind: 'results', audit: restored });

                return;
            }

            if (activeTab.url !== '' && isRestrictedUrl(activeTab.url)) {
                setState({ kind: 'unsupported', reason: restrictionReason(activeTab.url) });

                return;
            }

            setState({ kind: 'ready' });
        };

        void load();

        return () => {
            cancelled = true;
        };
    }, [bridge]);

    const analyze = useCallback(async (): Promise<void> => {
        const activeTab = tab;

        if (!activeTab || activeTab.id === null) {
            setState({
                kind: 'error',
                message: 'No page is open in this tab. Open a website and try again.',
            });

            return;
        }

        setStatusMessage('Analysis started.');
        setState({ kind: 'analyzing', stage: 'Reading the page', percent: 15 });

        const response = await bridge.analyze(activeTab.id).catch(() => null);

        if (!mounted.current) {
            return;
        }

        if (response === null) {
            setState({
                kind: 'error',
                message: 'The extension could not reach the page. Reload it and try again.',
            });
            setStatusMessage('Analysis failed.');

            return;
        }

        if (response.type === 'ANALYSIS_ERROR') {
            if (response.code === 'restricted_page') {
                setState({ kind: 'unsupported', reason: response.message });
            } else {
                setState({ kind: 'error', message: response.message });
            }

            setStatusMessage('Analysis could not be completed.');

            return;
        }

        setState({ kind: 'analyzing', stage: 'Running checks', percent: 65 });

        // Rules and scoring run here, in the panel, on the extracted snapshot.
        const audit = runAudit(response.extraction, now());

        setState({ kind: 'results', audit });
        setStatusMessage(
            `Analysis complete. Overall score ${audit.score.overall} out of 100, from ${audit.findings.length} checks.`,
        );

        await bridge.saveAudit(audit).catch(() => undefined);
    }, [bridge, now, tab]);

    const reset = useCallback(async (): Promise<void> => {
        await bridge.saveAudit(null).catch(() => undefined);
        setCopiedRuleId(null);
        setStatusMessage('Results cleared.');

        if (tab && tab.url !== '' && isRestrictedUrl(tab.url)) {
            setState({ kind: 'unsupported', reason: restrictionReason(tab.url) });

            return;
        }

        setState({ kind: 'ready' });
    }, [bridge, tab]);

    // Mount: read the stored account state. No network call — a cached identity
    // is enough to render, and nothing is contacted until the user acts.
    useEffect(() => {
        let cancelled = false;

        const load = async (): Promise<void> => {
            const [isSignedIn, stored] = await Promise.all([
                bridge.account.isSignedIn().catch(() => false),
                bridge.account.identity().catch(() => null),
            ]);

            if (!cancelled) {
                setSignedIn(isSignedIn);
                setIdentity(stored);
            }
        };

        void load();

        return () => {
            cancelled = true;
        };
    }, [bridge]);

    const signIn = useCallback(async (): Promise<void> => {
        setAccountBusy(true);
        setSignInError(null);

        const result: SignInResult = await bridge.account
            .signIn()
            .catch(() => ({ ok: false, message: 'Sign-in could not be completed.' }));

        if (!mounted.current) {
            return;
        }

        setAccountBusy(false);

        if (result.ok) {
            setSignedIn(true);
            setIdentity(result.identity ?? null);
            setStatusMessage('Signed in.');

            return;
        }

        setSignInError(result.message ?? 'Sign-in could not be completed.');
        setStatusMessage('Sign-in failed.');
    }, [bridge]);

    const signOut = useCallback(async (): Promise<void> => {
        setAccountBusy(true);
        await bridge.account.signOut().catch(() => undefined);

        if (!mounted.current) {
            return;
        }

        setAccountBusy(false);
        setSignedIn(false);
        setIdentity(null);
        setSaveState({ kind: 'idle' });
        setStatusMessage('Signed out.');
    }, [bridge]);

    const audit = state.kind === 'results' ? state.audit : null;

    const saveToAccount = useCallback(async (): Promise<void> => {
        if (audit === null) {
            return;
        }

        setSaveState({ kind: 'saving' });

        const result = await bridge.account
            .saveAudit(audit)
            .catch(() => ({ ok: false as const, code: 'unknown', message: 'The audit could not be saved.' }));

        if (!mounted.current) {
            return;
        }

        if (result.ok) {
            setSaveState({ kind: 'saved' });
            setStatusMessage('Scores saved to your account. No page content was uploaded.');

            return;
        }

        // A dead session is not an error to retry — it is a sign-out.
        if (result.code === 'signed_out') {
            setSignedIn(false);
            setIdentity(null);
        }

        setSaveState({ kind: 'error', message: result.message });
        setStatusMessage('The audit could not be saved.');
    }, [audit, bridge]);

    const exportJson = useCallback(() => {
        if (!audit) {
            return;
        }

        bridge.download(
            auditFilename(audit.page.url, audit.page.analyzedAt, 'json'),
            JSON_MIME,
            auditToJson(audit, { appVersion: bridge.appVersion() }),
        );
        setStatusMessage('JSON export downloaded.');
    }, [audit, bridge]);

    const exportCsv = useCallback(() => {
        if (!audit) {
            return;
        }

        bridge.download(auditFilename(audit.page.url, audit.page.analyzedAt, 'csv'), CSV_MIME, auditToCsv(audit));
        setStatusMessage('CSV export downloaded.');
    }, [audit, bridge]);

    const copyRecommendation = useCallback(
        async (finding: AuditFinding): Promise<void> => {
            const ok = await bridge.copyText(recommendationText(finding));

            setCopiedRuleId(ok ? finding.ruleId : null);
            setStatusMessage(ok ? 'Recommendation copied to the clipboard.' : 'The clipboard is not available.');
        },
        [bridge],
    );

    const displayUrl = useMemo(() => {
        if (!tab) {
            return '';
        }

        return tab.url !== '' ? tab.url : '';
    }, [tab]);

    return (
        <div className="panel">
            <header className="header">
                <img className="header__mark" src="icons/icon-48.png" alt="" width={32} height={32} />
                <div className="header__text">
                    <h1 className="header__title">BankSheet SEO</h1>
                    <p className="header__subtitle">Page analyzer</p>
                </div>
            </header>

            <p className="notice">
                <span className="notice__icon" aria-hidden="true">
                    ●
                </span>
                <span>
                    Everything runs locally in your browser. This page is never uploaded, and nothing is analyzed until
                    you press Analyze.
                </span>
            </p>

            {/* Every state change is announced once, politely. */}
            <p className="visually-hidden" role="status" aria-live="polite">
                {statusMessage}
            </p>

            <main className="main">
                <section className="card" aria-labelledby="page-heading">
                    <h2 className="card__title" id="page-heading">
                        Active page
                    </h2>
                    {displayUrl !== '' ? (
                        <p className="url">{displayUrl}</p>
                    ) : (
                        <p className="muted">
                            Chrome has not shared this tab’s address with the extension. Click the BankSheet SEO icon in
                            the toolbar while the page is open, and it will appear here.
                        </p>
                    )}
                </section>

                {state.kind === 'loading' && (
                    <section className="card">
                        <p className="muted">Loading…</p>
                    </section>
                )}

                {state.kind === 'ready' && (
                    <section className="card state">
                        <h2 className="state__heading">Ready when you are</h2>
                        <p className="muted">
                            No page has been analyzed yet in this panel. Press the button below to read the page as it
                            is currently rendered and run {RULE_COUNT} checks against it.
                        </p>
                        <button type="button" className="button button--primary" onClick={() => void analyze()}>
                            Analyze this page
                        </button>
                    </section>
                )}

                {state.kind === 'unsupported' && (
                    <section className="card state state--unsupported" aria-labelledby="unsupported-heading">
                        <h2 className="state__heading" id="unsupported-heading">
                            This page cannot be analyzed
                        </h2>
                        <p className="muted">{state.reason}</p>
                    </section>
                )}

                {state.kind === 'analyzing' && (
                    <section className="card progress" aria-labelledby="progress-heading">
                        <h2 className="state__heading" id="progress-heading">
                            {state.stage}…
                        </h2>
                        <div
                            className="progress__track"
                            role="progressbar"
                            aria-valuenow={state.percent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label="Analysis progress"
                        >
                            <div className="progress__bar" style={{ width: `${state.percent}%` }} />
                        </div>
                        <p className="muted">Reading the rendered page on this machine. Nothing is being uploaded.</p>
                    </section>
                )}

                {state.kind === 'error' && (
                    <section className="card state state--error" aria-labelledby="error-heading">
                        <h2 className="state__heading" id="error-heading">
                            Analysis could not be completed
                        </h2>
                        <p className="muted">{state.message}</p>
                        <button type="button" className="button button--secondary" onClick={() => void analyze()}>
                            Try again
                        </button>
                    </section>
                )}

                {state.kind === 'results' && (
                    <>
                        <div className="button-row">
                            <button type="button" className="button button--secondary" onClick={() => void analyze()}>
                                Re-analyze
                            </button>
                            <button type="button" className="button button--secondary" onClick={exportJson}>
                                Export JSON
                            </button>
                            <button type="button" className="button button--secondary" onClick={exportCsv}>
                                Export CSV
                            </button>
                            <button type="button" className="button button--secondary" onClick={() => void reset()}>
                                Reset
                            </button>
                        </div>

                        <ScorePanel score={state.audit.score} />

                        <FindingList
                            findings={state.audit.findings}
                            onCopy={(finding) => void copyRecommendation(finding)}
                            copiedRuleId={copiedRuleId}
                        />
                    </>
                )}

                {/* Last, and never in the way: the extension is fully usable
                    without an account, so this must not read as a gate. */}
                <AccountPanel
                    signedIn={signedIn}
                    identity={identity}
                    busy={accountBusy}
                    signInError={signInError}
                    canSave={audit !== null}
                    saveState={saveState}
                    onSignIn={() => void signIn()}
                    onSignOut={() => void signOut()}
                    onSave={() => void saveToAccount()}
                />
            </main>

            <AboutSection
                appVersion={bridge.appVersion()}
                rulesetVersion={RULESET_VERSION}
                scoringVersion={SCORING_VERSION}
                ruleCount={RULE_COUNT}
            />
        </div>
    );
}
