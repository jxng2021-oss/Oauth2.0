import { prisma } from "../lib/prisma.js";

// Internal AuthCore staff RBAC (instructions.md Phase 1) — completely separate from the
// developer-facing User.role field and from workspace/organization permissions. A user's
// effective permission set is the union of every permission granted by every AdminRole they
// hold.
export const permissionService = {

    async getUserPermissionNames(userId: string): Promise<Set<string>> {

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

        const names = new Set<string>();

        for (const grant of grants) {
            for (const rolePermission of grant.role.permissions) {
                names.add(rolePermission.permission.name);
            }
        }

        return names;
    },

    async hasPermission(userId: string, permissionName: string): Promise<boolean> {
        const names = await this.getUserPermissionNames(userId);
        return names.has(permissionName);
    },

    // True if the user holds at least one AdminRole at all — used to gate entry into the Admin
    // application itself (distinct from any specific permission check).
    async isInternalAdmin(userId: string): Promise<boolean> {
        const count = await prisma.adminUserRole.count({ where: { userId } });
        return count > 0;
    },

    async getUserAdminRoles(userId: string) {
        const grants = await prisma.adminUserRole.findMany({
            where: { userId },
            include: { role: true },
            orderBy: { assignedAt: "asc" },
        });
        return grants.map((g) => g.role);
    },
};
