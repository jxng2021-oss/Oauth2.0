export class AuthCoreError extends Error {

    code: string;

    constructor(code: string, message: string) {
        super(message);
        this.name = "AuthCoreError";
        this.code = code;
    }
}

export class ConfigurationError extends AuthCoreError {
    constructor(message: string) {
        super("configuration_error", message);
        this.name = "ConfigurationError";
    }
}

export class DiscoveryError extends AuthCoreError {
    constructor(message: string) {
        super("discovery_error", message);
        this.name = "DiscoveryError";
    }
}

export class JWKSDownloadError extends AuthCoreError {
    constructor(message: string) {
        super("jwks_download_error", message);
        this.name = "JWKSDownloadError";
    }
}

export class InvalidTokenError extends AuthCoreError {
    constructor(message: string) {
        super("invalid_token", message);
        this.name = "InvalidTokenError";
    }
}

export class TokenExchangeError extends AuthCoreError {

    status?: number;
    responseBody?: unknown;

    constructor(message: string, status?: number, responseBody?: unknown) {
        super("token_exchange_error", message);
        this.name = "TokenExchangeError";
        this.status = status;
        this.responseBody = responseBody;
    }
}

export class UnauthorizedError extends AuthCoreError {
    constructor(message: string) {
        super("unauthorized", message);
        this.name = "UnauthorizedError";
    }
}

/** Thrown by requireScope/requirePermission/requireRole when the caller is authenticated but lacks the required grant. */
export class InsufficientScopeError extends AuthCoreError {
    constructor(message: string) {
        super("insufficient_scope", message);
        this.name = "InsufficientScopeError";
    }
}

/** Thrown by the webhook-verification middleware when a signature is missing or doesn't match. */
export class WebhookVerificationError extends AuthCoreError {
    constructor(message: string) {
        super("invalid_webhook_signature", message);
        this.name = "WebhookVerificationError";
    }
}

/**
 * Thrown by the account self-service functions (`addMFA`, `enableMFA`, `disableMFA`,
 * `getPasskeyRegistrationOptions`, `verifyPasskeyRegistration`, `removePasskey`,
 * `requestSecurityVerification`, `confirmSecurityVerification`, ...) when the backend rejects
 * the request. `code` mirrors the backend's error code (e.g. `"invalid_code"`,
 * `"verification_required"`, `"too_many_attempts"`) rather than being one of this SDK's own
 * fixed codes, since these endpoints cover a wider range of failures than the other helpers.
 */
export class AccountActionError extends AuthCoreError {

    status: number;

    constructor(code: string, message: string, status: number) {
        super(code, message);
        this.name = "AccountActionError";
        this.status = status;
    }
}
