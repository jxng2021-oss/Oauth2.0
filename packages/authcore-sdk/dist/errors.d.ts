export declare class AuthCoreError extends Error {
    code: string;
    constructor(code: string, message: string);
}
export declare class ConfigurationError extends AuthCoreError {
    constructor(message: string);
}
export declare class DiscoveryError extends AuthCoreError {
    constructor(message: string);
}
export declare class JWKSDownloadError extends AuthCoreError {
    constructor(message: string);
}
export declare class InvalidTokenError extends AuthCoreError {
    constructor(message: string);
}
export declare class TokenExchangeError extends AuthCoreError {
    status?: number;
    responseBody?: unknown;
    constructor(message: string, status?: number, responseBody?: unknown);
}
export declare class UnauthorizedError extends AuthCoreError {
    constructor(message: string);
}
/** Thrown by requireScope/requirePermission/requireRole when the caller is authenticated but lacks the required grant. */
export declare class InsufficientScopeError extends AuthCoreError {
    constructor(message: string);
}
/** Thrown by the webhook-verification middleware when a signature is missing or doesn't match. */
export declare class WebhookVerificationError extends AuthCoreError {
    constructor(message: string);
}
/**
 * Thrown by the account self-service functions (`addMFA`, `enableMFA`, `disableMFA`,
 * `getPasskeyRegistrationOptions`, `verifyPasskeyRegistration`, `removePasskey`,
 * `requestSecurityVerification`, `confirmSecurityVerification`, ...) when the backend rejects
 * the request. `code` mirrors the backend's error code (e.g. `"invalid_code"`,
 * `"verification_required"`, `"too_many_attempts"`) rather than being one of this SDK's own
 * fixed codes, since these endpoints cover a wider range of failures than the other helpers.
 */
export declare class AccountActionError extends AuthCoreError {
    status: number;
    constructor(code: string, message: string, status: number);
}
//# sourceMappingURL=errors.d.ts.map