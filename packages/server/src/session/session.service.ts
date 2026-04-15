import crypto from "crypto"
import { sessionRepository } from "./session.repository"
import { metricsService } from "../metrics/metrics.service"
import { env } from "../lib/env"
import { prisma } from "../lib/prisma"

const SESSION_TTL = 7 * 24 * 60 * 60 // 7 days in seconds

export const sessionService = {

    async createSession(userId: string, ipAddress?: string, userAgent?: string): Promise<string> {

        const sessionToken = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + SESSION_TTL * 1000);

        await sessionRepository.create({
            userId,
            sessionToken,
            ipAddress,
            userAgent,
            expiresAt,
        });

        return sessionToken;
    },

    async getSession(sessionToken: string) {
        return sessionRepository.findByToken(sessionToken);
    },

    async getUserSessions(userId: string) {
        return sessionRepository.findAllByUser(userId);
    },

    async revokeSession(sessionToken: string) {
        await sessionRepository.revoke(sessionToken);
    },
    
    async revokeAllUserSessions(userId: string) {
        await sessionRepository.revokeAllUserSessions(userId);
    },

    async getActiveSessionCount(): Promise<number> {

        const sessions = await prisma.userSession.findMany({
            where: { revokedAt: null, expiresAt: { gt: new Date() } },
            select: { userId: true },
        });

        const uniqueUsers = new Set(sessions.map(s => s.userId));
        metricsService.setActiveUsers(uniqueUsers.size);

        return uniqueUsers.size;
    },
};