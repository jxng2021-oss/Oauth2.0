import type { NextFunction, Request, RequestHandler, Response, ErrorRequestHandler } from "express";
import type { AuthCore } from "./client.js";
import { buildSessionCookieOptions, extractBearerToken } from "./session.js";
import { verifyWebhookSignature } from "./webhooks.js";
import {
    AuthCoreError,
    ConfigurationError,
    DiscoveryError,
    InsufficientScopeError,
    InvalidTokenError,
    JWKSDownloadError,
    TokenExchangeError,
    UnauthorizedError,
    WebhookVerificationError,
} from "./errors.js";
import type { AccessTokenClaims, EffectiveAccess, SessionPayload, TokenSet } from "./types.js";

declare module "express-serve-static-core" {
    interface Request {
        authcore?: AccessTokenClaims;
        authcoreSession?: SessionPayload;
        authcoreEffectiveAccess?: EffectiveAccess;
    }
}

function sessionCookieMaxAgeMs(authcore: AuthCore): number {
    return authcore.config.sessionMaxAgeSeconds * 1000;
}

function setSessionCookie(authcore: AuthCore, res: Response, cookieValue: string): void {
    res.cookie(authcore.getSessionCookieName(), cookieValue, {
        ...buildSessionCookieOptions(),
        maxAge: sessionCookieMaxAgeMs(authcore),
    });
}

/**
 * Call once, right after `exchangeCodeForTokens()`, to start a session: encrypts the token
 * set into a cookie and sets it on the response.
 */
export async function establishSession(authcore: AuthCore, res: Response, tokens: TokenSet): Promise<void> {
    const cookieValue = await authcore.createSession(tokens);
    setSessionCookie(authcore, res, cookieValue);
}

/** Clears the session cookie — call on logout. */
export function destroySession(authcore: AuthCore, res: Response): void {
    res.clearCookie(authcore.getSessionCookieName(), buildSessionCookieOptions());
}

interface ResolvedAuth {
    claims: AccessTokenClaims;
    session?: SessionPayload;
}

/**
 * One resolution path that covers both ways a request can prove who it is:
 *  1. `Authorization: Bearer <token>` header (or a plain `authcore_access_token` cookie) — a
 *     raw access token, verified as-is. No refresh: an expired token here just fails.
 *  2. The encrypted `authcore_session` cookie set by `establishSession()` — decrypted,
 *     verified, and transparently refreshed (re-issuing the cookie on `res`) if it's expired
 *     or near-expiry.
 * Tries (1) first since it's cheaper (no decrypt, no possible cookie write), falling back to
 * (2). This is what both `requireAuth` and `optionalAuth` use — there's only one pair of
 * auth-checking functions in this SDK, not a separate bearer-only vs. session-only split.
 */
async function resolveAuth(authcore: AuthCore, req: Request, res: Response): Promise<ResolvedAuth | null> {
    const bearerToken = extractBearerToken(
        { authorization: req.headers.authorization },
        req.cookies as Record<string, string | undefined> | undefined
    );

    if (bearerToken) {
        try {
            return { claims: await authcore.verifyAccessToken(bearerToken) };
        } catch {
            // Falls through to the session cookie — a stale/garbage Authorization header
            // shouldn't block a perfectly valid session cookie on the same request.
        }
    }

    const raw = req.cookies?.[authcore.getSessionCookieName()];
    if (!raw) return null;

    const result = await authcore.getValidSession(raw);

    if (!result) {
        destroySession(authcore, res);
        return null;
    }

    if (result.refreshed) {
        setSessionCookie(authcore, res, result.cookieValue);
    }

    return { claims: result.payload.claims, session: result.payload };
}

/**
 * Verifies the request — bearer header/cookie or the `authcore_session` cookie, whichever is
 * present — and attaches `req.authcore` (claims) and, if authenticated via the session cookie,
 * `req.authcoreSession` (full payload, including tokens). Never rejects the request; check
 * `req.authcore` yourself.
 */
