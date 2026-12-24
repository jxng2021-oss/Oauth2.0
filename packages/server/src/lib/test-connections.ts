import "dotenv/config"; // Add this at the very top
import { prisma } from "./prisma.js";
import { redis } from "./redis.js";

async function testConnections() {
    // Test Postgres
    try {
        await prisma.$connect();
        const result = await prisma.$queryRaw<[{ now: Date }]>`SELECT NOW()`;
        console.log("Postgres connected:", result[0].now);
    } catch (err) {
        console.error("Postgres connection failed:", err);
    }

    // Test Redis
    try {
        const pong = await redis.ping();
        console.log("Redis connected:", pong);
    } catch (err) {
        console.error("Redis connection failed", err);
    }

    await prisma.$disconnect();
    await redis.quit();
}

testConnections();
