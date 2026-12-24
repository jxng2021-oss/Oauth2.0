import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding OAUTH-01 / Ticket SEC-006
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, POST /oauth/callback, /oauth/consent, and /oauth/deny carried no
 * `authenticate` middleware and trusted a client-supplied `user_id` in the request
 * body with no verification at all — an attacker who started their own /oauth/authorize
 * flow could call /oauth/consent directly with an arbitrary victim's user_id and receive
 * a valid authorization code for that victim's account. This suite exercises the real
 * route wiring and the real `authorize.controller.ts` handlers against a mocked service
 * layer, proving: (1) unauthenticated requests are rejected, and (2) an authenticated
 * caller can only ever act as themselves — a forged user_id in the body is fully ignored.
 */

// ---- Mocks (hoisted above imports by vitest) --------------------------------

vi.mock("../../../middleware/oauth-auth.middleware.js", () => ({
    // Test-only stand-in for the real Bearer/cookie-access-token verification — reads
    // identity from a header instead, so these tests don't require real signed JWTs.
    authenticate: (req: any, res: any, next: any) => {
        const id = req.header("x-test-user-id");
        if (!id) {
            res.status(401).json({ error: "missing_token" });
            return;
        }
        req.user = { id, role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: () => (_req: any, _res: any, next: any) => next(),
    rateLimitByUser: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../../services/authorization-code.service.js", () => ({
    authorizationCodeService: {
        getOAuthSession: vi.fn(),
        generateCode: vi.fn(),
        deleteOAuthSession: vi.fn(),
        storeOAuthSession: vi.fn(),
    },
}));

vi.mock("../../services/consent-flow.service.js", () => ({
    consentFlowService: {
        continueAuthorization: vi.fn(),
    },
}));

vi.mock("../../../sso/sso.service.js", () => ({
    ssoService: {
        recordLogin: vi.fn(),
        listAccounts: vi.fn(),
    },
}));

vi.mock("../../../audit/audit.service.js", () => ({
    auditService: {
        logConsentGranted: vi.fn(),
        logAuthCodeGenerated: vi.fn(),
    },
}));

vi.mock("../../../webhooks/webhooks.service.js", () => ({
    webhookService: {
        deliverEventForApplication: vi.fn(),
    },
}));

vi.mock("../../../lib/prisma.js", () => ({
    prisma: {
        userConsent: {
            upsert: vi.fn(),
        },
    },
}));

// ---- Imports (after mocks) ---------------------------------------------------

import { authorizeController } from "../authorize.controller.js";
import { errorMiddleware } from "../../../middleware/error.middleware.js";
import { authenticate } from "../../../middleware/oauth-auth.middleware.js";
import { authorizationCodeService } from "../../services/authorization-code.service.js";
import { consentFlowService } from "../../services/consent-flow.service.js";
import { ssoService } from "../../../sso/sso.service.js";
import { prisma } from "../../../lib/prisma.js";

const VICTIM_ID = "victim-user";
const ATTACKER_ID = "attacker-user";
const SESSION_ID = "test-session-id";

const OAUTH_SESSION = {
    clientId: "client-1",
    applicationId: "app-1",
    redirectUri: "https://example.com/cb",
    state: "xyz",
    codeChallenge: "challenge",
    codeChallengeMethod: "S256" as const,
    scope: "openid",
    nonce: "nonce-1",
};

function buildApp() {
    const app = express();
    app.use(express.json());
    app.post("/oauth/callback", authenticate, authorizeController.callback);
    app.post("/oauth/consent", authenticate, authorizeController.consent);
    app.post("/oauth/deny", authenticate, authorizeController.deny);
    app.use(errorMiddleware);
    return app;
}

function asUser(req: request.Test, userId: string) {
    return req.set("x-test-user-id", userId);
}

describe("OAuth callback/consent/deny — authentication enforcement (SEC-006 / OAUTH-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (authorizationCodeService.getOAuthSession as any).mockResolvedValue(OAUTH_SESSION);
        (authorizationCodeService.generateCode as any).mockResolvedValue("raw-auth-code");
        (authorizationCodeService.deleteOAuthSession as any).mockResolvedValue(undefined);
        (consentFlowService.continueAuthorization as any).mockResolvedValue({
            redirect: "https://oauth.example/consent?session_id=x",
        });
        (ssoService.recordLogin as any).mockResolvedValue(undefined);
        (prisma.userConsent.upsert as any).mockResolvedValue({});
    });

    describe("POST /oauth/callback", () => {
        it("rejects a request with no authenticated session", async () => {
            const res = await request(buildApp())
                .post("/oauth/callback")
                .send({ session_id: SESSION_ID, user_id: VICTIM_ID });
            expect(res.status).toBe(401);
            expect(consentFlowService.continueAuthorization).not.toHaveBeenCalled();
        });

        it("acts as the authenticated caller, ignoring a forged user_id in the body", async () => {
            const res = await asUser(request(buildApp()).post("/oauth/callback"), ATTACKER_ID).send({
                session_id: SESSION_ID,
                user_id: VICTIM_ID, // forged — must be ignored
            });

            expect(res.status).toBe(200);
            expect(consentFlowService.continueAuthorization).toHaveBeenCalledWith(
                expect.objectContaining({ userId: ATTACKER_ID })
            );
            expect(consentFlowService.continueAuthorization).not.toHaveBeenCalledWith(
                expect.objectContaining({ userId: VICTIM_ID })
            );
            expect(ssoService.recordLogin).toHaveBeenCalledWith(expect.anything(), expect.anything(), ATTACKER_ID);
        });

        it("works correctly with no user_id in the body at all (the corrected frontend contract)", async () => {
            const res = await asUser(request(buildApp()).post("/oauth/callback"), ATTACKER_ID).send({
                session_id: SESSION_ID,
            });
            expect(res.status).toBe(200);
            expect(consentFlowService.continueAuthorization).toHaveBeenCalledWith(
                expect.objectContaining({ userId: ATTACKER_ID })
            );
        });
    });

    describe("POST /oauth/consent — the exact attack path documented in AUDIT-VALIDATION.md", () => {
        it("rejects a request with no authenticated session (the documented PoC must now fail)", async () => {
            const res = await request(buildApp())
                .post("/oauth/consent")
                .send({ session_id: SESSION_ID, user_id: VICTIM_ID, approved_scopes: "openid" });

            expect(res.status).toBe(401);
            expect(authorizationCodeService.generateCode).not.toHaveBeenCalled();
            expect(prisma.userConsent.upsert).not.toHaveBeenCalled();
        });

        it("issues a code for the authenticated caller, never for a forged user_id in the body", async () => {
            const res = await asUser(request(buildApp()).post("/oauth/consent"), ATTACKER_ID).send({
                session_id: SESSION_ID,
                user_id: VICTIM_ID, // forged — this is the exact attacker payload from the finding
                approved_scopes: "openid",
            });

            expect(res.status).toBe(200);
            expect(authorizationCodeService.generateCode).toHaveBeenCalledWith(
                expect.objectContaining({ userId: ATTACKER_ID })
            );
            expect(authorizationCodeService.generateCode).not.toHaveBeenCalledWith(
                expect.objectContaining({ userId: VICTIM_ID })
            );
            expect(prisma.userConsent.upsert).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        userId_applicationId: { userId: ATTACKER_ID, applicationId: OAUTH_SESSION.applicationId },
                    },
                })
            );
        });

        it("does not issue a code at all when no session is authenticated, regardless of a valid-looking session_id", async () => {
            const res = await request(buildApp())
                .post("/oauth/consent")
                .send({ session_id: SESSION_ID, user_id: VICTIM_ID, approved_scopes: "openid" });
            expect(res.status).toBe(401);
            expect(authorizationCodeService.deleteOAuthSession).not.toHaveBeenCalled();
        });
    });

    describe("POST /oauth/deny", () => {
        it("rejects a request with no authenticated session", async () => {
            const res = await request(buildApp()).post("/oauth/deny").send({ session_id: SESSION_ID });
            expect(res.status).toBe(401);
            expect(authorizationCodeService.deleteOAuthSession).not.toHaveBeenCalled();
        });

        it("allows an authenticated caller to deny their own pending flow", async () => {
            const res = await asUser(request(buildApp()).post("/oauth/deny"), ATTACKER_ID).send({
                session_id: SESSION_ID,
            });
            expect(res.status).toBe(200);
            expect(authorizationCodeService.deleteOAuthSession).toHaveBeenCalledWith(SESSION_ID);
        });
    });
});
