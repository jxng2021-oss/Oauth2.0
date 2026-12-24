import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Unit coverage for auditRepository against a mocked Prisma client: workspace derivation on
 * create, tenant scoping + filters in findMany, resource-name resolution, per-client flow
 * grouping (getClientEvents) and the usage summary aggregation.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        $queryRaw: vi.fn(),
        auditLog: { create: vi.fn(), findMany: vi.fn(), groupBy: vi.fn(), count: vi.fn() },
        application: { findUnique: vi.fn() },
        oAuthClient: { findUnique: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
        webhookSubscription: { findMany: vi.fn(), count: vi.fn() },
        apiKey: { findMany: vi.fn() },
        signingKey: { findMany: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { auditRepository } from "../audit.repository.js";

const NOW = new Date("2026-06-15T12:00:00Z");
const SINCE_30D = new Date(NOW.getTime() - 30 * 24 * 60 * 60 * 1000);

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    prismaMock.auditLog.create.mockImplementation(async ({ data }: any) => data);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("auditRepository.create", () => {
    const base = { category: "CONSOLE", severity: "INFO", action: "APPLICATION_UPDATED", status: "SUCCESS" } as const;

    it("writes only the defined optional fields", async () => {
        await auditRepository.create({ ...base, actorId: "u-1", ip: "1.2.3.4", metadata: { a: 1 } });

        expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
            data: { ...base, actorId: "u-1", ip: "1.2.3.4", metadata: { a: 1 } },
        });
        expect(prismaMock.application.findUnique).not.toHaveBeenCalled();
    });

    it("drops null actor/target/application/client ids rather than writing nulls", async () => {
        await auditRepository.create({
            ...base,
            actorId: null as any,
            targetUserId: null as any,
            applicationId: null as any,
            oauthClientId: null as any,
        });
        expect(prismaMock.auditLog.create).toHaveBeenCalledWith({ data: { ...base } });
    });

    it("copies every supplied field through", async () => {
        await auditRepository.create({
            ...base,
            actorId: "u-1",
            targetUserId: "u-2",
            workspaceId: "ws-9",
            resourceType: "WEBHOOK",
            resourceId: "wh-1",
            correlationId: "corr-1",
            ip: "ip",
            userAgent: "ua",
            metadata: { x: 1 },
        });
        expect(prismaMock.auditLog.create.mock.calls[0][0].data).toEqual({
            ...base,
            actorId: "u-1",
            targetUserId: "u-2",
            workspaceId: "ws-9",
            resourceType: "WEBHOOK",
            resourceId: "wh-1",
            correlationId: "corr-1",
            ip: "ip",
            userAgent: "ua",
            metadata: { x: 1 },
        });
    });

    it("derives workspaceId from the application when not given explicitly", async () => {
        prismaMock.application.findUnique.mockResolvedValue({ workspaceId: "ws-app" });

        await auditRepository.create({ ...base, applicationId: "app-1" });

        expect(prismaMock.application.findUnique).toHaveBeenCalledWith({
            where: { id: "app-1" },
            select: { workspaceId: true },
        });
        expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
            applicationId: "app-1",
            workspaceId: "ws-app",
        });
    });

    it("falls back to the OAuth client's application workspace when the application lookup yields none", async () => {
        prismaMock.application.findUnique.mockResolvedValue(null);
        prismaMock.oAuthClient.findUnique.mockResolvedValue({ application: { workspaceId: "ws-client" } });

        await auditRepository.create({ ...base, applicationId: "gone", oauthClientId: "c-1" });

        expect(prismaMock.oAuthClient.findUnique).toHaveBeenCalledWith({
            where: { id: "c-1" },
            select: { application: { select: { workspaceId: true } } },
        });
        expect(prismaMock.auditLog.create.mock.calls[0][0].data.workspaceId).toBe("ws-client");
    });

    it("an explicit workspaceId wins and skips every lookup", async () => {
        await auditRepository.create({
            ...base,
            workspaceId: "ws-explicit",
            applicationId: "app-1",
            oauthClientId: "c-1",
        });
        expect(prismaMock.application.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.oAuthClient.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.auditLog.create.mock.calls[0][0].data.workspaceId).toBe("ws-explicit");
    });

    it("omits workspaceId when the OAuth client no longer exists", async () => {
        prismaMock.oAuthClient.findUnique.mockResolvedValue(null);
        await auditRepository.create({ ...base, oauthClientId: "c-gone" });
        expect(prismaMock.auditLog.create.mock.calls[0][0].data).not.toHaveProperty("workspaceId");
    });
});

