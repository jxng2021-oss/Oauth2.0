export { AuthCore } from "./client.js";

export {
    ConfigurationError,
    DiscoveryError,
    JWKSDownloadError,
    InvalidTokenError,
    TokenExchangeError,
    UnauthorizedError,
    AuthCoreError,
} from "./errors.js";

export {
    extractBearerToken,
    isExpired,
    buildSessionCookieOptions,
} from "./session.js";

export type {
    AuthCoreConfig,
    ResolvedConfig,
    DiscoveryDocument,
    PKCEPair,
    AuthorizationUrlOptions,
    AuthorizationUrlResult,
    TokenSet,
    AccessTokenClaims,
    IdTokenClaims,
    UserInfo,
    SessionPayload,
    SessionResult,
} from "./types.js";

export type { CookieOptions } from "./session.js";
