import crypto from "crypto";
import { redis } from "../lib/redis.js";
import { keyStoreService } from "./key-store.service.js";
import { AppError } from "../middleware/error.middleware.js";

const REDIS_ACTIVE_KEY = "keys:active";
const REDIS_KEY_PREFIX = "keys:kid";
const CACHE_TTL = 60 * 60; // 1 hour

export const keyService = {
    
    async getActiveKey() {
        // Try Redis cache first
        const cached = await redis.get(REDIS_ACTIVE_KEY);
        if (cached) {
            return JSON.parse(cached);
        }
        
        // Fallback to file store
        const key = await keyStoreService.getActiveKey();
        await keyStoreService.cacheKey(key);
        return key;
    },
    
    async getKeyByKid(kid: string) {
        // Try Redis cache first
        const cached = await redis.get(`${REDIS_KEY_PREFIX}${kid}`);
        if (cached) {
            return JSON.parse(cached);
        }
        
        // Fallback to file store
        const key = await keyStoreService.getKeyByKid(kid);
        await redis.setex(`${REDIS_KEY_PREFIX}${kid}`, CACHE_TTL, JSON.stringify(key));
        return key;
    },
    
    async rotateKeys() {
        // Invalidate Redis cache
        await redis.del(REDIS_ACTIVE_KEY);
        
        // Rotate in file store
        const newKey = await keyStoreService.rotateKeys();
        
        return newKey;
    },
    
    async getJwks() {
        return keyStoreService.getJwks();
    },
};