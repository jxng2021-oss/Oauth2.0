import { prisma } from "../lib/prisma";
import type { AuditAction, AuditCategory, AuditSeverity, AuditStatus, AuditResourceType } from "../generated/prisma/enums";

export interface AuditLogFilters {
    actorId?: string;
    clientId?: string;
    action?: AuditAction;
    status?: AuditStatus;
    category?: AuditCategory;
    severity?: AuditSeverity;
    resourceType?: AuditResourceType;
    correlationId?: string;
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
    // Free-text match across actor email/username, the client's name, and the
    // raw resourceId — covers "resource name, client ID, user email" from the
    // console's search bar without a dedicated search index.
    search?: string;
}

const includeRelations = {
    actor: {
        select: { email: true, username: true },
    },
    targetUser: {
        select: { email: true, username: true },
    },
    client: {
        select: { name: true, id: true },
    },
};

// Resolves a human-readable resourceName for entries whose resource isn't a
// Client (which is already joined above) — a webhook, API key, or signing key,
// looked up in one batched query per type rather than N+1 per row. Without this,
// entries for those resource types would only ever show a raw UUID.
async function withResourceNames<T extends { resourceType: AuditResourceType | null; resourceId: string | null; client: { name: string } | null }>(
    logs: T[]
): Promise<(T & { resourceName: string | null })[]> {

    const webhookIds = logs.filter((l) => l.resourceType === "WEBHOOK" && l.resourceId).map((l) => l.resourceId!);
    const apiKeyIds = logs.filter((l) => l.resourceType === "API_KEY" && l.resourceId).map((l) => l.resourceId!);
    const signingKeyIds = logs.filter((l) => l.resourceType === "SIGNING_KEY" && l.resourceId).map((l) => l.resourceId!);

    const [webhooks, apiKeys, signingKeys] = await Promise.all([
        webhookIds.length ? prisma.webhookSubscription.findMany({ where: { id: { in: webhookIds } }, select: { id: true, name: true } }) : [],
        apiKeyIds.length ? prisma.apiKey.findMany({ where: { id: { in: apiKeyIds } }, select: { id: true, name: true } }) : [],
        signingKeyIds.length ? prisma.signingKey.findMany({ where: { id: { in: signingKeyIds } }, select: { id: true, kid: true } }) : [],
    ]);

    const nameById = new Map<string, string>();
    webhooks.forEach((w) => nameById.set(w.id, w.name));
    apiKeys.forEach((k) => nameById.set(k.id, k.name));
    signingKeys.forEach((k) => nameById.set(k.id, k.kid));

    return logs.map((log) => ({
        ...log,
        resourceName: log.resourceType === "CLIENT"
            ? (log.client?.name ?? null)
            : (log.resourceId ? (nameById.get(log.resourceId) ?? null) : null),
    }));
}

