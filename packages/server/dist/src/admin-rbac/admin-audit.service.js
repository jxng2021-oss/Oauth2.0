import { prisma } from "../lib/prisma.js";
// Audit trail for the internal Admin application only (instructions.md Phase 1) — deliberately
// separate from the developer/account-facing auditService, since this is a completely separate
// authorization domain.
export const adminAuditService = {
    async logAdminEvent(params) {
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
                metadata: params.metadata,
            },
        });
    },
};
