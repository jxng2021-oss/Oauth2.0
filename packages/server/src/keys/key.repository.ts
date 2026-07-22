import { prisma } from "../lib/prisma.js";
import { SigningKey } from "../generated/prisma/client.js";
import { encryptionService } from "../lib/encryption.service.js";

export interface CreateKeyData {
    kid: string;
    oauthClientId: string;
    publicKey: string;
    privateKey: string;
    algorithm: string;
}

export interface KeyWithPrivateKey extends SigningKey {
    decryptedPrivateKey: string;
}

export interface KeyForVerification {
    kid: string;
    publicKey: string;
    algorithm: string;
    oauthClientId: string;
    publicClientId: string; // OAuthClient.clientId — the public OAuth client_id, for JWT aud/claim checks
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
                oauthClientId: data.oauthClientId,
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

    async findActive(oauthClientId: string): Promise<SigningKey | null> {

        const now = new Date();

        return prisma.signingKey.findFirst({
            where: { oauthClientId, isActive: true, activeUntil: { gt: now } },
            orderBy: { createdAt: "desc" },
        });
    },

    // Find key that is still valid for verification (includes deprecated)
    async findValidForVerification(kid: string): Promise<KeyForVerification | null> {

        const now = new Date();

        const key = await prisma.signingKey.findFirst({
            where: {
                kid,
                expiresAt: { gt: now }, // Not expired yet
                isRevoked: false, // Emergency-revoked keys are never valid for verification,
                                  // independent of the routine rotation/expiry window (Finding
                                  // OAUTH-09, Ticket SEC-019).
            },
            include: { oauthClient: { select: { clientId: true } } },
        });

        if (!key) return null;

        return {
            kid: key.kid,
            publicKey: key.publicKey,
            algorithm: key.algorithm,
            oauthClientId: key.oauthClientId,
            publicClientId: key.oauthClient.clientId,
        };
    },

    async findAllValid(oauthClientId: string): Promise<SigningKey[]> {

        const now = new Date();

        return prisma.signingKey.findMany({
            where: {
                oauthClientId,
                expiresAt: { gt: now },
            },
            orderBy: { createdAt: "desc" },
        });
    },

    async findActiveWithDecryptedKey(oauthClientId: string): Promise<KeyWithPrivateKey | null> {

        const now = new Date();

        const key = await prisma.signingKey.findFirst({
            where: { oauthClientId, isActive: true, activeUntil: { gt: now } },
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

    async findAllActive(oauthClientId: string): Promise<SigningKey[]> {

        return prisma.signingKey.findMany({
            where: { oauthClientId, isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async deactivateAll(oauthClientId: string): Promise<void> {

        await prisma.signingKey.updateMany({
            where: { oauthClientId, isActive: true },
            data: { isActive: false, rotatedAt: new Date() },
        });
    },

    async deactivateById(id: string): Promise<void> {

        await prisma.signingKey.update({
            where: { id },
            data: { isActive: false, rotatedAt: new Date() },
        });
    },

    // Emergency hard-revocation (Finding OAUTH-09, Ticket SEC-019) — distinct from
    // deactivateAll/deactivateById above, which only affect isActive/rotatedAt as part of
    // routine rotation. Returns null if no key exists for this kid (not found), matching the
    // shape of the other find*/verification helpers rather than throwing here — the caller
    // (keyService.revokeKey) decides what a "not found" outcome means.
    async revokeByKid(kid: string): Promise<SigningKey | null> {

        const key = await prisma.signingKey.findUnique({ where: { kid } });

        if (!key) return null;

        return prisma.signingKey.update({
            where: { kid },
            data: { isRevoked: true, revokedAt: new Date() },
        });
    },
};
