/**
 * Sign-in and save-to-account.
 *
 * The design constraint that shapes this component: **the extension must be
 * completely usable without an account.** Signing in is presented as an
 * optional extra, never as a gate, and every state here is reachable without it.
 * If this section were removed entirely, analysis, findings and both exports
 * would still work exactly as before.
 */
import type { AccountIdentity } from '@/account/auth';

export type SaveState =
    | { readonly kind: 'idle' }
    | { readonly kind: 'saving' }
    | { readonly kind: 'saved' }
    | { readonly kind: 'error'; readonly message: string };

interface AccountPanelProps {
    readonly signedIn: boolean;
    readonly identity: AccountIdentity | null;
    readonly busy: boolean;
    readonly signInError: string | null;
    readonly canSave: boolean;
    readonly saveState: SaveState;
    readonly onSignIn: () => void;
    readonly onSignOut: () => void;
    readonly onSave: () => void;
}

export function AccountPanel({
    signedIn,
    identity,
    busy,
    signInError,
    canSave,
    saveState,
    onSignIn,
    onSignOut,
    onSave,
}: AccountPanelProps): React.JSX.Element {
    return (
        <section className="card" aria-labelledby="account-heading">
            <h2 className="card__title" id="account-heading">
                Account
            </h2>

            {!signedIn && (
                <>
                    <p className="muted">
                        Optional. Sign in to keep a history of scores for a page and see whether your changes helped.
                        Analysis, findings and exports all work without an account.
                    </p>
                    <p className="muted" style={{ marginTop: '8px' }}>
                        Saving uploads scores and which checks passed — never titles, text, links or any other page
                        content. The server refuses those outright.
                    </p>

                    {signInError !== null && (
                        <p className="status-line" role="alert" style={{ marginTop: '8px', color: 'var(--critical)' }}>
                            {signInError}
                        </p>
                    )}

                    <button
                        type="button"
                        className="button button--secondary"
                        style={{ marginTop: '10px', width: '100%' }}
                        onClick={onSignIn}
                        disabled={busy}
                    >
                        {busy ? 'Opening sign-in…' : 'Sign in to BankSheet SEO'}
                    </button>
                </>
            )}

            {signedIn && (
                <>
                    <p className="muted">
                        Signed in{identity?.email ? ` as ${identity.email}` : ''}
                        {identity?.organization ? ` · ${identity.organization}` : ''}
                    </p>

                    <div className="button-row" style={{ marginTop: '10px' }}>
                        <button
                            type="button"
                            className="button button--secondary"
                            onClick={onSave}
                            disabled={!canSave || saveState.kind === 'saving'}
                        >
                            {saveState.kind === 'saving'
                                ? 'Saving…'
                                : saveState.kind === 'saved'
                                  ? 'Saved'
                                  : 'Save scores to account'}
                        </button>
                        <button type="button" className="button button--secondary" onClick={onSignOut} disabled={busy}>
                            Sign out
                        </button>
                    </div>

                    {!canSave && (
                        <p className="muted" style={{ marginTop: '8px' }}>
                            Analyze a page first — there is nothing to save yet.
                        </p>
                    )}

                    {saveState.kind === 'error' && (
                        <p className="status-line" role="alert" style={{ marginTop: '8px', color: 'var(--critical)' }}>
                            {saveState.message}
                        </p>
                    )}

                    {saveState.kind === 'saved' && (
                        <p className="status-line" style={{ marginTop: '8px' }}>
                            Scores saved. Page content stayed on this machine.
                        </p>
                    )}
                </>
            )}
        </section>
    );
}
