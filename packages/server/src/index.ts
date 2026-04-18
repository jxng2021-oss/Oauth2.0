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
import { healthRoutes } from "./health/health.routes"
import { metricsRoute } from "./metrics/metrics.routes"
import { sessionRoutes } from "./session/session.routes"
import { webhookRoutes } from "./webhooks/webhooks.routes"
import { adminRoutes } from "./admin/admin.routes"
import { metricsMiddleware } from "./metrics/metrics.middleware"
import { sessionMiddleware } from "./session/session.middleware"
import { keyService } from "./keys/key.service"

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
app.use(metricsMiddleware);
app.use(sessionMiddleware);

app.use("/oauth", oauthRoutes);
app.use("/users", userRoutes);
app.use("/clients", clientRoutes);
app.use("/keys", keyRoutes);
app.use("/audit", auditRoutes);
app.use("/health", healthRoutes);
app.use("/metrics", metricsRoute);
app.use("/sessions", sessionRoutes);
app.use("/webhooks", webhookRoutes);
app.use("/admin", adminRoutes);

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

        await initializeServer(); 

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
    console.log("🛡️ Initializing Cryptographic Key Store...");
    // Ensure key store exists (creates if not)
    const jwks = await keyService.getJwks();

    if (!jwks || !jwks.keys) {
        console.error("Failed to initialize Key Store.");
        return;
    }

    const kids = (jwks.keys as any[]).map(k => k.kid);

    console.log("Key Store active. Current Key IDs:", kids);
}

start();