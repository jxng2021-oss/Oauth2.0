import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding OAUTH-07 / Ticket SEC-011
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, IssueTokenSet unconditionally built and returned an ID token for every
 * authorization_code/refresh_token exchange, regardless of requested scope — over-issuing OIDC
 * identity claims (email, name, picture) to resource-only integrations that never asked for
 * "openid". This suite confirms id_token is withheld when "openid" isn't in the granted scope,
 * and still issued normally when it is.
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
        getActiveKey: vi.fn().mockResolvedValue({
            kid: "test-kid-1",
            decryptedPrivateKey: privateKey,
            publicKey,
        }),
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

const BASE_PARAMS = {
    userId: "user-1",
    oauthClientId: "oauth-client-row-1",
    publicClientId: "public-client-id-1",
    role: "USER",
    email: "user@example.com",
    emailVerified: true,
};

describe("ID token issuance gated on the openid scope (SEC-011 / OAUTH-07)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("withholds id_token when the granted scope does not include openid", async () => {
        const tokens = await tokenService.IssueTokenSet({ ...BASE_PARAMS, scope: "read write" });

        expect(tokens.idToken).toBeUndefined();
        // Confirms the field is genuinely absent from what would be JSON-serialized in the
        // token response, not merely an empty string.
        expect(JSON.stringify(tokens)).not.toContain("idToken");
    });

    it("still issues id_token when openid is present alongside other scopes", async () => {
        const tokens = await tokenService.IssueTokenSet({ ...BASE_PARAMS, scope: "openid read write" });

        expect(tokens.idToken).toEqual(expect.any(String));
    });

    it("still issues id_token for the standard openid profile email scope (unchanged default behavior)", async () => {
        const tokens = await tokenService.IssueTokenSet({ ...BASE_PARAMS, scope: "openid profile email" });

        expect(tokens.idToken).toEqual(expect.any(String));
    });
});
