import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding PASSKEY-03 / Ticket SEC-035
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, passkeyController.remove was gated only by authenticate + rate limiting —
 * unlike registration (registerOptions), which additionally requires
 * securityVerificationService.consumeVerification first. An attacker with a merely stolen (not
 * otherwise-compromised) session could therefore strip a victim's passkey-based authentication
 * without proving fresh access to the account's inbox. This suite drives the ticket's own
 * required test — a valid session without a completed step-up verification is rejected — against
 * the real DELETE /users/me/passkeys/:id route, with only securityVerificationService's Redis
 * dependency mocked (the service's own consumeVerification logic runs for real), so this proves
 * actual route wiring, not just that some function was called.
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

const verifiedFlags = new Map<string, boolean>();

vi.mock("../../lib/redis.js", () => ({
    redis: {
        get: vi.fn((key: string) => Promise.resolve(verifiedFlags.get(key) ? "1" : null)),
        del: vi.fn((key: string) => {
            verifiedFlags.delete(key);
            return Promise.resolve(1);
        }),
        setex: vi.fn(),
    },
}));

vi.mock("../../email/email.service.js", () => ({
    emailService: { sendSecurityActionCode: vi.fn() },
}));

const STORED_PASSKEY = { id: "passkey-1", userId: "user-1", name: "My Authenticator" };

vi.mock("../passkey.repository.js", () => ({
    passkeyRepository: {
        findById: vi.fn((id: string) => Promise.resolve(id === STORED_PASSKEY.id ? STORED_PASSKEY : null)),
        delete: vi.fn(),
        findByUserId: vi.fn().mockResolvedValue([]),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logPasskeyRemoved: vi.fn(),
        logPasskeyRegistered: vi.fn(),
        logPasskeyFailed: vi.fn(),
        logPasskeyVerified: vi.fn(),
        logLogin: vi.fn(),
    },
}));

import { passkeyRoutes } from "../passkey.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { passkeyRepository } from "../passkey.repository.js";

function verifiedKey(userId: string, action: string): string {
    return `security-otp-verified:${action}:${userId}`;
}

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/users", passkeyRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("Passkey removal requires step-up verification (SEC-035 / PASSKEY-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        verifiedFlags.clear();
    });

    it("ticket's required test: a valid session without a completed step-up is rejected", async () => {
        const res = await request(buildApp()).delete(`/users/me/passkeys/${STORED_PASSKEY.id}`);

        expect(res.status).toBe(403);
        expect(res.body).toMatchObject({ error: "verification_required" });
        expect(passkeyRepository.delete).not.toHaveBeenCalled();
    });

    it("removal succeeds once the step-up verification has been completed", async () => {
        verifiedFlags.set(verifiedKey("user-1", "passkey_remove"), true);

        const res = await request(buildApp()).delete(`/users/me/passkeys/${STORED_PASSKEY.id}`);

        expect(res.status).toBe(200);
        expect(passkeyRepository.delete).toHaveBeenCalledWith(STORED_PASSKEY.id);
    });

    it("the step-up verification is single-use — a second removal attempt requires verifying again", async () => {
        verifiedFlags.set(verifiedKey("user-1", "passkey_remove"), true);

        const first = await request(buildApp()).delete(`/users/me/passkeys/${STORED_PASSKEY.id}`);
        expect(first.status).toBe(200);

        const second = await request(buildApp()).delete(`/users/me/passkeys/${STORED_PASSKEY.id}`);
        expect(second.status).toBe(403);
        expect(second.body).toMatchObject({ error: "verification_required" });
    });

    it("a completed passkey_register step-up does not also satisfy passkey_remove (actions are independent)", async () => {
        verifiedFlags.set(verifiedKey("user-1", "passkey_register"), true);

        const res = await request(buildApp()).delete(`/users/me/passkeys/${STORED_PASSKEY.id}`);

        expect(res.status).toBe(403);
        expect(passkeyRepository.delete).not.toHaveBeenCalled();
    });
});