export function optionalAuth(authcore: AuthCore): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            const resolved = await resolveAuth(authcore, req, res);
            req.authcore = resolved?.claims;
            req.authcoreSession = resolved?.session;
            next();
        } catch (err) {
            // optionalAuth never rejects the request, but an unexpected failure here (as
            // opposed to "there's simply nothing to check") should still be visible in logs
            // rather than silently downgrading the request to "unauthenticated".
            console.error("[@authcore/sdk] optionalAuth failed unexpectedly:", err);
            req.authcore = undefined;
            req.authcoreSession = undefined;
            next();
        }
    };
}

/**
 * Same as {@link optionalAuth}, but rejects the request with 401 if neither a bearer
 * token/cookie nor a valid (or refreshable) session cookie is found.
 */
export function requireAuth(authcore: AuthCore): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            const resolved = await resolveAuth(authcore, req, res);

            if (!resolved) {
                throw new UnauthorizedError("Not authenticated — no bearer token or valid session cookie found");
            }

            req.authcore = resolved.claims;
            req.authcoreSession = resolved.session;
            next();
        } catch (err) {
            next(err instanceof UnauthorizedError ? err : new UnauthorizedError((err as Error).message));
        }
    };
}

/** Alias for {@link requireAuth}, provided to match common Express auth middleware naming. */
export function auth(authcore: AuthCore): RequestHandler {
    return requireAuth(authcore);
}

/**
 * Rejects the request with 403 unless `req.authcore.scope` includes every scope listed. Must
 * run after `requireAuth`/`optionalAuth` — it reads `req.authcore`, it doesn't verify the
 * token itself.
 */
export function requireScope(authcore: AuthCore, ...scopes: string[]): RequestHandler {
    return (req: Request, _res: Response, next: NextFunction) => {
        if (!req.authcore) {
            next(new UnauthorizedError("No verified token on the request — run requireAuth first"));
            return;
        }

        const granted = req.authcore.scope.split(" ");
        const missing = scopes.filter((s) => !granted.includes(s));

        if (missing.length > 0) {
            next(new InsufficientScopeError(`Missing scope(s): ${missing.join(", ")}`));
            return;
        }

        next();
    };
}

async function resolveEffectiveAccess(authcore: AuthCore, req: Request): Promise<EffectiveAccess> {
    if (req.authcoreEffectiveAccess) return req.authcoreEffectiveAccess;

    // Works whether requireAuth resolved via the bearer header/cookie or the session cookie —
    // prefer the session's access token if present, otherwise re-extract the bearer token.
    const token =
        req.authcoreSession?.accessToken ??
        extractBearerToken(
            { authorization: req.headers.authorization },
            req.cookies as Record<string, string | undefined> | undefined
        );

    if (!token) {
        throw new UnauthorizedError("No bearer token on the request — run requireAuth first");
    }

    const access = await authcore.getEffectiveAccess(token);
    req.authcoreEffectiveAccess = access;
    return access;
}

/**
 * Rejects the request with 403 unless the token's subject holds every permission listed
 * (per AuthCore's identity/RBAC system — Roles, Permissions, Groups configured in the
 * console). Must run after `requireAuth`. Caches the resolved access on
 * `req.authcoreEffectiveAccess` so stacking this with `requireRole` only calls the API once.
 */
export function requirePermission(authcore: AuthCore, ...permissions: string[]): RequestHandler {
    return async (req: Request, _res: Response, next: NextFunction) => {
        try {
            const access = await resolveEffectiveAccess(authcore, req);
            const missing = permissions.filter((p) => !access.permissions.includes(p));

            if (missing.length > 0) {
                throw new InsufficientScopeError(`Missing permission(s): ${missing.join(", ")}`);
            }

            next();
        } catch (err) {
            next(err instanceof AuthCoreError ? err : new InsufficientScopeError((err as Error).message));
        }
    };
}

/**
 * Rejects the request with 403 unless the token's subject holds at least one of the roles
 * listed. Must run after `requireAuth`. Same caching as `requirePermission`.
 */
