/**
 * PKCE for the extension side (RFC 7636).
 *
 * The verifier is generated here, never leaves the extension, and is the only
 * thing that can redeem the authorization code. That is what makes it safe for
 * this client to hold no secret: an attacker who intercepts the redirect gets a
 * code they cannot exchange.
 *
 * `crypto.getRandomValues` and `crypto.subtle` are used rather than anything
 * hand-rolled — a "random" string built from Math.random would defeat the whole
 * mechanism, and it is the kind of substitution that looks harmless in review.
 */

/** RFC 7636 §4.1 unreserved set. */
const VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

function base64UrlEncode(bytes: Uint8Array): string {
    let binary = '';

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * A 64-character verifier: comfortably inside the 43–128 the RFC allows, and
 * 384 bits of entropy.
 *
 * Rejection-free mapping: 64 is a divisor of 256, so taking each byte modulo
 * the alphabet length introduces no bias. With an alphabet whose length did not
 * divide 256 this would quietly skew the distribution.
 */
export function generateVerifier(length = 64): string {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);

    let verifier = '';

    for (const byte of bytes) {
        verifier += VERIFIER_ALPHABET[byte % VERIFIER_ALPHABET.length];
    }

    return verifier;
}

/** base64url(SHA-256(verifier)) — the S256 challenge. */
export async function challengeFor(verifier: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));

    return base64UrlEncode(new Uint8Array(digest));
}

/**
 * An opaque value echoed back through the redirect. It proves the response
 * belongs to the request this extension started, rather than to one an attacker
 * initiated and then handed over.
 */
export function generateState(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);

    return base64UrlEncode(bytes);
}

export interface PkcePair {
    readonly verifier: string;
    readonly challenge: string;
    readonly state: string;
}

export async function createPkcePair(): Promise<PkcePair> {
    const verifier = generateVerifier();

    return { verifier, challenge: await challengeFor(verifier), state: generateState() };
}
