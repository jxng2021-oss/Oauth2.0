import { describe, it, expect, vi, beforeEach } from "vitest";
import jwt from "jsonwebtoken";

/**
 * Regression coverage for Finding OAUTH-06 / Ticket SEC-009
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, access tokens carried only the non-standard `clientId` claim and no `iss` at
 * all — a standards-conformant resource server or SDK expecting `aud`/`iss` (as the sibling
 * id_token already provides) had nothing to validate against. This suite signs a real access
 * token through IssueTokenSet (real RS256 key pair, mocked DB/keyService plumbing) and decodes
 * it to assert `aud` and `iss` are present and correct, alongside the still-present `clientId`
 * (additive, not a replacement — see the ticket's implementation boundary).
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
import { env } from "../../lib/env.js";

const PUBLIC_CLIENT_ID = "public-client-id-1";

describe("Access token standard claims — iss/aud (SEC-009 / OAUTH-06)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("IssueTokenSet's access token includes iss matching the discovery issuer and aud matching the requesting client, alongside the still-present clientId", async () => {
        const tokens = await tokenService.IssueTokenSet({
            userId: "user-1",
            oauthClientId: "oauth-client-row-1",
            publicClientId: PUBLIC_CLIENT_ID,
            scope: "openid profile",
            role: "USER",
            email: "user@example.com",
            emailVerified: true,
        });

        const decoded = jwt.decode(tokens.accessToken) as Record<string, unknown>;

        expect(decoded.iss).toBe(env.AUTH_SERVER_URL);
        expect(decoded.aud).toBe(PUBLIC_CLIENT_ID);
        expect(decoded.clientId).toBe(PUBLIC_CLIENT_ID);
    });

    it("IssueDirectLoginTokenSet's access token also includes iss/aud (dashboard-login path)", async () => {
        const tokens = await tokenService.IssueDirectLoginTokenSet({
            userId: "user-1",
            oauthClientId: "oauth-client-row-1",
            publicClientId: PUBLIC_CLIENT_ID,
            role: "USER",
            email: "user@example.com",
        });

        const decoded = jwt.decode(tokens.accessToken) as Record<string, unknown>;

        expect(decoded.iss).toBe(env.AUTH_SERVER_URL);
        expect(decoded.aud).toBe(PUBLIC_CLIENT_ID);
    });
});
