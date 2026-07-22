import { prisma } from "../lib/prisma.js";
export const roleRepository = {
    async create(data) {
        return prisma.applicationRole.create({ data });
    },
    async findById(id) {
        return prisma.applicationRole.findUnique({ where: { id } });
    },
    async findByName(applicationId, name) {
        return prisma.applicationRole.findUnique({ where: { applicationId_name: { applicationId, name } } });
    },
    async findMany(params) {
        const { applicationId, search, includeArchived, page, limit } = params;
        const where = {
            applicationId,
            ...(includeArchived ? {} : { isArchived: false }),
            ...(search && { name: { contains: search, mode: "insensitive" } }),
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
    async update(id, data) {
        return prisma.applicationRole.update({ where: { id }, data });
    },
    async archive(id) {
        return prisma.applicationRole.update({ where: { id }, data: { isArchived: true, archivedAt: new Date() } });
    },
    async unarchive(id) {
        return prisma.applicationRole.update({ where: { id }, data: { isArchived: false, archivedAt: null } });
    },
    async delete(id) {
        await prisma.applicationRole.delete({ where: { id } });
    },
    async findPermissions(roleId) {
        const rows = await prisma.applicationRolePermission.findMany({
            where: { roleId },
            include: { permission: true },
            orderBy: { permission: { key: "asc" } },
        });
        return rows.map((r) => r.permission);
    },
    async attachPermission(roleId, permissionId) {
        return prisma.applicationRolePermission.create({ data: { roleId, permissionId } });
    },
    async detachPermission(roleId, permissionId) {
        await prisma.applicationRolePermission.deleteMany({ where: { roleId, permissionId } });
    },
    async findPermissionLink(roleId, permissionId) {
        return prisma.applicationRolePermission.findUnique({ where: { roleId_permissionId: { roleId, permissionId } } });
    },
    async countUserAssignments(roleId) {
        return prisma.applicationUserRole.count({ where: { roleId } });
    },
    async countGroupAssignments(roleId) {
        return prisma.applicationGroupRole.count({ where: { roleId } });
    },
};
