import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding PASSKEY-05 / Ticket SEC-037
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, passkeyController.registerVerify logged only on a successful registration
 * (logPasskeyRegistered) — a thrown verifyRegistration error propagated via next(err) with no
 * corresponding audit call, unlike loginVerify's catch (err) { await logPasskeyFailed(...); throw
 * err; } pattern. This suite drives the ticket's own required test — trigger a failed passkey
 * registration, confirm an audit event is recorded — against the real POST
 * /users/me/passkeys/register/verify route, mirroring loginVerify's exact catch scoping (only the
 * verification call itself is wrapped, not schema validation, so a validation_error doesn't also
 * emit a spurious failed-registration audit event).
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "user-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: vi.fn(() => (_req: any, _res: any, next: any) => next()),
    rateLimitByUser: vi.fn(() => (_req: any, _res: any, next: any) => next()),
}));

vi.mock("../passkey.service.js", () => ({
    passkeyService: {
        verifyRegistration: vi.fn(),
        generateRegistrationOptionsFor: vi.fn(),
        generateLoginOptions: vi.fn(),
        verifyLogin: vi.fn(),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logPasskeyRegistered: vi.fn(),
        logPasskeyFailed: vi.fn(),
        logPasskeyRemoved: vi.fn(),
        logPasskeyVerified: vi.fn(),
        logLogin: vi.fn(),
    },
}));

import { passkeyRoutes } from "../passkey.routes.js";
import { errorMiddleware, AppError } from "../../middleware/error.middleware.js";
import { passkeyService } from "../passkey.service.js";
import { auditService } from "../../audit/audit.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/users", passkeyRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("Failed passkey registration is audit-logged (SEC-037 / PASSKEY-05)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("ticket's required test: a failed registration attempt records a failure audit event", async () => {
        (passkeyService.verifyRegistration as any).mockRejectedValue(
            new AppError(400, "verification_failed", "Passkey registration could not be verified")
        );

        const res = await request(buildApp())
            .post("/users/me/passkeys/register/verify")
            .send({ response: { id: "cred-1" } });

        expect(res.status).toBe(400);
        expect(auditService.logPasskeyFailed).toHaveBeenCalledWith("user-1", expect.anything(), undefined);
        expect(auditService.logPasskeyRegistered).not.toHaveBeenCalled();
    });

    it("a successful registration still logs only the success event, not a spurious failure", async () => {
        (passkeyService.verifyRegistration as any).mockResolvedValue({
            id: "passkey-1",
            name: "Passkey",
            deviceType: "singleDevice",
            backedUp: false,
            createdAt: new Date(),
        });

        const res = await request(buildApp())
            .post("/users/me/passkeys/register/verify")
            .send({ response: { id: "cred-1" } });

        expect(res.status).toBe(201);
        expect(auditService.logPasskeyRegistered).toHaveBeenCalledWith("user-1", expect.anything(), undefined);
        expect(auditService.logPasskeyFailed).not.toHaveBeenCalled();
    });

    it("a request-validation error (never reaching verifyRegistration) does not emit a failure audit event", async () => {
        const res = await request(buildApp())
            .post("/users/me/passkeys/register/verify")
            .send({}); // missing required `response` field

        expect(res.status).toBe(400);
        expect(passkeyService.verifyRegistration).not.toHaveBeenCalled();
        expect(auditService.logPasskeyFailed).not.toHaveBeenCalled();
    });
});