export const auditRepository = {

    async create(data: {
        category: AuditCategory;
        severity: AuditSeverity;
        action: AuditAction;
        status: AuditStatus;
        actorId?: string;
        targetUserId?: string;
        clientId?: string;
        workspaceId?: string;
        resourceType?: AuditResourceType;
        resourceId?: string;
        correlationId?: string;
        ip?: string;
        userAgent?: string;
        metadata?: Record<string, unknown>;
    }) {

        const createData: any = {
            category: data.category,
            severity: data.severity,
            action: data.action,
            status: data.status,
        };

        if (data.actorId !== undefined && data.actorId !== null) createData.actorId = data.actorId;
        if (data.targetUserId !== undefined && data.targetUserId !== null) createData.targetUserId = data.targetUserId;
        if (data.clientId !== undefined && data.clientId !== null) createData.clientId = data.clientId;
        if (data.resourceType !== undefined) createData.resourceType = data.resourceType;
        if (data.resourceId !== undefined) createData.resourceId = data.resourceId;
        if (data.correlationId !== undefined) createData.correlationId = data.correlationId;
        if (data.ip !== undefined) createData.ip = data.ip;
        if (data.userAgent !== undefined) createData.userAgent = data.userAgent;
        if (data.metadata !== undefined) createData.metadata = data.metadata;

        // workspaceId is only ever explicit for actions with no clientId to derive it from
        // (webhooks, API keys) — anything with a clientId gets it looked up automatically,
        // since that's the source of truth and callers shouldn't have to pass both.
        let workspaceId = data.workspaceId;
        if (!workspaceId && data.clientId) {
            const client = await prisma.client.findUnique({ where: { id: data.clientId }, select: { workspaceId: true } });
            workspaceId = client?.workspaceId;
        }
        if (workspaceId) createData.workspaceId = workspaceId;

        return prisma.auditLog.create({ data: createData });
    },

    async findMany(actorId: string, filters: AuditLogFilters, workspaceId?: string) {

        const userClients = await prisma.client.findMany({
            where: { ownerId: actorId, ...(workspaceId && { workspaceId }) },
            select: { id: true }
        });

        const clientIds = userClients.map(c => c.id);

        // Self/target-user actions only count toward this workspace's view if they're either
        // genuinely workspace-agnostic (workspaceId null — e.g. plain console login) or tied
        // to the active workspace. Without this, "actorId" alone matched almost every event
        // (including client-management ones, which also set actorId), so every workspace's
        // audit log ended up showing identical results regardless of scoping the clientIds.
        const selfActionWorkspaceFilter = workspaceId ? { OR: [{ workspaceId: null }, { workspaceId }] } : {};

        const logs = await prisma.auditLog.findMany({
            where: {
                AND: [
                    {
                        OR: [
                            { AND: [{ actorId }, selfActionWorkspaceFilter] },  // User's own actions
                            { AND: [{ targetUserId: actorId }, selfActionWorkspaceFilter] },  // Actions that affected this user
                            { clientId: { in: clientIds } }  // Actions on user's clients
                        ],
                    },
                    ...(filters.search ? [{
                        OR: [
                            { actor: { email: { contains: filters.search, mode: "insensitive" as const } } },
                            { actor: { username: { contains: filters.search, mode: "insensitive" as const } } },
                            { client: { name: { contains: filters.search, mode: "insensitive" as const } } },
                            { resourceId: { contains: filters.search, mode: "insensitive" as const } },
                        ],
                    }] : []),
                ],
                ...(filters.actorId && { actorId: filters.actorId }),
                ...(filters.clientId && { clientId: filters.clientId }),
                ...(filters.action && { action: filters.action }),
                ...(filters.status && { status: filters.status }),
                ...(filters.category && { category: filters.category }),
                ...(filters.severity && { severity: filters.severity }),
                ...(filters.resourceType && { resourceType: filters.resourceType }),
                ...(filters.correlationId && { correlationId: filters.correlationId }),
                ...(filters.from || filters.to
                ? {
                    createdAt: {
                        ...(filters.from && { gte: filters.from }),
                        ...(filters.to && { lte: filters.to }),
                    },
                    }
                : {}),
            },
            orderBy: { createdAt: "desc" },
            take: filters.limit ?? 50,
            skip: filters.offset ?? 0,
            include: includeRelations,
        });

        return withResourceNames(logs);
    },

    async findByCorrelationId(correlationId: string) {

        return prisma.auditLog.findMany({
            where: { correlationId },
            orderBy: { createdAt: "asc" },
            include: includeRelations,
        });
    },

    async countByAction() {

        return prisma.auditLog.groupBy({
            by: ["action"],
            _count: { action: true },
        });
    },

    async findToday() {

        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        return prisma.auditLog.findMany({
            where: { createdAt: { gte: startOfDay } },
            orderBy: { createdAt: "desc" },
            include: includeRelations,
        });
    },

    // Events for one of the caller's own clients over the last 30 days, grouped into
    // "flows" by correlationId so a dev can see everything one OAuth grant did (e.g.
    // authorize -> consent -> token) instead of a flat unrelated list. Events with no
    // correlationId (older rows, or actions not part of an OAuth grant) become their
    // own single-event flow keyed by the log's own id. Scoped to category=ACCOUNT
    // (actual OAuth/runtime traffic through the client) — CONSOLE actions like
    // CLIENT_CREATED/UPDATED also carry this clientId but are console management
    // events on the client, not usage of it, so they're excluded here too.
    async getClientEvents(ownerId: string, clientId: string) {

        const client = await prisma.client.findFirst({
            where: { id: clientId, ownerId },
            select: { id: true, name: true },
        });

        if (!client) return null;

        const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const logs = await prisma.auditLog.findMany({
            where: { clientId, category: "ACCOUNT", createdAt: { gte: since } },
            orderBy: { createdAt: "asc" },
            include: includeRelations,
        });

        const withNames = await withResourceNames(logs);

        const groups = new Map<string, typeof withNames>();

        for (const log of withNames) {
            const key = log.correlationId ?? log.id;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(log);
        }

        // Oldest flow first, oldest event within a flow first — matches chronological
        // top-to-bottom reading order throughout.
        const flows = Array.from(groups.entries())
            .map(([correlationId, events]) => ({
                correlationId,
                startedAt: events[0].createdAt,
                events,
            }))
            .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());

        return { clientName: client.name, flows };
    },

    // Derived entirely from audit_logs + existing tables — no separate usage-tracking
    // infrastructure exists yet, so this is a simple v1 built on what's already logged.
    // Pass clientId to narrow the whole summary down to one application instead of the
    // caller's whole workspace (used by the per-app Usage & Analytics tab).
    async getUsageSummary(ownerId: string, workspaceId?: string, clientId?: string) {

        const clients = await prisma.client.findMany({
            where: {
                ownerId,
                name: { not: "system" },
                ...(workspaceId && { workspaceId }),
                ...(clientId && { id: clientId }),
            },
            select: { id: true, name: true, isActive: true },
        });

        const clientIds = clients.map((c) => c.id);
        const activeClients = clients.filter((c) => c.isActive).length;
        const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const [tokensIssued30d, consentsGranted30d, activeWebhooks, dailyTokenIssuance, accountLogs] = await Promise.all([
            prisma.auditLog.count({
                where: { action: "TOKEN_ISSUED", clientId: { in: clientIds }, createdAt: { gte: since } },
            }),
            prisma.auditLog.count({
                where: { action: "CONSENT_GRANTED", clientId: { in: clientIds }, createdAt: { gte: since } },
            }),
            prisma.webhookSubscription.count({ where: { clientId: { in: clientIds }, isActive: true } }),
            prisma.$queryRaw<{ day: Date; count: bigint }[]>`
                SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS count
                FROM audit_logs
                WHERE action = 'TOKEN_ISSUED' AND client_id = ANY(${clientIds}::uuid[]) AND "createdAt" >= ${since}
                GROUP BY day
                ORDER BY day ASC
            `,
            // category=ACCOUNT only — excludes console management actions on the client
            // (CLIENT_CREATED/UPDATED/etc.) which aren't usage of the client, just config changes.
            // Grouped in JS (not a DB groupBy) so each flow (correlationId) becomes its own
            // row, matching how getClientEvents splits flows — a null correlationId falls
            // back to the log's own id, same as there, so it stays its own row too.
            prisma.auditLog.findMany({
                where: { clientId: { in: clientIds }, category: "ACCOUNT", createdAt: { gte: since } },
                select: { id: true, clientId: true, correlationId: true, createdAt: true },
            }),
        ]);

        const clientNameById = new Map(clients.map((c) => [c.id, c.name]));

        const flowGroups = new Map<string, { clientId: string; correlationId: string; count: number; startedAt: Date }>();

        for (const log of accountLogs) {
            if (!log.clientId) continue;
            const correlationId = log.correlationId ?? log.id;
            const key = `${log.clientId}::${correlationId}`;
            const existing = flowGroups.get(key);
            if (existing) {
                existing.count += 1;
                if (log.createdAt < existing.startedAt) existing.startedAt = log.createdAt;
            } else {
                flowGroups.set(key, { clientId: log.clientId, correlationId, count: 1, startedAt: log.createdAt });
            }
        }

        return {
            tokensIssued30d,
            activeClients,
            consentsGranted30d,
            activeWebhooks,
            dailyTokenIssuance: dailyTokenIssuance.map((d) => ({
                date: d.day.toISOString().slice(0, 10),
                count: Number(d.count),
            })),
            eventsByClient: Array.from(flowGroups.values())
                .map((f) => ({
                    clientId: f.clientId,
                    clientName: clientNameById.get(f.clientId) ?? "Unknown",
                    correlationId: f.correlationId,
                    count: f.count,
                    startedAt: f.startedAt.toISOString(),
                }))
                .sort((a, b) => a.clientName.localeCompare(b.clientName) || (new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())),
        };
    },
};