describe("auditRepository.findMany — tenant scoping", () => {
    beforeEach(() => {
        prismaMock.oAuthClient.findMany.mockResolvedValue([
            { id: "c-1", applicationId: "app-1" },
            { id: "c-2", applicationId: "app-1" },
        ]);
        prismaMock.auditLog.findMany.mockResolvedValue([]);
    });

    function whereArg() {
        return prismaMock.auditLog.findMany.mock.calls[0][0].where;
    }

    it("only looks up OAuth clients owned by the caller in the active workspace", async () => {
        await auditRepository.findMany("u-1", {}, "ws-1");
        expect(prismaMock.oAuthClient.findMany).toHaveBeenCalledWith({
            where: { application: { ownerId: "u-1", workspaceId: "ws-1" } },
            select: { id: true, applicationId: true },
        });
    });

    it("restricts results to the caller's own actions, actions on them, or their own clients/applications", async () => {
        await auditRepository.findMany("u-1", {}, "ws-1");

        const scope = whereArg().AND[0].OR;
        const wsFilter = { OR: [{ workspaceId: null }, { workspaceId: "ws-1" }] };
        expect(scope).toEqual([
            { AND: [{ actorId: "u-1" }, wsFilter] },
            { AND: [{ targetUserId: "u-1" }, wsFilter] },
            { oauthClientId: { in: ["c-1", "c-2"] } },
            { applicationId: { in: ["app-1", "app-1"] } },
        ]);
        expect(whereArg().AND).toHaveLength(1);
    });

    it("without a workspace, self actions are not workspace-filtered", async () => {
        await auditRepository.findMany("u-1", {});
        expect(prismaMock.oAuthClient.findMany.mock.calls[0][0].where).toEqual({ application: { ownerId: "u-1" } });
        expect(whereArg().AND[0].OR[0]).toEqual({ AND: [{ actorId: "u-1" }, {}] });
    });

    it("defaults to 50 rows from offset 0, newest first", async () => {
        await auditRepository.findMany("u-1", {});
        const args = prismaMock.auditLog.findMany.mock.calls[0][0];
        expect(args.take).toBe(50);
        expect(args.skip).toBe(0);
        expect(args.orderBy).toEqual({ createdAt: "desc" });
    });

    it("applies every filter, the free-text search, and the date range", async () => {
        const from = new Date("2026-06-01T00:00:00Z");
        const to = new Date("2026-06-10T00:00:00Z");

        await auditRepository.findMany(
            "u-1",
            {
                actorId: "u-9",
                clientId: "c-1",
                applicationId: "app-1",
                action: "LOGIN",
                status: "SUCCESS",
                category: "ACCOUNT",
                severity: "INFO",
                resourceType: "OAUTH_CLIENT",
                correlationId: "corr-1",
                from,
                to,
                limit: 10,
                offset: 20,
                search: "acme",
            },
            "ws-1"
        );

        const args = prismaMock.auditLog.findMany.mock.calls[0][0];
        expect(args.where).toMatchObject({
            actorId: "u-9",
            oauthClientId: "c-1",
            action: "LOGIN",
            status: "SUCCESS",
            category: "ACCOUNT",
            severity: "INFO",
            resourceType: "OAUTH_CLIENT",
            correlationId: "corr-1",
            OR: [{ applicationId: "app-1" }, { oauthClient: { applicationId: "app-1" } }],
            createdAt: { gte: from, lte: to },
        });
        expect(args.where.AND[1].OR).toContainEqual({ actor: { email: { contains: "acme", mode: "insensitive" } } });
        expect(args.where.AND[1].OR).toContainEqual({ resourceId: { contains: "acme", mode: "insensitive" } });
        expect(args.take).toBe(10);
        expect(args.skip).toBe(20);
    });

    it("supports an open-ended date range (only from)", async () => {
        const from = new Date("2026-06-01T00:00:00Z");
        await auditRepository.findMany("u-1", { from });
        expect(whereArg().createdAt).toEqual({ gte: from });
    });

    it("supports an open-ended date range (only to)", async () => {
        const to = new Date("2026-06-01T00:00:00Z");
        await auditRepository.findMany("u-1", { to });
        expect(whereArg().createdAt).toEqual({ lte: to });
    });

    it("applies no createdAt filter without from/to", async () => {
        await auditRepository.findMany("u-1", {});
        expect(whereArg()).not.toHaveProperty("createdAt");
    });
});

