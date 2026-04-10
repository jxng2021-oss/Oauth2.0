import "dotenv/config"
import express from "express"
import cors from "cors"
import cookieParser from "cookie-parser"
import helmet from "helmet"
import { env } from "./lib/env"
import { prisma } from "./lib/prisma"
import { redis } from "./lib/redis"
import { errorMiddleware } from "./middleware/error.middleware"
import { oauthRoutes } from "./oauth/oauth.routes"
import { userRoutes } from "./users/users.routes"
import { clientRoutes } from "./clients/clients.routes"
import { keyRoutes } from "./keys/keys.routes"
import { auditRoutes } from "./audit/audit.routes"
import { keyStoreService } from "./keys/key-store.service.js";

const app = express();

app.set("trust proxy", 1);
app.use(helmet());
app.use(
    cors({
        origin: [env.ACCOUNTS_URL, env.CONSOLE_URL],
        credentials: true
    })
);

app.use(express.json());
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));

app.use("/oauth", oauthRoutes);
app.use("/users", userRoutes);
app.use("/clients", clientRoutes);
app.use("/keys", keyRoutes);
app.use("/audit", auditRoutes);

app.get("/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.use(errorMiddleware);

async function start() {

    try {

        await prisma.$connect();
        console.log("Postgres: connected");

        await redis.ping();
        console.log("Redis: connected");

        app.listen(env.PORT, () => {
            console.log(`Server running on http://localhost:${env.PORT}`);
        });
    } catch (err) {
        console.error("Failed to start server:", err);
        await prisma.$disconnect();
        redis.quit();
        process.exit(1);
    }
}

async function initializeServer() {
    // Ensure key store exists (creates if not)
    await keyStoreService.ensureKeyStore();
    console.log("✅ Key store initialized");
    
    // Rest of your server setup...
}

await initializeServer();

start();