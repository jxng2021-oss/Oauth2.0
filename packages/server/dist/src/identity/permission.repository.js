import { prisma } from "../lib/prisma.js";
export const permissionRepository = {
    async create(data) {
        return prisma.applicationPermission.create({ data });
    },
    async findById(id) {
        return prisma.applicationPermission.findUnique({ where: { id } });
    },
    async findByKey(applicationId, key) {
        return prisma.applicationPermission.findUnique({ where: { applicationId_key: { applicationId, key } } });
    },
    async findMany(params) {
        const { applicationId, search, resource, page, limit } = params;
        const where = {
            applicationId,
            ...(resource && { resource }),
            ...(search && {
                OR: [
                    { key: { contains: search, mode: "insensitive" } },
                    { description: { contains: search, mode: "insensitive" } },
                ],
            }),
        };
        const [permissions, total] = await Promise.all([
            prisma.applicationPermission.findMany({
                where,
                orderBy: { key: "asc" },
                skip: (page - 1) * limit,
                take: limit,
                include: { _count: { select: { roles: true } } },
            }),
            prisma.applicationPermission.count({ where }),
        ]);
        return { permissions, total };
    },
    async update(id, data) {
        return prisma.applicationPermission.update({ where: { id }, data });
    },
    async delete(id) {
        await prisma.applicationPermission.delete({ where: { id } });
    },
    async countRoleAttachments(id) {
        return prisma.applicationRolePermission.count({ where: { permissionId: id } });
    },
    async findRolesUsing(permissionId) {
        const rows = await prisma.applicationRolePermission.findMany({
            where: { permissionId },
            select: { role: { select: { id: true, name: true, isArchived: true } } },
        });
        return rows.map((r) => r.role);
    },
};
