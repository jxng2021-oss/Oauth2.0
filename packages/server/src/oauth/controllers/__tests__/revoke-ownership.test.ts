import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding OAUTH-11 / Ticket SEC-013
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, tokenService.revokeToken accepted any raw token string with no cross-check
 * that it belonged to the authenticated caller — a logged-in user could revoke another user's
 * access/refresh token if they somehow obtained the raw value (leaked logs, shared device,
 * etc.), forcing an arbitrary logout with no ownership relationship. This suite exercises the
 * real route wiring, authenticated as User A, attempting to revoke a token known to belong to
 * User B.
 */

vi.mock("../../../middleware/oauth-auth.middleware.js", () => ({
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

// revoke.controller.ts imports tokenService from token/index.js, which otherwise pulls in the
// real token.service.ts -> keys/key.service.ts -> encryption.service.ts chain (RSA/AES key
// material this test has no need for and no live DB to back).
vi.mock("../../../token/index.js", () => ({
    tokenService: { revokeToken: vi.fn() },
}));

vi.mock("../../../audit/audit.service.js", () => ({
    auditService: { logTokenRevoked: vi.fn() },
}));

vi.mock("../../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForClient: vi.fn() },
}));

import { Router } from "express";
import { revokeController } from "../revoke.controller.js";
import { authenticate } from "../../../middleware/oauth-auth.middleware.js";
import { errorMiddleware } from "../../../middleware/error.middleware.js";
import { tokenService } from "../../../token/index.js";
import { auditService } from "../../../audit/audit.service.js";
import { webhookService } from "../../../webhooks/webhooks.service.js";

const OWNER_ID = "user-b-owner";
const OTHER_USER_ID = "user-a-attacker";
const CLIENT_ID = "oauth-client-1";
const TOKEN_VALUE = "raw-refresh-token-belonging-to-user-b";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    const router = Router();
    router.post("/revoke", authenticate, revokeController.revoke);
    app.use("/oauth", router);
    app.use(errorMiddleware);
    return app;
}

describe("POST /oauth/revoke — controller passes the authenticated caller's id through for ownership enforcement (SEC-013 / OAUTH-11)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("passes the authenticated caller's own id as requestingUserId to tokenService.revokeToken — the real ownership check happens inside revokeToken itself (see token/__tests__/revoke-token-ownership.test.ts)", async () => {
        (tokenService.revokeToken as any).mockResolvedValue({ userId: OWNER_ID, oauthClientId: CLIENT_ID });

        const res = await request(buildApp())
            .post("/oauth/revoke")
            .set("x-test-user-id", OWNER_ID)
            .send({ token: TOKEN_VALUE, token_type_hint: "refresh_token" });

        expect(res.status).toBe(200);
        expect(tokenService.revokeToken).toHaveBeenCalledWith(TOKEN_VALUE, "REFRESH", OWNER_ID);
    });

    it("still passes requestingUserId through even for a different authenticated caller — the controller never assumes ownership itself", async () => {
        (tokenService.revokeToken as any).mockResolvedValue(null);

        const res = await request(buildApp())
            .post("/oauth/revoke")
            .set("x-test-user-id", OTHER_USER_ID)
            .send({ token: TOKEN_VALUE, token_type_hint: "refresh_token" });

        expect(res.status).toBe(200);
        expect(tokenService.revokeToken).toHaveBeenCalledWith(TOKEN_VALUE, "REFRESH", OTHER_USER_ID);
        expect(auditService.logTokenRevoked).not.toHaveBeenCalled();
        expect(webhookService.deliverEventForClient).not.toHaveBeenCalled();
    });

    it("rejects an unauthenticated request before ever calling revokeToken", async () => {
        const res = await request(buildApp())
            .post("/oauth/revoke")
            .send({ token: TOKEN_VALUE });

        expect(res.status).toBe(401);
        expect(tokenService.revokeToken).not.toHaveBeenCalled();
    });
});
