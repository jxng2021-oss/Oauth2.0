export { AuthCore } from "./client.js";

export {
    ConfigurationError,
    DiscoveryError,
    JWKSDownloadError,
    InvalidTokenError,
    TokenExchangeError,
    UnauthorizedError,
    InsufficientScopeError,
    WebhookVerificationError,
    AccountActionError,
    AuthCoreError,
} from "./errors.js";

export {
    extractBearerToken,
    isExpired,
    buildSessionCookieOptions,
} from "./session.js";

export { verifyWebhookSignature } from "./webhooks.js";

export { userInfo } from "./userProfile.js";
export type { UserProfile } from "./userProfile.js";

export { requestSecurityVerification, confirmSecurityVerification } from "./security-verification.js";

export { addMFA, enableMFA, disableMFA } from "./mfa.js";

export {
    listPasskeys,
    getPasskeyRegistrationOptions,
    verifyPasskeyRegistration,
    removePasskey,
} from "./passkeys.js";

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
    EffectiveAccess,
    SessionPayload,
    SessionResult,
    SecurityVerificationAction,
    MfaSetupResult,
    MfaEnableResult,
    Passkey,
    PasskeyRegistrationOptions,
} from "./types.js";

export type { CookieOptions } from "./session.js";
