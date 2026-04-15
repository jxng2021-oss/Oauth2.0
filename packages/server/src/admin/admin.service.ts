import { prisma } from "../lib/prisma";
import { keyService } from "../keys/key.service";
import { metricsService } from "../metrics/metrics.service";
import { UserWhereInput } from "../generated/prisma/models";

export const adminService = {

    async getSystemStats() {

        const [totalUsers, activeUsers, totalClients, totalTokens, totalAuditLogs] = await Promise.all([
            prisma.user.count(),
            prisma.user.count({ where: { isActive: true } }),
            prisma.client.count(),
            prisma.accessToken.count(),
            prisma.auditLog.count(),
        ]);

        const metrics = metricsService.getMetrics();

        return {
            users: { total: totalUsers, active: activeUsers },
            clients: totalClients,
            tokens: totalTokens,
            auditLogs: totalAuditLogs,
            metrics,
        };
    },

    async getAllUsers({ page, limit, search }: { page: number; limit: number; search?: string }) {

        const where: UserWhereInput =  search ? {
            OR: [
                { email: { contains: search, mode: "insensitive" } },
                { username: { contains: search, mode: "insensitive" } },
            ],
        } : {};

        const [users, total] = await Promise.all([
            
            prisma.user.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                select: {
                    id: true,
                    email: true,
                    username: true,
                    givenName: true,
                    familyName: true,
                    role: true,
                    isActive: true,
                    emailVerified: true,
                    mfaEnabled: true,
                    createdAt: true,
                    updatedAt: true,
                },
            }),
            prisma.user.count({ where }),
        ]);

        return {
            users,
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        };
    },

    async getUserById(id: string) {

        return prisma.user.findUnique({
            where: { id },
            select: {
                id: true,
                email: true,
                username: true,
                givenName: true,
                familyName: true,
                role: true,
                isActive: true,
                emailVerified: true,
                mfaEnabled: true,
                createdAt: true,
                updatedAt: true,
                clients: true,
                consents: true,
            },
        });
    },

    async disableUser(id: string) {

        return prisma.user.update({
            where: { id },
            data: { isActive: false },
        });
    },

    async deleteUser(id: string) {
        // Soft delete
        return prisma.user.update({
            where: { id },
            data: { isActive: false, email: `deleted_${Date.now()}_${id}` },
        });
    },

    async getAllClients() {

        return prisma.client.findMany({
            include: { redirectUris: true, owner: { select: { email: true } } },
            orderBy: { createdAt: "desc" },
        });
    },

    async rotateAllKeys() {
        return keyService.rotateKeys();
    }
}