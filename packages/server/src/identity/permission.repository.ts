import { prisma } from "../lib/prisma.js";

export const permissionRepository = {

    async create(data: { applicationId: string; key: string; resource: string; action: string; description?: string }) {
        return prisma.applicationPermission.create({ data });
    },

    async findById(id: string) {
        return prisma.applicationPermission.findUnique({ where: { id } });
    },

    async findByKey(applicationId: string, key: string) {
        return prisma.applicationPermission.findUnique({ where: { applicationId_key: { applicationId, key } } });
    },

    async findMany(params: {
        applicationId: string;
        search?: string;
        resource?: string;
        page: number;
        limit: number;
    }) {
        const { applicationId, search, resource, page, limit } = params;

        const where = {
            applicationId,
            ...(resource && { resource }),
            ...(search && {
                OR: [
                    { key: { contains: search, mode: "insensitive" as const } },
                    { description: { contains: search, mode: "insensitive" as const } },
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

    async update(id: string, data: { description?: string }) {
        return prisma.applicationPermission.update({ where: { id }, data });
    },

    async delete(id: string): Promise<void> {
        await prisma.applicationPermission.delete({ where: { id } });
    },

    async countRoleAttachments(id: string): Promise<number> {
        return prisma.applicationRolePermission.count({ where: { permissionId: id } });
    },

    async findRolesUsing(permissionId: string) {
        const rows = await prisma.applicationRolePermission.findMany({
            where: { permissionId },
            select: { role: { select: { id: true, name: true, isArchived: true } } },
        });
        return rows.map((r) => r.role);
    },
};
