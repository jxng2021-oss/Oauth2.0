import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";

export const healthService = {

    async getHealthStatus() {

        const checks = {
            database: await this.checkDatabase(),
            redis: await this.checkRedis(),
            keys: await this.checkKeys(),
        }

        return checks;
    },

    async checkDatabase(): Promise<boolean> {

        try {

            await prisma.$queryRaw`SELECT 1`;
            return true;
        } catch {
            return false
        }
    },

    async checkRedis(): Promise<boolean> {

        try {

            const pong = await redis.ping();
            return pong === "PONG";
        } catch {
            return false;
        }
    },

    // Signing keys are now per-application and provisioned lazily on first use, so
    // there's no single global key to check — this instead confirms the signing_keys
    // table itself is reachable, which is what actually matters for key issuance to work.
    async checkKeys(): Promise<boolean> {

        try {

            await prisma.signingKey.count();
            return true;
        } catch {
            return false;
        }
    },

    async isReady(): Promise<boolean> {
        
        const [db, redis, keys] = await Promise.all([
            this.checkDatabase(),
            this.checkRedis(),
            this.checkKeys(),
        ]);
        return db && redis && keys;
    }
}