describe("auditRepository.findMany — resource names", () => {
    it("resolves names for applications, clients, webhooks, API keys and signing keys in one batched query per type", async () => {
        prismaMock.oAuthClient.findMany.mockResolvedValue([]);
        prismaMock.auditLog.findMany.mockResolvedValue([
            {
                id: "1",
                resourceType: "APPLICATION",
                resourceId: "app-1",
                application: { name: "Acme" },
                oauthClient: null,
            },
            {
                id: "2",
                resourceType: "OAUTH_CLIENT",
                resourceId: "c-1",
                application: null,
                oauthClient: { id: "c-1", name: "Web", platform: "web" },
            },
            { id: "3", resourceType: "WEBHOOK", resourceId: "wh-1", application: null, oauthClient: null },
            { id: "4", resourceType: "API_KEY", resourceId: "k-1", application: null, oauthClient: null },
            { id: "5", resourceType: "SIGNING_KEY", resourceId: "sk-1", application: null, oauthClient: null },
            { id: "6", resourceType: "WEBHOOK", resourceId: "wh-deleted", application: null, oauthClient: null },
            { id: "7", resourceType: "SESSION", resourceId: null, application: null, oauthClient: null },
            { id: "8", resourceType: "APPLICATION", resourceId: "app-purged", application: null, oauthClient: null },
            { id: "9", resourceType: "OAUTH_CLIENT", resourceId: "c-purged", application: null, oauthClient: null },
        ]);
        prismaMock.webhookSubscription.findMany.mockResolvedValue([{ id: "wh-1", name: "Deploy hook" }]);
        prismaMock.apiKey.findMany.mockResolvedValue([{ id: "k-1", name: "CI key" }]);
        prismaMock.signingKey.findMany.mockResolvedValue([{ id: "sk-1", kid: "kid-abc" }]);

        const logs = await auditRepository.findMany("u-1", {});

        expect(prismaMock.webhookSubscription.findMany).toHaveBeenCalledWith({
            where: { id: { in: ["wh-1", "wh-deleted"] } },
            select: { id: true, name: true },
        });
        expect(prismaMock.apiKey.findMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.signingKey.findMany).toHaveBeenCalledTimes(1);
        expect(logs.map((l) => l.resourceName)).toEqual([
            "Acme",
            "Web",
            "Deploy hook",
            "CI key",
            "kid-abc",
            null,
            null,
            null,
            null,
        ]);
    });

    it("skips the per-type lookups entirely when no row needs them", async () => {
        prismaMock.oAuthClient.findMany.mockResolvedValue([]);
        prismaMock.auditLog.findMany.mockResolvedValue([
            { id: "1", resourceType: null, resourceId: null, application: null, oauthClient: null },
        ]);

        const logs = await auditRepository.findMany("u-1", {});

        expect(prismaMock.webhookSubscription.findMany).not.toHaveBeenCalled();
        expect(prismaMock.apiKey.findMany).not.toHaveBeenCalled();
        expect(prismaMock.signingKey.findMany).not.toHaveBeenCalled();
        expect(logs[0].resourceName).toBeNull();
    });
});

