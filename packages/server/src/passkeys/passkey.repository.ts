import { prisma } from "../lib/prisma.js";

export const passkeyRepository = {

    async findByUserId(userId: string) {
        return prisma.passkeyCredential.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        });
    },

    async findByCredentialId(credentialId: string) {
        return prisma.passkeyCredential.findUnique({ where: { credentialId } });
    },

    async findById(id: string) {
        return prisma.passkeyCredential.findUnique({ where: { id } });
    },

    async countByUserId(userId: string): Promise<number> {
        return prisma.passkeyCredential.count({ where: { userId } });
    },

    async create(data: {
        userId: string;
        credentialId: string;
        publicKey: string;
        counter: bigint;
        deviceType: string;
        backedUp: boolean;
        transports?: string;
        name: string;
    }) {
        return prisma.passkeyCredential.create({ data });
    },

    async updateCounter(id: string, counter: bigint): Promise<void> {
        await prisma.passkeyCredential.update({
            where: { id },
            data: { counter, lastUsedAt: new Date() },
        });
    },

    async delete(id: string): Promise<void> {
        await prisma.passkeyCredential.delete({ where: { id } });
    },
};
