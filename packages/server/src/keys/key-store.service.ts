// keys/key-store.service.ts
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { AppError } from '../middleware/error.middleware.js';

export interface KeyEntry {
    kid: string;
    publicKey: string;
    privateKey: string;
    algorithm: string;
    isActive: boolean;
    createdAt: string;
    rotatedAt?: string;
}

export interface KeyStore {
    activeKid: string;
    keys: KeyEntry[];
}

const KEY_STORE_PATH = path.join(process.cwd(), 'keys', 'key-store.json');

export const keyStoreService = {
    
    async ensureKeyStore(): Promise<void> {
        try {
            await fs.access(KEY_STORE_PATH);
        } catch {
            // Create directory if it doesn't exist
            await fs.mkdir(path.dirname(KEY_STORE_PATH), { recursive: true });
            
            // Generate initial key pair
            const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
                modulusLength: 2048,
                publicKeyEncoding: { type: "spki", format: "pem" },
                privateKeyEncoding: { type: "pkcs8", format: "pem" },
            });
            
            const kid = crypto.randomUUID();
            const initialKey: KeyEntry = {
                kid,
                publicKey,
                privateKey,
                algorithm: "RS256",
                isActive: true,
                createdAt: new Date().toISOString(),
            };
            
            const initialStore: KeyStore = {
                activeKid: kid,
                keys: [initialKey],
            };
            
            await fs.writeFile(KEY_STORE_PATH, JSON.stringify(initialStore, null, 2));
        }
    },
    
    async readKeyStore(): Promise<KeyStore> {
        await this.ensureKeyStore();
        const data = await fs.readFile(KEY_STORE_PATH, 'utf-8');
        return JSON.parse(data);
    },
    
    async writeKeyStore(store: KeyStore): Promise<void> {
        await fs.writeFile(KEY_STORE_PATH, JSON.stringify(store, null, 2));
    },
    
    async getActiveKey(): Promise<KeyEntry> {
        const store = await this.readKeyStore();
        const activeKey = store.keys.find(k => k.kid === store.activeKid);
        
        if (!activeKey) {
            throw new AppError(500, "no_active_key", "No active signing key found");
        }
        
        return activeKey;
    },
    
    async getKeyByKid(kid: string): Promise<KeyEntry> {
        const store = await this.readKeyStore();
        const key = store.keys.find(k => k.kid === kid);
        
        if (!key) {
            throw new AppError(404, "key_not_found", `No key found for kid: ${kid}`);
        }
        
        return key;
    },
    
    async getAllActiveKeys(): Promise<KeyEntry[]> {
        const store = await this.readKeyStore();
        return store.keys.filter(k => k.isActive === true);
    },
    
    async rotateKeys(): Promise<KeyEntry> {
        const store = await this.readKeyStore();
        
        // Deactivate current active key
        const currentActive = store.keys.find(k => k.kid === store.activeKid);
        if (currentActive) {
            currentActive.isActive = false;
            currentActive.rotatedAt = new Date().toISOString();
        }
        
        // Generate new key pair
        const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
            modulusLength: 2048,
            publicKeyEncoding: { type: "spki", format: "pem" },
            privateKeyEncoding: { type: "pkcs8", format: "pem" },
        });
        
        const newKid = crypto.randomUUID();
        const newKey: KeyEntry = {
            kid: newKid,
            publicKey,
            privateKey,
            algorithm: "RS256",
            isActive: true,
            createdAt: new Date().toISOString(),
        };
        
        // Update store
        store.activeKid = newKid;
        store.keys.push(newKey);
        
        // Keep only last 5 keys for rotation history
        if (store.keys.length > 5) {
            store.keys = store.keys.slice(-5);
        }
        
        await this.writeKeyStore(store);
        
        // Also cache in Redis for faster access
        await this.cacheKey(newKey);
        
        return newKey;
    },
    
    async getJwks(): Promise<{ keys: object[] }> {
        const activeKeys = await this.getAllActiveKeys();
        
        const keys = activeKeys.map(key => {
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
    
    async cacheKey(key: KeyEntry): Promise<void> {
        const { redis } = await import('../lib/redis.js');
        
        const REDIS_ACTIVE_KEY = "keys:active";
        const REDIS_KEY_PREFIX = "keys:kid:";
        const CACHE_TTL = 60 * 60; // 1 hour
        
        await redis.setex(REDIS_ACTIVE_KEY, CACHE_TTL, JSON.stringify(key));
        await redis.setex(`${REDIS_KEY_PREFIX}${key.kid}`, CACHE_TTL, JSON.stringify(key));
    },
    
    async getPrivateKeyForSigning(): Promise<string> {
        const activeKey = await this.getActiveKey();
        return activeKey.privateKey;
    },
    
    async getPublicKeyForVerification(kid: string): Promise<string> {
        const key = await this.getKeyByKid(kid);
        return key.publicKey;
    }
};