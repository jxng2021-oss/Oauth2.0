import type { Request, Response, NextFunction } from "express";
import { env } from "../lib/env.js";
import { forLog } from "../lib/sanitize.js";

/**
 * Lightweight, server-side CSRF mitigation for cookie-authenticated state-changing requests
 * (OWASP's "Verifying Origin With Standard Headers" pattern — see
 * docs/security/SECURITY-REMEDIATION-BACKLOG.md Ticket SEC-021 / Finding API-01).
 *
 * A malicious cross-site page cannot control the `Origin` header a browser attaches to a
 * request — the browser sets it, and it always reflects the page's own origin. Modern browsers
 * send `Origin` on every "unsafe" (non-GET/HEAD) request, same-origin or not. So: if `Origin`
 * (or, failing that, `Referer`) is present and doesn't match one of AuthCore's own first-party
 * frontends, the request did not originate from a page we trust with the caller's cookies —
 * reject it before it reaches any route handler.
 *
 * Deliberately narrow scope, matching what this specific check can and can't prove:
 * - Safe methods (GET/HEAD/OPTIONS) never mutate state — skipped entirely.
 * - Requests authenticating via `Authorization: Bearer` are not riding on ambient browser
 *   cookies, so a forged cross-site request gains nothing from them — CSRF doesn't apply, and
 *   this also keeps `/oauth/token`/`/oauth/revoke`'s legitimate server-to-server SDK callers
 *   (which never send an Origin header at all) unaffected.
 * - If neither `Origin` nor `Referer` is present at all, the request is allowed through: a
 *   browser cannot suppress `Origin` on an unsafe cross-site request, so its absence here means
 *   this almost certainly isn't a browser-driven forgery — most likely a legitimate non-browser
 *   API client. This is the same tradeoff RFC 6454 / OWASP's own guidance for this pattern
 *   documents explicitly; it is a real mitigation, not a substitute for a full token-based
 *   defense (tracked separately — see the Finding API-01 write-up for what remains open).
 */

const ALLOWED_ORIGINS = new Set([env.ACCOUNTS_URL, env.CONSOLE_URL, env.OAUTH_URL, env.ADMIN_URL]);

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function originFromHeaderValue(value: string): string | null {
    try {
        return new URL(value).origin;
    } catch {
        return null;
    }
}

export const verifyOrigin = (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) {
        next();
        return;
    }

    if (req.headers.authorization?.startsWith("Bearer ")) {
        next();
        return;
    }

    const origin = req.headers.origin;
    const referer = req.headers.referer;

    const candidate = origin ?? referer;

    if (!candidate) {
        next();
        return;
    }

    const candidateOrigin = origin ?? originFromHeaderValue(referer as string);

    if (candidateOrigin && ALLOWED_ORIGINS.has(candidateOrigin)) {
        next();
        return;
    }

    console.warn(
        `[csrf-origin-rejected] method=${forLog(req.method)} path=${forLog(req.originalUrl)} origin=${forLog(origin ?? "(none)")} referer=${forLog(referer ?? "(none)")}`
    );

    res.status(403).json({ error: "invalid_origin", message: "Request origin could not be verified" });
};
