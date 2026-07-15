import { prisma } from "../lib/prisma.js";

export const apiKeyRepository = {

    async create(data: {
        name: string;
        description?: string;
        keyPrefix: string;
        keyHash: string;
        ownerId: string;
        oauthClientId: string;
        expiresAt?: Date;
    }) {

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

    async findByClient(oauthClientId: string) {

        return prisma.apiKey.findMany({
            where: { oauthClientId },
            orderBy: { createdAt: "desc" },
        });
    },

    async findById(id: string) {

        return prisma.apiKey.findUnique({
            where: { id },
        });
    },

    async revoke(id: string) {

        return prisma.apiKey.update({
            where: { id },
            data: { revokedAt: new Date() },
        });
    },
};
