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
import { discoveryRoutes } from "./discovery/discovery.routes"
import { userRoutes } from "./users/users.routes"
import { passkeyRoutes } from "./passkeys/passkey.routes"
import { clientRoutes } from "./clients/clients.routes"
import { applicationRoutes } from "./applications/applications.routes"
import { auditRoutes } from "./audit/audit.routes"
import { healthRoutes } from "./health/health.routes"
import { metricsRoute } from "./metrics/metrics.routes"
import { sessionRoutes } from "./session/session.routes"
import { internalAdminRoutes } from "./internal-admin/internal-admin.routes"
import { workspaceRoutes } from "./workspaces/workspaces.routes"
import { plansRoutes } from "./plans/plans.routes"
import { metricsMiddleware } from "./metrics/metrics.middleware"
import { sessionMiddleware } from "./session/session.middleware"
import { startClientRetentionJob } from "./clients/client-retention.job"
import { deriveKeyStatus } from "./keys/key.service"

const app = express();

app.set("trust proxy", 1);
app.use(helmet());
app.use(
    cors({
        origin: [env.ACCOUNTS_URL, env.CONSOLE_URL, env.OAUTH_URL, env.ADMIN_URL],
        credentials: true
    })
);

app.use(express.json());
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(metricsMiddleware);

app.use(discoveryRoutes);
app.use("/oauth", oauthRoutes);

app.use("/users", userRoutes);
app.use("/users", passkeyRoutes);
app.use("/clients", clientRoutes);
app.use("/applications", applicationRoutes);
app.use("/audit", auditRoutes);
app.use("/health", healthRoutes);
app.use("/metrics", metricsRoute);
app.use("/sessions", sessionRoutes);
app.use("/internal-admin", internalAdminRoutes);
app.use("/workspaces", workspaceRoutes);
app.use("/plans", plansRoutes);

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
    startClientRetentionJob();

    // Signing keys are per-application and lazily provisioned on first use (see
    // keyService.getActiveKey), so there's no single global JWKS endpoint to warm up —
    // instead, confirm the key store itself is reachable and log whatever keys already exist.
    console.log("🛡️ Checking Cryptographic Key Store...");

    try {
        const activeKeys = await prisma.signingKey.findMany({
            where: { isActive: true },
            select: {
                kid: true,
                activeUntil: true,
                expiresAt: true,
                oauthClient: {
                    select: {
                        id: true,
                        application: {
                            select: {
                                id: true,
                                name: true,
                                owner: { select: { id: true, email: true } },
                            },
                        },
                    },
                },
            },
        });

        const loggableKeys = activeKeys.filter((key) => key.oauthClient.application.name !== "system");
        const clientCount = new Set(loggableKeys.map((key) => key.oauthClient.id)).size;

        console.log(`✅ Key Store active. ${loggableKeys.length} active key(s) across ${clientCount} client(s):`);
        console.table(
            loggableKeys.map((key) => ({
                "Key ID": key.kid,
                Status: deriveKeyStatus({ isActive: true, activeUntil: key.activeUntil, expiresAt: key.expiresAt }),
                Application: key.oauthClient.application.name,
                "Application ID": key.oauthClient.application.id,
                "Owner Email": key.oauthClient.application.owner.email,
                "Owner ID": key.oauthClient.application.owner.id,
            }))
        );
    } catch (err) {
        console.error("❌ Failed to reach key store:", err);
    }
}

start();