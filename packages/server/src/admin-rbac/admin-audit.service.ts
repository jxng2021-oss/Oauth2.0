import { prisma } from "../lib/prisma.js";
import type { AdminAuditEvent, AdminAuditOutcome } from "../generated/prisma/client.js";

export interface LogAdminEventParams {
    event: AdminAuditEvent;
    outcome?: AdminAuditOutcome;
    actorId?: string | null;
    targetUserId?: string | null;
    targetResourceType?: string | null;
    targetResourceId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    metadata?: Record<string, unknown>;
}

// Audit trail for the internal Admin application only (instructions.md Phase 1) — deliberately
// separate from the developer/account-facing auditService, since this is a completely separate
// authorization domain.
export const adminAuditService = {

    async logAdminEvent(params: LogAdminEventParams): Promise<void> {
        await prisma.adminAuditLog.create({
            data: {
                event: params.event,
                outcome: params.outcome ?? "SUCCESS",
                actorId: params.actorId ?? undefined,
                targetUserId: params.targetUserId ?? undefined,
                targetResourceType: params.targetResourceType ?? undefined,
                targetResourceId: params.targetResourceId ?? undefined,
                ip: params.ip ?? undefined,
                userAgent: params.userAgent ?? undefined,
                metadata: params.metadata as never,
            },
        });
    },
};
