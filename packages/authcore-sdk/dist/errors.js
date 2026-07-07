export class AuthCoreError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = "AuthCoreError";
        this.code = code;
    }
}
export class ConfigurationError extends AuthCoreError {
    constructor(message) {
        super("configuration_error", message);
        this.name = "ConfigurationError";
    }
}
export class DiscoveryError extends AuthCoreError {
    constructor(message) {
        super("discovery_error", message);
        this.name = "DiscoveryError";
    }
}
export class JWKSDownloadError extends AuthCoreError {
    constructor(message) {
        super("jwks_download_error", message);
        this.name = "JWKSDownloadError";
    }
}
export class InvalidTokenError extends AuthCoreError {
    constructor(message) {
        super("invalid_token", message);
        this.name = "InvalidTokenError";
    }
}
export class TokenExchangeError extends AuthCoreError {
    status;
    responseBody;
    constructor(message, status, responseBody) {
        super("token_exchange_error", message);
        this.name = "TokenExchangeError";
        this.status = status;
        this.responseBody = responseBody;
    }
}
export class UnauthorizedError extends AuthCoreError {
    constructor(message) {
        super("unauthorized", message);
        this.name = "UnauthorizedError";
    }
}
//# sourceMappingURL=errors.js.map