import { prisma } from "../lib/prisma.js";
export const groupRepository = {
    async create(data) {
        return prisma.applicationGroup.create({ data });
    },
    async findById(id) {
        return prisma.applicationGroup.findUnique({ where: { id } });
    },
    async findByName(applicationId, name) {
        return prisma.applicationGroup.findUnique({ where: { applicationId_name: { applicationId, name } } });
    },
    async findMany(params) {
        const { applicationId, search, includeArchived, page, limit } = params;
        const where = {
            applicationId,
            ...(includeArchived ? {} : { isArchived: false }),
            ...(search && { name: { contains: search, mode: "insensitive" } }),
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
    async update(id, data) {
        return prisma.applicationGroup.update({ where: { id }, data });
    },
    async archive(id) {
        return prisma.applicationGroup.update({ where: { id }, data: { isArchived: true, archivedAt: new Date() } });
    },
    async unarchive(id) {
        return prisma.applicationGroup.update({ where: { id }, data: { isArchived: false, archivedAt: null } });
    },
    async delete(id) {
        await prisma.applicationGroup.delete({ where: { id } });
    },
    async countMembers(id) {
        return prisma.applicationGroupMember.count({ where: { groupId: id } });
    },
    async countRoles(id) {
        return prisma.applicationGroupRole.count({ where: { groupId: id } });
    },
    async findMembers(groupId) {
        const rows = await prisma.applicationGroupMember.findMany({
            where: { groupId },
            include: { user: { select: { id: true, email: true, username: true, givenName: true, familyName: true, picture: true } } },
            orderBy: { addedAt: "desc" },
        });
        return rows.map((r) => ({ ...r.user, addedAt: r.addedAt }));
    },
    async findMember(groupId, userId) {
        return prisma.applicationGroupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
    },
    async addMember(groupId, userId, addedBy) {
        return prisma.applicationGroupMember.create({ data: { groupId, userId, addedBy } });
    },
    async removeMember(groupId, userId) {
        await prisma.applicationGroupMember.deleteMany({ where: { groupId, userId } });
    },
    async findRoles(groupId) {
        const rows = await prisma.applicationGroupRole.findMany({
            where: { groupId },
            include: { role: true },
            orderBy: { role: { name: "asc" } },
        });
        return rows.map((r) => r.role);
    },
    async findRoleLink(groupId, roleId) {
        return prisma.applicationGroupRole.findUnique({ where: { groupId_roleId: { groupId, roleId } } });
    },
    async addRole(groupId, roleId, assignedBy) {
        return prisma.applicationGroupRole.create({ data: { groupId, roleId, assignedBy } });
    },
    async removeRole(groupId, roleId) {
        await prisma.applicationGroupRole.deleteMany({ where: { groupId, roleId } });
    },
    async findGroupsForUser(applicationId, userId) {
        const rows = await prisma.applicationGroupMember.findMany({
            where: { userId, group: { applicationId } },
            include: { group: true },
        });
        return rows.map((r) => r.group);
    },
};
