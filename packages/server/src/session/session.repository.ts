import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import { metricsService } from "../metrics/metrics.service.js";
import type { UserSession } from "../generated/prisma/client.js";

// Finding SESSION-04 / Ticket SEC-050 — only a SHA-256 hash of the session token is stored,
// directly mirroring the already-correct SsoSession.browserToken pattern. Every method that
// accepts a raw session-token cookie value resolves it via resolveByRawToken below: hash first
// (the fast path once the transition window completes), falling back to a direct raw-value
// lookup so a legacy session (issued before this ticket shipped, still holding its raw value in
// the DB) keeps authenticating correctly until its own unrelated 7-day expiry ages it out
// naturally. Deliberately no backfill migration touches existing rows in place — the ticket's
// own chosen rollout avoids a synchronized big-bang migration in favor of natural aging-out (see
// the ticket's "Migration requirements" for the full reasoning).
function hashToken(raw: string): string {
    return crypto.createHash("sha256").update(raw).digest("hex");
}

async function resolveByRawToken(rawToken: string): Promise<UserSession | null> {

    const byHash = await prisma.userSession.findUnique({ where: { sessionToken: hashToken(rawToken) } });

    if (byHash) {
        metricsService.incrementSessionTokenLookup("hashed");
        return byHash;
    }

    const byRaw = await prisma.userSession.findUnique({ where: { sessionToken: rawToken } });

    if (byRaw) {
        metricsService.incrementSessionTokenLookup("legacy");
    }

    return byRaw;
}

export const sessionRepository = {

    async create(data: {
        userId: string;
        sessionToken: string; // raw value — hashed before storage, see hashToken above
        ipAddress?: string;
        userAgent?: string;
        deviceInfo?: string;
        expiresAt: Date;
    }): Promise<UserSession> {
        return prisma.userSession.create({
            data: {
                ...data,
                sessionToken: hashToken(data.sessionToken),
                lastActiveAt: new Date(),
            },
        });
    },

    // Looked up by the row's own `id` (from a sessions-list UI, e.g. "revoke this one"), not by
    // the session_token cookie value — `id` was never a secret and needs no hashing, unrelated
    // to this ticket's scope.
    async findByToken(sessionToken: string): Promise<UserSession | null> {

        return prisma.userSession.findUnique({
            where: { id: sessionToken },
            include: { user: true },
        });
    },

    async findAllByUser(userId: string): Promise<UserSession[]> {

        return prisma.userSession.findMany({
            where: {
                userId,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
            distinct: ["userAgent", "ipAddress"], // ← Returns unique combinations
            orderBy: { lastActiveAt: "desc" },
        });
    },

    async updateLastActive(sessionToken: string): Promise<void> {

        const session = await resolveByRawToken(sessionToken);
        if (!session) return;

        await prisma.userSession.update({
            where: { id: session.id },
            data: { lastActiveAt: new Date() },
        });
    },

    async revokeAllExcept(userId: string, sessionToken: string): Promise<void> {

        const current = await resolveByRawToken(sessionToken);

        await prisma.userSession.updateMany({
            where: {
                userId,
                ...(current ? { id: { not: current.id } } : {}),
                revokedAt: null,
            },
            data: { revokedAt: new Date() },
        });
    },

    // Looked up by the row's own `id`, same as findByToken above — unrelated to this ticket.
    async revoke(sessionToken: string): Promise<void> {

        await prisma.userSession.update({
            where: { id: sessionToken },
            data: { revokedAt: new Date() },
        });
    },

    // Unlike revoke() above, this looks up by the actual session_token cookie
    // value (not the row id) - used for revoking the caller's own session on logout.
    async revokeByToken(sessionToken: string): Promise<void> {

        const session = await resolveByRawToken(sessionToken);
        if (!session) return;

        await prisma.userSession.updateMany({
            where: { id: session.id, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    },

    async revokeAllUserSessions(userId: string): Promise<number> {

        const result = await prisma.userSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });

        return result.count;
    },

    async cleanupExpired(): Promise<void> {

        await prisma.userSession.deleteMany({
            where: { expiresAt: { lt: new Date() } },
        });
    },

    // Exposed so session.service.ts's validateSession (the hot path — every authenticated
    // request) and getUserSessions' "isCurrent" comparison go through the same hash-then-
    // legacy-fallback resolution instead of duplicating it.
    resolveByRawToken,
};
