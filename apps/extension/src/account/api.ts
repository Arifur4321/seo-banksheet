/**
 * The only file in this extension that may make a network request.
 *
 * That is enforced, not merely intended: `scripts/check-no-network.mjs` fails
 * the build if `fetch` appears in any other source file, and fails it again if
 * the built bundle contains an absolute URL pointing anywhere other than
 * `API_ORIGIN`. The extension-page CSP independently restricts `connect-src` to
 * the same origin, so even a successful injection elsewhere could not reach a
 * third party.
 *
 * Keeping this to one small file is the point. "Does this thing phone home, and
 * where?" should be answerable by reading one screen rather than by auditing a
 * component tree.
 */
import { API_BASE, API_ORIGIN, REQUEST_TIMEOUT_MS } from './config';

export interface ApiError {
    readonly ok: false;
    readonly code: string;
    readonly message: string;
    readonly status: number;
}

export interface ApiSuccess<T> {
    readonly ok: true;
    readonly data: T;
}

export type ApiResult<T> = ApiSuccess<T> | ApiError;

interface RequestOptions {
    readonly method?: 'GET' | 'POST' | 'DELETE';
    readonly path: string;
    readonly body?: unknown;
    readonly accessToken?: string;
    readonly appVersion: string;
}

function failure(code: string, message: string, status = 0): ApiError {
    return { ok: false, code, message, status };
}

/**
 * Every request in the extension goes through here.
 *
 * `credentials: 'omit'` is deliberate: the API is authenticated by a bearer
 * token, and sending cookies would let a signed-in browser session act on the
 * extension's behalf — which is the CSRF shape this design exists to avoid.
 */
export async function apiRequest<T>({ method = 'GET', path, body, accessToken, appVersion }: RequestOptions): Promise<ApiResult<T>> {
    const url = `${API_BASE}${path}`;

    // Defence against a future edit that builds a path from page-derived data.
    if (!url.startsWith(`${API_ORIGIN}/`)) {
        return failure('bad_request', 'Refused to contact an unexpected origin.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const headers: Record<string, string> = {
        Accept: 'application/json',
        'X-BankSheet-SEO-Client': appVersion,
    };

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    if (accessToken !== undefined) {
        headers.Authorization = `Bearer ${accessToken}`;
    }

    let response: Response;

    try {
        response = await fetch(url, {
            method,
            headers,
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal,
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch (error) {
        clearTimeout(timeout);

        if (error instanceof DOMException && error.name === 'AbortError') {
            return failure('timeout', 'The server did not respond in time. Your audit is still here — try saving again.');
        }

        return failure('network', 'Could not reach BankSheet SEO. Check your connection and try again.');
    }

    clearTimeout(timeout);

    if (response.status === 204) {
        return { ok: true, data: undefined as T };
    }

    let parsed: unknown;

    try {
        parsed = await response.json();
    } catch {
        return failure('bad_response', 'The server returned something unreadable.', response.status);
    }

    if (!response.ok) {
        const error = (parsed as { error?: { code?: string; message?: string } } | null)?.error;

        return failure(
            typeof error?.code === 'string' ? error.code : 'http_error',
            typeof error?.message === 'string' ? error.message : `The server returned ${response.status}.`,
            response.status,
        );
    }

    return { ok: true, data: parsed as T };
}

/**
 * The token endpoint speaks form-encoded bodies and takes no bearer token, so
 * it gets its own narrow path rather than bending `apiRequest` around it.
 */
export async function tokenRequest(body: Record<string, string>, appVersion: string): Promise<ApiResult<Record<string, unknown>>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;

    try {
        response = await fetch(`${API_BASE}/oauth/token`, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-BankSheet-SEO-Client': appVersion,
            },
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal,
            body: JSON.stringify(body),
        });
    } catch {
        clearTimeout(timeout);

        return failure('network', 'Could not reach BankSheet SEO to complete sign-in.');
    }

    clearTimeout(timeout);

    let parsed: unknown;

    try {
        parsed = await response.json();
    } catch {
        return failure('bad_response', 'The sign-in response was unreadable.', response.status);
    }

    if (!response.ok) {
        const error = (parsed as { error?: { code?: string; message?: string } } | null)?.error;

        return failure(
            typeof error?.code === 'string' ? error.code : 'oauth_error',
            typeof error?.message === 'string' ? error.message : 'Sign-in failed.',
            response.status,
        );
    }

    return { ok: true, data: parsed as Record<string, unknown> };
}
