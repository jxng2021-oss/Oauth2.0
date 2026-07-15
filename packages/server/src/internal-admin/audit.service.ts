import { prisma } from "../lib/prisma.js";
import type { AuditAction } from "../generated/prisma/client.js";

// Security-relevant AuditActions, surfaced as a filtered feed for the Admin app's "Security
// Events" page — the underlying AuditLog table isn't security-specific, so this is a view over
// it rather than a separate model.
const SECURITY_EVENT_ACTIONS: AuditAction[] = [
    "FAILED_LOGIN",
    "TOKEN_REUSE_DETECTED",
    "ACCOUNT_LOCKED",
    "ACCOUNT_UNLOCKED",
    "RATE_LIMIT_EXCEEDED",
    "MFA_FAILED",
    "PASSWORD_RESET_REQUESTED",
];

export const internalAdminAuditService = {

    async listAuditLogs({ page, limit }: { page: number; limit: number }) {

        const [logs, total] = await Promise.all([
            prisma.auditLog.findMany({
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                include: {
                    actor: { select: { id: true, email: true } },
                    targetUser: { select: { id: true, email: true } },
                },
            }),
            prisma.auditLog.count(),
        ]);

        return { logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    },

    async listSecurityEvents({ page, limit }: { page: number; limit: number }) {

        const where = { action: { in: SECURITY_EVENT_ACTIONS } };

        const [logs, total] = await Promise.all([
            prisma.auditLog.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                include: { actor: { select: { id: true, email: true } } },
            }),
            prisma.auditLog.count({ where }),
        ]);

        return { events: logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    },

    // The internal Admin application's own activity log — who did what to the platform.
    async listAdminAuditLogs({ page, limit }: { page: number; limit: number }) {

        const [logs, total] = await Promise.all([
            prisma.adminAuditLog.findMany({
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                include: {
                    actor: { select: { id: true, email: true } },
                    targetUser: { select: { id: true, email: true } },
                },
            }),
            prisma.adminAuditLog.count(),
        ]);

        return { logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    },
};
