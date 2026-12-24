import { Redis } from "ioredis";
import { env } from "./env.js";

const createRedisClient = () => {
    const client = new Redis({
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
        password: env.REDIS_PASSWORD || undefined,
        tls: process.env.NODE_ENV === "production" ? {} : undefined,
        maxRetriesPerRequest: null,
        retryStrategy(times) {
            if (times > 5) {
                console.error("Redis: max retries reached, giving up");
                return null;
            }
            return Math.min(times * 200, 2000);
        },
    });

    client.on("connect", () => console.log("Redis: connected"));
    client.on("error", (err) => console.error("Redis: error", err.message));
    client.on("reconnecting", () => console.log("Redis: reconnecting..."));

    return client;
};

export const redis = createRedisClient();
