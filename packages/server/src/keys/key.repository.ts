import { prisma } from "../lib/prisma";
import { SigningKey } from "../generated/prisma/client";
import { encryptionService } from "../lib/encryption.service";

export interface CreateKeyData {
    kid: string;
    clientId: string;
    publicKey: string;
    privateKey: string;
    algorithm: string;
}

export interface KeyWithPrivateKey extends SigningKey {
    decryptedPrivateKey: string;
}

export const keyRepository = {

    async create(data: CreateKeyData): Promise<SigningKey> {

        // Encrypt private key before storing
        const { encrypted, iv, authTag } = encryptionService.encrypt(data.privateKey);

        const now = new Date();
        const ACTIVE_PHASE_DAYS = 10;
        const TOTAL_LIFESPAN_DAYS = 20; // 10 active + 10 deprecated

        return prisma.signingKey.create({
            data: {
                kid: data.kid,
                clientId: data.clientId,
                publicKey: data.publicKey,
                privateKey: encrypted, // store encrypted
                encryptionIv: `${iv}:${authTag}`,
                algorithm: data.algorithm,
                isActive: true,
                activeUntil: new Date(now.getTime() + ACTIVE_PHASE_DAYS * 24 * 60 * 60 * 1000),
                expiresAt: new Date(now.getTime() + TOTAL_LIFESPAN_DAYS * 24 * 60 * 60 * 1000),
                createdAt: new Date(),
            },
        });
    },

    async findActive(clientId: string): Promise<SigningKey | null> {

        const now = new Date();

        return prisma.signingKey.findFirst({
            where: { clientId, isActive: true, activeUntil: { gt: now } },
            orderBy: { createdAt: "desc" },
        });
    },

    // Find key that is still valid for verification (includes deprecated)
    async findValidForVerification(kid: string): Promise<SigningKey | null> {

        const now = new Date();

        return prisma.signingKey.findFirst({
            where: {
                kid,
                expiresAt: { gt: now }, // Not expired yet
            },
        });
    },

    async findAllValid(clientId: string): Promise<SigningKey[]> {

        const now = new Date();

        return prisma.signingKey.findMany({
            where: {
                clientId,
                expiresAt: { gt: now },
            },
            orderBy: { createdAt: "desc" },
        });
    },

    async findActiveWithDecryptedKey(clientId: string): Promise<KeyWithPrivateKey | null> {

        const now = new Date();

        const key = await prisma.signingKey.findFirst({
            where: { clientId, isActive: true, activeUntil: { gt: now } },
            orderBy: { createdAt: 'desc' },
        });

        if (!key || !key.encryptionIv) return null;

        const [iv, authTag] = key.encryptionIv.split(':');
        const decryptedPrivateKey = encryptionService.decrypt(key.privateKey, iv, authTag);

        return {
            ...key,
            decryptedPrivateKey
        }
    },

    async deleteExpiredKeys(): Promise<number> {

        const now = new Date();

        const result = await prisma.signingKey.deleteMany({
            where: {
                expiresAt: { lt: now },
            },
        });
        return result.count;
    },

    async findByKid(kid: string): Promise<SigningKey | null> {
        return prisma.signingKey.findUnique({ where: { kid } });
    },

    async findByKidWithDecryptedKey(kid: string): Promise<KeyWithPrivateKey | null> {

        const key = await prisma.signingKey.findUnique({ where: { kid } });

        if (!key || !key.encryptionIv) return null;

        const [iv,  authTag] = key.encryptionIv!.split(':');
        const decryptedPrivateKey = encryptionService.decrypt(key.privateKey, iv, authTag);

        return {
            ...key,
            decryptedPrivateKey
        };
    },

    async findAllActive(clientId: string): Promise<SigningKey[]> {

        return prisma.signingKey.findMany({
            where: { clientId, isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async deactivateAll(clientId: string): Promise<void> {

        await prisma.signingKey.updateMany({
            where: { clientId, isActive: true },
            data: { isActive: false, rotatedAt: new Date() },
        });
    },

    async deactivateById(id: string): Promise<void> {

        await prisma.signingKey.update({
            where: { id },
            data: { isActive: false, rotatedAt: new Date() },
        });
    },
};