describe("auditRepository simple queries", () => {
    it("findByCorrelationId returns that flow's events oldest first", async () => {
        prismaMock.auditLog.findMany.mockResolvedValue([{ id: "1" }]);
        const rows = await auditRepository.findByCorrelationId("corr-1");
        expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { correlationId: "corr-1" },
                orderBy: { createdAt: "asc" },
            })
        );
        expect(rows).toEqual([{ id: "1" }]);
    });

    it("countByAction groups by action", async () => {
        prismaMock.auditLog.groupBy.mockResolvedValue([{ action: "LOGIN", _count: { action: 3 } }]);
        const rows = await auditRepository.countByAction();
        expect(prismaMock.auditLog.groupBy).toHaveBeenCalledWith({ by: ["action"], _count: { action: true } });
        expect(rows).toEqual([{ action: "LOGIN", _count: { action: 3 } }]);
    });

    it("findToday returns events since local midnight", async () => {
        prismaMock.auditLog.findMany.mockResolvedValue([]);
        await auditRepository.findToday();
        const midnight = new Date(NOW);
        midnight.setHours(0, 0, 0, 0);
        expect(prismaMock.auditLog.findMany.mock.calls[0][0].where).toEqual({ createdAt: { gte: midnight } });
    });
});

describe("auditRepository.getClientEvents", () => {
    it("returns null when the client is not owned by the caller (ownership is part of the query)", async () => {
        prismaMock.oAuthClient.findFirst.mockResolvedValue(null);

        const result = await auditRepository.getClientEvents("u-1", "c-other");

        expect(prismaMock.oAuthClient.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "c-other", application: { ownerId: "u-1" } },
            })
        );
        expect(result).toBeNull();
        expect(prismaMock.auditLog.findMany).not.toHaveBeenCalled();
    });

    it("groups the last 30 days of ACCOUNT events into flows by correlationId, oldest flow first", async () => {
        prismaMock.oAuthClient.findFirst.mockResolvedValue({ id: "c-1", application: { name: "Acme" } });
        const t = (m: number) => new Date(NOW.getTime() - m * 60_000);
        prismaMock.auditLog.findMany.mockResolvedValue([
            {
                id: "e1",
                correlationId: "flow-b",
                createdAt: t(50),
                resourceType: null,
                resourceId: null,
                application: null,
                oauthClient: null,
            },
            {
                id: "e2",
                correlationId: null,
                createdAt: t(40),
                resourceType: null,
                resourceId: null,
                application: null,
                oauthClient: null,
            },
            {
                id: "e3",
                correlationId: "flow-b",
                createdAt: t(30),
                resourceType: null,
                resourceId: null,
                application: null,
                oauthClient: null,
            },
            {
                id: "e4",
                correlationId: "flow-a",
                createdAt: t(60),
                resourceType: null,
                resourceId: null,
                application: null,
                oauthClient: null,
            },
        ]);

        const result = await auditRepository.getClientEvents("u-1", "c-1");

        expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { oauthClientId: "c-1", category: "ACCOUNT", createdAt: { gte: SINCE_30D } },
            })
        );
        expect(result!.clientName).toBe("Acme");
        expect(result!.flows.map((f) => f.correlationId)).toEqual(["flow-a", "flow-b", "e2"]);
        expect(result!.flows[1].events.map((e) => e.id)).toEqual(["e1", "e3"]);
        expect(result!.flows[1].startedAt).toEqual(t(50));
    });
});

