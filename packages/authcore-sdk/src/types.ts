export interface AuthCoreConfig {
    /** Base URL of the AuthCore authorization server, e.g. "https://auth.example.com" */
    issuer?: string;
    clientId?: string;
    clientSecret?: string;
    /** Default redirect URI used when one isn't passed to getAuthorizationUrl() */
    redirectUri?: string;
    /** Space-separated scopes requested by default. Defaults to "openid profile email". */
    scope?: string;
    /** Override fetch implementation (mainly for testing). Defaults to global fetch. */
    fetch?: typeof fetch;
    /** How long a downloaded JWKS key stays cached before being eligible for refresh. Defaults to 1 hour. */
    jwksCacheMaxAgeMs?: number;
    /**
     * Secret used to encrypt session cookies created by `createSession()` / `getValidSession()`.
     * Required only if you use the session helpers. Must be at least 32 characters.
     * Falls back to the AUTHCORE_SESSION_SECRET env var.
     */
    sessionSecret?: string;
    /** Cookie name used for the session cookie. Defaults to "authcore_session". */
    sessionCookieName?: string;
    /** How many seconds before actual expiry a session is treated as expired, triggering a refresh. Defaults to 30. */
    sessionRefreshSkewSeconds?: number;
    /** Max-Age (seconds) set on the session cookie. Defaults to 7 days, matching AuthCore's default refresh token lifetime. */
    sessionMaxAgeSeconds?: number;
}

export interface ResolvedConfig {
    issuer: string;
    clientId: string;
    clientSecret?: string;
    redirectUri?: string;
    scope: string;
    fetch: typeof fetch;
    jwksCacheMaxAgeMs: number;
    sessionSecret?: string;
    sessionCookieName: string;
    sessionRefreshSkewSeconds: number;
    sessionMaxAgeSeconds: number;
}

export interface DiscoveryDocument {
    issuer: string;
    authorization_endpoint: string;
    token_endpoint: string;
    userinfo_endpoint: string;
    jwks_uri: string;
    revocation_endpoint: string;
    /** Present (and `true`) only when MFA is turned on for the requesting client's application in the console. */
    mfa_enabled?: boolean;
    /** Present (and `true`) only when Passkeys are turned on for the requesting client's application in the console. */
    passkeys_enabled?: boolean;
    [key: string]: unknown;
}

export interface PKCEPair {
    codeVerifier: string;
    codeChallenge: string;
    codeChallengeMethod: "S256";
}

export interface AuthorizationUrlOptions {
    redirectUri?: string;
    scope?: string;
    state?: string;
    nonce?: string;
    codeVerifier?: string;
}

export interface AuthorizationUrlResult {
    url: string;
    state: string;
    nonce: string;
    codeVerifier: string;
}

export interface TokenSet {
    accessToken: string;
    idToken?: string;
    refreshToken?: string;
    tokenType: string;
    expiresIn: number;
    scope: string;
}

export interface AccessTokenClaims {
    sub: string;
    clientId: string;
    // Standard OAuth/JWT claims (RFC 8725/9068), now verified explicitly by verifyAccessToken
    // (see verify.ts) — additive alongside clientId, not a replacement.
    aud: string;
    iss: string;
    scope: string;
    role: string;
    iat: number;
    exp: number;
    [key: string]: unknown;
}

export interface IdTokenClaims {
    sub: string;
    email: string;
    name?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
    email_verified: boolean;
    nonce?: string;
    aud: string;
    iss: string;
    iat: number;
    exp: number;
    [key: string]: unknown;
}

export interface UserInfo {
    sub: string;
    [key: string]: unknown;
}

/** Resolved role names + permission keys for a user within this application, from the identity/RBAC system. */
export interface EffectiveAccess {
    roles: string[];
    permissions: string[];
}

/** The self-service action a `/oauth/account/security-verification/*` code gates. */
export type SecurityVerificationAction = "mfa_enable" | "passkey_register";

/** Response from `addMFA()` — show the QR code to the user, then confirm with `enableMFA()`. */
export interface MfaSetupResult {
    qrCode: string;
    secret: string;
    message: string;
}

/** Response from `enableMFA()` — show the backup codes to the user once; they aren't retrievable again. */
export interface MfaEnableResult {
    message: string;
    backupCodes: string[];
}

/** A registered WebAuthn credential, as returned by `listPasskeys()`. */
export interface Passkey {
    id: string;
    name: string;
    deviceType: string;
    backedUp: boolean;
    createdAt: string;
    lastUsedAt?: string | null;
}

/**
 * WebAuthn `PublicKeyCredentialCreationOptions` (as JSON), returned by
 * `getPasskeyRegistrationOptions()`. Pass this straight to the browser — e.g.
 * `@simplewebauthn/browser`'s `startRegistration()` or `navigator.credentials.create()` — this
 * SDK doesn't parse it since the registration ceremony itself only runs in a browser.
 */
export interface PasskeyRegistrationOptions {
    [key: string]: unknown;
}

/** What's stored (encrypted) inside a session cookie. */
export interface SessionPayload {
    accessToken: string;
    refreshToken?: string;
    idToken?: string;
    /** Epoch milliseconds when the access token expires. */
    expiresAt: number;
    claims: AccessTokenClaims;
}

export interface SessionResult {
    /** The (possibly refreshed) session payload. */
    payload: SessionPayload;
    /** True if the access token was silently refreshed while validating this session. */
    refreshed: boolean;
    /** Re-encrypted cookie value. Only needs to be re-set on the response when `refreshed` is true. */
    cookieValue: string;
}
