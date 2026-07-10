import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { AppError } from "../../middleware/error.middleware";
import { clientRepository } from "../../clients/client.repository";
const BLACKLIST_PREFIX = "blacklist:";
const BLACKLIST_TTL = 60 * 60 * 24;
// "Sessions" for a third-party application's end user means their active refresh tokens for
// that specific application (one per signed-in device/browser) — there's no UserSession row
// here, since that model is exclusively for AuthCore's own dashboard (accounts/console) cookie
// sessions, which headless sign-in never creates.
export const headlessMeController = {
    async listSessions(req, res, next) {
        try {
            const client = await clientRepository.findByPublicClientId(req.user.clientId);
            if (!client)
                throw new AppError(400, "invalid_client", "Client no longer exists");
            const tokens = await prisma.refreshToken.findMany({
                where: { userId: req.user.id, oauthClientId: client.id, revokedAt: null, expiresAt: { gt: new Date() } },
                orderBy: { createdAt: "desc" },
                select: { id: true, createdAt: true, expiresAt: true },
            });
            res.json(tokens);
        }
        catch (err) {
            next(err);
        }
    },
    async revokeSession(req, res, next) {
        try {
            const client = await clientRepository.findByPublicClientId(req.user.clientId);
            if (!client)
                throw new AppError(400, "invalid_client", "Client no longer exists");
            const token = await prisma.refreshToken.findUnique({ where: { id: req.params.id } });
            if (!token || token.userId !== req.user.id || token.oauthClientId !== client.id) {
                throw new AppError(404, "not_found", "Session not found");
            }
            await redis.setex(`${BLACKLIST_PREFIX}${token.tokenHash}`, BLACKLIST_TTL, "1");
            await prisma.refreshToken.update({ where: { id: token.id }, data: { revokedAt: new Date() } });
            res.json({ message: "Session revoked" });
        }
        catch (err) {
            next(err);
        }
    },
};