describe("auditRepository.getUsageSummary", () => {
    beforeEach(() => {
        prismaMock.oAuthClient.findMany.mockResolvedValue([
            { id: "c-1", application: { name: "Beta", isActive: true } },
            { id: "c-2", application: { name: "Alpha", isActive: false } },
        ]);
        prismaMock.auditLog.count.mockResolvedValueOnce(12).mockResolvedValueOnce(4);
        prismaMock.webhookSubscription.count.mockResolvedValue(2);
        prismaMock.$queryRaw.mockResolvedValue([
            { day: new Date("2026-06-13T00:00:00Z"), count: 5n },
            { day: new Date("2026-06-14T00:00:00Z"), count: 7n },
        ]);
    });

    it("scopes clients to the caller's non-system applications in the workspace, optionally narrowed by client/application", async () => {
        prismaMock.auditLog.findMany.mockResolvedValue([]);

        await auditRepository.getUsageSummary("u-1", "ws-1", "c-1", "app-1");

        expect(prismaMock.oAuthClient.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    application: { ownerId: "u-1", name: { not: "system" }, workspaceId: "ws-1" },
                    id: "c-1",
                    applicationId: "app-1",
                },
            })
        );
    });

    it("without narrowing, scopes to the owner only", async () => {
        prismaMock.auditLog.findMany.mockResolvedValue([]);
        await auditRepository.getUsageSummary("u-1");
        expect(prismaMock.oAuthClient.findMany.mock.calls[0][0].where).toEqual({
            application: { ownerId: "u-1", name: { not: "system" } },
        });
    });

    it("counts over only the caller's clients for the last 30 days and aggregates flows per client", async () => {
        const t = (m: number) => new Date(NOW.getTime() - m * 60_000);
        prismaMock.auditLog.findMany.mockResolvedValue([
            { id: "l1", oauthClientId: "c-1", correlationId: "f1", createdAt: t(10) },
            { id: "l2", oauthClientId: "c-1", correlationId: "f1", createdAt: t(20) },
            { id: "l3", oauthClientId: "c-2", correlationId: null, createdAt: t(5) },
            { id: "l4", oauthClientId: null, correlationId: "fx", createdAt: t(1) },
            { id: "l5", oauthClientId: "c-unknown", correlationId: "f9", createdAt: t(2) },
        ]);

        const summary = await auditRepository.getUsageSummary("u-1", "ws-1");

        expect(prismaMock.auditLog.count).toHaveBeenNthCalledWith(1, {
            where: { action: "TOKEN_ISSUED", oauthClientId: { in: ["c-1", "c-2"] }, createdAt: { gte: SINCE_30D } },
        });
        expect(prismaMock.auditLog.count).toHaveBeenNthCalledWith(2, {
            where: { action: "CONSENT_GRANTED", oauthClientId: { in: ["c-1", "c-2"] }, createdAt: { gte: SINCE_30D } },
        });
        expect(prismaMock.webhookSubscription.count).toHaveBeenCalledWith({
            where: { oauthClientId: { in: ["c-1", "c-2"] }, isActive: true },
        });

        expect(summary).toMatchObject({
            tokensIssued30d: 12,
            activeClients: 1,
            consentsGranted30d: 4,
            activeWebhooks: 2,
            dailyTokenIssuance: [
                { date: "2026-06-13", count: 5 },
                { date: "2026-06-14", count: 7 },
            ],
        });
        // Sorted by client name, then newest flow first; earliest event sets startedAt; rows
        // without a client are skipped; an id with no matching client shows as "Unknown".
        expect(summary.eventsByClient).toEqual([
            { clientId: "c-2", clientName: "Alpha", correlationId: "l3", count: 1, startedAt: t(5).toISOString() },
            { clientId: "c-1", clientName: "Beta", correlationId: "f1", count: 2, startedAt: t(20).toISOString() },
            {
                clientId: "c-unknown",
                clientName: "Unknown",
                correlationId: "f9",
                count: 1,
                startedAt: t(2).toISOString(),
            },
        ]);
    });

    it("orders flows of the same client newest first", async () => {
        const t = (m: number) => new Date(NOW.getTime() - m * 60_000);
        prismaMock.auditLog.findMany.mockResolvedValue([
            { id: "l1", oauthClientId: "c-1", correlationId: "old", createdAt: t(100) },
            { id: "l2", oauthClientId: "c-1", correlationId: "new", createdAt: t(1) },
        ]);
        const summary = await auditRepository.getUsageSummary("u-1");
        expect(summary.eventsByClient.map((e) => e.correlationId)).toEqual(["new", "old"]);
    });
});
