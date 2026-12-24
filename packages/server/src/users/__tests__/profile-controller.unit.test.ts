import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Unit coverage for profile.controller.ts through the real users.routes.ts router: profile
 * read/update, password change/forgot/reset, the MFA lifecycle endpoints (including the
 * security-verification gate on setup and MFA_FAILED auditing), onboarding, and consent
 * listing/revocation (which must also revoke the app's tokens and fire a webhook).
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: { userConsent: { findMany: vi.fn(), updateMany: vi.fn() } },
}));

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, res: any, next: any) => {
        const id = req.header("x-test-user-id");
        if (!id) {
            res.status(401).json({ error: "missing_session" });
            return;
        }
        req.user = { id, role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: () => (_req: any, _res: any, next: any) => next(),
    rateLimitByUser: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../user.service.js", () => ({
    userServices: {
        updateProfile: vi.fn(),
        changePassword: vi.fn(),
        requestPasswordReset: vi.fn(),
        resetPassword: vi.fn(),
        sanitize: vi.fn(({ passwordHash, mfaSecret, ...safe }: any) => safe),
    },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: { findById: vi.fn(), update: vi.fn() },
}));

vi.mock("../mfa.service.js", () => ({
    mfaService: { setupMfa: vi.fn(), enableMfa: vi.fn(), disableMfa: vi.fn(), verifyBackupCode: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeAllUserTokensForApplication: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logPasswordChanged: vi.fn(), logMfaEvent: vi.fn(), logConsentRevoked: vi.fn() },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForApplication: vi.fn() },
}));

vi.mock("../../security/security-verification.service.js", () => ({
    securityVerificationService: { consumeVerification: vi.fn() },
}));

vi.mock("../auth.controller.js", () => ({
    authController: new Proxy({}, { get: () => (_q: any, r: any) => r.sendStatus(204) }),
}));
vi.mock("../../email/verification.controller.js", () => ({
    verficationController: { sendVerification: vi.fn(), verifyEmail: vi.fn() },
}));
vi.mock("../../security/security-verification.controller.js", () => ({
    securityVerificationController: { request: vi.fn(), confirm: vi.fn() },
}));

import { userRoutes } from "../users.routes.js";
import { errorMiddleware, AppError } from "../../middleware/error.middleware.js";
import { prisma } from "../../lib/prisma.js";
import { userServices } from "../user.service.js";
import { userRepository } from "../user.repository.js";
import { mfaService } from "../mfa.service.js";
import { tokenService } from "../../token/index.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";
import { securityVerificationService } from "../../security/security-verification.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/users", userRoutes);
    app.use(errorMiddleware);
    return app;
}

const AUTH = { "x-test-user-id": "u1" };
const USER = { id: "u1", email: "a@b.co", mfaEnabled: true, passwordHash: "h", mfaSecret: "s" };

