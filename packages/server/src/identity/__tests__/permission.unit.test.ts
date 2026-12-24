import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Unit coverage for the application-permission surface: permission.routes.ts wiring, the
 * controller's tenant check (a permission belonging to another application is a 404), the
 * service's key-format and in-use rules, and the Prisma queries the repository issues. Prisma is
 * mocked at the module boundary; controller, service and repository are real.
 */

const db = vi.hoisted(() => ({
    applicationPermission: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    applicationRolePermission: { count: vi.fn(), findMany: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: db }));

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

vi.mock("../../applications/application.repository.js", () => ({
    applicationRepository: {
        findById: vi.fn(async (id: string) =>
            id === "app-1" ? { id: "app-1", ownerId: "owner-1", name: "App", workspaceId: "ws-1" } : null
        ),
    },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: { isInternalAdmin: vi.fn(async () => false) },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logIdentityEvent: vi.fn() },
}));

import { permissionRoutes } from "../permission.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { auditService } from "../../audit/audit.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/applications/:id/permissions", permissionRoutes);
    app.use(errorMiddleware);
    return app;
}

const OWNER = { "x-test-user-id": "owner-1" };
const now = new Date("2026-01-01T00:00:00Z");

describe("permission routes", () => {
    let app: express.Express;

    beforeEach(() => {
        vi.clearAllMocks();
        app = buildApp();
    });

    it("rejects unauthenticated requests before touching the database", async () => {
        const res = await request(app).get("/applications/app-1/permissions");
        expect(res.status).toBe(401);
        expect(db.applicationPermission.findMany).not.toHaveBeenCalled();
    });

    it("rejects a non-owner of the application with 403", async () => {
        const res = await request(app).get("/applications/app-1/permissions").set({ "x-test-user-id": "intruder" });
        expect(res.status).toBe(403);
        expect(res.body.error).toBe("forbidden");
        expect(db.applicationPermission.findMany).not.toHaveBeenCalled();
    });

    describe("GET / (list)", () => {
        it("defaults to page 1 / limit 20, scopes the query to the application and maps role counts", async () => {
            db.applicationPermission.findMany.mockResolvedValue([
                {
                    id: "p1",
                    key: "users.read",
                    resource: "users",
                    action: "read",
                    description: null,
                    _count: { roles: 3 },
                    createdAt: now,
                    updatedAt: now,
                    applicationId: "app-1",
                },
            ]);
            db.applicationPermission.count.mockResolvedValue(1);

            const res = await request(app).get("/applications/app-1/permissions").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body.permissions).toEqual([
                {
                    id: "p1",
                    key: "users.read",
                    resource: "users",
                    action: "read",
                    description: null,
                    roleCount: 3,
                    createdAt: now.toISOString(),
                    updatedAt: now.toISOString(),
                },
            ]);
            expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
            expect(db.applicationPermission.findMany).toHaveBeenCalledWith({
                where: { applicationId: "app-1" },
                orderBy: { key: "asc" },
                skip: 0,
                take: 20,
                include: { _count: { select: { roles: true } } },
            });
            expect(db.applicationPermission.count).toHaveBeenCalledWith({ where: { applicationId: "app-1" } });
        });

        it("applies search (key OR description, case-insensitive), resource filter, and clamps limit to 100", async () => {
            db.applicationPermission.findMany.mockResolvedValue([]);
            db.applicationPermission.count.mockResolvedValue(250);

            const res = await request(app)
                .get("/applications/app-1/permissions?page=3&limit=500&search=ord&resource=orders")
                .set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body.pagination).toEqual({ page: 3, limit: 100, total: 250, pages: 3 });
            const where = {
                applicationId: "app-1",
                resource: "orders",
                OR: [
                    { key: { contains: "ord", mode: "insensitive" } },
                    { description: { contains: "ord", mode: "insensitive" } },
                ],
            };
            expect(db.applicationPermission.findMany).toHaveBeenCalledWith(
                expect.objectContaining({ where, skip: 200, take: 100 })
            );
        });

        it("reports a single page when there are no permissions and floors bad page numbers to 1", async () => {
            db.applicationPermission.findMany.mockResolvedValue([]);
            db.applicationPermission.count.mockResolvedValue(0);

            const res = await request(app).get("/applications/app-1/permissions?page=-4&limit=0").set(OWNER);

            expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 0, pages: 1 });
        });

        it("passes a database failure to the error middleware as a 500", async () => {
            db.applicationPermission.findMany.mockRejectedValue(new Error("db down"));
            db.applicationPermission.count.mockResolvedValue(0);
            const spy = vi.spyOn(console, "error").mockImplementation(() => {});

            const res = await request(app).get("/applications/app-1/permissions").set(OWNER);

            expect(res.status).toBe(500);
            expect(res.body.error).toBe("internal_server_error");
            spy.mockRestore();
        });
    });

    describe("POST / (create)", () => {
        it("splits a valid key into resource/action, persists it and writes an audit event", async () => {
            db.applicationPermission.findUnique.mockResolvedValue(null);
            db.applicationPermission.create.mockImplementation(async ({ data }: any) => ({ id: "p-new", ...data }));

            const res = await request(app)
                .post("/applications/app-1/permissions")
                .set(OWNER)
                .send({ key: "orders.refund", description: "Refund an order" });

            expect(res.status).toBe(201);
            expect(res.body.permission).toMatchObject({
                id: "p-new",
                key: "orders.refund",
                resource: "orders",
                action: "refund",
            });
            expect(db.applicationPermission.findUnique).toHaveBeenCalledWith({
                where: { applicationId_key: { applicationId: "app-1", key: "orders.refund" } },
            });
            expect(db.applicationPermission.create).toHaveBeenCalledWith({
                data: {
                    applicationId: "app-1",
                    key: "orders.refund",
                    resource: "orders",
                    action: "refund",
                    description: "Refund an order",
                },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "PERMISSION_CREATED",
                "app-1",
                "PERMISSION",
                "p-new",
                { key: "orders.refund" },
                expect.anything(),
                undefined
            );
        });

        it.each(["Users.Read", "users", "users.read.all", "1users.read", "users-x.read"])(
            "rejects the malformed key %s with 400 invalid_permission_key and creates nothing",
            async (key) => {
                const res = await request(app).post("/applications/app-1/permissions").set(OWNER).send({ key });
                expect(res.status).toBe(400);
                expect(res.body.error).toBe("invalid_permission_key");
                expect(db.applicationPermission.create).not.toHaveBeenCalled();
            }
        );

        it("rejects a duplicate key for the same application with 409 permission_exists", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p-old" });

            const res = await request(app)
                .post("/applications/app-1/permissions")
                .set(OWNER)
                .send({ key: "users.read" });

            expect(res.status).toBe(409);
            expect(res.body.error).toBe("permission_exists");
            expect(db.applicationPermission.create).not.toHaveBeenCalled();
        });
    });

    describe("GET /:permissionId", () => {
        it("returns the permission together with the roles that use it", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({
                id: "p1",
                applicationId: "app-1",
                key: "users.read",
            });
            db.applicationRolePermission.findMany.mockResolvedValue([
                { role: { id: "r1", name: "Admin", isArchived: false } },
            ]);

            const res = await request(app).get("/applications/app-1/permissions/p1").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body.permission).toEqual({
                id: "p1",
                applicationId: "app-1",
                key: "users.read",
                roles: [{ id: "r1", name: "Admin", isArchived: false }],
            });
            expect(db.applicationRolePermission.findMany).toHaveBeenCalledWith({
                where: { permissionId: "p1" },
                select: { role: { select: { id: true, name: true, isArchived: true } } },
            });
        });

        it("hides a permission that belongs to a different application behind a 404", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "other-app" });

            const res = await request(app).get("/applications/app-1/permissions/p1").set(OWNER);

            expect(res.status).toBe(404);
            expect(res.body.error).toBe("permission_not_found");
        });

        it("returns 404 for an unknown permission id", async () => {
            db.applicationPermission.findUnique.mockResolvedValue(null);
            const res = await request(app).get("/applications/app-1/permissions/nope").set(OWNER);
            expect(res.status).toBe(404);
        });
    });

    describe("PUT /:permissionId", () => {
        it("updates only the description and audits the change", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "app-1" });
            db.applicationPermission.update.mockResolvedValue({ id: "p1", description: "new" });

            const res = await request(app)
                .put("/applications/app-1/permissions/p1")
                .set(OWNER)
                .send({ description: "new" });

            expect(res.status).toBe(200);
            expect(res.body.permission).toEqual({ id: "p1", description: "new" });
            expect(db.applicationPermission.update).toHaveBeenCalledWith({
                where: { id: "p1" },
                data: { description: "new" },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "PERMISSION_UPDATED",
                "app-1",
                "PERMISSION",
                "p1",
                { changes: { description: "new" } },
                expect.anything(),
                undefined
            );
        });

        it("refuses to update another application's permission", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "other-app" });

            const res = await request(app)
                .put("/applications/app-1/permissions/p1")
                .set(OWNER)
                .send({ description: "x" });

            expect(res.status).toBe(404);
            expect(db.applicationPermission.update).not.toHaveBeenCalled();
        });
    });

    describe("DELETE /:permissionId", () => {
        it("deletes an unattached permission and audits its key", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({
                id: "p1",
                applicationId: "app-1",
                key: "users.read",
            });
            db.applicationRolePermission.count.mockResolvedValue(0);

            const res = await request(app).delete("/applications/app-1/permissions/p1").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ message: "Permission deleted" });
            expect(db.applicationRolePermission.count).toHaveBeenCalledWith({ where: { permissionId: "p1" } });
            expect(db.applicationPermission.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "PERMISSION_DELETED",
                "app-1",
                "PERMISSION",
                "p1",
                { key: "users.read" },
                expect.anything(),
                undefined
            );
        });

        it("blocks deletion while attached to one role (singular wording)", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "app-1" });
            db.applicationRolePermission.count.mockResolvedValue(1);

            const res = await request(app).delete("/applications/app-1/permissions/p1").set(OWNER);

            expect(res.status).toBe(409);
            expect(res.body.error).toBe("permission_in_use");
            expect(res.body.message).toBe("Still attached to 1 role — remove it from that role first");
            expect(db.applicationPermission.delete).not.toHaveBeenCalled();
        });

        it("blocks deletion while attached to several roles (plural wording)", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "app-1" });
            db.applicationRolePermission.count.mockResolvedValue(4);

            const res = await request(app).delete("/applications/app-1/permissions/p1").set(OWNER);

            expect(res.status).toBe(409);
            expect(res.body.message).toBe("Still attached to 4 roles — remove it from those roles first");
        });

        it("refuses to delete another application's permission", async () => {
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "other-app" });

            const res = await request(app).delete("/applications/app-1/permissions/p1").set(OWNER);

            expect(res.status).toBe(404);
            expect(db.applicationPermission.delete).not.toHaveBeenCalled();
        });
    });
});
