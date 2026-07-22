import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding OAUTH-11 / Ticket SEC-013
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, tokenService.revokeToken accepted any raw token string with no cross-check
 * that it belonged to the authenticated caller — a logged-in user could revoke another user's
 * token if they somehow obtained the raw value. This suite unit-tests revokeToken directly (the
 * actual location of the ownership check — see the sibling
 * oauth/controllers/__tests__/revoke-ownership.test.ts for the controller-wiring test), driving
 * a "User A attempts to revoke a token known to belong to User B" scenario per the ticket's own
 * required test.
 */

const { publicKey, privateKey } = vi.hoisted(() => {
    const crypto = require("crypto");
    return crypto.generateKeyPairSync("rsa", {
        modulusLength: 2048,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
});

vi.mock("../../keys/key.service.ts", () => ({
    keyService: {
        getActiveKey: vi.fn().mockResolvedValue({ kid: "test-kid-1", decryptedPrivateKey: privateKey, publicKey }),
    },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        refreshToken: { findUnique: vi.fn(), update: vi.fn() },
        accessToken: { findUnique: vi.fn(), update: vi.fn() },
        tokenBlacklist: { upsert: vi.fn() },
    },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { setex: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logTokenRefreshed: vi.fn(), logTokenReuseDetected: vi.fn() },
}));

import { tokenService } from "../token.service.js";
import { prisma } from "../../lib/prisma.js";

const USER_B_OWNER = "user-b-owner";
const USER_A_ATTACKER = "user-a-attacker";
const CLIENT_ID = "oauth-client-1";
const TOKEN_VALUE = "raw-refresh-token-belonging-to-user-b";

describe("tokenService.revokeToken — ownership enforcement (SEC-013 / OAUTH-11)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (prisma.refreshToken.findUnique as any).mockResolvedValue({
            userId: USER_B_OWNER,
            oauthClientId: CLIENT_ID,
        });
    });

    it("User A cannot revoke a token known to belong to User B — treated identically to an unknown token (null, no side effects)", async () => {
        const result = await tokenService.revokeToken(TOKEN_VALUE, "REFRESH", USER_A_ATTACKER);

        expect(result).toBeNull();
        expect(prisma.refreshToken.update).not.toHaveBeenCalled();
        expect(prisma.tokenBlacklist.upsert).not.toHaveBeenCalled();
    });

    it("the owning user (User B) can revoke their own token", async () => {
        (prisma.refreshToken.update as any).mockResolvedValue({});

        const result = await tokenService.revokeToken(TOKEN_VALUE, "REFRESH", USER_B_OWNER);

        expect(result).toEqual({ userId: USER_B_OWNER, oauthClientId: CLIENT_ID });
        expect(prisma.refreshToken.update).toHaveBeenCalled();
        expect(prisma.tokenBlacklist.upsert).toHaveBeenCalled();
    });

    it("an unknown token is still a no-op (RFC 7009), unaffected by the ownership check", async () => {
        (prisma.refreshToken.findUnique as any).mockResolvedValue(null);

        const result = await tokenService.revokeToken(TOKEN_VALUE, "REFRESH", USER_A_ATTACKER);

        expect(result).toBeNull();
    });

    it("backward-compatible: omitting requestingUserId (e.g. auth.controller.ts's cookie-sourced logout) skips the ownership check entirely", async () => {
        (prisma.refreshToken.update as any).mockResolvedValue({});

        const result = await tokenService.revokeToken(TOKEN_VALUE, "REFRESH");

        expect(result).toEqual({ userId: USER_B_OWNER, oauthClientId: CLIENT_ID });
    });
});