describe("profile controller", () => {
    let app: express.Express;
    const originalNodeEnv = process.env.NODE_ENV;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env.NODE_ENV = originalNodeEnv;
        app = buildApp();
    });

    describe("GET /users/me", () => {
        it("requires authentication", async () => {
            expect((await request(app).get("/users/me")).status).toBe(401);
        });

        it("returns the sanitized user without password hash or MFA secret", async () => {
            (userRepository.findById as any).mockResolvedValue(USER);
            const res = await request(app).get("/users/me").set(AUTH);
            expect(res.status).toBe(200);
            expect(res.body).toEqual({ id: "u1", email: "a@b.co", mfaEnabled: true });
            expect(userRepository.findById).toHaveBeenCalledWith("u1");
        });

        it("returns 404 for a user that no longer exists", async () => {
            (userRepository.findById as any).mockResolvedValue(null);
            const res = await request(app).get("/users/me").set(AUTH);
            expect(res.status).toBe(404);
            expect(res.body.error).toBe("user_not_found");
        });
    });

    describe("PUT /users/me", () => {
        it("updates only the allowed profile fields", async () => {
            (userServices.updateProfile as any).mockResolvedValue({ ...USER, givenName: "Al" });
            const res = await request(app)
                .put("/users/me")
                .set(AUTH)
                .send({ givenName: "Al", picture: "https://img.example/a.png" });
            expect(res.status).toBe(200);
            expect(res.body.givenName).toBe("Al");
            expect(userServices.updateProfile).toHaveBeenCalledWith("u1", {
                givenName: "Al",
                picture: "https://img.example/a.png",
            });
        });

        it("rejects a non-URL picture with 400", async () => {
            const res = await request(app).put("/users/me").set(AUTH).send({ picture: "not a url" });
            expect(res.status).toBe(400);
            expect(res.body.error).toBe("validation_error");
            expect(userServices.updateProfile).not.toHaveBeenCalled();
        });

        it("strips unknown fields such as role or email before updating", async () => {
            (userServices.updateProfile as any).mockResolvedValue(USER);
            await request(app).put("/users/me").set(AUTH).send({ givenName: "A", role: "ADMIN", email: "x@y.z" });
            expect(userServices.updateProfile).toHaveBeenCalledWith("u1", { givenName: "A" });
        });

        it("passes a service failure through", async () => {
            (userServices.updateProfile as any).mockRejectedValue(new AppError(404, "user_not_found", "x"));
            expect((await request(app).put("/users/me").set(AUTH).send({})).status).toBe(404);
        });
    });

    describe("POST /users/me/change-password", () => {
        it("changes the password and audits it", async () => {
            const res = await request(app)
                .post("/users/me/change-password")
                .set(AUTH)
                .set("User-Agent", "ua")
                .send({ currentPassword: "old", newPassword: "new-password-1" });
            expect(res.status).toBe(200);
            expect(userServices.changePassword).toHaveBeenCalledWith(
                "u1",
                "old",
                "new-password-1",
                expect.any(String),
                "ua"
            );
            expect(auditService.logPasswordChanged).toHaveBeenCalledWith("u1", expect.any(String), "ua");
        });

        it("rejects a new password shorter than 8 characters", async () => {
            const res = await request(app)
                .post("/users/me/change-password")
                .set(AUTH)
                .send({ currentPassword: "old", newPassword: "short" });
            expect(res.status).toBe(400);
            expect(userServices.changePassword).not.toHaveBeenCalled();
        });

        it("does not audit a change when the current password is wrong", async () => {
            (userServices.changePassword as any).mockRejectedValue(new AppError(401, "invalid_credentials", "x"));
            const res = await request(app)
                .post("/users/me/change-password")
                .set(AUTH)
                .send({ currentPassword: "bad", newPassword: "new-password-1" });
            expect(res.status).toBe(401);
            expect(auditService.logPasswordChanged).not.toHaveBeenCalled();
        });
    });

    describe("POST /users/forgot-password", () => {
        it("returns the same generic message and never leaks the token outside development", async () => {
            (userServices.requestPasswordReset as any).mockResolvedValue("raw-token");
            const res = await request(app).post("/users/forgot-password").send({ email: "a@b.co" });
            expect(res.status).toBe(200);
            expect(res.body).toEqual({
                message: "If an account is associated with this email, you will receive instructions shortly.",
            });
            expect(userServices.requestPasswordReset).toHaveBeenCalledWith("a@b.co", expect.any(String), undefined);
        });

        it("includes devToken only when NODE_ENV is development", async () => {
            process.env.NODE_ENV = "development";
            (userServices.requestPasswordReset as any).mockResolvedValue("raw-token");
            const res = await request(app).post("/users/forgot-password").send({ email: "a@b.co" });
            expect(res.body.devToken).toBe("raw-token");
        });

        it("rejects an invalid email", async () => {
            const res = await request(app).post("/users/forgot-password").send({ email: "bad" });
            expect(res.status).toBe(400);
            expect(userServices.requestPasswordReset).not.toHaveBeenCalled();
        });

        it("passes a service failure through", async () => {
            (userServices.requestPasswordReset as any).mockRejectedValue(new AppError(503, "email_failed", "x"));
            expect((await request(app).post("/users/forgot-password").send({ email: "a@b.co" })).status).toBe(503);
        });
    });

    describe("POST /users/reset-password", () => {
        it("requires both token and newPassword", async () => {
            const res = await request(app).post("/users/reset-password").send({ token: "t" });
            expect(res.status).toBe(400);
            expect(userServices.resetPassword).not.toHaveBeenCalled();
        });

        it("resets the password with the supplied token", async () => {
            const res = await request(app).post("/users/reset-password").send({ token: "t", newPassword: "p" });
            expect(res.status).toBe(200);
            expect(userServices.resetPassword).toHaveBeenCalledWith("t", "p", expect.any(String), undefined);
        });

        it("returns invalid_token from the service", async () => {
            (userServices.resetPassword as any).mockRejectedValue(new AppError(400, "invalid_token", "x"));
            const res = await request(app).post("/users/reset-password").send({ token: "t", newPassword: "p" });
            expect(res.body.error).toBe("invalid_token");
        });
    });

    describe("MFA endpoints", () => {
        it("setup consumes a fresh security verification before generating a secret", async () => {
            (mfaService.setupMfa as any).mockResolvedValue({ qrCode: "data:image/png;base64,x", secret: "ABC" });
            const res = await request(app).post("/users/me/mfa/setup").set(AUTH);
            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ qrCode: "data:image/png;base64,x", secret: "ABC" });
            expect(securityVerificationService.consumeVerification).toHaveBeenCalledWith("u1", "mfa_enable");
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_SETUP", expect.any(String), undefined);
        });

        it("setup is refused without a security verification and never generates a secret", async () => {
            (securityVerificationService.consumeVerification as any).mockRejectedValue(
                new AppError(403, "verification_required", "x")
            );
            const res = await request(app).post("/users/me/mfa/setup").set(AUTH);
            expect(res.status).toBe(403);
            expect(mfaService.setupMfa).not.toHaveBeenCalled();
        });

        it("enable requires a totpCode", async () => {
            const res = await request(app).post("/users/me/mfa/enable").set(AUTH).send({});
            expect(res.status).toBe(400);
        });

        it("enable returns backup codes and audits MFA_ENABLED", async () => {
            (mfaService.enableMfa as any).mockResolvedValue(["A1", "B2"]);
            const res = await request(app).post("/users/me/mfa/enable").set(AUTH).send({ totpCode: "123456" });
            expect(res.status).toBe(200);
            expect(res.body.backupCodes).toEqual(["A1", "B2"]);
            expect(mfaService.enableMfa).toHaveBeenCalledWith("u1", "123456");
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_ENABLED", expect.any(String), undefined);
        });

        it("a failed enable is audited as MFA_FAILED and returns the service error", async () => {
            (mfaService.enableMfa as any).mockRejectedValue(new AppError(400, "invalid_totp", "x"));
            const res = await request(app).post("/users/me/mfa/enable").set(AUTH).send({ totpCode: "000000" });
            expect(res.body.error).toBe("invalid_totp");
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_FAILED", expect.any(String), undefined);
            expect(auditService.logMfaEvent).not.toHaveBeenCalledWith(
                "u1",
                "MFA_ENABLED",
                expect.anything(),
                expect.anything()
            );
        });

        it("disable requires a totpCode", async () => {
            expect((await request(app).post("/users/me/mfa/disable").set(AUTH).send({})).status).toBe(400);
            expect(mfaService.disableMfa).not.toHaveBeenCalled();
        });

        it("disable succeeds and audits MFA_DISABLED", async () => {
            const res = await request(app).post("/users/me/mfa/disable").set(AUTH).send({ totpCode: "123456" });
            expect(res.status).toBe(200);
            expect(mfaService.disableMfa).toHaveBeenCalledWith("u1", "123456");
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_DISABLED", expect.any(String), undefined);
        });

        it("a refused disable (policy dependency) is audited as MFA_FAILED", async () => {
            (mfaService.disableMfa as any).mockRejectedValue(new AppError(409, "mfa_required_by_policy", "x"));
            const res = await request(app).post("/users/me/mfa/disable").set(AUTH).send({ totpCode: "123456" });
            expect(res.status).toBe(409);
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_FAILED", expect.any(String), undefined);
        });

        it("status reports whether MFA is enabled", async () => {
            (userRepository.findById as any).mockResolvedValue({ ...USER, mfaEnabled: false });
            const res = await request(app).get("/users/me/mfa/status").set(AUTH);
            expect(res.body).toEqual({ mfaEnabled: false });
        });

        it("status returns 404 for a missing user", async () => {
            (userRepository.findById as any).mockResolvedValue(null);
            expect((await request(app).get("/users/me/mfa/status").set(AUTH)).status).toBe(404);
        });

        it("verify-backup requires a code", async () => {
            expect((await request(app).post("/users/me/mfa/verify-backup").set(AUTH).send({})).status).toBe(400);
        });

        it("verify-backup rejects an invalid code with 401 and audits MFA_FAILED", async () => {
            (mfaService.verifyBackupCode as any).mockResolvedValue(false);
            const res = await request(app).post("/users/me/mfa/verify-backup").set(AUTH).send({ code: "BAD" });
            expect(res.status).toBe(401);
            expect(res.body.error).toBe("invalid_backup_code");
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_FAILED", expect.any(String), undefined);
        });

        it("verify-backup accepts a valid code and audits MFA_VERIFIED", async () => {
            (mfaService.verifyBackupCode as any).mockResolvedValue(true);
            const res = await request(app).post("/users/me/mfa/verify-backup").set(AUTH).send({ code: "GOOD" });
            expect(res.status).toBe(200);
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_VERIFIED", expect.any(String), undefined);
        });
    });

    describe("POST /users/me/onboarding-complete", () => {
        it("stamps onboardingCompletedAt and returns the sanitized user", async () => {
            (userRepository.update as any).mockResolvedValue({
                ...USER,
                onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
            });
            const res = await request(app).post("/users/me/onboarding-complete").set(AUTH);
            expect(res.status).toBe(200);
            expect(res.body).not.toHaveProperty("passwordHash");
            expect(userRepository.update).toHaveBeenCalledWith("u1", { onboardingCompletedAt: expect.any(Date) });
        });

        it("passes a database failure through", async () => {
            (userRepository.update as any).mockRejectedValue(new AppError(500, "db", "x"));
            expect((await request(app).post("/users/me/onboarding-complete").set(AUTH)).status).toBe(500);
        });
    });

    describe("consents", () => {
        it("lists only the caller's active consents, mapped to the client shape", async () => {
            const createdAt = new Date("2026-01-01T00:00:00Z");
            (prisma.userConsent.findMany as any).mockResolvedValue([
                {
                    id: "c1",
                    scopes: ["openid"],
                    createdAt,
                    applicationId: "app-1",
                    application: { id: "app-1", name: "App", websiteUri: null },
                },
            ]);
            const res = await request(app).get("/users/me/consents").set(AUTH);
            expect(res.body).toEqual([
                {
                    id: "c1",
                    scopes: ["openid"],
                    createdAt: createdAt.toISOString(),
                    clientId: "app-1",
                    client: { id: "app-1", name: "App", websiteUri: null },
                },
            ]);
            expect(prisma.userConsent.findMany).toHaveBeenCalledWith(
                expect.objectContaining({ where: { userId: "u1", isActive: true } })
            );
        });

        it("passes a listing failure through", async () => {
            (prisma.userConsent.findMany as any).mockRejectedValue(new AppError(500, "db", "x"));
            expect((await request(app).get("/users/me/consents").set(AUTH)).status).toBe(500);
        });

        it("revoking deactivates only the caller's consent, revokes the app's tokens, audits and fires consent.revoked", async () => {
            const res = await request(app).delete("/users/me/consents/app-9").set(AUTH);
            expect(res.status).toBe(200);
            expect(prisma.userConsent.updateMany).toHaveBeenCalledWith({
                where: { userId: "u1", applicationId: "app-9" },
                data: { isActive: false },
            });
            expect(tokenService.revokeAllUserTokensForApplication).toHaveBeenCalledWith("u1", "app-9");
            expect(auditService.logConsentRevoked).toHaveBeenCalledWith("u1", "app-9", expect.any(String), undefined);
            expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("consent.revoked", "app-9", {
                applicationId: "app-9",
                userId: "u1",
            });
        });

        it("does not fire the webhook if token revocation fails", async () => {
            (tokenService.revokeAllUserTokensForApplication as any).mockRejectedValue(new AppError(500, "db", "x"));
            const res = await request(app).delete("/users/me/consents/app-9").set(AUTH);
            expect(res.status).toBe(500);
            expect(webhookService.deliverEventForApplication).not.toHaveBeenCalled();
        });
    });
});
