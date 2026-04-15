import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { keyService } from "../keys/key.service";
import { get } from "node:http";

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

    async checkKeys(): Promise<boolean> {

        try {

            const key = await keyService.getActiveKey();
            return !!key;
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