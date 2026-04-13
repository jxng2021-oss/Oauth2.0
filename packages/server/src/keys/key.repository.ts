import { prisma } from "../lib/prisma";
import { SigningKey } from "../generated/prisma/client";
import { encryptionService } from "../lib/encryption.service";

export interface CreateKeyData {
    kid: string;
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

        return prisma.signingKey.create({
            data: {
                kid: data.kid,
                publicKey: data.publicKey,
                privateKey: encrypted, // store encrypted
                encryptionIv: `${iv}:${authTag}`,
                algorithm: data.algorithm,
                isActive: true,
                createdAt: new Date(),
            },
        });
    },

    async findActive(): Promise<SigningKey | null> {

        return prisma.signingKey.findFirst({
            where: { isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async findActiveWithDecryptedKey(): Promise<KeyWithPrivateKey | null> {

        const key = await prisma.signingKey.findFirst({
            where: { isActive: true },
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

    async deactivateById(id: string): Promise<void> {

        await prisma.signingKey.update({
            where: { id },
            data: { isActive: false, rotatedAt: new Date() },
        });
    },
};