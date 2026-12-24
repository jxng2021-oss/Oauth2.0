import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for the developer workspaces surface: workspaces.routes.ts ->
 * workspace.controller.ts -> workspace.service.ts -> workspace.repository.ts (all real) against
 * a mocked Prisma client. Focus: ownership enforcement, validation and slug derivation.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        workspace: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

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
    rateLimitByUser: () => (_req: any, _res: any, next: any) => next(),
}));

import { workspaceRoutes } from "../workspaces.routes.js";
import { workspaceService } from "../workspace.service.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";

const OWNER = "owner-1234567890";

function app() {
    const a = express();
    a.use(express.json());
    a.use("/workspaces", workspaceRoutes);
    a.use(errorMiddleware);
    return a;
}

const asOwner = (req: request.Test) => req.set("x-test-user-id", OWNER);
const asOther = (req: request.Test) => req.set("x-test-user-id", "attacker");

const WORKSPACE = { id: "ws-1", name: "Acme", slug: "acme", ownerId: OWNER, stage: "dev", logoUri: null };

beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.workspace.create.mockImplementation(async ({ data }: any) => ({ id: "ws-new", ...data }));
    prismaMock.workspace.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === "ws-1") return WORKSPACE;
        return null;
    });
});

describe("POST /workspaces", () => {
    it("requires authentication", async () => {
        const res = await request(app()).post("/workspaces").send({ name: "Acme" });
        expect(res.status).toBe(401);
        expect(prismaMock.workspace.create).not.toHaveBeenCalled();
    });

    it("rejects a missing name with 400", async () => {
        const res = await asOwner(request(app()).post("/workspaces").send({}));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("validation_error");
    });

    it("rejects an unknown stage at the schema layer", async () => {
        const res = await asOwner(request(app()).post("/workspaces").send({ name: "Acme", stage: "qa" }));
        expect(res.status).toBe(400);
        expect(prismaMock.workspace.create).not.toHaveBeenCalled();
    });

    it("creates a dev workspace owned by the caller with a slug derived from the name", async () => {
        const res = await asOwner(request(app()).post("/workspaces").send({ name: "  Acme Corp!! " }));

        expect(res.status).toBe(201);
        expect(prismaMock.workspace.findUnique).toHaveBeenCalledWith({ where: { slug: "acme-corp" } });
        expect(prismaMock.workspace.create).toHaveBeenCalledWith({
            data: { name: "  Acme Corp!! ", slug: "acme-corp", logoUri: undefined, stage: "dev", ownerId: OWNER },
        });
        expect(res.body.ownerId).toBe(OWNER);
    });

    it("uses an explicit slug and stage when given", async () => {
        await asOwner(
            request(app())
                .post("/workspaces")
                .send({ name: "Acme", slug: "My_Team", stage: "prod", logoUri: "https://logo.example/a.png" })
        );
        expect(prismaMock.workspace.create).toHaveBeenCalledWith({
            data: {
                name: "Acme",
                slug: "my-team",
                logoUri: "https://logo.example/a.png",
                stage: "prod",
                ownerId: OWNER,
            },
        });
    });

    it("suffixes a random tag instead of failing when the slug is already taken", async () => {
        prismaMock.workspace.findUnique.mockResolvedValueOnce({ id: "ws-taken", slug: "acme" });

        await asOwner(request(app()).post("/workspaces").send({ name: "Acme" }));

        const slug = prismaMock.workspace.create.mock.calls[0][0].data.slug;
        expect(slug).toMatch(/^acme-[0-9a-f]{6}$/);
    });

    it("rejects a name that yields no usable slug", async () => {
        const res = await asOwner(request(app()).post("/workspaces").send({ name: "!!!" }));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("invalid_slug");
        expect(prismaMock.workspace.create).not.toHaveBeenCalled();
    });

    it("truncates derived slugs to 50 characters", async () => {
        await asOwner(
            request(app())
                .post("/workspaces")
                .send({ name: "a".repeat(80) })
        );
        expect(prismaMock.workspace.create.mock.calls[0][0].data.slug).toBe("a".repeat(50));
    });
});

