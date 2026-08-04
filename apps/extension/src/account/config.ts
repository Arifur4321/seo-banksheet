/**
 * Where the account features talk to, and nowhere else.
 *
 * These are plain constants rather than build-time environment substitutions so
 * that the value a reviewer reads in the source is exactly the value that ends
 * up in the bundle. `scripts/check-no-network.mjs` reads `API_ORIGIN` from this
 * file and fails the build if any other absolute URL appears anywhere in the
 * output — so changing this constant is the *only* way to change where the
 * extension can reach, and doing so is a visible one-line diff.
 */

/** The single origin this extension may contact. */
export const API_ORIGIN = 'https://seo.banksheet.pro';

export const API_BASE = `${API_ORIGIN}/api/v1`;

/** Public OAuth client identifier. Not a secret; a public client has none. */
export const OAUTH_CLIENT_ID = 'banksheet-seo-analyzer';

export const OAUTH_AUTHORIZE_URL = `${API_ORIGIN}/oauth/authorize`;

/**
 * The permission Chrome asks the user for at sign-in — and not before. Until
 * then the extension holds no host permission at all.
 */
export const HOST_PERMISSION = `${API_ORIGIN}/*`;

export const SCOPES = ['profile.read', 'audits.read', 'audits.write'] as const;

/** A request that has not answered in this long is treated as failed. */
export const REQUEST_TIMEOUT_MS = 15_000;
