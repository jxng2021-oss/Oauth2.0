import { prisma } from "../lib/prisma.js";

export const groupRepository = {
    async create(data: { applicationId: string; name: string; description?: string }) {
        return prisma.applicationGroup.create({ data });
    },

    async findById(id: string) {
        return prisma.applicationGroup.findUnique({ where: { id } });
    },

    async findByName(applicationId: string, name: string) {
        return prisma.applicationGroup.findUnique({ where: { applicationId_name: { applicationId, name } } });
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

        const [groups, total] = await Promise.all([
            prisma.applicationGroup.findMany({
                where,
                orderBy: { name: "asc" },
                skip: (page - 1) * limit,
                take: limit,
                include: { _count: { select: { members: true, roles: true } } },
            }),
            prisma.applicationGroup.count({ where }),
        ]);

        return { groups, total };
    },

    async update(id: string, data: { name?: string; description?: string }) {
        return prisma.applicationGroup.update({ where: { id }, data });
    },

    async archive(id: string) {
        return prisma.applicationGroup.update({ where: { id }, data: { isArchived: true, archivedAt: new Date() } });
    },

    async unarchive(id: string) {
        return prisma.applicationGroup.update({ where: { id }, data: { isArchived: false, archivedAt: null } });
    },

    async delete(id: string): Promise<void> {
        await prisma.applicationGroup.delete({ where: { id } });
    },

    async countMembers(id: string): Promise<number> {
        return prisma.applicationGroupMember.count({ where: { groupId: id } });
    },

    async countRoles(id: string): Promise<number> {
        return prisma.applicationGroupRole.count({ where: { groupId: id } });
    },

    async findMembers(groupId: string) {
        const rows = await prisma.applicationGroupMember.findMany({
            where: { groupId },
            include: {
                user: {
                    select: { id: true, email: true, username: true, givenName: true, familyName: true, picture: true },
                },
            },
            orderBy: { addedAt: "desc" },
        });
        return rows.map((r) => ({ ...r.user, addedAt: r.addedAt }));
    },

    async findMember(groupId: string, userId: string) {
        return prisma.applicationGroupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
    },

    async addMember(groupId: string, userId: string, addedBy?: string) {
        return prisma.applicationGroupMember.create({ data: { groupId, userId, addedBy } });
    },

    async removeMember(groupId: string, userId: string): Promise<void> {
        await prisma.applicationGroupMember.deleteMany({ where: { groupId, userId } });
    },

    async findRoles(groupId: string) {
        const rows = await prisma.applicationGroupRole.findMany({
            where: { groupId },
            include: { role: true },
            orderBy: { role: { name: "asc" } },
        });
        return rows.map((r) => r.role);
    },

    async findRoleLink(groupId: string, roleId: string) {
        return prisma.applicationGroupRole.findUnique({ where: { groupId_roleId: { groupId, roleId } } });
    },

    async addRole(groupId: string, roleId: string, assignedBy?: string) {
        return prisma.applicationGroupRole.create({ data: { groupId, roleId, assignedBy } });
    },

    async removeRole(groupId: string, roleId: string): Promise<void> {
        await prisma.applicationGroupRole.deleteMany({ where: { groupId, roleId } });
    },

    async findGroupsForUser(applicationId: string, userId: string) {
        const rows = await prisma.applicationGroupMember.findMany({
            where: { userId, group: { applicationId } },
            include: { group: true },
        });
        return rows.map((r) => r.group);
    },
};
