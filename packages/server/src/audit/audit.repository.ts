import { prisma } from "../lib/prisma";
import type { AuditAction } from "../generated/prisma/enums";

export interface AuditLogFilters {
    userId?: string;
    clientId?: string;
    action?: AuditAction;
    status?: string;
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
}

export const auditRepository = {

    async create(data: {
        userId?: string;
        clientId?: string;
        action: AuditAction;
        status: string;
        ip?: string;
        userAgent?: string;
        details?: Record<string, unknown>;
    }) {

        const createData: any = {
            action: data.action,
            status: data.status,
        };

        // Make sure userId is included if provided
        if (data.userId !== undefined && data.userId !== null) {
            createData.userId = data.userId;
        }
        if (data.clientId !== undefined && data.clientId !== null) {
            createData.clientId = data.clientId;
        }
        if (data.ip !== undefined) createData.ip = data.ip;
        if (data.userAgent !== undefined) createData.userAgent = data.userAgent;
        if (data.details !== undefined) createData.details = data.details;

        return prisma.auditLog.create({ data: createData });
    },

    async findMany(userId: string, filters: AuditLogFilters) {

        const userClients = await prisma.client.findMany({
            where: { ownerId: userId },
            select: { id: true }
        });
    
    const clientIds = userClients.map(c => c.id);

        return prisma.auditLog.findMany({
            where: {
                OR: [
                    { userId: userId },  // User's own actions
                    { clientId: { in: clientIds } }  // Actions on user's clients
                ],
                ...(filters.userId && { userId: filters.userId }),
                ...(filters.clientId && { clientId: filters.clientId }),
                ...(filters.action && { action: filters.action }),
                ...(filters.status && { status: filters.status }),
                ...(filters.from || filters.to
                ? {
                    createdAt: {
                        ...(filters.from && { gte: filters.from }),
                        ...(filters.to && { lte: filters.to }),
                    },
                    }
                : {}),
            },
            orderBy: { createdAt: "desc" },
            take: filters.limit ?? 50,
            skip: filters.offset ?? 0,
            include: {
                user: {
                    select: { email: true, username: true },
                },
                client: {
                    select: { name: true, id: true },
                },
            },
        });
    },

    async countByAction() {
        
        return prisma.auditLog.groupBy({
            by: ["action"],
            _count: { action: true },
        });
    },

    async findToday() {
        
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        return prisma.auditLog.findMany({
            where: { createdAt: { gte: startOfDay } },
            orderBy: { createdAt: "desc" },
            include: {
                user: { select: { email: true, username: true } },
                client: { select: { name: true, id: true } },
            },
        });
    },
};