import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding RTOK-14 / Ticket SEC-043
 * (docs/security/SECURITY-CONTROL-MATRIX.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, the /oauth/token JSON response always included the raw refresh_token
 * regardless of clientType, so a PUBLIC client (a browser SPA or native/mobile app — no secure
 * place to hold a long-lived bearer credential) could receive one directly, same as a
 * CONFIDENTIAL server-side client. This suite drives the ticket's own required test: a public
 * client's token exchange no longer includes refresh_token in the JSON body post-enforcement,
 * for both grant types, while confidential clients are unaffected — plus the ticket's required
 * transition-period observability (a metric/warning fires on every suppression).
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

vi.mock("../../../metrics/metrics.service.js", () => ({
    metricsService: { incrementPublicClientRefreshTokenSuppressed: vi.fn() },
}));

import { tokenController } from "../token.controller.js";
import { tokenValidator } from "../../validators/token.validator.js";
import { clientRepository } from "../../../clients/client.repository.js";
import { tokenService } from "../../../token/index.js";
import { authorizationCodeService } from "../../services/authorization-code.service.js";
import { prisma } from "../../../lib/prisma.js";
import { metricsService } from "../../../metrics/metrics.service.js";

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

const TOKENS = {
    accessToken: "at",
    idToken: "it",
    refreshToken: "rt",
    tokenType: "Bearer",
    expiresIn: 3600,
    scope: "openid",
};

describe("Public clients do not receive refresh_token in the /oauth/token JSON body (SEC-043 / RTOK-14)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("authorization_code grant", () => {
        const grantParams = () => ({
            grant_type: "authorization_code" as const,
            code: "code-1",
            client_id: PUBLIC_CLIENT_ID,
            client_secret: undefined,
            code_verifier: "verifier",
            redirect_uri: "https://app.example.com/callback",
        });

        it("ticket's required test: a public client no longer receives refresh_token in the JSON body", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams());
            (clientRepository.findByPublicClientId as any).mockResolvedValue(
                baseClient({ clientType: "PUBLIC", tokenEndpointAuthMethod: "NONE" })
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
            (tokenService.IssueTokenSet as any).mockResolvedValue(TOKENS);

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).not.toHaveBeenCalled();
            const body = res.json.mock.calls[0][0];
            expect(body.access_token).toBe("at");
            expect(body).not.toHaveProperty("refresh_token");
            expect(metricsService.incrementPublicClientRefreshTokenSuppressed).toHaveBeenCalledTimes(1);
        });

        it("a confidential client is unaffected — still receives refresh_token", async () => {
            (tokenValidator.validate as any).mockReturnValue({ ...grantParams(), client_secret: "correct-secret" });
            (clientRepository.findByPublicClientId as any).mockResolvedValue(baseClient());
            const { clientService } = await import("../../../clients/client.service.js");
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
            (tokenService.IssueTokenSet as any).mockResolvedValue(TOKENS);

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).not.toHaveBeenCalled();
            const body = res.json.mock.calls[0][0];
            expect(body.refresh_token).toBe("rt");
            expect(metricsService.incrementPublicClientRefreshTokenSuppressed).not.toHaveBeenCalled();
        });
    });

    describe("refresh_token grant", () => {
        const grantParams = () => ({
            grant_type: "refresh_token" as const,
            refresh_token: "refresh-1",
            client_id: PUBLIC_CLIENT_ID,
            client_secret: undefined,
        });

        it("ticket's required test: a public client no longer receives refresh_token in the JSON body", async () => {
            (tokenValidator.validate as any).mockReturnValue(grantParams());
            (clientRepository.findByPublicClientId as any).mockResolvedValue(
                baseClient({ clientType: "PUBLIC", tokenEndpointAuthMethod: "NONE" })
            );
            (tokenService.rotateRefreshToken as any).mockResolvedValue(TOKENS);

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).not.toHaveBeenCalled();
            const body = res.json.mock.calls[0][0];
            expect(body.access_token).toBe("at");
            expect(body).not.toHaveProperty("refresh_token");
            expect(metricsService.incrementPublicClientRefreshTokenSuppressed).toHaveBeenCalledTimes(1);
            // The refresh token is checked against the client that authenticated (RFC 6749 section 6).
            expect(tokenService.rotateRefreshToken).toHaveBeenCalledWith(
                "refresh-1",
                baseClient({ clientType: "PUBLIC" }).id
            );
        });

        it("a confidential client is unaffected — still receives refresh_token", async () => {
            (tokenValidator.validate as any).mockReturnValue({ ...grantParams(), client_secret: "correct-secret" });
            (clientRepository.findByPublicClientId as any).mockResolvedValue(baseClient());
            const { clientService } = await import("../../../clients/client.service.js");
            (clientService.validateCredentials as any).mockResolvedValue(baseClient());
            (tokenService.rotateRefreshToken as any).mockResolvedValue(TOKENS);

            const { req, res, next } = buildReqRes();
            await tokenController.issueToken(req, res, next);

            expect(next).not.toHaveBeenCalled();
            const body = res.json.mock.calls[0][0];
            expect(body.refresh_token).toBe("rt");
            expect(metricsService.incrementPublicClientRefreshTokenSuppressed).not.toHaveBeenCalled();
        });
    });

    it("a public client whose rotation response happens to omit refresh_token anyway doesn't double-count the metric", async () => {
        (tokenValidator.validate as any).mockReturnValue({
            grant_type: "refresh_token" as const,
            refresh_token: "refresh-1",
            client_id: PUBLIC_CLIENT_ID,
            client_secret: undefined,
        });
        (clientRepository.findByPublicClientId as any).mockResolvedValue(
            baseClient({ clientType: "PUBLIC", tokenEndpointAuthMethod: "NONE" })
        );
        (tokenService.rotateRefreshToken as any).mockResolvedValue({ ...TOKENS, refreshToken: undefined });

        const { req, res, next } = buildReqRes();
        await tokenController.issueToken(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(metricsService.incrementPublicClientRefreshTokenSuppressed).not.toHaveBeenCalled();
    });
});
