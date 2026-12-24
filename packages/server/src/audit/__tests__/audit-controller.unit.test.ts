import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for audit.controller.ts through the real audit.routes.ts wiring: query-string
 * parsing into repository filters, workspace scoping, and the per-client events 404.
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
    requireWorkspace: (req: any, res: any, next: any) => {
        const ws = req.header("x-workspace-id");
        if (!ws) {
            res.status(400).json({ error: "missing_workspace" });
            return;
        }
        req.workspaceId = ws;
        next();
    },
}));

vi.mock("../audit.repository.js", () => ({
    auditRepository: { findMany: vi.fn(), getUsageSummary: vi.fn(), getClientEvents: vi.fn() },
}));

import { auditRoutes } from "../audit.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { auditRepository } from "../audit.repository.js";

function buildApp() {
    const app = express();
    app.use("/audit", auditRoutes);
    app.use(errorMiddleware);
    return app;
}

function asUser(req: request.Test) {
    return req.set("x-test-user-id", "u-1").set("x-workspace-id", "ws-1");
}

beforeEach(() => {
    vi.resetAllMocks();
});

describe("GET /audit/mine", () => {
    it("rejects unauthenticated requests", async () => {
        const res = await request(buildApp()).get("/audit/mine");
        expect(res.status).toBe(401);
        expect(auditRepository.findMany).not.toHaveBeenCalled();
    });

    it("requires a workspace", async () => {
        const res = await request(buildApp()).get("/audit/mine").set("x-test-user-id", "u-1");
        expect(res.status).toBe(400);
        expect(auditRepository.findMany).not.toHaveBeenCalled();
    });

    it("scopes to the caller and workspace with default limit/offset when no filters are given", async () => {
        (auditRepository.findMany as any).mockResolvedValue([{ id: "l-1" }]);

        const res = await asUser(request(buildApp()).get("/audit/mine"));

        expect(res.status).toBe(200);
        expect(res.body).toEqual([{ id: "l-1" }]);
        expect(auditRepository.findMany).toHaveBeenCalledWith(
            "u-1",
            expect.objectContaining({
                limit: 50,
                offset: 0,
                from: undefined,
                to: undefined,
                action: undefined,
                search: undefined,
            }),
            "ws-1"
        );
    });

    it("parses every query parameter into the repository filter", async () => {
        (auditRepository.findMany as any).mockResolvedValue([]);

        await asUser(
            request(buildApp()).get("/audit/mine").query({
                limit: "10",
                offset: "30",
                action: "LOGIN",
                status: "SUCCESS",
                category: "ACCOUNT",
                severity: "INFO",
                resourceType: "OAUTH_CLIENT",
                correlationId: "corr-1",
                from: "2026-06-01T00:00:00Z",
                to: "2026-06-02T00:00:00Z",
                search: "acme",
                clientId: "c-1",
                applicationId: "app-1",
            })
        );

        expect(auditRepository.findMany).toHaveBeenCalledWith(
            "u-1",
            {
                clientId: "c-1",
                applicationId: "app-1",
                action: "LOGIN",
                status: "SUCCESS",
                category: "ACCOUNT",
                severity: "INFO",
                resourceType: "OAUTH_CLIENT",
                correlationId: "corr-1",
                from: new Date("2026-06-01T00:00:00Z"),
                to: new Date("2026-06-02T00:00:00Z"),
                limit: 10,
                offset: 30,
                search: "acme",
            },
            "ws-1"
        );
    });

    it("forwards repository errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        (auditRepository.findMany as any).mockRejectedValue(new Error("db down"));
        const res = await asUser(request(buildApp()).get("/audit/mine"));
        expect(res.status).toBe(500);
    });
});

describe("GET /audit/usage-summary", () => {
    it("passes string clientId/applicationId through with the caller and workspace", async () => {
        (auditRepository.getUsageSummary as any).mockResolvedValue({ tokensIssued30d: 1 });

        const res = await asUser(request(buildApp()).get("/audit/usage-summary?clientId=c-1&applicationId=app-1"));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ tokensIssued30d: 1 });
        expect(auditRepository.getUsageSummary).toHaveBeenCalledWith("u-1", "ws-1", "c-1", "app-1");
    });

    it("ignores non-string (array) clientId/applicationId values", async () => {
        (auditRepository.getUsageSummary as any).mockResolvedValue({});
        await asUser(
            request(buildApp()).get("/audit/usage-summary?clientId=a&clientId=b&applicationId=x&applicationId=y")
        );
        expect(auditRepository.getUsageSummary).toHaveBeenCalledWith("u-1", "ws-1", undefined, undefined);
    });

    it("forwards repository errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        (auditRepository.getUsageSummary as any).mockRejectedValue(new Error("db down"));
        const res = await asUser(request(buildApp()).get("/audit/usage-summary"));
        expect(res.status).toBe(500);
    });
});

describe("GET /audit/mine/client/:clientId", () => {
    it("returns 404 client_not_found when the client is not the caller's", async () => {
        (auditRepository.getClientEvents as any).mockResolvedValue(null);

        const res = await asUser(request(buildApp()).get("/audit/mine/client/c-other"));

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "client_not_found" });
        expect(auditRepository.getClientEvents).toHaveBeenCalledWith("u-1", "c-other");
    });

    it("returns the grouped flows for the caller's own client", async () => {
        (auditRepository.getClientEvents as any).mockResolvedValue({ clientName: "Acme", flows: [] });
        const res = await asUser(request(buildApp()).get("/audit/mine/client/c-1"));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ clientName: "Acme", flows: [] });
    });

    it("forwards repository errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        (auditRepository.getClientEvents as any).mockRejectedValue(new Error("db down"));
        const res = await asUser(request(buildApp()).get("/audit/mine/client/c-1"));
        expect(res.status).toBe(500);
    });
});
