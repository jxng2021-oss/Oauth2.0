import { prisma } from "../lib/prisma";
export const sessionRepository = {
    async create(data) {
        return prisma.userSession.create({
            data: {
                ...data,
                lastActiveAt: new Date(),
            },
        });
    },
    async findByToken(sessionToken) {
        return prisma.userSession.findUnique({
            where: { id: sessionToken },
            include: { user: true },
        });
    },
    async findAllByUser(userId) {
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
    async updateLastActive(sessionToken) {
        await prisma.userSession.update({
            where: { sessionToken },
            data: { lastActiveAt: new Date() },
        });
    },
    async revokeAllExcept(userId, sessionToken) {
        await prisma.userSession.updateMany({
            where: {
                userId,
                sessionToken: { not: sessionToken },
                revokedAt: null,
            },
            data: { revokedAt: new Date() },
        });
    },
    async revoke(sessionToken) {
        await prisma.userSession.update({
            where: { id: sessionToken },
            data: { revokedAt: new Date() },
        });
    },
    // Unlike revoke() above, this looks up by the actual session_token cookie
    // value (not the row id) - used for revoking the caller's own session on logout.
    async revokeByToken(sessionToken) {
        await prisma.userSession.updateMany({
            where: { sessionToken, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    },
    async revokeAllUserSessions(userId) {
        await prisma.userSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    },
    async cleanupExpired() {
        await prisma.userSession.deleteMany({
            where: { expiresAt: { lt: new Date() } },
        });
    },
};
