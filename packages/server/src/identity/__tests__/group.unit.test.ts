import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Unit coverage for application groups: group.routes.ts wiring, the controller's tenant check,
 * and the service rules — unique names, delete blocked while members/roles remain, members must
 * have consented to the application, and roles must belong to the same application. Prisma is
 * mocked at the module boundary; controller, service and repositories are real.
 */

const db = vi.hoisted(() => ({
    applicationGroup: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    applicationGroupMember: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        deleteMany: vi.fn(),
    },
    applicationGroupRole: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        deleteMany: vi.fn(),
    },
    applicationRole: { findUnique: vi.fn() },
    userConsent: { findUnique: vi.fn() },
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

import { groupRoutes } from "../group.routes.js";
import { groupRepository } from "../group.repository.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { auditService } from "../../audit/audit.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/applications/:id/groups", groupRoutes);
    app.use(errorMiddleware);
    return app;
}

const OWNER = { "x-test-user-id": "owner-1" };
const now = new Date("2026-01-01T00:00:00Z");
const ownedGroup = { id: "g1", applicationId: "app-1", name: "Staff", isArchived: false };

describe("group routes", () => {
    let app: express.Express;

    beforeEach(() => {
        vi.clearAllMocks();
        app = buildApp();
    });

    it("rejects a non-owner with 403 before any group query", async () => {
        const res = await request(app).get("/applications/app-1/groups").set({ "x-test-user-id": "someone" });
        expect(res.status).toBe(403);
        expect(db.applicationGroup.findMany).not.toHaveBeenCalled();
    });

    describe("GET / (list)", () => {
        it("excludes archived groups by default and maps member/role counts", async () => {
            db.applicationGroup.findMany.mockResolvedValue([
                {
                    id: "g1",
                    name: "Staff",
                    description: null,
                    isArchived: false,
                    archivedAt: null,
                    _count: { members: 4, roles: 2 },
                    createdAt: now,
                    updatedAt: now,
                },
            ]);
            db.applicationGroup.count.mockResolvedValue(1);

            const res = await request(app).get("/applications/app-1/groups").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body.groups).toEqual([
                {
                    id: "g1",
                    name: "Staff",
                    description: null,
                    isArchived: false,
                    archivedAt: null,
                    memberCount: 4,
                    roleCount: 2,
                    createdAt: now.toISOString(),
                    updatedAt: now.toISOString(),
                },
            ]);
            expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
            expect(db.applicationGroup.findMany).toHaveBeenCalledWith({
                where: { applicationId: "app-1", isArchived: false },
                orderBy: { name: "asc" },
                skip: 0,
                take: 20,
                include: { _count: { select: { members: true, roles: true } } },
            });
        });

        it("includes archived groups and searches by name when asked", async () => {
            db.applicationGroup.findMany.mockResolvedValue([]);
            db.applicationGroup.count.mockResolvedValue(0);

            const res = await request(app)
                .get("/applications/app-1/groups?includeArchived=true&search=st&page=2&limit=5")
                .set(OWNER);

            const where = { applicationId: "app-1", name: { contains: "st", mode: "insensitive" } };
            expect(db.applicationGroup.findMany).toHaveBeenCalledWith(
                expect.objectContaining({ where, skip: 5, take: 5 })
            );
            expect(db.applicationGroup.count).toHaveBeenCalledWith({ where });
            expect(res.body.pagination.pages).toBe(1);
        });
    });

    describe("POST / (create)", () => {
        it("creates a group with a free name and audits GROUP_CREATED", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(null);
            db.applicationGroup.create.mockImplementation(async ({ data }: any) => ({ id: "g-new", ...data }));

            const res = await request(app)
                .post("/applications/app-1/groups")
                .set(OWNER)
                .send({ name: "Ops", description: "d" });

            expect(res.status).toBe(201);
            expect(db.applicationGroup.findUnique).toHaveBeenCalledWith({
                where: { applicationId_name: { applicationId: "app-1", name: "Ops" } },
            });
            expect(db.applicationGroup.create).toHaveBeenCalledWith({
                data: { applicationId: "app-1", name: "Ops", description: "d" },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_CREATED",
                "app-1",
                "GROUP",
                "g-new",
                { name: "Ops" },
                expect.anything(),
                undefined
            );
        });

        it("rejects a duplicate group name with 409 group_exists", async () => {
            db.applicationGroup.findUnique.mockResolvedValue({ id: "g-old" });
            const res = await request(app).post("/applications/app-1/groups").set(OWNER).send({ name: "Ops" });
            expect(res.status).toBe(409);
            expect(res.body.error).toBe("group_exists");
            expect(db.applicationGroup.create).not.toHaveBeenCalled();
        });
    });

    describe("GET /:groupId", () => {
        it("returns the group with flattened members and its roles", async () => {
            const addedAt = new Date("2026-02-01T00:00:00Z");
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationGroupMember.findMany.mockResolvedValue([
                {
                    addedAt,
                    user: { id: "u1", email: "a@b.c", username: null, givenName: "A", familyName: null, picture: null },
                },
            ]);
            db.applicationGroupRole.findMany.mockResolvedValue([{ role: { id: "r1", name: "Editor" } }]);

            const res = await request(app).get("/applications/app-1/groups/g1").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body.group).toEqual({
                ...ownedGroup,
                members: [
                    {
                        id: "u1",
                        email: "a@b.c",
                        username: null,
                        givenName: "A",
                        familyName: null,
                        picture: null,
                        addedAt: addedAt.toISOString(),
                    },
                ],
                roles: [{ id: "r1", name: "Editor" }],
            });
            expect(db.applicationGroupMember.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { groupId: "g1" },
                    orderBy: { addedAt: "desc" },
                })
            );
            expect(db.applicationGroupRole.findMany).toHaveBeenCalledWith({
                where: { groupId: "g1" },
                include: { role: true },
                orderBy: { role: { name: "asc" } },
            });
        });

        it("returns 404 group_not_found for a group of another application", async () => {
            db.applicationGroup.findUnique.mockResolvedValue({ ...ownedGroup, applicationId: "app-2" });
            const res = await request(app).get("/applications/app-1/groups/g1").set(OWNER);
            expect(res.status).toBe(404);
            expect(res.body.error).toBe("group_not_found");
            expect(db.applicationGroupMember.findMany).not.toHaveBeenCalled();
        });
    });

    describe("PUT /:groupId", () => {
        it("renames to a free name and audits the changes", async () => {
            db.applicationGroup.findUnique.mockResolvedValueOnce(ownedGroup).mockResolvedValueOnce(null);
            db.applicationGroup.update.mockResolvedValue({ ...ownedGroup, name: "Team" });

            const res = await request(app).put("/applications/app-1/groups/g1").set(OWNER).send({ name: "Team" });

            expect(res.status).toBe(200);
            expect(db.applicationGroup.update).toHaveBeenCalledWith({ where: { id: "g1" }, data: { name: "Team" } });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_UPDATED",
                "app-1",
                "GROUP",
                "g1",
                { changes: { name: "Team" } },
                expect.anything(),
                undefined
            );
        });

        it("accepts its own current name but rejects another group's name", async () => {
            db.applicationGroup.findUnique.mockResolvedValueOnce(ownedGroup).mockResolvedValueOnce(ownedGroup);
            db.applicationGroup.update.mockResolvedValue(ownedGroup);
            expect(
                (await request(app).put("/applications/app-1/groups/g1").set(OWNER).send({ name: "Staff" })).status
            ).toBe(200);

            db.applicationGroup.findUnique.mockResolvedValueOnce(ownedGroup).mockResolvedValueOnce({ id: "g2" });
            const res = await request(app).put("/applications/app-1/groups/g1").set(OWNER).send({ name: "Other" });
            expect(res.status).toBe(409);
            expect(res.body.error).toBe("group_exists");
            expect(db.applicationGroup.update).toHaveBeenCalledTimes(1);
        });

        it("updates the description without a name lookup", async () => {
            db.applicationGroup.findUnique.mockResolvedValueOnce(ownedGroup);
            db.applicationGroup.update.mockResolvedValue(ownedGroup);
            const res = await request(app).put("/applications/app-1/groups/g1").set(OWNER).send({ description: "x" });
            expect(res.status).toBe(200);
            expect(db.applicationGroup.findUnique).toHaveBeenCalledTimes(1);
        });

        it("refuses to update another application's group", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(null);
            const res = await request(app).put("/applications/app-1/groups/g1").set(OWNER).send({ name: "x" });
            expect(res.status).toBe(404);
            expect(db.applicationGroup.update).not.toHaveBeenCalled();
        });
    });

    describe("archive / unarchive", () => {
        it("archive stamps isArchived/archivedAt and audits", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationGroup.update.mockResolvedValue(ownedGroup);
            const res = await request(app).post("/applications/app-1/groups/g1/archive").set(OWNER);
            expect(res.status).toBe(200);
            expect(db.applicationGroup.update).toHaveBeenCalledWith({
                where: { id: "g1" },
                data: { isArchived: true, archivedAt: expect.any(Date) },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_ARCHIVED",
                "app-1",
                "GROUP",
                "g1",
                undefined,
                expect.anything(),
                undefined
            );
        });

        it("unarchive clears the archive flag and audits", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationGroup.update.mockResolvedValue(ownedGroup);
            const res = await request(app).post("/applications/app-1/groups/g1/unarchive").set(OWNER);
            expect(res.status).toBe(200);
            expect(db.applicationGroup.update).toHaveBeenCalledWith({
                where: { id: "g1" },
                data: { isArchived: false, archivedAt: null },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_UNARCHIVED",
                "app-1",
                "GROUP",
                "g1",
                undefined,
                expect.anything(),
                undefined
            );
        });

        it("both reject a foreign group with 404", async () => {
            db.applicationGroup.findUnique.mockResolvedValue({ ...ownedGroup, applicationId: "app-2" });
            expect((await request(app).post("/applications/app-1/groups/g1/archive").set(OWNER)).status).toBe(404);
            expect((await request(app).post("/applications/app-1/groups/g1/unarchive").set(OWNER)).status).toBe(404);
            expect(db.applicationGroup.update).not.toHaveBeenCalled();
        });
    });

    describe("DELETE /:groupId", () => {
        it("deletes an empty group and audits its name", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationGroupMember.count.mockResolvedValue(0);
            db.applicationGroupRole.count.mockResolvedValue(0);

            const res = await request(app).delete("/applications/app-1/groups/g1").set(OWNER);

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ message: "Group deleted" });
            expect(db.applicationGroupMember.count).toHaveBeenCalledWith({ where: { groupId: "g1" } });
            expect(db.applicationGroupRole.count).toHaveBeenCalledWith({ where: { groupId: "g1" } });
            expect(db.applicationGroup.delete).toHaveBeenCalledWith({ where: { id: "g1" } });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_DELETED",
                "app-1",
                "GROUP",
                "g1",
                { name: "Staff" },
                expect.anything(),
                undefined
            );
        });

        it.each([
            [1, 0, "Still has 1 member — remove them first"],
            [0, 1, "Still has 1 role — remove them first"],
            [2, 3, "Still has 2 members and 3 roles — remove them first"],
        ])("blocks deletion with %i members / %i roles", async (members, roles, message) => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationGroupMember.count.mockResolvedValue(members);
            db.applicationGroupRole.count.mockResolvedValue(roles);

            const res = await request(app).delete("/applications/app-1/groups/g1").set(OWNER);

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ error: "group_in_use", message });
            expect(db.applicationGroup.delete).not.toHaveBeenCalled();
        });

        it("refuses to delete a foreign group", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(null);
            const res = await request(app).delete("/applications/app-1/groups/g1").set(OWNER);
            expect(res.status).toBe(404);
            expect(db.applicationGroup.delete).not.toHaveBeenCalled();
        });
    });

    describe("membership", () => {
        it("adds a consented user who is not yet a member, recording who added them", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.userConsent.findUnique.mockResolvedValue({ id: "c1" });
            db.applicationGroupMember.findUnique.mockResolvedValue(null);

            const res = await request(app).post("/applications/app-1/groups/g1/members/u1").set(OWNER);

            expect(res.status).toBe(201);
            expect(db.userConsent.findUnique).toHaveBeenCalledWith({
                where: { userId_applicationId: { userId: "u1", applicationId: "app-1" } },
            });
            expect(db.applicationGroupMember.findUnique).toHaveBeenCalledWith({
                where: { groupId_userId: { groupId: "g1", userId: "u1" } },
            });
            expect(db.applicationGroupMember.create).toHaveBeenCalledWith({
                data: { groupId: "g1", userId: "u1", addedBy: "owner-1" },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_MEMBER_ADDED",
                "app-1",
                "GROUP",
                "g1",
                { userId: "u1" },
                expect.anything(),
                undefined
            );
        });

        it("refuses to add a user with no consent record for the application", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.userConsent.findUnique.mockResolvedValue(null);

            const res = await request(app).post("/applications/app-1/groups/g1/members/u1").set(OWNER);

            expect(res.status).toBe(404);
            expect(res.body.error).toBe("user_not_found");
            expect(db.applicationGroupMember.create).not.toHaveBeenCalled();
        });

        it("refuses to add an existing member twice", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.userConsent.findUnique.mockResolvedValue({ id: "c1" });
            db.applicationGroupMember.findUnique.mockResolvedValue({ groupId: "g1", userId: "u1" });

            const res = await request(app).post("/applications/app-1/groups/g1/members/u1").set(OWNER);

            expect(res.status).toBe(409);
            expect(res.body.error).toBe("already_member");
        });

        it("removes a member and audits it", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            const res = await request(app).delete("/applications/app-1/groups/g1/members/u1").set(OWNER);
            expect(res.status).toBe(200);
            expect(db.applicationGroupMember.deleteMany).toHaveBeenCalledWith({
                where: { groupId: "g1", userId: "u1" },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_MEMBER_REMOVED",
                "app-1",
                "GROUP",
                "g1",
                { userId: "u1" },
                expect.anything(),
                undefined
            );
        });

        it("member add/remove on a foreign group is a 404", async () => {
            db.applicationGroup.findUnique.mockResolvedValue({ ...ownedGroup, applicationId: "app-2" });
            expect((await request(app).post("/applications/app-1/groups/g1/members/u1").set(OWNER)).status).toBe(404);
            expect((await request(app).delete("/applications/app-1/groups/g1/members/u1").set(OWNER)).status).toBe(404);
            expect(db.applicationGroupMember.create).not.toHaveBeenCalled();
            expect(db.applicationGroupMember.deleteMany).not.toHaveBeenCalled();
        });
    });

    describe("role assignment", () => {
        it("assigns a same-application role not yet linked", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationRole.findUnique.mockResolvedValue({ id: "r1", applicationId: "app-1" });
            db.applicationGroupRole.findUnique.mockResolvedValue(null);

            const res = await request(app).post("/applications/app-1/groups/g1/roles/r1").set(OWNER);

            expect(res.status).toBe(201);
            expect(db.applicationGroupRole.findUnique).toHaveBeenCalledWith({
                where: { groupId_roleId: { groupId: "g1", roleId: "r1" } },
            });
            expect(db.applicationGroupRole.create).toHaveBeenCalledWith({
                data: { groupId: "g1", roleId: "r1", assignedBy: "owner-1" },
            });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_ROLE_ASSIGNED",
                "app-1",
                "GROUP",
                "g1",
                { roleId: "r1" },
                expect.anything(),
                undefined
            );
        });

        it("refuses a role that belongs to a different application", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationRole.findUnique.mockResolvedValue({ id: "r1", applicationId: "app-2" });

            const res = await request(app).post("/applications/app-1/groups/g1/roles/r1").set(OWNER);

            expect(res.status).toBe(404);
            expect(res.body.error).toBe("role_not_found");
            expect(db.applicationGroupRole.create).not.toHaveBeenCalled();
        });

        it("refuses to assign the same role twice", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationRole.findUnique.mockResolvedValue({ id: "r1", applicationId: "app-1" });
            db.applicationGroupRole.findUnique.mockResolvedValue({ groupId: "g1", roleId: "r1" });

            const res = await request(app).post("/applications/app-1/groups/g1/roles/r1").set(OWNER);

            expect(res.status).toBe(409);
            expect(res.body.error).toBe("role_already_assigned");
        });

        it("removes a same-application role from the group", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationRole.findUnique.mockResolvedValue({ id: "r1", applicationId: "app-1" });

            const res = await request(app).delete("/applications/app-1/groups/g1/roles/r1").set(OWNER);

            expect(res.status).toBe(200);
            expect(db.applicationGroupRole.deleteMany).toHaveBeenCalledWith({ where: { groupId: "g1", roleId: "r1" } });
            expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
                "owner-1",
                "GROUP_ROLE_REMOVED",
                "app-1",
                "GROUP",
                "g1",
                { roleId: "r1" },
                expect.anything(),
                undefined
            );
        });

        it("refuses to remove an unknown role", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(ownedGroup);
            db.applicationRole.findUnique.mockResolvedValue(null);
            const res = await request(app).delete("/applications/app-1/groups/g1/roles/r1").set(OWNER);
            expect(res.status).toBe(404);
            expect(db.applicationGroupRole.deleteMany).not.toHaveBeenCalled();
        });

        it("role add/remove on a foreign group is a 404 before the role lookup", async () => {
            db.applicationGroup.findUnique.mockResolvedValue(null);
            expect((await request(app).post("/applications/app-1/groups/g1/roles/r1").set(OWNER)).status).toBe(404);
            expect((await request(app).delete("/applications/app-1/groups/g1/roles/r1").set(OWNER)).status).toBe(404);
            expect(db.applicationRole.findUnique).not.toHaveBeenCalled();
        });
    });
});

describe("groupRepository.findGroupsForUser", () => {
    it("queries memberships scoped to the application and returns the groups", async () => {
        db.applicationGroupMember.findMany.mockResolvedValue([{ group: { id: "g1" } }, { group: { id: "g2" } }]);

        const groups = await groupRepository.findGroupsForUser("app-1", "u1");

        expect(groups).toEqual([{ id: "g1" }, { id: "g2" }]);
        expect(db.applicationGroupMember.findMany).toHaveBeenCalledWith({
            where: { userId: "u1", group: { applicationId: "app-1" } },
            include: { group: true },
        });
    });
});
