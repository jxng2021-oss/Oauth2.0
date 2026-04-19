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

        app.listen(env.PORT, '0.0.0.0', async () => {
            console.log(`Server running on http://localhost:${env.PORT}`);

            await initializeServer();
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
     
    try {

        const res = await fetch(`http://127.0.0.1:${env.PORT || 4000}/keys/.well-known/jwks.json`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' }
        });

        const data = await res.json();

        if (data.keys) {
            const kids = data.keys.map((k: any) => k.kid);
            console.log("✅ Key Store active. IDs:", kids);
        } else {
            console.log("✅ Key Store check complete:", data.message || "OK");
        }
    } catch (err) {
        console.error("❌ Failed to reach key initialization endpoint:", err);
    }
}

start();