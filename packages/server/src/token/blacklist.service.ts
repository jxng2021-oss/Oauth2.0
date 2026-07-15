import { redis } from "../lib/redis.js";
import { prisma } from "../lib/prisma.js";

const BLACKLIST_PREFIX = "blacklist:";
const BLACKLIST_TTL = 60 * 60 * 24;

export const blacklistService = {

    async isBlacklisted(tokenHash: string): Promise<boolean> {

        // Redis first
        const cached = await redis.get(`${BLACKLIST_PREFIX}${tokenHash}`);

        if (cached) return true;

        // Fallback to Postgres (handles server restarts where Redis was flushed) 
        const record = await prisma.tokenBlacklist.findUnique({
            where: { tokenHash },
        });

        if (record) {

            // Repopulate Redis cache
            await redis.setex(`${BLACKLIST_PREFIX}${tokenHash}`, BLACKLIST_TTL, "1");

            return true;
        }

        return false;
    },

    async add(tokenHash: string, tokenType: "ACCESS" | "REFRESH"): Promise<void> {

        await redis.setex(`${BLACKLIST_PREFIX}${tokenHash}`, BLACKLIST_TTL, "1");

        await prisma.tokenBlacklist.upsert({
            where: { tokenHash },
            create: { tokenHash, tokenType },
            update: { revokedAt: new Date() },
        });
    },
};