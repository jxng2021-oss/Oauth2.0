import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Unit coverage for workspace.middleware.ts (X-Workspace-Id must be present and owned by the
 * caller) and error.middleware.ts (AppError → its status/code; other errors → opaque 500,
 * with the message only exposed in development).
 */

const env = vi.hoisted(() => ({ NODE_ENV: "test" as string }));
vi.mock("../../lib/env.js", () => ({ env }));

vi.mock("../../workspaces/workspace.service.js", () => ({
    workspaceService: { requireOwned: vi.fn() },
}));

import { requireWorkspace } from "../workspace.middleware.js";
import { errorMiddleware, AppError } from "../error.middleware.js";
import { workspaceService } from "../../workspaces/workspace.service.js";

function makeRes() {
    const res: any = {};
    res.status = vi.fn(() => res);
    res.json = vi.fn(() => res);
    return res;
}

describe("requireWorkspace", () => {
    beforeEach(() => vi.clearAllMocks());

    it("rejects a request without X-Workspace-Id with 400 missing_workspace", async () => {
        const next = vi.fn();
        await requireWorkspace({ header: () => undefined, user: { id: "u1" } } as any, {} as any, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400, code: "missing_workspace" }));
        expect(workspaceService.requireOwned).not.toHaveBeenCalled();
    });

    it("rejects a workspace the caller does not own and does not set req.workspaceId", async () => {
        const err = new AppError(404, "workspace_not_found", "nope");
        (workspaceService.requireOwned as any).mockRejectedValue(err);
        const req: any = { header: () => "ws-other", user: { id: "u1" } };
        const next = vi.fn();
        await requireWorkspace(req, {} as any, next);
        expect(workspaceService.requireOwned).toHaveBeenCalledWith("ws-other", "u1");
        expect(next).toHaveBeenCalledWith(err);
        expect(req.workspaceId).toBeUndefined();
    });

    it("stashes an owned workspace id on the request", async () => {
        (workspaceService.requireOwned as any).mockResolvedValue({ id: "ws-1" });
        const req: any = { header: (n: string) => (n === "x-workspace-id" ? "ws-1" : undefined), user: { id: "u1" } };
        const next = vi.fn();
        await requireWorkspace(req, {} as any, next);
        expect(req.workspaceId).toBe("ws-1");
        expect(next).toHaveBeenCalledWith();
    });
});

describe("errorMiddleware", () => {
    let errSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        env.NODE_ENV = "test";
        errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => errSpy.mockRestore());

    it("maps an AppError to its own status and code", () => {
        const res = makeRes();
        errorMiddleware(new AppError(418, "teapot", "short and stout"), {} as any, res, vi.fn());
        expect(res.status).toHaveBeenCalledWith(418);
        expect(res.json).toHaveBeenCalledWith({ error: "teapot", message: "short and stout" });
        expect(errSpy).not.toHaveBeenCalled();
    });

    it("answers a failed schema.parse() with 400 validation_error naming the field, not a 500", async () => {
        const { z } = await import("zod");
        const parsed = z.object({ key: z.string().min(3) }).safeParse({ key: "a" });
        const res = makeRes();
        errorMiddleware(parsed.error, {} as any, res, vi.fn());
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ error: "validation_error", message: expect.stringMatching(/^key: /) })
        );
        expect(errSpy).not.toHaveBeenCalled();
    });

    it("hides an unexpected Error's message outside development and logs it", () => {
        const res = makeRes();
        const err = new Error("SELECT * leaked detail");
        errorMiddleware(err, {} as any, res, vi.fn());
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({ error: "internal_server_error", message: "Something went wrong" });
        expect(errSpy).toHaveBeenCalledWith(err);
    });

    it("exposes the Error message in development only", () => {
        env.NODE_ENV = "development";
        const res = makeRes();
        errorMiddleware(new Error("detail"), {} as any, res, vi.fn());
        expect(res.json).toHaveBeenCalledWith({ error: "internal_server_error", message: "detail" });
    });

    it("handles a thrown non-Error value with a generic 500", () => {
        const res = makeRes();
        errorMiddleware("a string", {} as any, res, vi.fn());
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({ error: "internal_server_error", message: "Something went wrong" });
    });

    it("AppError carries name, statusCode and code", () => {
        const e = new AppError(401, "x", "y");
        expect(e).toBeInstanceOf(Error);
        expect(e.name).toBe("AppError");
        expect([e.statusCode, e.code, e.message]).toEqual([401, "x", "y"]);
    });
});
