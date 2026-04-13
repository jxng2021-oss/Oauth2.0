// keys/key.service.ts
import crypto from "crypto";
import { redis } from "../lib/redis.js";
import { keyRepository, type KeyWithPrivateKey } from "./key.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { encryptionService } from "../lib/encryption.service.js";

const REDIS_ACTIVE_KEY = "keys:active";
const REDIS_KEY_PREFIX = "keys:kid:";
const CACHE_TTL = 60 * 60; // 1 hour

export const keyService = {
  
  // Generate a new RSA key pair and store encrypted in DB
  async generateAndStore(): Promise<KeyWithPrivateKey> {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    console.log('=== ORIGINAL PRIVATE KEY ===');
    console.log('Length:', privateKey.length);
    console.log('First 100 chars:', privateKey.substring(0, 100));
    console.log('Last 50 chars:', privateKey.substring(privateKey.length - 50));

    const kid = crypto.randomUUID();

    const key = await keyRepository.create({
      kid,
      publicKey,
      privateKey,  // Will be encrypted by repository
      algorithm: "RS256",
    });

    // Get the key with decrypted private key for caching
    const keyWithPrivate = await keyRepository.findByKidWithDecryptedKey(key.kid);

    console.log('=== DECRYPTED PRIVATE KEY ===');
    console.log('Length:', keyWithPrivate?.decryptedPrivateKey?.length);
    console.log('First 100 chars:', keyWithPrivate?.decryptedPrivateKey?.substring(0, 100));
    console.log('Last 50 chars:', keyWithPrivate?.decryptedPrivateKey?.substring(keyWithPrivate.decryptedPrivateKey.length - 50));
    console.log('Are they equal?', privateKey === keyWithPrivate?.decryptedPrivateKey);

    if (!keyWithPrivate) throw new Error("Failed to retrieve created key");

    await this.cacheKey(keyWithPrivate);
    
    return keyWithPrivate;
  },

  // Get active key (Redis first, fallback to DB)
  async getActiveKey(): Promise<KeyWithPrivateKey> {

    // Fallback to database
    let activeKey = await keyRepository.findActiveWithDecryptedKey();

    if (!activeKey) {
      // No keys exist yet, generate one on first boot
      activeKey = await this.generateAndStore();
    }

    return activeKey;
  },

  // Get key by kid (For JWT verification) - only needs public key
  async getKeyByKid(kid: string): Promise<{ publicKey: string; kid: string; algorithm: string }> {
    // Try Redis cache first
    const cached = await redis.get(`${REDIS_KEY_PREFIX}${kid}`);
    if (cached) {
      return JSON.parse(cached);
    }

    // Fallback to database (only need public key)
    const key = await keyRepository.findByKid(kid);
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

    return newKey;
  },

  // Build JWKS payload (public keys only)
  async getJwks(): Promise<{ keys: object[] }> {
    const activeKeys = await keyRepository.findAllActive();

    const keys = activeKeys.map((key) => {
      const publicKeyObj = crypto.createPublicKey(key.publicKey);
      const jwk = publicKeyObj.export({ format: "jwk" });

      return {
        ...jwk,
        kid: key.kid,
        use: "sig",
        alg: key.algorithm,
      };
    });

    return { keys };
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