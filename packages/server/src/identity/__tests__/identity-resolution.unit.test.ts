import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for identityResolutionService.getEffectiveAccess — the algorithm that turns a
 * user's direct role grants plus group memberships into effective roles and permission keys.
 */

const db = vi.hoisted(() => ({
    applicationUserRole: { findMany: vi.fn() },
    applicationGroupMember: { findMany: vi.fn() },
    applicationRolePermission: { findMany: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: db }));

import { identityResolutionService } from "../identity-resolution.service.js";

const role = (id: string, name: string, isArchived = false) => ({ id, name, isArchived });

describe("identityResolutionService.getEffectiveAccess", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns no roles and skips the permission query for a user with no grants", async () => {
        db.applicationUserRole.findMany.mockResolvedValue([]);
        db.applicationGroupMember.findMany.mockResolvedValue([]);

        const access = await identityResolutionService.getEffectiveAccess("app-1", "u1");

        expect(access).toEqual({ roles: [], permissions: [] });
        expect(db.applicationRolePermission.findMany).not.toHaveBeenCalled();
        expect(db.applicationUserRole.findMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1", userId: "u1" },
            include: { role: true },
        });
        expect(db.applicationGroupMember.findMany).toHaveBeenCalledWith({
            where: { userId: "u1", group: { applicationId: "app-1" } },
            include: { group: { include: { roles: { include: { role: true } } } } },
        });
    });

    it("merges direct and group roles, labels direct grants as direct even when also reachable via a group, and keeps archived roles", async () => {
        db.applicationUserRole.findMany.mockResolvedValue([{ role: role("r1", "Editor") }]);
        db.applicationGroupMember.findMany.mockResolvedValue([
            {
                group: {
                    id: "g1",
                    name: "Staff",
                    roles: [{ role: role("r1", "Editor") }, { role: role("r2", "Legacy", true) }],
                },
            },
            { group: { id: "g2", name: "Ops", roles: [{ role: role("r2", "Legacy", true) }] } },
        ]);
        db.applicationRolePermission.findMany.mockResolvedValue([
            { permission: { key: "users.write" } },
            { permission: { key: "users.read" } },
            { permission: { key: "users.read" } },
        ]);

        const access = await identityResolutionService.getEffectiveAccess("app-1", "u1");

        expect(access.roles).toEqual([
            { id: "r1", name: "Editor", isArchived: false, source: "direct" },
            { id: "r2", name: "Legacy", isArchived: true, source: "group", groupId: "g1", groupName: "Staff" },
        ]);
        // de-duplicated and sorted
        expect(access.permissions).toEqual(["users.read", "users.write"]);
        expect(db.applicationRolePermission.findMany).toHaveBeenCalledWith({
            where: { roleId: { in: ["r1", "r2"] } },
            include: { permission: { select: { key: true } } },
        });
    });
});
