/**
 * Sign-in, token storage and refresh.
 *
 * The flow, end to end:
 *   1. The user presses Sign in. Chrome asks for the host permission — not
 *      before, so an extension that is never signed into never gains it.
 *   2. A PKCE verifier and a state value are generated locally.
 *   3. `chrome.identity.launchWebAuthFlow` opens the consent page in a window
 *      Chrome controls. The extension cannot read that window; it only receives
 *      the final redirect URL. The password is never near this code.
 *   4. The returned state is compared with the one we sent, and the code is
 *      exchanged for tokens using the verifier.
 *
 * Token storage is split deliberately. The refresh token goes to
 * `chrome.storage.local` so a session survives a browser restart — that is what
 * makes this usable. The access token lives in `chrome.storage.session`, in
 * memory, because it is short-lived and there is no reason to write it to disk.
 * Page data continues to go nowhere near either.
 */
import type { Audit } from '@/audit/types/audit';
import { HOST_PERMISSION, OAUTH_AUTHORIZE_URL, OAUTH_CLIENT_ID, SCOPES } from './config';
import { createPkcePair } from './pkce';
import { apiRequest, tokenRequest, type ApiResult } from './api';
import { buildUploadPayload } from './payload';

const REFRESH_KEY = 'account.refreshToken';
const ACCOUNT_KEY = 'account.identity';
const ACCESS_KEY = 'account.accessToken';
const ACCESS_EXPIRY_KEY = 'account.accessTokenExpiresAt';

export interface AccountIdentity {
    readonly email: string;
    readonly name: string;
    readonly organization: string | null;
    readonly plan: string | null;
}

export interface SignInResult {
    readonly ok: boolean;
    readonly code?: string;
    readonly message?: string;
    readonly identity?: AccountIdentity;
}

interface TokenResponse {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
}

/** Narrow the token endpoint's response before trusting any of it. */
function readTokens(data: Record<string, unknown>): { access: string; refresh: string; expiresIn: number } | null {
    const body = data as TokenResponse;

    if (typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string') {
        return null;
    }

    const expiresIn = typeof body.expires_in === 'number' && Number.isFinite(body.expires_in) ? body.expires_in : 1800;

    return { access: body.access_token, refresh: body.refresh_token, expiresIn };
}

export class AccountService {
    constructor(private readonly appVersion: string) {}

    /** Ask for the host permission only when the user actually signs in. */
    async requestHostPermission(): Promise<boolean> {
        try {
            return await chrome.permissions.request({ origins: [HOST_PERMISSION] });
        } catch {
            return false;
        }
    }

    async hasHostPermission(): Promise<boolean> {
        try {
            return await chrome.permissions.contains({ origins: [HOST_PERMISSION] });
        } catch {
            return false;
        }
    }

    async signIn(): Promise<SignInResult> {
        if (!(await this.hasHostPermission()) && !(await this.requestHostPermission())) {
            return {
                ok: false,
                code: 'permission_denied',
                message: 'Sign-in needs permission to reach seo.banksheet.pro. Nothing else changes if you decline — local analysis keeps working.',
            };
        }

        const { verifier, challenge, state } = await createPkcePair();
        const redirectUri = chrome.identity.getRedirectURL();

        const authorizeUrl = new URL(OAUTH_AUTHORIZE_URL);
        authorizeUrl.searchParams.set('response_type', 'code');
        authorizeUrl.searchParams.set('client_id', OAUTH_CLIENT_ID);
        authorizeUrl.searchParams.set('redirect_uri', redirectUri);
        authorizeUrl.searchParams.set('scope', SCOPES.join(' '));
        authorizeUrl.searchParams.set('state', state);
        authorizeUrl.searchParams.set('code_challenge', challenge);
        authorizeUrl.searchParams.set('code_challenge_method', 'S256');

        let redirect: string | undefined;

        try {
            redirect = await chrome.identity.launchWebAuthFlow({ url: authorizeUrl.toString(), interactive: true });
        } catch {
            return { ok: false, code: 'cancelled', message: 'Sign-in was cancelled.' };
        }

        if (redirect === undefined) {
            return { ok: false, code: 'cancelled', message: 'Sign-in was cancelled.' };
        }

        const returned = new URL(redirect);
        const error = returned.searchParams.get('error');

        if (error !== null) {
            return {
                ok: false,
                code: error,
                message: returned.searchParams.get('error_description') ?? 'Access was not granted.',
            };
        }

        // A response whose state does not match ours belongs to a flow we did
        // not start, and is discarded without being used.
        if (returned.searchParams.get('state') !== state) {
            return { ok: false, code: 'state_mismatch', message: 'The sign-in response did not match this request and was discarded.' };
        }

        const code = returned.searchParams.get('code');

        if (code === null) {
            return { ok: false, code: 'no_code', message: 'The sign-in response was incomplete.' };
        }

        const exchanged = await tokenRequest(
            {
                grant_type: 'authorization_code',
                client_id: OAUTH_CLIENT_ID,
                code,
                code_verifier: verifier,
                redirect_uri: redirectUri,
            },
            this.appVersion,
        );

        if (!exchanged.ok) {
            return { ok: false, code: exchanged.code, message: exchanged.message };
        }

        const tokens = readTokens(exchanged.data);

        if (tokens === null) {
            return { ok: false, code: 'bad_response', message: 'The sign-in response was not understood.' };
        }

        await this.persistTokens(tokens.access, tokens.refresh, tokens.expiresIn);

        const identity = await this.loadIdentity();

        return { ok: true, identity: identity ?? undefined };
    }