describe("GET /workspaces/mine", () => {
    it("lists only the caller's workspaces with the lean projection", async () => {
        prismaMock.workspace.findMany.mockResolvedValue([{ id: "ws-1", name: "Acme", logoUri: null, stage: "dev" }]);

        const res = await asOwner(request(app()).get("/workspaces/mine"));

        expect(res.status).toBe(200);
        expect(prismaMock.workspace.findMany).toHaveBeenCalledWith({
            where: { ownerId: OWNER },
            select: { id: true, name: true, logoUri: true, stage: true },
            orderBy: { createdAt: "asc" },
        });
        expect(res.body).toEqual([{ id: "ws-1", name: "Acme", logoUri: null, stage: "dev" }]);
    });

    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.workspace.findMany.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get("/workspaces/mine"));
        expect(res.status).toBe(500);
    });
});

describe("GET /workspaces/:id", () => {
    it("returns the workspace to its owner", async () => {
        const res = await asOwner(request(app()).get("/workspaces/ws-1"));
        expect(res.status).toBe(200);
        expect(res.body.id).toBe("ws-1");
    });

    it("returns 403 invalid_workspace to a non-owner (no existence leak vs. a missing workspace)", async () => {
        const other = await asOther(request(app()).get("/workspaces/ws-1"));
        const missing = await asOwner(request(app()).get("/workspaces/ws-missing"));
        expect(other.status).toBe(403);
        expect(other.body.error).toBe("invalid_workspace");
        expect(missing.status).toBe(403);
        expect(missing.body).toEqual(other.body);
    });
});

describe("PUT /workspaces/:id", () => {
    it("rejects an invalid logo URL with 400", async () => {
        const res = await asOwner(request(app()).put("/workspaces/ws-1").send({ logoUri: "not-a-url" }));
        expect(res.status).toBe(400);
        expect(prismaMock.workspace.update).not.toHaveBeenCalled();
    });

    it("refuses to update another user's workspace", async () => {
        const res = await asOther(request(app()).put("/workspaces/ws-1").send({ name: "pwned" }));
        expect(res.status).toBe(403);
        expect(prismaMock.workspace.update).not.toHaveBeenCalled();
    });

    it("updates the owner's workspace with only the supplied fields", async () => {
        prismaMock.workspace.update.mockResolvedValue({ ...WORKSPACE, name: "Renamed", stage: "staging" });

        const res = await asOwner(request(app()).put("/workspaces/ws-1").send({ name: "Renamed", stage: "staging" }));

        expect(res.status).toBe(200);
        expect(prismaMock.workspace.update).toHaveBeenCalledWith({
            where: { id: "ws-1" },
            data: { name: "Renamed", stage: "staging" },
        });
        expect(res.body.name).toBe("Renamed");
    });
});

describe("workspaceService (direct)", () => {
    it("validateStage rejects unknown stages with 400 invalid_stage", () => {
        expect(() => workspaceService.validateStage("qa")).toThrow(
            expect.objectContaining({ statusCode: 400, code: "invalid_stage" })
        );
        expect(workspaceService.validateStage("prod")).toBe("prod");
    });

    it("create validates the stage even when called outside the HTTP schema", async () => {
        await expect(workspaceService.create(OWNER, { name: "Acme", stage: "qa" })).rejects.toMatchObject({
            code: "invalid_stage",
        });
        expect(prismaMock.workspace.create).not.toHaveBeenCalled();
    });

    it("update validates the stage even when called outside the HTTP schema", async () => {
        await expect(workspaceService.update("ws-1", OWNER, { stage: "qa" })).rejects.toMatchObject({
            code: "invalid_stage",
        });
        expect(prismaMock.workspace.update).not.toHaveBeenCalled();
    });

    it("createPersonalWorkspace provisions a dev workspace named Personal with an owner-derived slug", async () => {
        await workspaceService.createPersonalWorkspace(OWNER);
        expect(prismaMock.workspace.create).toHaveBeenCalledWith({
            data: { name: "Personal", slug: "personal-owner-12", logoUri: undefined, stage: "dev", ownerId: OWNER },
        });
    });
});
