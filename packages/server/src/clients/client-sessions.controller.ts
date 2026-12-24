import type { Request, Response, NextFunction } from "express";
import { UAParser } from "ua-parser-js";
import { prisma } from "../lib/prisma.js";
import { tokenService } from "../token/index.js";
import { auditService } from "../audit/audit.service.js";
import { webhookService } from "../webhooks/webhooks.service.js";
import { AppError } from "../middleware/error.middleware.js";

function parseDeviceInfo(userAgent: string | null) {
    if (!userAgent) {
        return { browser: "Unknown", os: "Unknown", deviceType: "desktop" };
    }

    const parser = new UAParser(userAgent);
    const browser = parser.getBrowser();
    const os = parser.getOS();
    const device = parser.getDevice();

    return {
        browser: [browser.name, browser.version].filter(Boolean).join(" ") || "Unknown",
        os: [os.name, os.version].filter(Boolean).join(" ") || "Unknown",
        deviceType: device.type ?? "desktop",
    };
}

export const clientSessionsController = {
    // Every active session (non-revoked, non-expired refresh token) an end user currently
    // holds for this application — rotation always revokes the predecessor row and issues a
    // fresh one, so this is naturally one row per concurrent login, not per historical token.
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;

            const sessions = await prisma.refreshToken.findMany({
                where: { oauthClientId, revokedAt: null, expiresAt: { gt: new Date() } },
                include: {
                    user: {
                        select: { id: true, email: true, username: true, givenName: true, familyName: true },
                    },
                },
                orderBy: { createdAt: "desc" },
            });

            res.json({
                sessions: sessions.map((s) => ({
                    id: s.id,
                    userId: s.userId,
                    name:
                        [s.user.givenName, s.user.familyName].filter(Boolean).join(" ") ||
                        s.user.username ||
                        s.user.email,
                    email: s.user.email,
                    ipAddress: s.ipAddress,
                    device: parseDeviceInfo(s.userAgent),
                    createdAt: s.createdAt,
                    expiresAt: s.expiresAt,
                })),
            });
        } catch (err) {
            next(err);
        }
    },

    async revoke(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            const sessionId = req.params.sessionId as string;

            if (!sessionId) {
                throw new AppError(400, "missing_session", "Session id is required");
            }

            const { userId } = await tokenService.revokeSessionById(sessionId, oauthClientId);

            await auditService.log({
                category: "CONSOLE",
                action: "SESSION_REVOKED",
                status: "SUCCESS",
                actorId: req.user!.id,
                targetUserId: userId,
                oauthClientId,
                resourceType: "SESSION",
                resourceId: sessionId,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            webhookService.deliverEventForClient("session.revoked", oauthClientId, {
                clientId: oauthClientId,
                userId,
                sessionId,
            });

            res.json({ message: "Session revoked" });
        } catch (err) {
            next(err);
        }
    },
};
