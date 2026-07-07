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
//# sourceMappingURL=errors.d.ts.map