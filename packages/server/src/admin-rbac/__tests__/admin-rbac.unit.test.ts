import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for the internal-admin RBAC primitives: permissionService (effective permission
 * union across roles, admin-entry check, role listing) and adminAuditService (AdminAuditLog
 * writes), plus invariants of the static permission catalog / default roles.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        adminUserRole: { findMany: vi.fn(), count: vi.fn() },
        adminAuditLog: { create: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { permissionService } from "../permission.service.js";
import { adminAuditService } from "../admin-audit.service.js";
import { ADMIN_PERMISSIONS, ADMIN_PERMISSION_NAMES, DEFAULT_ADMIN_ROLES } from "../permissions.catalog.js";

function grantRow(...permissionNames: string[]) {
    return { role: { permissions: permissionNames.map((name) => ({ permission: { name } })) } };
}

beforeEach(() => {
    vi.resetAllMocks();
});

describe("permissionService.getUserPermissionNames", () => {
    it("returns the de-duplicated union of permissions across every role the user holds", async () => {
        prismaMock.adminUserRole.findMany.mockResolvedValue([
            grantRow("authcore.users.read", "authcore.users.suspend"),
            grantRow("authcore.users.read", "authcore.audit_logs.read"),
        ]);

        const names = await permissionService.getUserPermissionNames("u-1");

        expect(prismaMock.adminUserRole.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { userId: "u-1" } })
        );
        expect([...names].sort()).toEqual([
            "authcore.audit_logs.read",
            "authcore.users.read",
            "authcore.users.suspend",
        ]);
    });

    it("returns an empty set for a user with no admin roles", async () => {
        prismaMock.adminUserRole.findMany.mockResolvedValue([]);
        expect((await permissionService.getUserPermissionNames("u-1")).size).toBe(0);
    });
});

describe("permissionService.hasPermission", () => {
    it("is true only when one of the user's roles grants exactly that permission", async () => {
        prismaMock.adminUserRole.findMany.mockResolvedValue([grantRow("authcore.users.read")]);

        expect(await permissionService.hasPermission("u-1", "authcore.users.read")).toBe(true);
        expect(await permissionService.hasPermission("u-1", "authcore.users.delete")).toBe(false);
    });

    it("does not treat a permission-name prefix as a grant", async () => {
        prismaMock.adminUserRole.findMany.mockResolvedValue([grantRow("authcore.users")]);
        expect(await permissionService.hasPermission("u-1", "authcore.users.read")).toBe(false);
    });
});

describe("permissionService.isInternalAdmin", () => {
    it("is true when the user holds at least one admin role", async () => {
        prismaMock.adminUserRole.count.mockResolvedValue(1);
        expect(await permissionService.isInternalAdmin("u-1")).toBe(true);
        expect(prismaMock.adminUserRole.count).toHaveBeenCalledWith({ where: { userId: "u-1" } });
    });

    it("is false when the user holds no admin role", async () => {
        prismaMock.adminUserRole.count.mockResolvedValue(0);
        expect(await permissionService.isInternalAdmin("u-1")).toBe(false);
    });
});

describe("permissionService.getUserAdminRoles", () => {
    it("returns the role records in assignment order", async () => {
        prismaMock.adminUserRole.findMany.mockResolvedValue([
            { role: { id: "r-1", name: "SUPPORT_ADMIN" } },
            { role: { id: "r-2", name: "SECURITY_ADMIN" } },
        ]);

        const roles = await permissionService.getUserAdminRoles("u-1");

        expect(prismaMock.adminUserRole.findMany).toHaveBeenCalledWith({
            where: { userId: "u-1" },
            include: { role: true },
            orderBy: { assignedAt: "asc" },
        });
        expect(roles).toEqual([
            { id: "r-1", name: "SUPPORT_ADMIN" },
            { id: "r-2", name: "SECURITY_ADMIN" },
        ]);
    });
});

describe("adminAuditService.logAdminEvent", () => {
    it("defaults outcome to SUCCESS and maps null optional fields to undefined", async () => {
        await adminAuditService.logAdminEvent({
            event: "USER_SUSPENDED",
            actorId: "admin-1",
            targetUserId: null,
            ip: null,
            userAgent: null,
        });

        expect(prismaMock.adminAuditLog.create).toHaveBeenCalledWith({
            data: {
                event: "USER_SUSPENDED",
                outcome: "SUCCESS",
                actorId: "admin-1",
                targetUserId: undefined,
                targetResourceType: undefined,
                targetResourceId: undefined,
                ip: undefined,
                userAgent: undefined,
                metadata: undefined,
            },
        });
    });

    it("persists an explicit FAILURE outcome, target resource, and metadata", async () => {
        await adminAuditService.logAdminEvent({
            event: "SIGNING_KEY_REVOKED",
            outcome: "FAILURE",
            actorId: "admin-1",
            targetResourceType: "OAUTH_CLIENT",
            targetResourceId: "c-1",
            ip: "10.0.0.1",
            userAgent: "ua",
            metadata: { kid: "k-1" },
        });

        expect(prismaMock.adminAuditLog.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                outcome: "FAILURE",
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: "c-1",
                ip: "10.0.0.1",
                userAgent: "ua",
                metadata: { kid: "k-1" },
            }),
        });
    });

    it("propagates a write failure to the caller (audit failures are not swallowed)", async () => {
        prismaMock.adminAuditLog.create.mockRejectedValue(new Error("db down"));
        await expect(adminAuditService.logAdminEvent({ event: "ADMIN_LOGIN" })).rejects.toThrow("db down");
    });
});

describe("permissions catalog and default roles", () => {
    it("has unique permission names", () => {
        expect(ADMIN_PERMISSION_NAMES.size).toBe(ADMIN_PERMISSIONS.length);
    });

    it("every default role only references permissions that exist in the catalog", () => {
        for (const role of DEFAULT_ADMIN_ROLES) {
            for (const name of role.permissions) {
                expect(ADMIN_PERMISSION_NAMES.has(name), `${role.name} -> ${name}`).toBe(true);
            }
        }
    });

    it("SUPER_ADMIN holds every permission", () => {
        const superAdmin = DEFAULT_ADMIN_ROLES.find((r) => r.name === "SUPER_ADMIN")!;
        expect(new Set(superAdmin.permissions)).toEqual(ADMIN_PERMISSION_NAMES);
    });

    it("READ_ONLY_ADMIN holds only .read permissions", () => {
        const readOnly = DEFAULT_ADMIN_ROLES.find((r) => r.name === "READ_ONLY_ADMIN")!;
        expect(readOnly.permissions.length).toBeGreaterThan(0);
        expect(readOnly.permissions.every((p) => p.endsWith(".read"))).toBe(true);
    });

    it("SUPPORT_ADMIN cannot delete users, manage admins, touch billing, or change system config", () => {
        const support = DEFAULT_ADMIN_ROLES.find((r) => r.name === "SUPPORT_ADMIN")!;
        for (const forbidden of [
            "authcore.users.delete",
            "authcore.admins.manage",
            "authcore.billing.manage",
            "authcore.billing.read",
            "authcore.system.update",
        ]) {
            expect(support.permissions).not.toContain(forbidden);
        }
    });

    it("emergency key revocation is a separate grant from rotation and is not given to PLATFORM_ADMIN", () => {
        const platform = DEFAULT_ADMIN_ROLES.find((r) => r.name === "PLATFORM_ADMIN")!;
        expect(ADMIN_PERMISSION_NAMES.has("authcore.signing_keys.revoke")).toBe(true);
        expect(platform.permissions).not.toContain("authcore.signing_keys.revoke");
    });
});
