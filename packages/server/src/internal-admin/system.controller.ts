import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { metricsService } from "../metrics/metrics.service.js";

const TREND_DAYS = 14;

// UTC-midnight day buckets for the last TREND_DAYS days, oldest first — shared by every
// series below so they all bucket against the exact same day boundaries. UTC throughout: the
// buckets used to start at the server's local midnight but were keyed by UTC date (dayKey), so
// on any server east of UTC today's events matched no bucket and every day was shifted.
function dayBuckets(days: number): Date[] {
    return Array.from({ length: days }, (_, i) => {
        const d = new Date();
        d.setUTCHours(0, 0, 0, 0);
        d.setUTCDate(d.getUTCDate() - (days - 1 - i));
        return d;
    });
}

function dayKey(d: Date): string {
    return d.toISOString().slice(0, 10);
}

function bucketByDay(buckets: Date[], timestamps: Date[]): number[] {
    const counts = new Map(buckets.map((d) => [dayKey(d), 0]));
    for (const ts of timestamps) {
        const key = dayKey(new Date(ts));
        if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return buckets.map((d) => counts.get(dayKey(d)) ?? 0);
}

export const internalAdminSystemController = {
    async getDashboardStats(req: Request, res: Response, next: NextFunction) {
        try {
            const [totalUsers, activeUsers, totalApplications, totalOAuthClients, totalTokens, totalAuditLogs] =
                await Promise.all([
                    prisma.user.count(),
                    prisma.user.count({ where: { isActive: true } }),
                    prisma.application.count(),
                    prisma.oAuthClient.count(),
                    prisma.accessToken.count(),
                    prisma.auditLog.count(),
                ]);

            res.json({
                users: { total: totalUsers, active: activeUsers },
                applications: totalApplications,
                oauthClients: totalOAuthClients,
                tokens: totalTokens,
                auditLogs: totalAuditLogs,
                metrics: metricsService.getMetrics(),
            });
        } catch (err) {
            next(err);
        }
    },

    // A brief, dashboard-sized growth preview (last 14 days) — not the full /analytics page,
    // just enough for a glance. Bucketed in JS rather than a SQL date_trunc query since the
    // volumes here are small and it keeps this readable/portable across environments.
    async getDashboardTrends(req: Request, res: Response, next: NextFunction) {
        try {
            const buckets = dayBuckets(TREND_DAYS);
            const since = buckets[0];

            const [users, logins, applications] = await Promise.all([
                prisma.user.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
                prisma.auditLog.findMany({
                    where: { action: "LOGIN", createdAt: { gte: since } },
                    select: { createdAt: true },
                }),
                prisma.application.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
            ]);

            res.json({
                days: buckets.map(dayKey),
                signups: bucketByDay(
                    buckets,
                    users.map((u) => u.createdAt)
                ),
                logins: bucketByDay(
                    buckets,
                    logins.map((l) => l.createdAt)
                ),
                newApplications: bucketByDay(
                    buckets,
                    applications.map((a) => a.createdAt)
                ),
            });
        } catch (err) {
            next(err);
        }
    },

    async getAnalytics(req: Request, res: Response, next: NextFunction) {
        try {
            const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

            const [signupsLast30d, loginsLast30d, activeApplications, activeOAuthClients] = await Promise.all([
                prisma.user.count({ where: { createdAt: { gte: since30d } } }),
                prisma.auditLog.count({ where: { action: "LOGIN", createdAt: { gte: since30d } } }),
                prisma.application.count({ where: { isActive: true } }),
                prisma.oAuthClient.count({ where: { enabled: true } }),
            ]);

            res.json({
                signupsLast30d,
                loginsLast30d,
                activeApplications,
                activeOAuthClients,
                metrics: metricsService.getMetrics(),
            });
        } catch (err) {
            next(err);
        }
    },

    // No dedicated job-queue infrastructure exists in this codebase — the only background job
    // today is the setInterval-based client-retention purge. This is a lightweight status view
    // over it rather than a full job-queue dashboard.
    async getBackgroundJobs(req: Request, res: Response, next: NextFunction) {
        try {
            res.json({
                jobs: [
                    {
                        name: "client-retention-purge",
                        description: "Permanently purges applications deactivated more than 30 days ago",
                        schedule: "Every 24 hours (in-process interval)",
                    },
                ],
            });
        } catch (err) {
            next(err);
        }
    },

    async getSystemHealth(req: Request, res: Response, next: NextFunction) {
        try {
            const [dbOk, redisOk] = await Promise.all([
                prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
                redis
                    .ping()
                    .then(() => true)
                    .catch(() => false),
            ]);

            const activeKeyCount = await prisma.signingKey.count({ where: { isActive: true } });

            res.json({
                database: dbOk ? "healthy" : "unreachable",
                redis: redisOk ? "healthy" : "unreachable",
                activeSigningKeys: activeKeyCount,
                checkedAt: new Date().toISOString(),
            });
        } catch (err) {
            next(err);
        }
    },

    // No mutable SystemSettings model exists yet — read-only view over server config that's
    // safe to surface (no secrets). Persisted, editable settings are a future addition.
    async getSettings(req: Request, res: Response, next: NextFunction) {
        try {
            res.json({
                environment: process.env.NODE_ENV ?? "development",
                note: "Editable system settings are not yet implemented — this is a read-only snapshot.",
            });
        } catch (err) {
            next(err);
        }
    },
};
