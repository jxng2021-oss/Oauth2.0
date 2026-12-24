import { resolveConfig, discoverEndpoints } from "./config.js";
import { ConfigurationError } from "./errors.js";
import { JwksClient } from "./jwks.js"; ///a
import {
    generatePkce,
    generateState,
    generateNonce,
    buildAuthorizationUrl,
    exchangeAuthorizationCode,
    refreshAccessToken,
    revokeToken,
} from "./oauth.js";
import { verifyAccessToken, verifyIdToken } from "./verify.js";
import { getUserInfo } from "./userinfo.js";
import { decryptSession, encryptSession, isExpired, requireSessionSecret } from "./session.js";
import { parseJsonResponse } from "./utils.js";
import { InvalidTokenError } from "./errors.js";
import type {
    AuthCoreConfig,
    AuthorizationUrlOptions,
    AuthorizationUrlResult,
    DiscoveryDocument,
    EffectiveAccess,
    IdTokenClaims,
    ResolvedConfig,
    AccessTokenClaims,
    SessionPayload,
    SessionResult,
    TokenSet,
    UserInfo,
} from "./types.js";

/**
 * Entry point for the AuthCore SDK. Handles OpenID Connect discovery, the
 * authorization code + PKCE flow, token verification, and user info lookups.
 */
export class AuthCore {
    readonly config: ResolvedConfig;

    private discoveryPromise: Promise<DiscoveryDocument> | null = null;
    private jwksClient: JwksClient | null = null;

    // Deduplicates refresh calls for the same refresh token, both while one is in flight
    // and for a short grace period after it completes. AuthCore's third-party
    // refresh-token grant has no server-side grace period (unlike the first-party cookie
    // path) — it revokes the whole token family the instant an already-consumed refresh
    // token is redeemed again. Two requests that both read the same (soon to be stale)
    // session cookie — e.g. parallel page-load requests, or one request arriving just
    // after another already rotated the cookie but before the browser applied the new
    // Set-Cookie — must share one refresh, not each hit the server, or the second one
    // triggers reuse detection and kills the session.
    private refreshInFlight = new Map<string, Promise<TokenSet>>();
    private recentRefreshResults = new Map<string, { tokens: TokenSet; cachedAt: number }>();
    private static readonly REFRESH_GRACE_MS = 10_000;

    constructor(config: AuthCoreConfig = {}) {
        this.config = resolveConfig(config);
    }

    /** Resolves the OpenID Connect discovery document, fetching and caching it on first use. */
    async getDiscoveryDocument(): Promise<DiscoveryDocument> {
        if (!this.discoveryPromise) {
            this.discoveryPromise = discoverEndpoints(
                this.config.issuer,
                this.config.fetch,
                this.config.clientId
            ).catch((err) => {
                // Allow a later call to retry instead of caching a permanent failure.
                this.discoveryPromise = null;
                throw err;
            });
        }

        return this.discoveryPromise;
    }

    private async getJwksClient(): Promise<JwksClient> {
        if (!this.jwksClient) {
            const endpoints = await this.getDiscoveryDocument();
            this.jwksClient = new JwksClient(endpoints.jwks_uri, this.config.fetch, this.config.jwksCacheMaxAgeMs);
        }

        return this.jwksClient;
    }

    async getAuthorizationUrl(options: AuthorizationUrlOptions = {}): Promise<AuthorizationUrlResult> {
        const redirectUri = options.redirectUri ?? this.config.redirectUri;
        if (!redirectUri) {
            throw new ConfigurationError("`redirectUri` must be provided (or configured on the AuthCore client)");
        }

        const endpoints = await this.getDiscoveryDocument();
        // The challenge must come from the verifier returned to the caller. A caller-supplied
        // verifier used to get the challenge of a different, generated one, so its token
        // exchange always failed PKCE.
        const pkce = generatePkce(options.codeVerifier);
        const state = options.state ?? generateState();
        const nonce = options.nonce ?? generateNonce();
        const codeVerifier = pkce.codeVerifier;

        const url = buildAuthorizationUrl({
            endpoints,
            clientId: this.config.clientId,
            redirectUri,
            scope: options.scope ?? this.config.scope,
            state,
            nonce,
            codeChallenge: pkce.codeChallenge,
        });

        return { url, state, nonce, codeVerifier };
    }

    async exchangeCodeForTokens(params: {
        code: string;
        codeVerifier: string;
        redirectUri?: string;
    }): Promise<TokenSet> {
        const endpoints = await this.getDiscoveryDocument();

        return exchangeAuthorizationCode({
            config: this.config,
            endpoints,
            code: params.code,
            redirectUri: params.redirectUri ?? this.config.redirectUri ?? "",
            codeVerifier: params.codeVerifier,
        });
    }

    async refreshTokens(refreshToken: string): Promise<TokenSet> {
        this.pruneRecentRefreshResults();

        const inFlight = this.refreshInFlight.get(refreshToken);
        if (inFlight) return inFlight;

        const recent = this.recentRefreshResults.get(refreshToken);
        if (recent) return recent.tokens;

        const promise = (async () => {
            const endpoints = await this.getDiscoveryDocument();
            const tokens = await refreshAccessToken({ config: this.config, endpoints, refreshToken });
            this.recentRefreshResults.set(refreshToken, { tokens, cachedAt: Date.now() });
            return tokens;
        })().finally(() => {
            this.refreshInFlight.delete(refreshToken);
        });

        this.refreshInFlight.set(refreshToken, promise);
        return promise;
    }

