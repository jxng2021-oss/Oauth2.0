// keys/key.service.ts
import crypto from "crypto";
import { redis } from "../lib/redis.js";
import { keyRepository, type KeyWithPrivateKey } from "./key.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { encryptionService } from "../lib/encryption.service.js";

const REDIS_ACTIVE_KEY = "keys:active";
const REDIS_KEY_PREFIX = "keys:kid:";
const CACHE_TTL = 60 * 60; // 1 hour

const ACTIVE_PHASE_DAYS = 10;
const DEPRECATED_PHASE_DAYS = 10;
const TOTAL_LIFESPAN_DAYS = ACTIVE_PHASE_DAYS + DEPRECATED_PHASE_DAYS; 

export const keyService = {

    // Generate a new RSA key pair and store encrypted in DB
    async generateAndStore(): Promise<KeyWithPrivateKey> {

        const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
        modulusLength: 2048,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        });

        const kid = crypto.randomUUID();

        const key = await keyRepository.create({
        kid,
        publicKey,
        privateKey,  // Will be encrypted by repository
        algorithm: "RS256",
        });

        // Get the key with decrypted private key for caching
        const keyWithPrivate = await keyRepository.findByKidWithDecryptedKey(key.kid);

        if (!keyWithPrivate) throw new Error("Failed to retrieve created key");

        await this.cacheKey(keyWithPrivate);
        
        return keyWithPrivate;
    },

    // Get active key, only if still in active phase (Redis first, fallback to DB)
    async getActiveKey(): Promise<KeyWithPrivateKey> {

        // Fallback to database
        let activeKey = await keyRepository.findActiveWithDecryptedKey();

        if (!activeKey) {
        // No keys exist yet, generate one on first boot
        activeKey = await this.generateAndStore();
        }

        return activeKey;
    },

    // Get key by kid, allow deprecated keys too (For JWT verification) - only needs public key
    async getKeyByKid(kid: string): Promise<{ publicKey: string; kid: string; algorithm: string }> {

        const cached = await redis.get(`${REDIS_KEY_PREFIX}${kid}`);

        if (cached) {
            return JSON.parse(cached);
        }

        // Fallback to database (only need public key)
        const key = await keyRepository.findValidForVerification(kid);
        if (!key) {
        throw new AppError(404, "key_not_found", `No key found for kid ${kid}`);
        }

        const publicKeyData = {
            kid: key.kid,
            publicKey: key.publicKey,
            algorithm: key.algorithm,
        };

        await redis.setex(`${REDIS_KEY_PREFIX}${kid}`, CACHE_TTL, JSON.stringify(publicKeyData));
        
        return publicKeyData;
    },

    // Get key with private key for signing (admin/rotation only)
    async getKeyForSigning(kid?: string): Promise<KeyWithPrivateKey> {
        if (kid) {
        const key = await keyRepository.findByKidWithDecryptedKey(kid);
        if (!key) {
            throw new AppError(404, "key_not_found", `No key found for kid ${kid}`);
        }
        return key;
        }
        return this.getActiveKey();
    },

    // Rotate Keys
    async rotateKeys(): Promise<KeyWithPrivateKey> {

        // Deactivate all current keys in database
        await keyRepository.deactivateAll();

        // Invalidate Redis cache
        await redis.del(REDIS_ACTIVE_KEY);
        
        // Clear all kid caches
        const activeKeys = await keyRepository.findAllActive();
        for (const key of activeKeys) {
            await redis.del(`${REDIS_KEY_PREFIX}${key.kid}`);
        }

        // Generate new key
        const newKey = await this.generateAndStore();

        // Clean up expired keys
        const deletedCount = await keyRepository.deleteExpiredKeys();

        if (deletedCount > 0) {
            console.log(`🗑️ Deleted ${deletedCount} expired keys`);
        }

        return newKey;
    },

    // Build JWKS payload, JWKS shows all valid keys, including deprecated (public keys only)
    async getJwks(): Promise<{ keys: object[] }> {
        
        const validKeys = await keyRepository.findAllValid();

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
            }
        });

        return { keys };
    },

    // Get key status
    async getKeyStatus(kid: string): Promise<{
        status: "active" | "deprecated" | "expired" | "inactive";
        daysRemainingActive: number;
        daysRemainingTotal: number;
    }> {

        const key = await keyRepository.findByKid(kid);

        if (!key) throw new AppError(404, "key_not_found", "Key not found");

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
    async cacheKey(key: KeyWithPrivateKey): Promise<void> {
        // Only cache public info for kid lookup
        const publicInfo = {
        kid: key.kid,
        publicKey: key.publicKey,
        algorithm: key.algorithm,
        };
        await redis.setex(`${REDIS_KEY_PREFIX}${key.kid}`, CACHE_TTL, JSON.stringify(publicInfo));
    },
};