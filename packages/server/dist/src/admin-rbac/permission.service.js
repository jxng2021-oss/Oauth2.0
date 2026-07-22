import { prisma } from "../lib/prisma.js";
// Internal AuthCore staff RBAC (instructions.md Phase 1) — completely separate from the
// developer-facing User.role field and from workspace/organization permissions. A user's
// effective permission set is the union of every permission granted by every AdminRole they
// hold.
export const permissionService = {
    async getUserPermissionNames(userId) {
        const grants = await prisma.adminUserRole.findMany({
            where: { userId },
            select: {
                role: {
                    select: {
                        permissions: {
                            select: { permission: { select: { name: true } } },
                        },
                    },
                },
            },
        });
        const names = new Set();
        for (const grant of grants) {
            for (const rolePermission of grant.role.permissions) {
                names.add(rolePermission.permission.name);
            }
        }
        return names;
    },
    async hasPermission(userId, permissionName) {
        const names = await this.getUserPermissionNames(userId);
        return names.has(permissionName);
    },
    // True if the user holds at least one AdminRole at all — used to gate entry into the Admin
    // application itself (distinct from any specific permission check).
    async isInternalAdmin(userId) {
        const count = await prisma.adminUserRole.count({ where: { userId } });
        return count > 0;
    },
    async getUserAdminRoles(userId) {
        const grants = await prisma.adminUserRole.findMany({
            where: { userId },
            include: { role: true },
            orderBy: { assignedAt: "asc" },
        });
        return grants.map((g) => g.role);
    },
};
