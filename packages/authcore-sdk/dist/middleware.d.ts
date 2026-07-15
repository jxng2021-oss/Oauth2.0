import type { RequestHandler, Response, ErrorRequestHandler } from "express";
import type { AuthCore } from "./client.js";
import { AuthCoreError, ConfigurationError, DiscoveryError, InsufficientScopeError, InvalidTokenError, JWKSDownloadError, TokenExchangeError, UnauthorizedError, WebhookVerificationError } from "./errors.js";
import type { AccessTokenClaims, AuthenticatedMfaApi, EffectiveAccess, SessionPayload, TokenSet } from "./types.js";
/** `req.authcore`, plus the request-bound Application-scoped MFA API. */
export type AuthenticatedClaims = AccessTokenClaims & {
    mfa: AuthenticatedMfaApi;
};
declare module "express-serve-static-core" {
    interface Request {
        authcore?: AuthenticatedClaims;
        authcoreSession?: SessionPayload;
        authcoreEffectiveAccess?: EffectiveAccess;
    }
}
/**
 * Call once, right after `exchangeCodeForTokens()`, to start a session: encrypts the token
 * set into a cookie and sets it on the response.
 */
export declare function establishSession(authcore: AuthCore, res: Response, tokens: TokenSet): Promise<void>;
/** Clears the session cookie — call on logout. */
export declare function destroySession(authcore: AuthCore, res: Response): void;
/**
 * Verifies the request — bearer header/cookie or the `authcore_session` cookie, whichever is
 * present — and attaches `req.authcore` (claims) and, if authenticated via the session cookie,
 * `req.authcoreSession` (full payload, including tokens). Never rejects the request; check
 * `req.authcore` yourself.
 */
export declare function optionalAuth(authcore: AuthCore): RequestHandler;
/**
 * Same as {@link optionalAuth}, but rejects the request with 401 if neither a bearer
 * token/cookie nor a valid (or refreshable) session cookie is found.
 */
export declare function requireAuth(authcore: AuthCore): RequestHandler;
/** Alias for {@link requireAuth}, provided to match common Express auth middleware naming. */
export declare function auth(authcore: AuthCore): RequestHandler;
/**
 * Rejects the request with 403 unless `req.authcore.scope` includes every scope listed. Must
 * run after `requireAuth`/`optionalAuth` — it reads `req.authcore`, it doesn't verify the
 * token itself.
 */
export declare function requireScope(authcore: AuthCore, ...scopes: string[]): RequestHandler;
/**
 * Rejects the request with 403 unless the token's subject holds every permission listed
 * (per AuthCore's identity/RBAC system — Roles, Permissions, Groups configured in the
 * console). Must run after `requireAuth`. Caches the resolved access on
 * `req.authcoreEffectiveAccess` so stacking this with `requireRole` only calls the API once.
 */
export declare function requirePermission(authcore: AuthCore, ...permissions: string[]): RequestHandler;
/**
 * Rejects the request with 403 unless the token's subject holds at least one of the roles
 * listed. Must run after `requireAuth`. Same caching as `requirePermission`.
 */
export declare function requireRole(authcore: AuthCore, ...roles: string[]): RequestHandler;
/**
 * Revokes the current session's tokens (RFC 7009) and clears the session cookie — call this on
 * logout instead of `destroySession()` alone, which only clears the cookie and leaves the
 * refresh token usable server-side. Pass `req.authcoreSession` (populated by `requireAuth`/
 * `optionalAuth` when the request authenticated via the session cookie); if there's no
 * session (e.g. the request was a raw bearer token), this just clears the cookie.
 */
export declare function logout(authcore: AuthCore, res: Response, session?: SessionPayload | null): Promise<void>;
/**
 * Verifies an AuthCore webhook's signature and parses the body. Mount the webhook route with
 * a raw body parser first — `app.post("/webhooks/authcore", express.raw({ type: "application/json" }), verifyWebhook(secret), handler)` —
 * since signature verification needs the exact bytes AuthCore signed, not a re-serialized
 * `req.body`. On success, replaces `req.body` with the parsed JSON payload.
 */
export declare function verifyWebhook(secret: string): RequestHandler;
/**
 * Express error-handling middleware (4-arg signature) that maps this SDK's error classes to
 * sensible HTTP status codes and a small JSON body: `{ error: code, message }`. Mount it after
 * every route that uses this SDK's middleware — `app.use(authcoreErrorHandler())`, last. Errors
 * it doesn't recognize are passed through to your own error handler via `next(err)`.
 */
export declare function authcoreErrorHandler(): ErrorRequestHandler;
export { AuthCoreError, ConfigurationError, DiscoveryError, InsufficientScopeError, InvalidTokenError, JWKSDownloadError, TokenExchangeError, UnauthorizedError, WebhookVerificationError, };
//# sourceMappingURL=middleware.d.ts.map