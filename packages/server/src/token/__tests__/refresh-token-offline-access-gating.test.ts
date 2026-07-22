import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding OAUTH-12 / Ticket SEC-014
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, a refresh token was always minted regardless of whether "offline_access" was
 * requested. Per the ticket's own required product decision (confirmed with the user before
 * implementation), this is a per-Application opt-in policy (OAuthClient.offlineAccessRequired,
 * default false = today's always-issue behavior for every existing/new client), not a global
 * rule — so this suite covers both the default (unaffected) behavior and the opted-in policy.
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
        accessToken: { create: vi.fn().mockResolvedValue({}) },
        refreshToken: { create: vi.fn().mockResolvedValue({}) },
    },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { setex: vi.fn(), get: vi.fn(), del: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logTokenRefreshed: vi.fn(), logTokenReuseDetected: vi.fn() },
}));

import { tokenService } from "../token.service.js";
import { prisma } from "../../lib/prisma.js";

const BASE_PARAMS = {
    userId: "user-1",
    oauthClientId: "oauth-client-row-1",
    publicClientId: "public-client-id-1",
    role: "USER",
    email: "user@example.com",
    emailVerified: true,
};

describe("Refresh-token issuance gated on offline_access when a client opts in (SEC-014 / OAUTH-12)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("default behavior (offlineAccessRequired omitted/false): a refresh token is still issued without offline_access in scope — unaffected, matches every existing client today", async () => {
        const tokens = await tokenService.IssueTokenSet({ ...BASE_PARAMS, scope: "openid profile" });

        expect(tokens.refreshToken).toEqual(expect.any(String));
        expect(prisma.refreshToken.create).toHaveBeenCalled();
    });

    it("opted-in client (offlineAccessRequired: true), scope without offline_access: no refresh_token in the response", async () => {
        const tokens = await tokenService.IssueTokenSet({
            ...BASE_PARAMS,
            scope: "openid profile",
            offlineAccessRequired: true,
        });

        expect(tokens.refreshToken).toBeUndefined();
        expect(JSON.stringify(tokens)).not.toContain("refreshToken");
        expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });

    it("opted-in client, scope including offline_access: refresh_token is issued normally", async () => {
        const tokens = await tokenService.IssueTokenSet({
            ...BASE_PARAMS,
            scope: "openid profile offline_access",
            offlineAccessRequired: true,
        });

        expect(tokens.refreshToken).toEqual(expect.any(String));
        expect(prisma.refreshToken.create).toHaveBeenCalled();
    });

    it("the access token is still issued even when the refresh token is withheld", async () => {
        const tokens = await tokenService.IssueTokenSet({
            ...BASE_PARAMS,
            scope: "openid profile",
            offlineAccessRequired: true,
        });

        expect(tokens.accessToken).toEqual(expect.any(String));
    });
});