    private pruneRecentRefreshResults(): void {
        const cutoff = Date.now() - AuthCore.REFRESH_GRACE_MS;
        for (const [key, value] of this.recentRefreshResults) {
            if (value.cachedAt < cutoff) {
                this.recentRefreshResults.delete(key);
            }
        }
    }

    async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
        const jwks = await this.getJwksClient();
        const endpoints = await this.getDiscoveryDocument();

        return verifyAccessToken(token, jwks, {
            issuer: endpoints.issuer,
            audience: this.config.clientId,
        });
    }

    async verifyIdToken(token: string, options: { nonce?: string } = {}): Promise<IdTokenClaims> {
        const jwks = await this.getJwksClient();
        const endpoints = await this.getDiscoveryDocument();

        return verifyIdToken(token, jwks, {
            issuer: endpoints.issuer,
            audience: this.config.clientId,
            nonce: options.nonce,
        });
    }

    async getUserInfo(accessToken: string): Promise<UserInfo> {
        const endpoints = await this.getDiscoveryDocument();
        return getUserInfo(this.config, endpoints, accessToken);
    }

    /**
     * Resolves the roles and permissions this access token's subject actually has within your
     * application, per AuthCore's identity/RBAC system (Roles, Permissions, Groups configured
     * in the console). Prefer the `requirePermission`/`requireRole` middleware over calling
     * this directly — they cache the result on `req` for the lifetime of the request.
     */
    async getEffectiveAccess(accessToken: string): Promise<EffectiveAccess> {
        const res = await this.config.fetch(`${this.config.issuer}/oauth/effective-access`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });

        const json = await parseJsonResponse(res);

        if (!res.ok) {
            throw new InvalidTokenError(
                (json?.message as string) ?? `Failed to resolve effective access (${res.status})`
            );
        }

        return json as EffectiveAccess;
    }

    /**
     * Revokes a token set (RFC 7009) — call this on logout so the refresh token can't be reused
     * after the user signs out, not just `destroySession()`, which only clears the cookie.
     * Prefers revoking the refresh token (kills the whole token family); falls back to the
     * access token if there is no refresh token.
     */
    async revokeSession(session: Pick<SessionPayload, "accessToken" | "refreshToken">): Promise<void> {
        const endpoints = await this.getDiscoveryDocument();

        const token = session.refreshToken ?? session.accessToken;
        const tokenTypeHint = session.refreshToken ? "refresh_token" : "access_token";

        await revokeToken({
            config: this.config,
            endpoints,
            token,
            tokenTypeHint,
            bearerToken: session.accessToken,
        });
    }

    /**
     * Builds an encrypted session cookie value from a freshly issued token set. Call this
     * once, right after `exchangeCodeForTokens()`, and set the result as a cookie.
     */
    async createSession(tokens: TokenSet): Promise<string> {
        const secret = requireSessionSecret(this.config.sessionSecret);
        const claims = await this.verifyAccessToken(tokens.accessToken);

        const payload: SessionPayload = {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            idToken: tokens.idToken,
            expiresAt: Date.now() + tokens.expiresIn * 1000,
            claims,
        };

        return encryptSession(secret, payload);
    }

    /** Decrypts a session cookie value without validating expiry or attempting a refresh. */
    readSession(cookieValue: string): SessionPayload | null {
        const secret = requireSessionSecret(this.config.sessionSecret);
        return decryptSession(secret, cookieValue);
    }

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
    async getValidSession(cookieValue: string): Promise<SessionResult | null> {
        const secret = requireSessionSecret(this.config.sessionSecret);
        const payload = decryptSession(secret, cookieValue);

        if (!payload) return null;

        try {
            const claims = await this.verifyAccessToken(payload.accessToken);

            if (!isExpired(claims, this.config.sessionRefreshSkewSeconds)) {
                return { payload: { ...payload, claims }, refreshed: false, cookieValue };
            }
        } catch {
            // Access token invalid, tampered, or expired past the JWT's own `exp` — fall
            // through to the refresh path below rather than trusting anything cached.
        }

        if (!payload.refreshToken) return null;

        // `refreshTokens()` is a one-way door: AuthCore revokes the old refresh token
        // server-side as soon as this call succeeds, so everything from here on must not
        // silently drop the newly issued tokens — if it does, the session is unrecoverable
        // even though the server-side rotation succeeded.
        let tokens: TokenSet;
        try {
            tokens = await this.refreshTokens(payload.refreshToken);
        } catch (err) {
            console.error("[@authcore/sdk] session refresh failed (refresh token rejected):", err);
            return null;
        }

        try {
            const newCookieValue = await this.createSession(tokens);
            const newPayload = this.readSession(newCookieValue)!;

            return { payload: newPayload, refreshed: true, cookieValue: newCookieValue };
        } catch (err) {
            console.error(
                "[@authcore/sdk] refresh succeeded and the old refresh token was rotated, " +
                    "but re-encrypting the session failed — the new tokens were lost:",
                err
            );
            return null;
        }
    }

    getSessionCookieName(): string {
        return this.config.sessionCookieName;
    }
}
