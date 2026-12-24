import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding OAUTH-08 / Ticket SEC-012
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * RFC 6749 §5.1 requires the authorization server to include Cache-Control: no-store and
 * Pragma: no-cache on token responses, so a caching intermediary never retains a response body
 * containing live credentials. Before the fix, no Cache-Control header was set anywhere in
 * token.controller.ts. This suite exercises the real route wiring via supertest and asserts the
 * headers on both a successful token response and an error response from the same endpoint.
 */

vi.mock("../../validators/token.validator.js", () => ({
    tokenValidator: { validate: vi.fn() },
}));

vi.mock("../../services/authorization-code.service.js", () => ({
    authorizationCodeService: { consumeCode: vi.fn() },
}));

vi.mock("../../../clients/client.service.js", () => ({
    clientService: { validateCredentials: vi.fn() },
}));

vi.mock("../../../token/index.js", () => ({
    tokenService: { IssueTokenSet: vi.fn(), rotateRefreshToken: vi.fn() },
}));

vi.mock("../../../clients/client.repository.js", () => ({
    clientRepository: { findByPublicClientId: vi.fn() },
}));

vi.mock("../../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn() } },
}));

vi.mock("../../../audit/audit.service.js", () => ({
    auditService: { logTokenIssued: vi.fn(), logClientAuthMethodMismatch: vi.fn() },
}));

vi.mock("../../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForClient: vi.fn() },
}));

import { tokenController } from "../token.controller.js";
import { errorMiddleware, AppError } from "../../../middleware/error.middleware.js";
import { tokenValidator } from "../../validators/token.validator.js";
import { clientRepository } from "../../../clients/client.repository.js";
import { authorizationCodeService } from "../../services/authorization-code.service.js";
import { tokenService } from "../../../token/index.js";
import { prisma } from "../../../lib/prisma.js";

const PUBLIC_CLIENT_ID = "public-client-id";
const CLIENT_ID = "client-1";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.post("/oauth/token", tokenController.issueToken);
    app.use(errorMiddleware);
    return app;
}

describe("POST /oauth/token — Cache-Control: no-store (SEC-012 / OAUTH-08)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("includes Cache-Control: no-store and Pragma: no-cache on a successful token response", async () => {
        (tokenValidator.validate as any).mockReturnValue({
            grant_type: "authorization_code",
            code: "code-1",
            client_id: PUBLIC_CLIENT_ID,
            client_secret: undefined,
            code_verifier: "verifier",
            redirect_uri: "https://app.example.com/callback",
        });
        (clientRepository.findByPublicClientId as any).mockResolvedValue({
            id: CLIENT_ID,
            clientId: PUBLIC_CLIENT_ID,
            enabled: true,
            tokenEndpointAuthMethod: "NONE",
            application: { isActive: true },
        });
        (authorizationCodeService.consumeCode as any).mockResolvedValue({
            userId: "user-1",
            scope: "openid",
            nonce: null,
            correlationId: null,
            ip: null,
            userAgent: null,
        });
        (prisma.user.findUnique as any).mockResolvedValue({
            id: "user-1",
            email: "u@example.com",
            role: "USER",
            emailVerified: true,
        });
        (tokenService.IssueTokenSet as any).mockResolvedValue({
            accessToken: "at",
            idToken: "it",
            refreshToken: "rt",
            tokenType: "Bearer",
            expiresIn: 3600,
            scope: "openid",
        });

        const res = await request(buildApp()).post("/oauth/token").send({});

        expect(res.status).toBe(200);
        expect(res.headers["cache-control"]).toBe("no-store");
        expect(res.headers["pragma"]).toBe("no-cache");
    });

    it("includes Cache-Control: no-store and Pragma: no-cache on an error response from the same endpoint", async () => {
        (tokenValidator.validate as any).mockImplementation(() => {
            throw new AppError(400, "invalid_request", "grant_type is required");
        });

        const res = await request(buildApp()).post("/oauth/token").send({});

        expect(res.status).toBe(400);
        expect(res.headers["cache-control"]).toBe("no-store");
        expect(res.headers["pragma"]).toBe("no-cache");
    });
});
