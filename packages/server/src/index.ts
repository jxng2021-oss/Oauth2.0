import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmetPkg from "helmet";
import { env } from "./lib/env.js";
import { prisma } from "./lib/prisma.js";
import { redis } from "./lib/redis.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import { oauthRoutes } from "./oauth/oauth.routes.js";
import { discoveryRoutes } from "./discovery/discovery.routes.js";
import { userRoutes } from "./users/users.routes.js";
import { passkeyRoutes } from "./passkeys/passkey.routes.js";
import { clientRoutes } from "./clients/clients.routes.js";
import { applicationRoutes } from "./applications/applications.routes.js";
import { auditRoutes } from "./audit/audit.routes.js";
import { healthRoutes } from "./health/health.routes.js";
import { metricsRoute } from "./metrics/metrics.routes.js";
import { sessionRoutes } from "./session/session.routes.js";
import { internalAdminRoutes } from "./internal-admin/internal-admin.routes.js";
import { adminAuthRoutes } from "./internal-admin/admin-auth.routes.js";
import { workspaceRoutes } from "./workspaces/workspaces.routes.js";
import { plansRoutes } from "./plans/plans.routes.js";
import { metricsMiddleware } from "./metrics/metrics.middleware.js";
import { sessionMiddleware } from "./session/session.middleware.js";
import { startClientRetentionJob } from "./clients/client-retention.job.js";
import { deriveKeyStatus } from "./keys/key.service.js";
import { verifyOrigin } from "./middleware/csrf-origin.middleware.js";
import { verifyCsrfToken } from "./middleware/csrf-token.middleware.js";
import { globalRateLimit } from "./middleware/rate-limit.middleware.js";

// helmet's dual CJS/ESM typings resolve inconsistently across build
// environments, so cast through `any` rather than rely on whichever
// default-export shape TS picks up.
const helmet = helmetPkg as unknown as (options?: any) => express.RequestHandler;

const app = express();

app.set("trust proxy", 1);
app.use(helmet());
app.use(globalRateLimit);
app.use(
    cors({
        origin: [env.ACCOUNTS_URL, env.CONSOLE_URL, env.OAUTH_URL, env.ADMIN_URL],
        credentials: true,
        // Ticket SEC-021 (21b) — the CSRF token value is carried in a response header (not read
        // from the cookie directly, since the cookie is set on the API's own origin and is
        // unreadable via document.cookie from a cross-origin frontend page). CORS hides all
        // custom response headers from JS by default unless explicitly exposed here.
        exposedHeaders: ["x-csrf-token"],
    })
);

app.use(express.json());
// Express 5 leaves req.body undefined when a request has no parseable body (Express 4 gave {}).
// Controllers destructure req.body, so a body-less POST threw a TypeError and surfaced as a 500
// (found by the ZAP API scan). Default to {} so those requests reach validation and get a 4xx.
// Route-level parsers (e.g. the token endpoint's urlencoded parser) still run afterwards.
app.use((req, _res, next) => {
    if (req.body === undefined) req.body = {};
    next();
});
app.use(cookieParser());
app.use(metricsMiddleware);
app.use(verifyOrigin);
app.use(verifyCsrfToken);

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
// Finding SESSION-02 (part 2) / Ticket SEC-046 — mounted before internalAdminRoutes so these
// (mostly unauthenticated) auth-alias routes are never reached through that router's blanket
// `authenticate + requireInternalAdmin` gate.
app.use("/internal-admin/auth", adminAuthRoutes);
app.use("/internal-admin", internalAdminRoutes);
app.use("/workspaces", workspaceRoutes);
app.use("/plans", plansRoutes);

app.use(errorMiddleware);

async function start() {
    try {
        await prisma.$connect();
        console.log("Postgres: connected");

        await redis.ping();
        console.log("Redis: connected");

        app.listen(env.PORT, "0.0.0.0", async () => {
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

        const loggableKeys = activeKeys.filter((key: any) => key.oauthClient.application.name !== "system");
        const clientCount = new Set(loggableKeys.map((key: any) => key.oauthClient.id)).size;

        console.log(`✅ Key Store active. ${loggableKeys.length} active key(s) across ${clientCount} client(s):`);
        console.table(
            loggableKeys.map((key: any) => ({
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
