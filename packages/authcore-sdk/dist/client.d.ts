import type { AuthCoreConfig, AuthorizationUrlOptions, AuthorizationUrlResult, DiscoveryDocument, EffectiveAccess, IdTokenClaims, ResolvedConfig, AccessTokenClaims, SessionPayload, SessionResult, TokenSet, UserInfo } from "./types.js";
/**
 * Entry point for the AuthCore SDK. Handles OpenID Connect discovery, the
 * authorization code + PKCE flow, token verification, and user info lookups.
 */
export declare class AuthCore {
    readonly config: ResolvedConfig;
    private discoveryPromise;
    private jwksClient;
    private refreshInFlight;
    private recentRefreshResults;
    private static readonly REFRESH_GRACE_MS;
    constructor(config?: AuthCoreConfig);
    /** Resolves the OpenID Connect discovery document, fetching and caching it on first use. */
    getDiscoveryDocument(): Promise<DiscoveryDocument>;
    private getJwksClient;
    getAuthorizationUrl(options?: AuthorizationUrlOptions): Promise<AuthorizationUrlResult>;
    exchangeCodeForTokens(params: {
        code: string;
        codeVerifier: string;
        redirectUri?: string;
    }): Promise<TokenSet>;
    refreshTokens(refreshToken: string): Promise<TokenSet>;
    private pruneRecentRefreshResults;
    verifyAccessToken(token: string): Promise<AccessTokenClaims>;
    verifyIdToken(token: string, options?: {
        nonce?: string;
    }): Promise<IdTokenClaims>;
    getUserInfo(accessToken: string): Promise<UserInfo>;
    /**
     * Resolves the roles and permissions this access token's subject actually has within your
     * application, per AuthCore's identity/RBAC system (Roles, Permissions, Groups configured
     * in the console). Prefer the `requirePermission`/`requireRole` middleware over calling
     * this directly — they cache the result on `req` for the lifetime of the request.
     */
    getEffectiveAccess(accessToken: string): Promise<EffectiveAccess>;
    /**
     * Revokes a token set (RFC 7009) — call this on logout so the refresh token can't be reused
     * after the user signs out, not just `destroySession()`, which only clears the cookie.
     * Prefers revoking the refresh token (kills the whole token family); falls back to the
     * access token if there is no refresh token.
     */
    revokeSession(session: Pick<SessionPayload, "accessToken" | "refreshToken">): Promise<void>;
    /**
     * Builds an encrypted session cookie value from a freshly issued token set. Call this
     * once, right after `exchangeCodeForTokens()`, and set the result as a cookie.
     */
    createSession(tokens: TokenSet): Promise<string>;
    /** Decrypts a session cookie value without validating expiry or attempting a refresh. */
    readSession(cookieValue: string): SessionPayload | null;
    /**
     * Decrypts a session cookie and returns it if the access token is still valid. If it has
     * expired (or is within `sessionRefreshSkewSeconds` of expiring) and a refresh token is
     * present, silently exchanges it for a new token set and returns the updated session with
     * `refreshed: true` — the caller must re-set the cookie in that case. Returns `null` if
     * there's no usable session (missing, tampered, or refresh failed/unavailable).
     *
     * `payload.claims` is never trusted as-is: the embedded access token is re-verified against
     * the IdP's JWKS on every call, so a cookie encrypted by anyone other than this app's own
     * `establishSession()`/refresh flow (e.g. a forged payload crafted after a `sessionSecret`
     * leak) can't smuggle in arbitrary claims — it can only carry a token real enough to pass
     * signature verification.
     */
    getValidSession(cookieValue: string): Promise<SessionResult | null>;
    getSessionCookieName(): string;
}
//# sourceMappingURL=client.d.ts.map