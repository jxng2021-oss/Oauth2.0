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
