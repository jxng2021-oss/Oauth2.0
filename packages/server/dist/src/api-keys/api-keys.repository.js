import { prisma } from "../lib/prisma.js";
export const apiKeyRepository = {
    async create(data) {
        return prisma.apiKey.create({
            data: {
                name: data.name,
                description: data.description,
                keyPrefix: data.keyPrefix,
                keyHash: data.keyHash,
                ownerId: data.ownerId,
                oauthClientId: data.oauthClientId,
                expiresAt: data.expiresAt,
            },
        });
    },
    async findByClient(oauthClientId) {
        return prisma.apiKey.findMany({
            where: { oauthClientId },
            orderBy: { createdAt: "desc" },
        });
    },
    async findById(id) {
        return prisma.apiKey.findUnique({
            where: { id },
        });
    },
    async revoke(id) {
        return prisma.apiKey.update({
            where: { id },
            data: { revokedAt: new Date() },
        });
    },
};
