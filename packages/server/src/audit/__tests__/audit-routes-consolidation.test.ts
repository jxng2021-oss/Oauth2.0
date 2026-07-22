import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding TENANT-03 / Ticket SEC-004
 * (docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * /audit/*'s admin-only section (GET /, /today, /stats, /user/:userId, /client/:clientId,
 * /correlation/:correlationId) duplicated /internal-admin/audit-logs — two independently-gated
 * paths to the same cross-tenant data class. A full grep of apps/** and packages/authcore-sdk
 * found zero consumers of the admin section, so it was removed outright rather than kept as an
 * unused wrapper. This suite confirms the removed routes now 404 and that the workspace-scoped
 * /mine, /usage-summary, /mine/client/:clientId routes (unrelated to this finding) are unaffected.
 */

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

vi.mock("../../middleware/workspace.middleware.js", () => ({
    requireWorkspace: (req: any, _res: any, next: any) => {
        req.workspaceId = "ws-1";
        next();
    },
}));

vi.mock("../audit.repository.js", () => ({
    auditRepository: {
        findMany: vi.fn().mockResolvedValue([]),
        getUsageSummary: vi.fn().mockResolvedValue({}),
        getClientEvents: vi.fn().mockResolvedValue({ events: [] }),
    },
}));

import { auditRoutes } from "../audit.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";

const USER_ID = "user-1";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/audit", auditRoutes);
    app.use(errorMiddleware);
    return app;
}

function asUser(req: request.Test) {
    return req.set("x-test-user-id", USER_ID);
}

describe("audit.routes.ts — admin section removed, consolidated onto /internal-admin/audit-logs (SEC-004 / TENANT-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const removedAdminRoutes: Array<[string, string]> = [
        ["GET", "/audit/"],
        ["GET", "/audit/today"],
        ["GET", "/audit/stats"],
        ["GET", "/audit/user/some-user-id"],
        ["GET", "/audit/client/some-client-id"],
        ["GET", "/audit/correlation/some-correlation-id"],
    ];

    for (const [method, path] of removedAdminRoutes) {
        it(`${method} ${path} no longer exists (404) for an authenticated user`, async () => {
            const res = await asUser(request(buildApp()).get(path));
            expect(res.status).toBe(404);
        });
    }

    it("GET /audit/mine (workspace-scoped, unrelated to this finding) still works", async () => {
        const res = await asUser(request(buildApp()).get("/audit/mine"));
        expect(res.status).toBe(200);
    });

    it("GET /audit/usage-summary (workspace-scoped) still works", async () => {
        const res = await asUser(request(buildApp()).get("/audit/usage-summary"));
        expect(res.status).toBe(200);
    });

    it("GET /audit/mine/client/:clientId (owner-scoped) still works", async () => {
        const res = await asUser(request(buildApp()).get("/audit/mine/client/some-client-id"));
        expect(res.status).toBe(200);
    });
});
