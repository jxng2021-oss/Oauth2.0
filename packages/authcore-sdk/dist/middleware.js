import { buildSessionCookieOptions, extractBearerToken } from "./session.js";
import { UnauthorizedError } from "./errors.js";
async function resolveClaims(authcore, req) {
    const token = extractBearerToken({ authorization: req.headers.authorization }, req.cookies);
    if (!token)
        return null;
    return authcore.verifyAccessToken(token);
}
/** Verifies the bearer token if present and attaches `req.authcore`, but never rejects the request. */
export function optionalAuth(authcore) {
    return async (req, _res, next) => {
        try {
            req.authcore = (await resolveClaims(authcore, req)) ?? undefined;
            next();
        }
        catch {
            req.authcore = undefined;
            next();
        }
    };
}
/** Verifies the bearer token and attaches `req.authcore`, rejecting the request with 401 if it's missing or invalid. */
export function requireAuth(authcore) {
    return async (req, _res, next) => {
        try {
            const claims = await resolveClaims(authcore, req);
            if (!claims) {
                throw new UnauthorizedError("Missing bearer token");
            }
            req.authcore = claims;
            next();
        }
        catch (err) {
            next(err instanceof UnauthorizedError ? err : new UnauthorizedError(err.message));
        }
    };
}
/** Alias for {@link requireAuth}, provided to match common Express auth middleware naming. */
export function auth(authcore) {
    return requireAuth(authcore);
}
function sessionCookieMaxAgeMs(authcore) {
    return authcore.config.sessionMaxAgeSeconds * 1000;
}
function setSessionCookie(authcore, res, cookieValue) {
    res.cookie(authcore.getSessionCookieName(), cookieValue, {
        ...buildSessionCookieOptions(),
        maxAge: sessionCookieMaxAgeMs(authcore),
    });
}
/**
 * Call once, right after `exchangeCodeForTokens()`, to start a session: encrypts the token
 * set into a cookie and sets it on the response.
 */
export async function establishSession(authcore, res, tokens) {
    const cookieValue = await authcore.createSession(tokens);
    setSessionCookie(authcore, res, cookieValue);
}
/** Clears the session cookie — call on logout. */
export function destroySession(authcore, res) {
    res.clearCookie(authcore.getSessionCookieName(), buildSessionCookieOptions());
}
async function resolveSession(authcore, req, res) {
    const raw = req.cookies?.[authcore.getSessionCookieName()];
    if (!raw)
        return null;
    const result = await authcore.getValidSession(raw);
    if (!result) {
        destroySession(authcore, res);
        return null;
    }
    if (result.refreshed) {
        setSessionCookie(authcore, res, result.cookieValue);
    }
    return result.payload;
}
/**
 * Validates the session cookie, transparently refreshing the access token (and re-issuing
 * the cookie) if it has expired. Attaches `req.authcore` (claims) and `req.authcoreSession`
 * (full payload, including tokens). Never rejects the request — check `req.authcore` yourself.
 */
export function optionalSession(authcore) {
    return async (req, res, next) => {
        try {
            const session = await resolveSession(authcore, req, res);
            req.authcoreSession = session ?? undefined;
            req.authcore = session?.claims ?? undefined;
            next();
        }
        catch (err) {
            // optionalSession never rejects the request, but an unexpected failure here
            // (as opposed to "there's simply no session") should still be visible in logs
            // rather than silently downgrading the request to "unauthenticated".
            console.error("[@authcore/sdk] optionalSession failed unexpectedly:", err);
            req.authcoreSession = undefined;
            req.authcore = undefined;
            next();
        }
    };
}
/**
 * Same as {@link optionalSession}, but rejects the request with 401 if there's no valid
 * (or refreshable) session.
 */
export function requireSession(authcore) {
    return async (req, res, next) => {
        try {
            const session = await resolveSession(authcore, req, res);
            if (!session) {
                throw new UnauthorizedError("No valid session found");
            }
            req.authcoreSession = session;
            req.authcore = session.claims;
            next();
        }
        catch (err) {
            next(err instanceof UnauthorizedError ? err : new UnauthorizedError(err.message));
        }
    };
}
//# sourceMappingURL=middleware.js.map