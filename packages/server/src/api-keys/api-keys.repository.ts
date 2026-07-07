import { prisma } from "../lib/prisma";

export const apiKeyRepository = {

    async create(data: {
        name: string;
        description?: string;
        keyPrefix: string;
        keyHash: string;
        ownerId: string;
        clientId: string;
        expiresAt?: Date;
    }) {

        return prisma.apiKey.create({
            data: {
                name: data.name,
                description: data.description,
                keyPrefix: data.keyPrefix,
                keyHash: data.keyHash,
                ownerId: data.ownerId,
                clientId: data.clientId,
                expiresAt: data.expiresAt,
            },
        });
    },

    async findByClient(clientId: string) {

        return prisma.apiKey.findMany({
            where: { clientId },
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
