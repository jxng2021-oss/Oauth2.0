import { prisma } from "../lib/prisma.js";
export const internalAdminApiKeysController = {
    async list(req, res, next) {
        try {
            const page = Number(req.query.page ?? 1);
            const limit = Number(req.query.limit ?? 50);
            const [keys, total] = await Promise.all([
                prisma.apiKey.findMany({
                    skip: (page - 1) * limit,
                    take: limit,
                    orderBy: { createdAt: "desc" },
                    select: {
                        id: true, name: true, keyPrefix: true, lastUsedAt: true, expiresAt: true,
                        revokedAt: true, createdAt: true,
                        owner: { select: { id: true, email: true } },
                        oauthClient: { select: { id: true, name: true, application: { select: { name: true } } } },
                    },
                }),
                prisma.apiKey.count(),
            ]);
            res.json({ keys, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
        }
        catch (err) {
            next(err);
        }
    },
    async revoke(req, res, next) {
        try {
            const key = await prisma.apiKey.update({
                where: { id: req.params.id },
                data: { revokedAt: new Date() },
            });
            res.json({ message: "API key revoked", key });
        }
        catch (err) {
            next(err);
        }
    },
};
