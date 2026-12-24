import crypto from "crypto";
import { sessionRepository } from "./session.repository.js";
import { metricsService } from "../metrics/metrics.service.js";
import { prisma } from "../lib/prisma.js";
import { UAParser } from "ua-parser-js";

const SESSION_TTL = 7 * 24 * 60 * 60; // 7 days in seconds

export const sessionService = {
    async createSession(userId: string, userAgent?: string, ipAddress?: string): Promise<string> {
        const parser = new UAParser(userAgent);
        const deviceInfo = {
            browser: parser.getBrowser().name || "Unknown",
            os: parser.getOS().name || "Unknown",
            device: parser.getDevice().type || "Desktop",
            deviceName:
                parser.getDevice().model || (parser.getDevice().type === "mobile" ? "Mobile Device" : "Desktop"),
        };

        const sessionToken = crypto.randomBytes(32).toString("hex");
        const expiresAt = new Date(Date.now() + SESSION_TTL * 1000);

        await sessionRepository.create({
            userId,
            sessionToken,
            ipAddress,
            userAgent,
            deviceInfo: JSON.stringify(deviceInfo),
            expiresAt,
        });

        return sessionToken;
    },

    async validateSession(sessionToken: string): Promise<{ userId: string; isValid: boolean }> {
        if (!sessionToken) return { userId: "", isValid: false };

        // Finding SESSION-04 / Ticket SEC-050 — resolves via the shared hash-then-legacy-
        // fallback lookup (session.repository.ts) rather than querying the raw cookie value
        // directly, since the stored column now holds a SHA-256 hash for new sessions.
        const session = await sessionRepository.resolveByRawToken(sessionToken);

        if (!session) return { userId: "", isValid: false };
        if (session.revokedAt) return { userId: "", isValid: false };
        if (session.expiresAt < new Date()) return { userId: "", isValid: false };

        // Update last active in background (don't await)
        prisma.userSession
            .update({
                where: { id: session.id },
                data: { lastActiveAt: new Date() },
            })
            .catch(() => {});

        return { userId: session.userId, isValid: true };
    },

    async getSession(sessionToken: string) {
        return sessionRepository.findByToken(sessionToken);
    },

    async getUserSessions(userId: string, currentToken?: string) {
        const sessions = await sessionRepository.findAllByUser(userId);

        // Finding SESSION-04 / Ticket SEC-050 — session.sessionToken is now a hash, so it can
        // never be compared directly against the raw cookie value; resolve the current cookie
        // to its own row once (same hash-then-legacy-fallback lookup as everywhere else) and
        // compare by id instead.
        const currentSession = currentToken ? await sessionRepository.resolveByRawToken(currentToken) : null;

        // Enrich device info
        return sessions.map((session) => ({
            id: session.id,
            device: this.parseDeviceInfo(session.userAgent as string),
            ipAddress: session.ipAddress,
            lastActive: session.lastActiveAt || session.createdAt,
            isCurrent: currentSession?.id === session.id,
            createdAt: session.createdAt,
        }));
    },

    parseDeviceInfo(userAgent: string) {
        const parser = new UAParser(userAgent);
        const browser = parser.getBrowser();
        const os = parser.getOS();
        const device = parser.getDevice();

        return {
            browser: browser.name || "Unknown",
            browserVersion: browser.version,
            os: os.name || "Unknown",
            osVersion: os.version,
            deviceType: device.type || "desktop",
            deviceName: device.model || (device.type === "mobile" ? "Mobile Device" : "Desktop Computer"),
        };
    },

    async revokeAllOtherSessions(userId: string, currentSessionToken: string) {
        await sessionRepository.revokeAllExcept(userId, currentSessionToken);
    },

    async revokeSession(sessionToken: string) {
        await sessionRepository.revoke(sessionToken);
    },

    async revokeSessionByToken(sessionToken: string) {
        await sessionRepository.revokeByToken(sessionToken);
    },

    async revokeAllUserSessions(userId: string): Promise<number> {
        return sessionRepository.revokeAllUserSessions(userId);
    },

    async getActiveSessionCount(): Promise<number> {
        const sessions = await prisma.userSession.findMany({
            where: { revokedAt: null, expiresAt: { gt: new Date() } },
            select: { userId: true },
        });

        const uniqueUsers = new Set(sessions.map((s) => s.userId));
        metricsService.setActiveUsers(uniqueUsers.size);

        return uniqueUsers.size;
    },
};
