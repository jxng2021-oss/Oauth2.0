import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding OAUTH-05 / Ticket SEC-008
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, token.controller.ts authenticated clients purely by client_secret presence +
 * clientType, never reading OAuthClient.tokenEndpointAuthMethod. Two concrete gaps this closes:
 * (1) a client registered to require a secret (client_secret_post/basic) could not be forced to
 * present one just by inspecting clientType alone in every code path (the two grant branches had
 * independently-written, easily-divergent copies of this logic); (2) a PUBLIC client presenting
 * *any* client_secret value was silently accepted without that value ever being verified, because
 * clientService.validateCredentials only runs its bcrypt check when clientType==="CONFIDENTIAL".
 * Both are now closed by a single shared authenticateClient() helper that enforces the
 * registered tokenEndpointAuthMethod before any secret is looked at.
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
import { tokenValidator } from "../../validators/token.validator.js";
import { clientService } from "../../../clients/client.service.js";
import { clientRepository } from "../../../clients/client.repository.js";
import { tokenService } from "../../../token/index.js";
import { authorizationCodeService } from "../../services/authorization-code.service.js";
import { prisma } from "../../../lib/prisma.js";
import { auditService } from "../../../audit/audit.service.js";

const CLIENT_ID = "client-1";
const PUBLIC_CLIENT_ID = "public-client-id";

function baseClient(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        id: CLIENT_ID,
        clientId: PUBLIC_CLIENT_ID,
        enabled: true,
        clientType: "CONFIDENTIAL",
        tokenEndpointAuthMethod: "CLIENT_SECRET_POST",
        application: { isActive: true },
        accessTokenLifetimeSeconds: null,
        refreshTokenLifetimeSeconds: null,
        ...overrides,
    };
}

function buildReqRes() {
    const req: any = { body: {}, ip: "203.0.113.1", get: () => "test-agent" };
    const res: any = { json: vi.fn(), set: vi.fn() };
    const next = vi.fn();
    return { req, res, next };
}

describe("token endpoint — tokenEndpointAuthMethod enforcement (SEC-008 / OAUTH-05)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("authorization_code grant", () => {
        const grantParams = (client_secret?: string) => ({
            grant_type: "authorization_code" as const,
            code: "code-1",
            client_id: PUBLIC_CLIENT_ID,
            client_secret,
            code_verifier: "verifier",
            redirect_uri: "https://app.example.com/callback",
        });

        it("rejects a client_secret_post-registered client that omits its secret, distinctly audit-logged", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams(undefined));
            (clientRepository.findByPublicClientId as any).mockResolvedValue(
                baseClient({ tokenEndpointAuthMethod: "CLIENT_SECRET_POST" })
            );

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
            expect(clientService.validateCredentials).not.toHaveBeenCalled();
            expect(auditService.logClientAuthMethodMismatch).toHaveBeenCalledWith(
                CLIENT_ID,
                "CLIENT_SECRET_POST",
                "missing_secret",
                "203.0.113.1",
                "test-agent"
            );
        });

        it("rejects a none-registered (public) client that presents a client_secret, distinctly audit-logged — closes the previous silent no-op where an unverified secret was accepted", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams("some-secret-value"));
            (clientRepository.findByPublicClientId as any).mockResolvedValue(
                baseClient({ tokenEndpointAuthMethod: "NONE", clientType: "PUBLIC" })
            );

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
            // The bcrypt-verification path must never be reached with an unexpected secret.
            expect(clientService.validateCredentials).not.toHaveBeenCalled();
            expect(auditService.logClientAuthMethodMismatch).toHaveBeenCalledWith(
                CLIENT_ID,
                "NONE",
                "unexpected_secret",
                "203.0.113.1",
                "test-agent"
            );
        });

        it("allows a client_secret_post-registered client presenting the correct secret (delegates to unchanged bcrypt verification)", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams("correct-secret"));
            (clientRepository.findByPublicClientId as any).mockResolvedValue(baseClient());
            (clientService.validateCredentials as any).mockResolvedValue(baseClient());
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

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(clientService.validateCredentials).toHaveBeenCalledWith(PUBLIC_CLIENT_ID, "correct-secret");
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ access_token: "at" }));
            expect(auditService.logClientAuthMethodMismatch).not.toHaveBeenCalled();
        });

        it("allows a none-registered (public) client presenting no secret (unchanged public-client flow)", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams(undefined));
            (clientRepository.findByPublicClientId as any).mockResolvedValue(
                baseClient({ tokenEndpointAuthMethod: "NONE", clientType: "PUBLIC" })
            );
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

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(clientService.validateCredentials).not.toHaveBeenCalled();
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ access_token: "at" }));
        });
    });

    describe("refresh_token grant — same shared enforcement", () => {
        const grantParams = (client_secret?: string) => ({
            grant_type: "refresh_token" as const,
            refresh_token: "refresh-1",
            client_id: PUBLIC_CLIENT_ID,
            client_secret,
        });

        it("rejects a client_secret_post-registered client that omits its secret", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams(undefined));
            (clientRepository.findByPublicClientId as any).mockResolvedValue(
                baseClient({ tokenEndpointAuthMethod: "CLIENT_SECRET_POST" })
            );

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
            expect(tokenService.rotateRefreshToken).not.toHaveBeenCalled();
        });

        it("allows a client_secret_post-registered client presenting the correct secret", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams("correct-secret"));
            (clientRepository.findByPublicClientId as any).mockResolvedValue(baseClient());
            (clientService.validateCredentials as any).mockResolvedValue(baseClient());
            (tokenService.rotateRefreshToken as any).mockResolvedValue({
                accessToken: "at",
                idToken: "it",
                refreshToken: "rt",
                tokenType: "Bearer",
                expiresIn: 3600,
                scope: "openid",
            });

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ access_token: "at" }));
        });
    });
});
