import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Unit coverage for application roles: role.routes.ts wiring, the controller's tenant check
 * (a role id from another application is always a 404), the service's uniqueness / in-use /
 * cross-application-permission rules, and the exact Prisma calls the repository issues.
 * Prisma is mocked at the module boundary; controller, service and repositories are real.
 */

const db = vi.hoisted(() => ({
    applicationRole: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    applicationPermission: { findUnique: vi.fn() },
    applicationRolePermission: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        deleteMany: vi.fn(),
    },
    applicationUserRole: { count: vi.fn() },
    applicationGroupRole: { count: vi.fn() },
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
    permissionService: { isInternalAdmin: vi.fn(async (userId: string) => userId === "admin-1") },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logIdentityEvent: vi.fn() },
}));

import { roleRoutes } from "../role.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { auditService } from "../../audit/audit.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/applications/:id/roles", roleRoutes);
    app.use(errorMiddleware);
    return app;
}

const OWNER = { "x-test-user-id": "owner-1" };
const now = new Date("2026-01-01T00:00:00Z");
const ownedRole = { id: "r1", applicationId: "app-1", name: "Editor", isArchived: false };

describe("role routes", () => {
    let app: express.Express;

    beforeEach(() => {
        vi.clearAllMocks();
        app = buildApp();
    });

    it("returns 404 for an unknown application before any role query", async () => {
        const res = await request(app).get("/applications/missing/roles").set(OWNER);
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("application_not_found");
        expect(db.applicationRole.findMany).not.toHaveBeenCalled();
    });

    it("lets an internal admin who does not own the application list its roles", async () => {
        db.applicationRole.findMany.mockResolvedValue([]);
        db.applicationRole.count.mockResolvedValue(0);
        const res = await request(app).get("/applications/app-1/roles").set({ "x-test-user-id": "admin-1" });
        expect(res.status).toBe(200);
    });

    describe("GET / (list)", () => {
        it("hides archived roles by default and maps the assignment counts", async () => {
            db.applicationRole.findMany.mockResolvedValue([
                {
                    id: "r1",
                    name: "Editor",
                    description: "d",
                    isArchived: false,
                    archivedAt: null,
                    _count: { permissions: 2, userRoles: 5, groupRoles: 1 },
                    createdAt: now,
                    updatedAt: now,
                },
            ]);
            db.applicationRole.count.mockResolvedValue(41);

            const res = await request(app).get("/applications/app-1/roles?limit=20").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body.roles[0]).toEqual({
                id: "r1",
                name: "Editor",
                description: "d",
                isArchived: false,
                archivedAt: null,
                permissionCount: 2,
                directUserCount: 5,
                groupCount: 1,
                createdAt: now.toISOString(),
                updatedAt: now.toISOString(),
            });
            expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 41, pages: 3 });
            expect(db.applicationRole.findMany).toHaveBeenCalledWith({
                where: { applicationId: "app-1", isArchived: false },
                orderBy: { name: "asc" },
                skip: 0,
                take: 20,
                include: { _count: { select: { permissions: true, userRoles: true, groupRoles: true } } },
            });
        });

        it("includes archived roles and filters by name when asked", async () => {
            db.applicationRole.findMany.mockResolvedValue([]);
            db.applicationRole.count.mockResolvedValue(0);

            await request(app)
                .get("/applications/app-1/roles?includeArchived=true&search=adm&page=2&limit=10")
                .set(OWNER);

            const where = { applicationId: "app-1", name: { contains: "adm", mode: "insensitive" } };
            expect(db.applicationRole.findMany).toHaveBeenCalledWith(
                expect.objectContaining({ where, skip: 10, take: 10 })
            );
            expect(db.applicationRole.count).toHaveBeenCalledWith({ where });
        });
    });

    describe("POST / (create)", () => {
        it("creates a uniquely named role and audits it", async () => {
            db.applicationRole.findUnique.mockResolvedValue(null);
            db.applicationRole.create.mockImplementation(async ({ data }: any) => ({ id: "r-new", ...data }));

            const res = await request(app).post("/applications/app-1/roles").set(OWNER).send({ name: "Support" });

            expect(res.status).toBe(201);
            expect(res.body.role).toEqual({ id: "r-new", applicationId: "app-1", name: "Support" });
            expect(db.applicationRole.findUnique).toHaveBeenCalledWith({
                where: { applicationId_name: { applicationId: "app-1", name: "Support" } },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "ROLE_CREATED",
                "app-1",
                "ROLE",
                "r-new",
                { name: "Support" },
                expect.anything(),
                undefined
            );
        });

        it("rejects a duplicate role name with 409 role_exists", async () => {
            db.applicationRole.findUnique.mockResolvedValue({ id: "r-old" });

            const res = await request(app).post("/applications/app-1/roles").set(OWNER).send({ name: "Support" });

            expect(res.status).toBe(409);
            expect(res.body.error).toBe("role_exists");
            expect(db.applicationRole.create).not.toHaveBeenCalled();
        });
    });

    describe("GET /:roleId", () => {
        it("returns the role with its permissions and assignment counts", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationRolePermission.findMany.mockResolvedValue([{ permission: { id: "p1", key: "a.b" } }]);
            db.applicationUserRole.count.mockResolvedValue(7);
            db.applicationGroupRole.count.mockResolvedValue(2);

            const res = await request(app).get("/applications/app-1/roles/r1").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body.role).toEqual({
                ...ownedRole,
                permissions: [{ id: "p1", key: "a.b" }],
                directUserCount: 7,
                groupCount: 2,
            });
            expect(db.applicationRolePermission.findMany).toHaveBeenCalledWith({
                where: { roleId: "r1" },
                include: { permission: true },
                orderBy: { permission: { key: "asc" } },
            });
            expect(db.applicationUserRole.count).toHaveBeenCalledWith({ where: { roleId: "r1" } });
            expect(db.applicationGroupRole.count).toHaveBeenCalledWith({ where: { roleId: "r1" } });
        });

        it("returns 404 for a role that belongs to another application", async () => {
            db.applicationRole.findUnique.mockResolvedValue({ ...ownedRole, applicationId: "app-2" });
            const res = await request(app).get("/applications/app-1/roles/r1").set(OWNER);
            expect(res.status).toBe(404);
            expect(res.body.error).toBe("role_not_found");
        });
    });

    describe("PUT /:roleId", () => {
        it("renames a role when the new name is free", async () => {
            db.applicationRole.findUnique.mockResolvedValueOnce(ownedRole).mockResolvedValueOnce(null);
            db.applicationRole.update.mockResolvedValue({ ...ownedRole, name: "Writer" });

            const res = await request(app).put("/applications/app-1/roles/r1").set(OWNER).send({ name: "Writer" });

            expect(res.status).toBe(200);
            expect(res.body.role.name).toBe("Writer");
            expect(db.applicationRole.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { name: "Writer" } });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "ROLE_UPDATED",
                "app-1",
                "ROLE",
                "r1",
                { changes: { name: "Writer" } },
                expect.anything(),
                undefined
            );
        });

        it("allows re-saving a role under its own current name", async () => {
            db.applicationRole.findUnique.mockResolvedValueOnce(ownedRole).mockResolvedValueOnce(ownedRole);
            db.applicationRole.update.mockResolvedValue(ownedRole);

            const res = await request(app).put("/applications/app-1/roles/r1").set(OWNER).send({ name: "Editor" });

            expect(res.status).toBe(200);
            expect(db.applicationRole.update).toHaveBeenCalled();
        });

        it("rejects renaming onto another role's name with 409", async () => {
            db.applicationRole.findUnique.mockResolvedValueOnce(ownedRole).mockResolvedValueOnce({ id: "r2" });

            const res = await request(app).put("/applications/app-1/roles/r1").set(OWNER).send({ name: "Admin" });

            expect(res.status).toBe(409);
            expect(res.body.error).toBe("role_exists");
            expect(db.applicationRole.update).not.toHaveBeenCalled();
        });

        it("skips the name check when only the description changes", async () => {
            db.applicationRole.findUnique.mockResolvedValueOnce(ownedRole);
            db.applicationRole.update.mockResolvedValue(ownedRole);

            const res = await request(app).put("/applications/app-1/roles/r1").set(OWNER).send({ description: "x" });

            expect(res.status).toBe(200);
            expect(db.applicationRole.findUnique).toHaveBeenCalledTimes(1);
        });

        it("refuses to update a role from another application", async () => {
            db.applicationRole.findUnique.mockResolvedValue({ ...ownedRole, applicationId: "app-2" });
            const res = await request(app).put("/applications/app-1/roles/r1").set(OWNER).send({ name: "x" });
            expect(res.status).toBe(404);
            expect(db.applicationRole.update).not.toHaveBeenCalled();
        });
    });

    describe("archive / unarchive", () => {
        it("archive sets isArchived and a timestamp, and audits ROLE_ARCHIVED", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationRole.update.mockResolvedValue({ ...ownedRole, isArchived: true });

            const res = await request(app).post("/applications/app-1/roles/r1/archive").set(OWNER);

            expect(res.status).toBe(200);
            expect(db.applicationRole.update).toHaveBeenCalledWith({
                where: { id: "r1" },
                data: { isArchived: true, archivedAt: expect.any(Date) },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "ROLE_ARCHIVED",
                "app-1",
                "ROLE",
                "r1",
                undefined,
                expect.anything(),
                undefined
            );
        });

        it("unarchive clears isArchived and archivedAt", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationRole.update.mockResolvedValue(ownedRole);

            const res = await request(app).post("/applications/app-1/roles/r1/unarchive").set(OWNER);

            expect(res.status).toBe(200);
            expect(db.applicationRole.update).toHaveBeenCalledWith({
                where: { id: "r1" },
                data: { isArchived: false, archivedAt: null },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "ROLE_UNARCHIVED",
                "app-1",
                "ROLE",
                "r1",
                undefined,
                expect.anything(),
                undefined
            );
        });

        it("archive of a foreign role is a 404", async () => {
            db.applicationRole.findUnique.mockResolvedValue(null);
            expect((await request(app).post("/applications/app-1/roles/r9/archive").set(OWNER)).status).toBe(404);
            expect((await request(app).post("/applications/app-1/roles/r9/unarchive").set(OWNER)).status).toBe(404);
            expect(db.applicationRole.update).not.toHaveBeenCalled();
        });
    });

    describe("DELETE /:roleId", () => {
        it("deletes an unassigned role and audits its name", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationUserRole.count.mockResolvedValue(0);
            db.applicationGroupRole.count.mockResolvedValue(0);

            const res = await request(app).delete("/applications/app-1/roles/r1").set(OWNER);

            expect(res.status).toBe(200);
            expect(db.applicationRole.delete).toHaveBeenCalledWith({ where: { id: "r1" } });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "ROLE_DELETED",
                "app-1",
                "ROLE",
                "r1",
                { name: "Editor" },
                expect.anything(),
                undefined
            );
        });

        it.each([
            [1, 0, "Still assigned to 1 user — remove those assignments first"],
            [0, 1, "Still assigned to 1 group — remove those assignments first"],
            [3, 2, "Still assigned to 3 users and 2 groups — remove those assignments first"],
        ])("blocks deletion with %i users / %i groups assigned", async (users, groups, message) => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationUserRole.count.mockResolvedValue(users);
            db.applicationGroupRole.count.mockResolvedValue(groups);

            const res = await request(app).delete("/applications/app-1/roles/r1").set(OWNER);

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ error: "role_in_use", message });
            expect(db.applicationRole.delete).not.toHaveBeenCalled();
        });

        it("refuses to delete a role from another application", async () => {
            db.applicationRole.findUnique.mockResolvedValue({ ...ownedRole, applicationId: "app-2" });
            const res = await request(app).delete("/applications/app-1/roles/r1").set(OWNER);
            expect(res.status).toBe(404);
            expect(db.applicationRole.delete).not.toHaveBeenCalled();
        });
    });

    describe("permission attachment", () => {
        it("attaches a same-application permission that is not yet linked", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "app-1" });
            db.applicationRolePermission.findUnique.mockResolvedValue(null);

            const res = await request(app).post("/applications/app-1/roles/r1/permissions/p1").set(OWNER);

            expect(res.status).toBe(201);
            expect(db.applicationRolePermission.findUnique).toHaveBeenCalledWith({
                where: { roleId_permissionId: { roleId: "r1", permissionId: "p1" } },
            });
            expect(db.applicationRolePermission.create).toHaveBeenCalledWith({
                data: { roleId: "r1", permissionId: "p1" },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "ROLE_PERMISSION_ASSIGNED",
                "app-1",
                "ROLE",
                "r1",
                { permissionId: "p1" },
                expect.anything(),
                undefined
            );
        });

        it("refuses to attach a permission owned by a different application", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "app-2" });

            const res = await request(app).post("/applications/app-1/roles/r1/permissions/p1").set(OWNER);

            expect(res.status).toBe(404);
            expect(res.body.error).toBe("permission_not_found");
            expect(db.applicationRolePermission.create).not.toHaveBeenCalled();
        });

        it("refuses to attach a permission twice", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "app-1" });
            db.applicationRolePermission.findUnique.mockResolvedValue({ roleId: "r1", permissionId: "p1" });

            const res = await request(app).post("/applications/app-1/roles/r1/permissions/p1").set(OWNER);

            expect(res.status).toBe(409);
            expect(res.body.error).toBe("permission_already_attached");
        });

        it("refuses to attach to a role from another application", async () => {
            db.applicationRole.findUnique.mockResolvedValue({ ...ownedRole, applicationId: "app-2" });
            const res = await request(app).post("/applications/app-1/roles/r1/permissions/p1").set(OWNER);
            expect(res.status).toBe(404);
            expect(res.body.error).toBe("role_not_found");
        });

        it("detaches a same-application permission", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationPermission.findUnique.mockResolvedValue({ id: "p1", applicationId: "app-1" });

            const res = await request(app).delete("/applications/app-1/roles/r1/permissions/p1").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ message: "Permission removed" });
            expect(db.applicationRolePermission.deleteMany).toHaveBeenCalledWith({
                where: { roleId: "r1", permissionId: "p1" },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "ROLE_PERMISSION_REMOVED",
                "app-1",
                "ROLE",
                "r1",
                { permissionId: "p1" },
                expect.anything(),
                undefined
            );
        });

        it("refuses to detach a permission from another application", async () => {
            db.applicationRole.findUnique.mockResolvedValue(ownedRole);
            db.applicationPermission.findUnique.mockResolvedValue(null);

            const res = await request(app).delete("/applications/app-1/roles/r1/permissions/p1").set(OWNER);

            expect(res.status).toBe(404);
            expect(db.applicationRolePermission.deleteMany).not.toHaveBeenCalled();
        });

        it("refuses to detach from a role of another application", async () => {
            db.applicationRole.findUnique.mockResolvedValue(null);
            const res = await request(app).delete("/applications/app-1/roles/r1/permissions/p1").set(OWNER);
            expect(res.status).toBe(404);
            expect(db.applicationPermission.findUnique).not.toHaveBeenCalled();
        });
    });
});
