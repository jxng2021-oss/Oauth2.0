import { prisma } from "../lib/prisma.js";
import type {
    AuditAction,
    AuditCategory,
    AuditSeverity,
    AuditStatus,
    AuditResourceType,
} from "../generated/prisma/enums.js";

export interface AuditLogFilters {
    actorId?: string;
    clientId?: string;
    // Aggregates across every OAuth client belonging to one Application (a console action
    // sets applicationId directly; a runtime/OAuth action sets oauthClientId, joined here to
    // its owning application) — used by the per-application Audit Logs page now that an app
    // can have multiple clients.
    applicationId?: string;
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
    // Free-text match across actor email/username, the application's name, and the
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
    application: {
        select: { name: true },
    },
    oauthClient: {
        select: { id: true, name: true, platform: true },
    },
};

type LogWithJoins = {
    resourceType: AuditResourceType | null;
    resourceId: string | null;
    application: { name: string } | null;
    oauthClient: { id: string; name: string; platform: string } | null;
};

// Resolves a human-readable resourceName for entries whose resource isn't the application or
// OAuth client itself (which are already joined above) — a webhook, API key, or signing key,
// looked up in one batched query per type rather than N+1 per row. Without this, entries for
// those resource types would only ever show a raw UUID.
async function withResourceNames<T extends LogWithJoins>(logs: T[]): Promise<(T & { resourceName: string | null })[]> {
    const webhookIds = logs.filter((l) => l.resourceType === "WEBHOOK" && l.resourceId).map((l) => l.resourceId!);
    const apiKeyIds = logs.filter((l) => l.resourceType === "API_KEY" && l.resourceId).map((l) => l.resourceId!);
    const signingKeyIds = logs
        .filter((l) => l.resourceType === "SIGNING_KEY" && l.resourceId)
        .map((l) => l.resourceId!);

    const [webhooks, apiKeys, signingKeys] = await Promise.all([
        webhookIds.length
            ? prisma.webhookSubscription.findMany({
                  where: { id: { in: webhookIds } },
                  select: { id: true, name: true },
              })
            : [],
        apiKeyIds.length
            ? prisma.apiKey.findMany({ where: { id: { in: apiKeyIds } }, select: { id: true, name: true } })
            : [],
        signingKeyIds.length
            ? prisma.signingKey.findMany({ where: { id: { in: signingKeyIds } }, select: { id: true, kid: true } })
            : [],
    ]);

    const nameById = new Map<string, string>();
    webhooks.forEach((w) => nameById.set(w.id, w.name));
    apiKeys.forEach((k) => nameById.set(k.id, k.name));
    signingKeys.forEach((k) => nameById.set(k.id, k.kid));

    return logs.map((log) => ({
        ...log,
        resourceName:
            log.resourceType === "APPLICATION"
                ? (log.application?.name ?? null)
                : log.resourceType === "OAUTH_CLIENT"
                  ? (log.oauthClient?.name ?? null)
                  : log.resourceId
                    ? (nameById.get(log.resourceId) ?? null)
                    : null,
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
        applicationId?: string;
        oauthClientId?: string;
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
        if (data.applicationId !== undefined && data.applicationId !== null)
            createData.applicationId = data.applicationId;
        if (data.oauthClientId !== undefined && data.oauthClientId !== null)
            createData.oauthClientId = data.oauthClientId;
        if (data.resourceType !== undefined) createData.resourceType = data.resourceType;
        if (data.resourceId !== undefined) createData.resourceId = data.resourceId;
        if (data.correlationId !== undefined) createData.correlationId = data.correlationId;
        if (data.ip !== undefined) createData.ip = data.ip;
        if (data.userAgent !== undefined) createData.userAgent = data.userAgent;
        if (data.metadata !== undefined) createData.metadata = data.metadata;

        // workspaceId is only ever explicit for actions with no application/oauthClient to
        // derive it from (webhooks, API keys) — anything with one gets it looked up
        // automatically, since that's the source of truth and callers shouldn't have to pass both.
        let workspaceId = data.workspaceId;
        if (!workspaceId && data.applicationId) {
            const application = await prisma.application.findUnique({
                where: { id: data.applicationId },
                select: { workspaceId: true },
            });
            workspaceId = application?.workspaceId;
        }
        if (!workspaceId && data.oauthClientId) {
            const oauthClient = await prisma.oAuthClient.findUnique({
                where: { id: data.oauthClientId },
                select: { application: { select: { workspaceId: true } } },
            });
            workspaceId = oauthClient?.application.workspaceId;
        }
        if (workspaceId) createData.workspaceId = workspaceId;

        return prisma.auditLog.create({ data: createData });
    },

    async findMany(actorId: string, filters: AuditLogFilters, workspaceId?: string) {
        const userOAuthClients = await prisma.oAuthClient.findMany({
            where: { application: { ownerId: actorId, ...(workspaceId && { workspaceId }) } },
            select: { id: true, applicationId: true },
        });

        const oauthClientIds = userOAuthClients.map((c) => c.id);
        const applicationIds = userOAuthClients.map((c) => c.applicationId);

        // Self/target-user actions only count toward this workspace's view if they're either
        // genuinely workspace-agnostic (workspaceId null — e.g. plain console login) or tied
        // to the active workspace. Without this, "actorId" alone matched almost every event
        // (including client-management ones, which also set actorId), so every workspace's
        // audit log ended up showing identical results regardless of scoping the client ids.
        const selfActionWorkspaceFilter = workspaceId ? { OR: [{ workspaceId: null }, { workspaceId }] } : {};

        const logs = await prisma.auditLog.findMany({
            where: {
                AND: [
                    {
                        OR: [
                            { AND: [{ actorId }, selfActionWorkspaceFilter] }, // User's own actions
                            { AND: [{ targetUserId: actorId }, selfActionWorkspaceFilter] }, // Actions that affected this user
                            { oauthClientId: { in: oauthClientIds } }, // Runtime actions on user's OAuth clients
                            { applicationId: { in: applicationIds } }, // Console actions on user's applications
                        ],
                    },
                    ...(filters.search
                        ? [
                              {
                                  OR: [
                                      { actor: { email: { contains: filters.search, mode: "insensitive" as const } } },
                                      {
                                          actor: {
                                              username: { contains: filters.search, mode: "insensitive" as const },
                                          },
                                      },
                                      {
                                          application: {
                                              name: { contains: filters.search, mode: "insensitive" as const },
                                          },
                                      },
                                      {
                                          oauthClient: {
                                              application: {
                                                  name: { contains: filters.search, mode: "insensitive" as const },
                                              },
                                          },
                                      },
                                      { resourceId: { contains: filters.search, mode: "insensitive" as const } },
                                  ],
                              },
                          ]
                        : []),
                ],
                ...(filters.actorId && { actorId: filters.actorId }),
                ...(filters.clientId && { oauthClientId: filters.clientId }),
                ...(filters.applicationId && {
                    OR: [
                        { applicationId: filters.applicationId },
                        { oauthClient: { applicationId: filters.applicationId } },
                    ],
                }),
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

    // Events for one of the caller's own OAuth clients over the last 30 days, grouped into
    // "flows" by correlationId so a dev can see everything one OAuth grant did (e.g.
    // authorize -> consent -> token) instead of a flat unrelated list. Events with no
    // correlationId (older rows, or actions not part of an OAuth grant) become their
    // own single-event flow keyed by the log's own id. Scoped to category=ACCOUNT
    // (actual OAuth/runtime traffic through the client) — CONSOLE actions like
    // APPLICATION_CREATED/UPDATED also carry this reference but are console management
    // events, not usage of the client, so they're excluded here too.
    async getClientEvents(ownerId: string, oauthClientId: string) {
        const client = await prisma.oAuthClient.findFirst({
            where: { id: oauthClientId, application: { ownerId } },
            select: { id: true, application: { select: { name: true } } },
        });

        if (!client) return null;

        const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const logs = await prisma.auditLog.findMany({
            where: { oauthClientId, category: "ACCOUNT", createdAt: { gte: since } },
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

        return { clientName: client.application.name, flows };
    },

    // Derived entirely from audit_logs + existing tables — no separate usage-tracking
    // infrastructure exists yet, so this is a simple v1 built on what's already logged.
    // Pass oauthClientId to narrow down to one specific OAuth client, or applicationId to
    // aggregate across every client belonging to one application (used by the per-app
    // Usage & Analytics tab) — otherwise defaults to the caller's whole workspace.
    async getUsageSummary(ownerId: string, workspaceId?: string, oauthClientId?: string, applicationId?: string) {
        const clients = await prisma.oAuthClient.findMany({
            where: {
                application: {
                    ownerId,
                    name: { not: "system" },
                    ...(workspaceId && { workspaceId }),
                },
                ...(oauthClientId && { id: oauthClientId }),
                ...(applicationId && { applicationId }),
            },
            select: { id: true, application: { select: { name: true, isActive: true } } },
        });

        const clientIds = clients.map((c) => c.id);
        const activeClients = clients.filter((c) => c.application.isActive).length;
        const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const [tokensIssued30d, consentsGranted30d, activeWebhooks, dailyTokenIssuance, accountLogs] =
            await Promise.all([
                prisma.auditLog.count({
                    where: { action: "TOKEN_ISSUED", oauthClientId: { in: clientIds }, createdAt: { gte: since } },
                }),
                prisma.auditLog.count({
                    where: { action: "CONSENT_GRANTED", oauthClientId: { in: clientIds }, createdAt: { gte: since } },
                }),
                prisma.webhookSubscription.count({ where: { oauthClientId: { in: clientIds }, isActive: true } }),
                prisma.$queryRaw<{ day: Date; count: bigint }[]>`
                SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS count
                FROM audit_logs
                WHERE action = 'TOKEN_ISSUED' AND oauth_client_id = ANY(${clientIds}::text[]) AND "createdAt" >= ${since}
                GROUP BY day
                ORDER BY day ASC
            `,
                // category=ACCOUNT only — excludes console management actions on the application
                // (APPLICATION_CREATED/UPDATED/etc.) which aren't usage of the client, just config changes.
                // Grouped in JS (not a DB groupBy) so each flow (correlationId) becomes its own
                // row, matching how getClientEvents splits flows — a null correlationId falls
                // back to the log's own id, same as there, so it stays its own row too.
                prisma.auditLog.findMany({
                    where: { oauthClientId: { in: clientIds }, category: "ACCOUNT", createdAt: { gte: since } },
                    select: { id: true, oauthClientId: true, correlationId: true, createdAt: true },
                }),
            ]);

        const clientNameById = new Map(clients.map((c) => [c.id, c.application.name]));

        const flowGroups = new Map<
            string,
            { clientId: string; correlationId: string; count: number; startedAt: Date }
        >();

        for (const log of accountLogs) {
            if (!log.oauthClientId) continue;
            const correlationId = log.correlationId ?? log.id;
            const key = `${log.oauthClientId}::${correlationId}`;
            const existing = flowGroups.get(key);
            if (existing) {
                existing.count += 1;
                if (log.createdAt < existing.startedAt) existing.startedAt = log.createdAt;
            } else {
                flowGroups.set(key, { clientId: log.oauthClientId, correlationId, count: 1, startedAt: log.createdAt });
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
                .sort(
                    (a, b) =>
                        a.clientName.localeCompare(b.clientName) ||
                        new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
                ),
        };
    },
};
