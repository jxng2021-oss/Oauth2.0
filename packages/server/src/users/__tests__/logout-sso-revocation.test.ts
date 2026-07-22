import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-01 / Ticket SEC-044
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, logout() never referenced sso.service.ts at all — a logged-out account
 * remained recognized by the browser's SSO account picker and could be silently re-authenticated
 * via /oauth/authorize with no further credential check. This suite confirms POST /users/logout
 * now calls ssoService.revokeAccount with the authenticated user's id, and logs a distinct
 * SSO_SESSION_REVOKED audit event only when a row was actually removed (not when there was
 * nothing to revoke). ssoService.revokeAccount's own behavior (which row it removes, that it
 * leaves other accounts on the same browser untouched) is covered separately in
 * src/sso/__tests__/sso-session-revoke-on-logout.test.ts.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "user-a", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeToken: vi.fn().mockResolvedValue(null) },
}));

vi.mock("../../session/session.service.js", () => ({
    sessionService: { revokeSessionByToken: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logTokenRevoked: vi.fn(),
        logSessionRevoked: vi.fn(),
        logSsoSessionRevoked: vi.fn(),
    },
}));

vi.mock("../../sso/sso.service.js", () => ({
    ssoService: { revokeAccount: vi.fn() },
    SSO_COOKIE_NAME: "authcore_sso_session",
}));

// Everything below is transitively imported by auth.controller.ts but not exercised by
// logout() itself — stubbed only so module import doesn't crash/reach real infrastructure.
vi.mock("../user.service.js", () => ({ userServices: {}, sanitize: vi.fn() }));
vi.mock("../mfa.service.js", () => ({ mfaService: {} }));
vi.mock("../../lib/prisma.js", () => ({ prisma: {} }));
vi.mock("../../lib/redis.js", () => ({ redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() } }));
vi.mock("../google-auth.service.js", () => ({ googleAuthService: {} }));
vi.mock("../github-auth.service.js", () => ({ githubAuthService: {} }));
vi.mock("../../clients/system-client.service.js", () => ({ systemClientService: {} }));
vi.mock("../../passkeys/passkey.repository.js", () => ({ passkeyRepository: {} }));
vi.mock("../../oauth/services/authorization-code.service.js", () => ({ authorizationCodeService: {} }));
vi.mock("../../oauth/services/consent-flow.service.js", () => ({ markSecurityFeatureSatisfied: vi.fn() }));
vi.mock("../../clients/client.repository.js", () => ({ clientRepository: {} }));

import { authController } from "../auth.controller.js";
import { authenticate } from "../../middleware/auth.middleware.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { ssoService } from "../../sso/sso.service.js";
import { auditService } from "../../audit/audit.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.post("/users/logout", authenticate, authController.logout);
    app.use(errorMiddleware);
    return app;
}

describe("POST /users/logout revokes the caller's SSO account-picker entry (SEC-044 / SESSION-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("calls ssoService.revokeAccount with the authenticated user's id and logs a distinct SSO_SESSION_REVOKED event when a row was removed", async () => {
        (ssoService.revokeAccount as any).mockResolvedValue(true);

        const res = await request(buildApp()).post("/users/logout").set("Cookie", ["session_token=abc"]);

        expect(res.status).toBe(200);
        expect(ssoService.revokeAccount).toHaveBeenCalledWith(expect.anything(), "user-a");
        expect(auditService.logSsoSessionRevoked).toHaveBeenCalledWith("user-a", expect.anything(), undefined);
    });

    it("does not log SSO_SESSION_REVOKED when there was nothing to revoke (no matching row)", async () => {
        (ssoService.revokeAccount as any).mockResolvedValue(false);

        const res = await request(buildApp()).post("/users/logout");

        expect(res.status).toBe(200);
        expect(ssoService.revokeAccount).toHaveBeenCalledWith(expect.anything(), "user-a");
        expect(auditService.logSsoSessionRevoked).not.toHaveBeenCalled();
    });
});
