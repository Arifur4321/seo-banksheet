<?php

namespace App\Services\OAuth;

/**
 * Proof Key for Code Exchange (RFC 7636).
 *
 * PKCE is what makes a public client safe. The extension generates a random
 * verifier, sends only its SHA-256 hash when asking for a code, and presents
 * the verifier when redeeming it. An attacker who intercepts the authorization
 * code — from a hijacked redirect, a shared machine, or a malicious app
 * claiming the same redirect — cannot exchange it without the verifier, which
 * never left the extension.
 *
 * **`plain` is rejected.** RFC 7636 permits it for clients that cannot compute
 * SHA-256; every browser can, via WebCrypto, so accepting `plain` would only
 * ever weaken the flow — and an attacker who can intercept the challenge can
 * trivially satisfy a `plain` check.
 */
class PkceService
{
    public const METHOD = 'S256';

    /** RFC 7636 §4.1: 43–128 characters from the unreserved set. */
    private const VERIFIER_PATTERN = '/^[A-Za-z0-9\-._~]{43,128}$/';

    public function isSupportedMethod(?string $method): bool
    {
        return $method === self::METHOD;
    }

    public function isValidVerifier(string $verifier): bool
    {
        return preg_match(self::VERIFIER_PATTERN, $verifier) === 1;
    }

    /**
     * A challenge is base64url(sha256(verifier)) with padding stripped. It is
     * always 43 characters, so anything else is malformed rather than merely
     * wrong.
     */
    public function isValidChallenge(string $challenge): bool
    {
        return preg_match('/^[A-Za-z0-9\-_]{43}$/', $challenge) === 1;
    }

    public function challengeFor(string $verifier): string
    {
        return rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
    }

    /**
     * Timing-safe comparison of a presented verifier against a stored challenge.
     */
    public function verify(string $verifier, string $challenge, string $method): bool
    {
        if (! $this->isSupportedMethod($method) || ! $this->isValidVerifier($verifier)) {
            return false;
        }

        return hash_equals($challenge, $this->challengeFor($verifier));
    }
}
