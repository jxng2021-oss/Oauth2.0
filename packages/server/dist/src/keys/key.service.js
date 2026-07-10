// keys/key.service.ts
import crypto from "crypto";
import { redis } from "../lib/redis.js";
import { prisma } from "../lib/prisma.js";
import { keyRepository } from "./key.repository.js";
import { AppError } from "../middleware/error.middleware.js";
const REDIS_KEY_PREFIX = "keys:kid:v2:";
const CACHE_TTL = 60 * 60; // 1 hour
// Pure status label for a key, given its current isActive flag and window dates.
// Same rules as keyService.getKeyStatus, factored out so callers that just need
// the label (e.g. the startup key-store log) don't need a kid/DB round trip.
export function deriveKeyStatus(key, now = new Date()) {
    if (!key.isActive) {
        if (key.activeUntil && key.activeUntil > now)
            return "deprecated";
        if (key.expiresAt && key.expiresAt < now)
            return "expired";
        return "inactive";
    }
    if (key.activeUntil && key.activeUntil > now)
        return "active";
    if (key.expiresAt && key.expiresAt > now)
        return "deprecated";
    return "expired";
}
export const keyService = {
    // Generate a new RSA key pair and store encrypted in DB, scoped to one OAuth client
    async generateAndStore(oauthClientId) {
        const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
            modulusLength: 2048,
            publicKeyEncoding: { type: "spki", format: "pem" },
            privateKeyEncoding: { type: "pkcs8", format: "pem" },
        });
        const kid = crypto.randomUUID();
        const key = await keyRepository.create({
            kid,
            oauthClientId,
            publicKey,
            privateKey, // Will be encrypted by repository
            algorithm: "RS256",
        });
        // Get the key with decrypted private key for caching
        const keyWithPrivate = await keyRepository.findByKidWithDecryptedKey(key.kid);
        if (!keyWithPrivate)
            throw new Error("Failed to retrieve created key");
        await this.cacheKey(keyWithPrivate);
        return keyWithPrivate;
    },
    // Get active key for an OAuth client, only if still in active phase (Redis first, fallback to DB).
    // Lazily provisions a fresh key pair the first time a client needs one.
    async getActiveKey(oauthClientId) {
        let activeKey = await keyRepository.findActiveWithDecryptedKey(oauthClientId);
        if (!activeKey) {
            // No keys exist yet for this client, generate one on first use
            activeKey = await this.generateAndStore(oauthClientId);
        }
        return activeKey;
    },
    // Get key by kid, allow deprecated keys too (For JWT verification) - only needs public key
    async getKeyByKid(kid) {
        const cached = await redis.get(`${REDIS_KEY_PREFIX}${kid}`);
        if (cached) {
            return JSON.parse(cached);
        }
        // Fallback to database (only need public key)
        const key = await keyRepository.findValidForVerification(kid);
        if (!key) {
            throw new AppError(404, "key_not_found", `No key found for kid ${kid}`);
        }
        // clientId here is the *public* OAuthClient.clientId — that's what's compared against
        // the JWT payload's `clientId` claim during verification, not the internal row id.
        const publicKeyData = {
            kid: key.kid,
            publicKey: key.publicKey,
            algorithm: key.algorithm,
            clientId: key.publicClientId,
        };
        await redis.setex(`${REDIS_KEY_PREFIX}${kid}`, CACHE_TTL, JSON.stringify(publicKeyData));
        return publicKeyData;
    },
    // Get key with private key for signing (admin/rotation only)
    async getKeyForSigning(oauthClientId, kid) {
        if (kid) {
            const key = await keyRepository.findByKidWithDecryptedKey(kid);
            if (!key) {
                throw new AppError(404, "key_not_found", `No key found for kid ${kid}`);
            }
            return key;
        }
        return this.getActiveKey(oauthClientId);
    },
    // Rotate keys for one OAuth client
    async rotateKeys(oauthClientId) {
        // Deactivate all current keys for this client in database
        await keyRepository.deactivateAll(oauthClientId);
        // Clear all kid caches for this client's active keys
        const activeKeys = await keyRepository.findAllActive(oauthClientId);
        for (const key of activeKeys) {
            await redis.del(`${REDIS_KEY_PREFIX}${key.kid}`);
        }
        // Generate new key
        const newKey = await this.generateAndStore(oauthClientId);
        // Clean up expired keys (system-wide housekeeping)
        const deletedCount = await keyRepository.deleteExpiredKeys();
        if (deletedCount > 0) {
            console.log(`🗑️ Deleted ${deletedCount} expired keys`);
        }
        return newKey;
    },
    // List keys for one OAuth client (console-facing) — kid, status, and timing only, never
    // the public/private key material itself.
    async listKeys(oauthClientId) {
        const keys = await keyRepository.findAllValid(oauthClientId);
        return keys.map((key) => ({
            kid: key.kid,
            status: deriveKeyStatus({ isActive: key.isActive, activeUntil: key.activeUntil, expiresAt: key.expiresAt }),
            createdAt: key.createdAt,
            activeUntil: key.activeUntil,
            expiresAt: key.expiresAt,
        }));
    },
    // Build JWKS payload for one OAuth client, including deprecated (public keys only)
    async getJwks(oauthClientId) {
        // Ensure the client has a key at all (lazy provisioning) before listing.
        await this.getActiveKey(oauthClientId);
        const validKeys = await keyRepository.findAllValid(oauthClientId);
        const keys = validKeys.map((key) => {
            const publicKeyObj = crypto.createPublicKey(key.publicKey);
            const jwk = publicKeyObj.export({ format: "jwk" });
            const now = new Date();
            const isDeprecated = key.activeUntil && key.activeUntil < now;
            return {
                ...jwk,
                kid: key.kid,
                use: "sig",
                alg: key.algorithm,
                ...(isDeprecated && { status: "deprecated" }),
            };
        });
        return { keys };
    },
    // Get key status
    async getKeyStatus(kid) {
        const key = await keyRepository.findByKid(kid);
        if (!key)
            throw new AppError(404, "key_not_found", "Key not found");
        const now = new Date();
        const activeUntil = key.activeUntil ? new Date(key.activeUntil) : null;
        const expiresAt = key.expiresAt ? new Date(key.expiresAt) : null;
        // Check if key is not active (rotated out)
        if (!key.isActive) {
            // If it still has activeUntil in future, it's in deprecated phase
            if (activeUntil && activeUntil > now) {
                const daysRemaining = Math.ceil((activeUntil.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                return {
                    status: "deprecated",
                    daysRemainingActive: 0,
                    daysRemainingTotal: daysRemaining
                };
            }
            // Check if expired
            if (expiresAt && expiresAt < now) {
                return {
                    status: "expired",
                    daysRemainingActive: 0,
                    daysRemainingTotal: 0
                };
            }
            return {
                status: "inactive",
                daysRemainingActive: 0,
                daysRemainingTotal: 0
            };
        }
        // Check if active
        if (activeUntil && activeUntil > now) {
            const daysRemaining = Math.ceil((activeUntil.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
            return {
                status: "active",
                daysRemainingActive: daysRemaining,
                daysRemainingTotal: 0
            };
        }
        // Deprecated but still active flag (shouldn't happen)
        if (expiresAt && expiresAt > now) {
            const daysRemaining = Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
            return {
                status: "deprecated",
                daysRemainingActive: 0,
                daysRemainingTotal: daysRemaining
            };
        }
        return { status: "expired", daysRemainingActive: 0, daysRemainingTotal: 0 };
    },
    // Internal: cache a key in Redis
    async cacheKey(key) {
        // The cache entry must carry the *public* OAuthClient.clientId (compared against the
        // JWT payload's clientId claim during verification), not the internal row id.
        const owningClient = await prisma.oAuthClient.findUniqueOrThrow({
            where: { id: key.oauthClientId },
            select: { clientId: true },
        });
        const publicInfo = {
            kid: key.kid,
            publicKey: key.publicKey,
            algorithm: key.algorithm,
            clientId: owningClient.clientId,
        };
        await redis.setex(`${REDIS_KEY_PREFIX}${key.kid}`, CACHE_TTL, JSON.stringify(publicInfo));
    },
};
