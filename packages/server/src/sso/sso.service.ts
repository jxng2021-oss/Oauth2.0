import crypto from "crypto";
import type { Request, Response } from "express";
import { prisma } from "../lib/prisma.js";

export const SSO_COOKIE_NAME = "authcore_sso_session";
const SSO_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface SsoAccount {
    userId: string;
    email: string;
    givenName: string | null;
    familyName: string | null;
    picture: string | null;
    lastUsedAt: Date;
}

function hash(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex");
}

function cookieOptions() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: (process.env.NODE_ENV === "production" ? "none" : "lax") as "none" | "lax",
        maxAge: SSO_SESSION_TTL_MS,
    };
}

export const ssoService = {

    /** Reads the raw SSO cookie value from the request, if present. */
    getBrowserToken(req: Request): string | undefined {
        return req.cookies?.[SSO_COOKIE_NAME];
    },

    /**
     * Lists the accounts recognized as recently signed in on this browser (non-expired),
     * most recently used first. Returns an empty array if there's no cookie or nothing
     * valid for it.
     */
    async listAccounts(req: Request): Promise<SsoAccount[]> {

        const rawToken = this.getBrowserToken(req);
        if (!rawToken) return [];

        const rows = await prisma.ssoSession.findMany({
            where: { browserToken: hash(rawToken), expiresAt: { gt: new Date() } },
            include: { user: true },
            orderBy: { lastUsedAt: "desc" },
        });

        return rows.map((row) => ({
            userId: row.userId,
            email: row.user.email,
            givenName: row.user.givenName,
            familyName: row.user.familyName,
            picture: row.user.picture,
            lastUsedAt: row.lastUsedAt,
        }));
    },

    /**
     * Confirms `userId` is one of the accounts recognized on this browser (used before
     * acting on a user-supplied account choice, so a request can't just claim an
     * arbitrary user id that was never actually signed in on this browser).
     */
    async isRecognized(req: Request, userId: string): Promise<boolean> {

        const rawToken = this.getBrowserToken(req);
        if (!rawToken) return false;

        const row = await prisma.ssoSession.findUnique({
            where: { browserToken_userId: { browserToken: hash(rawToken), userId } },
        });

        return Boolean(row && row.expiresAt > new Date());
    },

    /**
     * Records (or refreshes) that `userId` has signed in via the OAuth flow on this
     * browser. Issues a new browser cookie if one doesn't already exist, otherwise reuses
     * it so multiple accounts on the same browser share one browser token.
     */
    async recordLogin(req: Request, res: Response, userId: string): Promise<void> {

        let rawToken = this.getBrowserToken(req);

        if (!rawToken) {
            rawToken = crypto.randomBytes(32).toString("hex");
        }

        const expiresAt = new Date(Date.now() + SSO_SESSION_TTL_MS);

        await prisma.ssoSession.upsert({
            where: { browserToken_userId: { browserToken: hash(rawToken), userId } },
            update: { lastUsedAt: new Date(), expiresAt },
            create: { browserToken: hash(rawToken), userId, expiresAt },
        });

        res.cookie(SSO_COOKIE_NAME, rawToken, cookieOptions());
    },

    /**
     * Removes just `userId`'s own entry from this browser's recognized-accounts list (Finding
     * SESSION-01, Ticket SEC-044) — called on logout, so a logged-out account stops appearing in
     * this browser's SSO account picker and can no longer be silently re-authenticated via it.
     * Deliberately scoped to this one (browserToken, userId) row, not every account on the
     * browser: the schema already tracks each account independently
     * (`@@unique([browserToken, userId])`), so logging out of one account should not also sign
     * other accounts on a shared browser out of their own still-valid sessions. A no-op if
     * there's no SSO cookie or no matching row (e.g. this account was never added to the
     * picker on this browser, or already expired).
     */
    async revokeAccount(req: Request, userId: string): Promise<boolean> {

        const rawToken = this.getBrowserToken(req);
        if (!rawToken) return false;

        const deleted = await prisma.ssoSession.deleteMany({
            where: { browserToken: hash(rawToken), userId },
        });

        return deleted.count > 0;
    },
};
