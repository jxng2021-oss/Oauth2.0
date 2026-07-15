import { prisma } from "../lib/prisma.js";
import type { UserSession } from "../generated/prisma/client.js";

export const sessionRepository = {

    async create(data: {
        userId: string;
        sessionToken: string;
        ipAddress?: string;
        userAgent?: string;
        deviceInfo?: string;
        expiresAt: Date;
    }): Promise<UserSession> {
        return prisma.userSession.create({
            data: {
                ...data,
                lastActiveAt: new Date(),
            },
        });
    },

    async findByToken(sessionToken: string): Promise<UserSession | null> {
        
        return prisma.userSession.findUnique({
            where: { id: sessionToken },
            include: { user: true },
        });
    },

    async findAllByUser(userId: string): Promise<UserSession[]> {

        return prisma.userSession.findMany({
            where: {
                userId,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
            distinct: ["userAgent", "ipAddress"], // ← Returns unique combinations
            orderBy: { lastActiveAt: "desc" },
        });
    },

    async updateLastActive(sessionToken: string): Promise<void> {

        await prisma.userSession.update({
            where: { sessionToken },
            data: { lastActiveAt: new Date() },
        });
    },

    async revokeAllExcept(userId: string, sessionToken: string): Promise<void> {

        await prisma.userSession.updateMany({
            where: {
                userId,
                sessionToken: { not: sessionToken },
                revokedAt: null, 
            },
            data: { revokedAt: new Date() },
        });
    },

    async revoke(sessionToken: string): Promise<void> {

        await prisma.userSession.update({
            where: { id: sessionToken },
            data: { revokedAt: new Date() },
        });
    },

    // Unlike revoke() above, this looks up by the actual session_token cookie
    // value (not the row id) - used for revoking the caller's own session on logout.
    async revokeByToken(sessionToken: string): Promise<void> {

        await prisma.userSession.updateMany({
            where: { sessionToken, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    },

    async revokeAllUserSessions(userId: string): Promise<void> {

        await prisma.userSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    },

    async cleanupExpired(): Promise<void> {

        await prisma.userSession.deleteMany({
            where: { expiresAt: { lt: new Date() } },
        });
    },
};