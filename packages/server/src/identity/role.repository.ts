import { prisma } from "../lib/prisma.js";

export const roleRepository = {
    async create(data: { applicationId: string; name: string; description?: string }) {
        return prisma.applicationRole.create({ data });
    },

    async findById(id: string) {
        return prisma.applicationRole.findUnique({ where: { id } });
    },

    async findByName(applicationId: string, name: string) {
        return prisma.applicationRole.findUnique({ where: { applicationId_name: { applicationId, name } } });
    },

    async findMany(params: {
        applicationId: string;
        search?: string;
        includeArchived: boolean;
        page: number;
        limit: number;
    }) {
        const { applicationId, search, includeArchived, page, limit } = params;

        const where = {
            applicationId,
            ...(includeArchived ? {} : { isArchived: false }),
            ...(search && { name: { contains: search, mode: "insensitive" as const } }),
        };

        const [roles, total] = await Promise.all([
            prisma.applicationRole.findMany({
                where,
                orderBy: { name: "asc" },
                skip: (page - 1) * limit,
                take: limit,
                include: { _count: { select: { permissions: true, userRoles: true, groupRoles: true } } },
            }),
            prisma.applicationRole.count({ where }),
        ]);

        return { roles, total };
    },

    async update(id: string, data: { name?: string; description?: string }) {
        return prisma.applicationRole.update({ where: { id }, data });
    },

    async archive(id: string) {
        return prisma.applicationRole.update({ where: { id }, data: { isArchived: true, archivedAt: new Date() } });
    },

    async unarchive(id: string) {
        return prisma.applicationRole.update({ where: { id }, data: { isArchived: false, archivedAt: null } });
    },

    async delete(id: string): Promise<void> {
        await prisma.applicationRole.delete({ where: { id } });
    },

    async findPermissions(roleId: string) {
        const rows = await prisma.applicationRolePermission.findMany({
            where: { roleId },
            include: { permission: true },
            orderBy: { permission: { key: "asc" } },
        });
        return rows.map((r) => r.permission);
    },

    async attachPermission(roleId: string, permissionId: string) {
        return prisma.applicationRolePermission.create({ data: { roleId, permissionId } });
    },

    async detachPermission(roleId: string, permissionId: string): Promise<void> {
        await prisma.applicationRolePermission.deleteMany({ where: { roleId, permissionId } });
    },

    async findPermissionLink(roleId: string, permissionId: string) {
        return prisma.applicationRolePermission.findUnique({
            where: { roleId_permissionId: { roleId, permissionId } },
        });
    },

    async countUserAssignments(roleId: string): Promise<number> {
        return prisma.applicationUserRole.count({ where: { roleId } });
    },

    async countGroupAssignments(roleId: string): Promise<number> {
        return prisma.applicationGroupRole.count({ where: { roleId } });
    },
};