export function requireRole(authcore: AuthCore, ...roles: string[]): RequestHandler {
    return async (req: Request, _res: Response, next: NextFunction) => {
        try {
            const access = await resolveEffectiveAccess(authcore, req);
            const hasRole = roles.some((r) => access.roles.includes(r));

            if (!hasRole) {
                throw new InsufficientScopeError(`Requires one of these role(s): ${roles.join(", ")}`);
            }

            next();
        } catch (err) {
            next(err instanceof AuthCoreError ? err : new InsufficientScopeError((err as Error).message));
        }
    };
}

/**
 * Revokes the current session's tokens (RFC 7009) and clears the session cookie — call this on
 * logout instead of `destroySession()` alone, which only clears the cookie and leaves the
 * refresh token usable server-side. Pass `req.authcoreSession` (populated by `requireAuth`/
 * `optionalAuth` when the request authenticated via the session cookie); if there's no
 * session (e.g. the request was a raw bearer token), this just clears the cookie.
 */
export async function logout(authcore: AuthCore, res: Response, session?: SessionPayload | null): Promise<void> {
    if (session) {
        try {
            await authcore.revokeSession(session);
        } catch (err) {
            // Don't block logout on a revocation failure (e.g. token already expired/revoked) —
            // the user still needs their cookie cleared. Surface it in logs, not to the request.
            console.error("[@authcore/sdk] logout: token revocation failed (clearing cookie anyway):", err);
        }
    }

    destroySession(authcore, res);
}

/**
 * Verifies an AuthCore webhook's signature and parses the body. Mount the webhook route with
 * a raw body parser first — `app.post("/webhooks/authcore", express.raw({ type: "application/json" }), verifyWebhook(secret), handler)` —
 * since signature verification needs the exact bytes AuthCore signed, not a re-serialized
 * `req.body`. On success, replaces `req.body` with the parsed JSON payload.
 */
export function verifyWebhook(secret: string): RequestHandler {
    return (req: Request, _res: Response, next: NextFunction) => {
        const signature = req.headers["x-webhook-signature"];
        const raw = req.body;

        if (typeof signature !== "string" || !Buffer.isBuffer(raw)) {
            next(
                new WebhookVerificationError(
                    'Missing signature header or raw body — mount this route with express.raw({ type: "application/json" }) before verifyWebhook()'
                )
            );
            return;
        }

        if (!verifyWebhookSignature(raw, signature, secret)) {
            next(new WebhookVerificationError("Webhook signature does not match"));
            return;
        }

        try {
            req.body = JSON.parse(raw.toString("utf8"));
            next();
        } catch {
            next(new WebhookVerificationError("Webhook payload is not valid JSON"));
        }
    };
}

const ERROR_STATUS: Record<string, number> = {
    unauthorized: 401,
    invalid_token: 401,
    insufficient_scope: 403,
    invalid_webhook_signature: 400,
    configuration_error: 500,
    discovery_error: 502,
    jwks_download_error: 502,
    token_exchange_error: 502,
};

/**
 * Express error-handling middleware (4-arg signature) that maps this SDK's error classes to
 * sensible HTTP status codes and a small JSON body: `{ error: code, message }`. Mount it after
 * every route that uses this SDK's middleware — `app.use(authcoreErrorHandler())`, last. Errors
 * it doesn't recognize are passed through to your own error handler via `next(err)`.
 */
export function authcoreErrorHandler(): ErrorRequestHandler {
    return (err: unknown, _req: Request, res: Response, next: NextFunction) => {
        if (!(err instanceof AuthCoreError)) {
            next(err);
            return;
        }

        const status = (err instanceof TokenExchangeError && err.status) || ERROR_STATUS[err.code] || 500;

        res.status(status).json({ error: err.code, message: err.message });
    };
}

// Re-exported so a consumer catching errors doesn't need a second import from the root package
// just to do `instanceof` checks in their own error handler.
export {
    AuthCoreError,
    ConfigurationError,
    DiscoveryError,
    InsufficientScopeError,
    InvalidTokenError,
    JWKSDownloadError,
    TokenExchangeError,
    UnauthorizedError,
    WebhookVerificationError,
};
