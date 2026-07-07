import type { RequestHandler, Response } from "express";
import type { AuthCore } from "./client.js";
import type { AccessTokenClaims, SessionPayload, TokenSet } from "./types.js";
declare module "express-serve-static-core" {
    interface Request {
        authcore?: AccessTokenClaims;
        authcoreSession?: SessionPayload;
    }
}
/** Verifies the bearer token if present and attaches `req.authcore`, but never rejects the request. */
export declare function optionalAuth(authcore: AuthCore): RequestHandler;
/** Verifies the bearer token and attaches `req.authcore`, rejecting the request with 401 if it's missing or invalid. */
export declare function requireAuth(authcore: AuthCore): RequestHandler;
/** Alias for {@link requireAuth}, provided to match common Express auth middleware naming. */
export declare function auth(authcore: AuthCore): RequestHandler;
/**
 * Call once, right after `exchangeCodeForTokens()`, to start a session: encrypts the token
 * set into a cookie and sets it on the response.
 */
export declare function establishSession(authcore: AuthCore, res: Response, tokens: TokenSet): Promise<void>;
/** Clears the session cookie — call on logout. */
export declare function destroySession(authcore: AuthCore, res: Response): void;
/**
 * Validates the session cookie, transparently refreshing the access token (and re-issuing
 * the cookie) if it has expired. Attaches `req.authcore` (claims) and `req.authcoreSession`
 * (full payload, including tokens). Never rejects the request — check `req.authcore` yourself.
 */
export declare function optionalSession(authcore: AuthCore): RequestHandler;
/**
 * Same as {@link optionalSession}, but rejects the request with 401 if there's no valid
 * (or refreshable) session.
 */
export declare function requireSession(authcore: AuthCore): RequestHandler;
//# sourceMappingURL=middleware.d.ts.map