    async signOut(): Promise<void> {
        const refresh = await this.storedRefreshToken();

        if (refresh !== null) {
            // Best effort: a network failure must not leave the panel stuck in
            // a signed-in state it cannot escape.
            await apiRequest({
                method: 'POST',
                path: '/oauth/revoke',
                body: { token: refresh },
                appVersion: this.appVersion,
            }).catch(() => undefined);
        }

        await chrome.storage.local.remove([REFRESH_KEY, ACCOUNT_KEY]);
        await chrome.storage.session.remove([ACCESS_KEY, ACCESS_EXPIRY_KEY]);
    }

    async isSignedIn(): Promise<boolean> {
        return (await this.storedRefreshToken()) !== null;
    }

    async storedIdentity(): Promise<AccountIdentity | null> {
        const stored = await chrome.storage.local.get(ACCOUNT_KEY);

        return (stored[ACCOUNT_KEY] as AccountIdentity | undefined) ?? null;
    }

    /**
     * A usable access token, refreshing it first if necessary.
     *
     * Returns null when the session is genuinely over, which the panel treats
     * as "signed out" rather than as an error to retry.
     */
    async accessToken(): Promise<string | null> {
        const session = await chrome.storage.session.get([ACCESS_KEY, ACCESS_EXPIRY_KEY]);
        const token = session[ACCESS_KEY] as string | undefined;
        const expiresAt = session[ACCESS_EXPIRY_KEY] as number | undefined;

        // 30 seconds of slack, so a token does not expire mid-request.
        if (typeof token === 'string' && typeof expiresAt === 'number' && expiresAt - 30_000 > this.now()) {
            return token;
        }

        return this.refreshAccessToken();
    }

    private async refreshAccessToken(): Promise<string | null> {
        const refresh = await this.storedRefreshToken();

        if (refresh === null) {
            return null;
        }

        const response = await tokenRequest(
            { grant_type: 'refresh_token', client_id: OAUTH_CLIENT_ID, refresh_token: refresh },
            this.appVersion,
        );

        if (!response.ok) {
            // invalid_grant means the server has ended this session — most
            // likely rotation detected a reuse. Clearing local state is the
            // honest response; retrying would loop forever.
            if (response.code === 'invalid_grant') {
                await chrome.storage.local.remove([REFRESH_KEY, ACCOUNT_KEY]);
                await chrome.storage.session.remove([ACCESS_KEY, ACCESS_EXPIRY_KEY]);
            }

            return null;
        }

        const tokens = readTokens(response.data);

        if (tokens === null) {
            return null;
        }

        await this.persistTokens(tokens.access, tokens.refresh, tokens.expiresIn);

        return tokens.access;
    }

    /** Fetch and cache who this token belongs to. */
    async loadIdentity(): Promise<AccountIdentity | null> {
        const token = await this.accessToken();

        if (token === null) {
            return null;
        }

        const response = await apiRequest<{
            user: { name?: string; email?: string };
            organization: { name?: string; plan?: string } | null;
        }>({ path: '/me', accessToken: token, appVersion: this.appVersion });

        if (!response.ok) {
            return null;
        }

        const identity: AccountIdentity = {
            email: response.data.user?.email ?? '',
            name: response.data.user?.name ?? '',
            organization: response.data.organization?.name ?? null,
            plan: response.data.organization?.plan ?? null,
        };

        await chrome.storage.local.set({ [ACCOUNT_KEY]: identity });

        return identity;
    }

    /**
     * Upload one audit's scores.
     *
     * The payload is built by `buildUploadPayload`, which constructs the
     * minimal shape explicitly rather than filtering the audit down to it. The
     * server refuses anything outside that shape, so a mistake here surfaces as
     * a `payload_not_minimal` error the user can see rather than as a quiet
     * disclosure.
     */
    async saveAudit(audit: Audit): Promise<ApiResult<{ audit: { id: number } }>> {
        const token = await this.accessToken();

        if (token === null) {
            return { ok: false, code: 'signed_out', message: 'Your session has ended. Sign in again to save audits.', status: 401 };
        }

        return apiRequest({
            method: 'POST',
            path: '/audits',
            body: buildUploadPayload(audit),
            accessToken: token,
            appVersion: this.appVersion,
        });
    }

    /** Exposed as a seam so tests can pin the clock. */
    protected now(): number {
        return Date.now();
    }

    private async storedRefreshToken(): Promise<string | null> {
        const stored = await chrome.storage.local.get(REFRESH_KEY);
        const value = stored[REFRESH_KEY];

        return typeof value === 'string' && value !== '' ? value : null;
    }

    private async persistTokens(access: string, refresh: string, expiresIn: number): Promise<void> {
        await chrome.storage.local.set({ [REFRESH_KEY]: refresh });
        await chrome.storage.session.set({
            [ACCESS_KEY]: access,
            [ACCESS_EXPIRY_KEY]: this.now() + expiresIn * 1000,
        });
    }
}
