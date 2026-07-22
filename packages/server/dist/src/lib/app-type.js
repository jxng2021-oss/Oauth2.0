import { env } from "./env.js";
// Finding SESSION-02 (part 1) / Ticket SEC-045 — the authoritative, server-verified mapping from
// request origin to app type. These are exactly the same URLs the CORS middleware (index.ts)
// already validates the Origin header against before a cross-origin request is even allowed
// through — so this list isn't a new trust boundary, it's reusing one that already exists.
// Client-controlled input (the x-app-type header) can no longer override this; see below.
//
// OAUTH_URL must be included here alongside the other three first-party origins — omitting it
// previously caused every oauth-app request to fall through to the "accounts" default below,
// silently reusing the accounts app's own accounts_access_token/accounts_refresh_token cookie
// names for the hosted login/consent flow. That collision let the two apps clobber each other's
// session cookies when both were active in the same browser, surfacing as a spurious
// `401 missing_token` on /oauth/consent shortly after a successful /oauth/callback.
function buildOriginAppTypeMap() {
    return {
        [new URL(env.CONSOLE_URL).origin]: "console",
        [new URL(env.ADMIN_URL).origin]: "admin",
        [new URL(env.ACCOUNTS_URL).origin]: "accounts",
        [new URL(env.OAUTH_URL).origin]: "oauth",
    };
}
const ORIGIN_APP_TYPE_MAP = buildOriginAppTypeMap();
function extractOrigin(headerValue) {
    if (!headerValue)
        return null;
    try {
        return new URL(headerValue).origin;
    }
    catch {
        return null;
    }
}
export function resolveAppType(req) {
    // Origin is set by the browser itself on every cross-origin fetch/XHR (which every one of
    // these first-party frontends' API calls is, being on a different port than the API server)
    // and cannot be overridden by page JavaScript — unlike a custom header, a script running on
    // one app's origin cannot make the browser lie about what that origin actually is. Referer
    // is a same-shape fallback for the rare case Origin itself is absent.
    const requestOrigin = extractOrigin(req.headers.origin) ??
        extractOrigin(req.headers.referer);
    const resolved = (requestOrigin && ORIGIN_APP_TYPE_MAP[requestOrigin]) || "accounts";
    // Finding SESSION-02 / Ticket SEC-045 — x-app-type is no longer authoritative for
    // cookie/session selection (a script on one app's origin could previously set this header to
    // direct the server at a *different* app's cookie entirely). It's read here only for
    // transition-period observability, per the ticket's own requirement: any disagreement is
    // logged so a legitimate caller that was actually relying on the header overriding
    // origin-based inference is visible rather than silently broken.
    const headerHint = req.headers["x-app-type"];
    if (headerHint &&
        (headerHint === "console" || headerHint === "accounts" || headerHint === "admin" || headerHint === "oauth") &&
        headerHint !== resolved) {
        console.warn(`[app-type-header-origin-mismatch] x-app-type header="${headerHint}" but origin-resolved="${resolved}" (origin="${req.headers.origin ?? ""}", referer="${req.headers.referer ?? ""}") — the header is ignored, origin-based resolution is authoritative`);
    }
    return resolved;
}
export function appCookieNames(appType) {
    return {
        accessTokenName: `${appType}_access_token`,
        refreshTokenName: `${appType}_refresh_token`,
    };
}
// Finding SESSION-02 (part 2 of 2) / Ticket SEC-046 — real browser-enforced cookie isolation for
// the highest-privilege app. The admin app's own login/me/logout calls are aliased under
// /internal-admin/auth/* (see internal-admin/admin-auth.routes.ts) specifically so this Path
// restriction doesn't break them — every other admin dashboard action already lives under
// /internal-admin/* anyway. With this Path set, a script on any other app's origin holding an
// admin cookie (however it got one) can no longer have the browser attach it to a /users/*
// request; the browser will only ever send it to /internal-admin/*.
//
// console/accounts remain Path=/ (unchanged) — this is the ticket's own accepted "at minimum"
// partial mitigation (option b), not full per-app isolation for every pair of apps; the finding's
// own stated impact is specifically about escalation *into* the admin surface, which this closes.
export function appCookiePath(appType) {
    return appType === "admin" ? "/internal-admin" : "/";
}
