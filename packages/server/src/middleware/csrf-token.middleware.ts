import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { forLog } from "../lib/sanitize.js";

/**
 * Double-submit-cookie CSRF defense-in-depth, layered on top of the Origin/Referer check
 * (`csrf-origin.middleware.ts`) already covering Finding API-01 / Ticket SEC-021 (21b) — see
 * docs/security/SECURITY-REMEDIATION-BACKLOG.md's SEC-021 status note for why a token-based
 * mechanism was still tracked as the ticket's "complete coverage" bar beyond Origin verification
 * alone.
 *
 * A `csrf_token` cookie is issued (if missing) on every request; its value is also echoed back
 * on a `x-csrf-token` *response* header (exposed via CORS `exposedHeaders`, see index.ts) so the
 * frontend can learn it. Frontends run on separate origins from the API (accounts.example.com vs.
 * api.example.com), so `document.cookie` on the frontend page can never read a cookie the API set
 * — cookies (and JS's `document.cookie` access to them) are scoped to the setting domain,
 * regardless of `httpOnly`. Carrying the value in a response header instead is what makes this
 * work in a cross-origin SPA + separate-API-domain architecture: the frontend captures it from
 * any authenticated response and echoes it back as a request header on the next mutating call.
 *
 * A cross-site attacker's forged request still has the victim's cookie attached automatically by
 * the browser, but the attacker's page was never CORS-permitted to read any AuthCore response
 * (a foreign origin gets no `Access-Control-Allow-Origin` match), so it never learns the token
 * value to put in the header — the same security property double-submit-cookie normally gets
 * from same-origin-only cookie readability, achieved here via CORS's origin allowlist instead.
 *
 * Exemptions mirror `verifyOrigin` exactly, since this middleware runs immediately after it and
 * only adds defense-in-depth for the same already-scoped threat model — not new false positives
 * against non-browser callers (SDK/server-to-server clients) `verifyOrigin` already exempts:
 * - Safe methods (GET/HEAD/OPTIONS) never mutate state.
 * - `Authorization: Bearer` requests aren't riding on ambient cookies.
 * - A request with neither Origin nor Referer is treated as a non-browser client (same
 *   reasoning as `verifyOrigin`) — by the time this middleware runs, `verifyOrigin` has already
 *   rejected any browser-shaped request with a foreign Origin/Referer, so anything reaching here
 *   either has a verified first-party Origin/Referer or none at all.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const CSRF_COOKIE_NAME = "csrf_token";
const CSRF_HEADER_NAME = "x-csrf-token";

function ensureCsrfToken(req: Request, res: Response): string {
    let token = req.cookies?.[CSRF_COOKIE_NAME];

    if (!token) {
        token = crypto.randomBytes(32).toString("hex");
        const isProd = process.env.NODE_ENV === "production";

        res.cookie(CSRF_COOKIE_NAME, token, {
            httpOnly: true, // only ever read back server-side; the frontend learns the value via the response header below
            secure: isProd,
            sameSite: isProd ? "none" : "lax",
            maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days, matching session_token's SESSION_TTL (SEC-053)
        });
    }

    res.set(CSRF_HEADER_NAME, token);
    return token;
}

export const verifyCsrfToken = (req: Request, res: Response, next: NextFunction): void => {
    const cookieToken = ensureCsrfToken(req, res);

    if (SAFE_METHODS.has(req.method)) {
        next();
        return;
    }

    if (req.headers.authorization?.startsWith("Bearer ")) {
        next();
        return;
    }

    if (!req.headers.origin && !req.headers.referer) {
        next();
        return;
    }

    const presented = req.headers[CSRF_HEADER_NAME];

    if (presented && presented === cookieToken) {
        next();
        return;
    }

    console.warn(`[csrf-token-rejected] method=${forLog(req.method)} path=${forLog(req.originalUrl)}`);

    res.status(403).json({ error: "csrf_token_mismatch", message: "CSRF token missing or invalid" });
};
