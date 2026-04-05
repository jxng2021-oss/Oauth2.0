import { prisma } from "../lib/prisma";
import type { SigningKey } from "../generated/prisma/client";

export const keyRepository = {
    
    async create(data: {
        kid: string,
        publicKey: string,
        privateKey: string,
        algorithm: string;
    }): Promise<SigningKey> {
        return prisma.signingKey.create({ data });
    },

    async findActive(): Promise<SigningKey | null> {
        return prisma.signingKey.findFirst({
            where: { isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async findByKid(kid: string): Promise<SigningKey | null> {
        return prisma.signingKey.findUnique({ where: { kid } });
    },

    async findAllActive(): Promise<SigningKey[]> {
        return prisma.signingKey.findMany({
            where: { isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async deactivateAll(): Promise<void> {
        await prisma.signingKey.updateMany({
            where: { isActive: true },
            data: { isActive: false, rotatedAt: new Date() },
        });
    },
};