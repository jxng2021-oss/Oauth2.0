import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { ADMIN_PERMISSIONS } from "../admin-rbac/permissions.catalog.js";

export const internalAdminAdministratorsService = {
    // Every user who holds at least one AdminRole, with their roles attached.
    async listAdministrators() {
        const grants = await prisma.adminUserRole.findMany({
            include: { user: { select: { id: true, email: true, givenName: true, familyName: true } }, role: true },
            orderBy: { assignedAt: "desc" },
        });

        const byUser = new Map<
            string,
            { user: (typeof grants)[number]["user"]; roles: (typeof grants)[number]["role"][] }
        >();

        for (const grant of grants) {
            const existing = byUser.get(grant.user.id);
            if (existing) {
                existing.roles.push(grant.role);
            } else {
                byUser.set(grant.user.id, { user: grant.user, roles: [grant.role] });
            }
        }

        return Array.from(byUser.values());
    },

    async listRoles() {
        return prisma.adminRole.findMany({
            include: { permissions: { include: { permission: true } } },
            orderBy: { name: "asc" },
        });
    },

    listPermissionCatalog() {
        return ADMIN_PERMISSIONS;
    },

    async assignRole(userId: string, roleId: string, assignedBy: string) {
        const [user, role] = await Promise.all([
            prisma.user.findUnique({ where: { id: userId } }),
            prisma.adminRole.findUnique({ where: { id: roleId } }),
        ]);

        if (!user) throw new AppError(404, "user_not_found", "User not found");
        if (!role) throw new AppError(404, "role_not_found", "Admin role not found");

        return prisma.adminUserRole.upsert({
            where: { userId_roleId: { userId, roleId } },
            update: {},
            create: { userId, roleId, assignedBy },
        });
    },

    async removeRole(userId: string, roleId: string) {
        await prisma.adminUserRole.delete({ where: { userId_roleId: { userId, roleId } } });
    },
};
