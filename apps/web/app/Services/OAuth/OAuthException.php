<?php

namespace App\Services\OAuth;

use RuntimeException;

/**
 * An OAuth 2.0 protocol error (RFC 6749 §5.2).
 *
 * The `description` is written for a developer reading a response body, never
 * for an end user, and it deliberately never distinguishes between "no such
 * code", "wrong client" and "bad verifier" in its *code* — all three are
 * `invalid_grant`. Telling a caller which of those failed would let them probe
 * for valid codes.
 */
class OAuthException extends RuntimeException
{
    public function __construct(
        public readonly string $error,
        public readonly string $description,
        public readonly int $status = 400,
    ) {
        parent::__construct($description);
    }

    public static function invalidRequest(string $description): self
    {
        return new self('invalid_request', $description, 400);
    }

    public static function invalidClient(string $description = 'Unknown or revoked client.'): self
    {
        return new self('invalid_client', $description, 401);
    }

    /** Deliberately uniform: never reveal which part of the grant was wrong. */
    public static function invalidGrant(string $description = 'The authorization grant is invalid, expired or already used.'): self
    {
        return new self('invalid_grant', $description, 400);
    }

    public static function invalidScope(string $description = 'The requested scope is not permitted for this client.'): self
    {
        return new self('invalid_scope', $description, 400);
    }

    public static function unsupportedGrantType(string $description = 'Unsupported grant type.'): self
    {
        return new self('unsupported_grant_type', $description, 400);
    }

    /** @return array{error: array{code: string, message: string}} */
    public function toPayload(): array
    {
        return ['error' => ['code' => $this->error, 'message' => $this->description]];
    }
}
