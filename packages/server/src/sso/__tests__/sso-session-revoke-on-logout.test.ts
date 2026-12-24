import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding SESSION-01 / Ticket SEC-044
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, sso.service.ts had no revoke/remove method at all, and logout() never
 * referenced it — a logged-out account remained recognized by the browser's SSO account picker
 * and could be silently re-authenticated via /oauth/authorize with no further credential check.
 * This suite covers: (1) ssoService.revokeAccount, unit-tested against a real in-memory
 * prisma.ssoSession simulation, confirming it removes only the caller's own (browserToken,
 * userId) row and leaves other accounts sharing the same browser untouched (the schema's own
 * `@@unique([browserToken, userId])` shape is per-account, not per-browser); (2) the ticket's
 * own required end-to-end scenario driven at the service layer — record a login (cookie +
 * SsoSession row created), call logout's revocation, then confirm listAccounts on that same
 * cookie no longer includes the account. The auth.controller.ts logout wiring itself is covered
 * separately in src/users/__tests__/logout-sso-revocation.test.ts.
 */

let ssoSessions: Array<{ browserToken: string; userId: string; expiresAt: Date }>;

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        ssoSession: {
            deleteMany: vi.fn(({ where }: any) => {
                const before = ssoSessions.length;
                ssoSessions = ssoSessions.filter(
                    (s) => !(s.browserToken === where.browserToken && s.userId === where.userId)
                );
                return Promise.resolve({ count: before - ssoSessions.length });
            }),
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve(
                    ssoSessions
                        .filter((s) => s.browserToken === where.browserToken && s.expiresAt > new Date())
                        .map((s) => ({
                            ...s,
                            user: {
                                email: `${s.userId}@example.com`,
                                givenName: null,
                                familyName: null,
                                picture: null,
                            },
                        }))
                )
            ),
            upsert: vi.fn(({ where, create }: any) => {
                const existing = ssoSessions.find(
                    (s) =>
                        s.browserToken === where.browserToken_userId.browserToken &&
                        s.userId === where.browserToken_userId.userId
                );
                if (existing) {
                    existing.expiresAt = create.expiresAt;
                } else {
                    ssoSessions.push({
                        browserToken: create.browserToken,
                        userId: create.userId,
                        expiresAt: create.expiresAt,
                    });
                }
                return Promise.resolve({});
            }),
        },
    },
}));

import { ssoService, SSO_COOKIE_NAME } from "../sso.service.js";
import crypto from "crypto";

function hash(v: string): string {
    return crypto.createHash("sha256").update(v).digest("hex");
}

const RAW_TOKEN = "raw-browser-token";
const USER_A = "user-a";
const USER_B = "user-b";

function fakeReq(cookieValue?: string): any {
    return { cookies: cookieValue ? { [SSO_COOKIE_NAME]: cookieValue } : {} };
}

describe("ssoService.revokeAccount removes only the caller's own account from the browser's picker (SEC-044 / SESSION-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        ssoSessions = [];
    });

    it("removes the (browserToken, userId) row for the caller only, leaving other accounts on the same browser untouched", async () => {
        ssoSessions.push(
            { browserToken: hash(RAW_TOKEN), userId: USER_A, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
            { browserToken: hash(RAW_TOKEN), userId: USER_B, expiresAt: new Date(Date.now() + 60 * 60 * 1000) }
        );

        const revoked = await ssoService.revokeAccount(fakeReq(RAW_TOKEN), USER_A);

        expect(revoked).toBe(true);
        expect(ssoSessions).toHaveLength(1);
        expect(ssoSessions[0].userId).toBe(USER_B);
    });

    it("returns false and is a no-op when there is no SSO cookie", async () => {
        const revoked = await ssoService.revokeAccount(fakeReq(undefined), USER_A);
        expect(revoked).toBe(false);
    });

    it("returns false when there is no matching row (already expired/never added)", async () => {
        const revoked = await ssoService.revokeAccount(fakeReq(RAW_TOKEN), USER_A);
        expect(revoked).toBe(false);
    });

    it("ticket's required scenario: after login then logout-revocation, the account no longer appears via listAccounts on that same browser cookie", async () => {
        const req = fakeReq(RAW_TOKEN);
        const res: any = { cookie: vi.fn() };

        await ssoService.recordLogin(req, res, USER_A);
        expect(await ssoService.listAccounts(req)).toHaveLength(1);

        await ssoService.revokeAccount(req, USER_A);

        expect(await ssoService.listAccounts(req)).toHaveLength(0);
    });
});

// The auth.controller.ts logout wiring itself (POST /users/logout calling ssoService.revokeAccount
// and logging SSO_SESSION_REVOKED) is covered separately in
// src/users/__tests__/logout-sso-revocation.test.ts — kept in its own file with static mocks,
// since auth.controller.ts pulls in many real transitive dependencies (google/github auth
// services, redis, prisma, etc.) that are cheaper and more reliable to mock once up front than
// to reset/re-mock per test via vi.resetModules().
