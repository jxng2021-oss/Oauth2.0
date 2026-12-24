import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        oAuthClient: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
        user: { findFirst: vi.fn() },
        workspace: { findFirst: vi.fn() },
        application: { create: vi.fn() },
    },
}));

import { prisma } from "../../lib/prisma.js";

const p = prisma as any;
const DESCRIPTION = "Internal AuthCore system application — signs dashboard-login tokens for every user";

// The service memoises the resolved client id at module level, so each test loads a fresh copy.
async function freshService() {
    vi.resetModules();
    return (await import("../system-client.service.js")).systemClientService;
}

describe("systemClientService.getGlobalSystemClient", () => {
    beforeEach(() => vi.clearAllMocks());

    it("returns the already-bootstrapped singleton and serves later calls from the cached id", async () => {
        const svc = await freshService();
        const existing = { id: "sys-1", clientId: "pub-sys" };
        p.oAuthClient.findFirst.mockResolvedValueOnce(existing);

        expect(await svc.getGlobalSystemClient()).toBe(existing);
        expect(p.oAuthClient.findFirst).toHaveBeenCalledWith({
            where: { name: "system", application: { name: "system", description: DESCRIPTION } },
            orderBy: { createdAt: "asc" },
        });

        p.oAuthClient.findUnique.mockResolvedValueOnce(existing);
        expect(await svc.getGlobalSystemClient()).toBe(existing);
        expect(p.oAuthClient.findUnique).toHaveBeenCalledWith({ where: { id: "sys-1" } });
        expect(p.oAuthClient.findFirst).toHaveBeenCalledTimes(1);
    });

    it("re-resolves when the cached client row has been deleted", async () => {
        const svc = await freshService();
        p.oAuthClient.findFirst.mockResolvedValueOnce({ id: "sys-1" });
        await svc.getGlobalSystemClient();

        p.oAuthClient.findUnique.mockResolvedValueOnce(null);
        p.oAuthClient.findFirst.mockResolvedValueOnce({ id: "sys-2" });
        expect(await svc.getGlobalSystemClient()).toEqual({ id: "sys-2" });
    });

    it("adopts a legacy admin-owned system client when no singleton exists", async () => {
        const svc = await freshService();
        p.oAuthClient.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "legacy" });
        expect(await svc.getGlobalSystemClient()).toEqual({ id: "legacy" });
        expect(p.oAuthClient.findFirst.mock.calls[1][0].where).toEqual({
            name: "system",
            application: { name: "system", owner: { role: "ADMIN" } },
        });
        expect(p.application.create).not.toHaveBeenCalled();
    });

    it("fails with 500 system_error when no users exist to own the client", async () => {
        const svc = await freshService();
        p.oAuthClient.findFirst.mockResolvedValue(null);
        p.user.findFirst.mockResolvedValue(null);
        await expect(svc.getGlobalSystemClient()).rejects.toMatchObject({ statusCode: 500, code: "system_error" });
        expect(p.application.create).not.toHaveBeenCalled();
    });

    it("fails with 500 system_error when the owner has no workspace", async () => {
        const svc = await freshService();
        p.oAuthClient.findFirst.mockResolvedValue(null);
        p.user.findFirst.mockResolvedValueOnce({ id: "admin-1" });
        p.workspace.findFirst.mockResolvedValue(null);
        await expect(svc.getGlobalSystemClient()).rejects.toMatchObject({
            statusCode: 500,
            message: expect.stringContaining("no workspace"),
        });
        expect(p.workspace.findFirst).toHaveBeenCalledWith({ where: { ownerId: "admin-1" } });
    });

    it("bootstraps a confidential system client owned by the first user when there is no admin, then caches it", async () => {
        const svc = await freshService();
        p.oAuthClient.findFirst.mockResolvedValue(null);
        p.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "first-user" });
        p.workspace.findFirst.mockResolvedValue({ id: "ws-1" });
        p.application.create.mockResolvedValue({ id: "app-sys" });
        p.oAuthClient.create.mockImplementation(({ data }: any) => Promise.resolve({ id: "sys-new", ...data }));

        const created = await svc.getGlobalSystemClient();

        expect(p.user.findFirst).toHaveBeenNthCalledWith(1, {
            where: { role: "ADMIN" },
            orderBy: { createdAt: "asc" },
        });
        expect(p.application.create).toHaveBeenCalledWith({
            data: {
                name: "system",
                description: DESCRIPTION,
                ownerId: "first-user",
                workspaceId: "ws-1",
                isActive: true,
            },
        });
        const { data } = p.oAuthClient.create.mock.calls[0][0];
        expect(data).toMatchObject({
            applicationId: "app-sys",
            name: "system",
            clientType: "CONFIDENTIAL",
            allowedScopes: "openid profile email",
            enabled: true,
        });
        expect(data.clientId).toMatch(/^[0-9a-f-]{36}$/);
        expect(created.id).toBe("sys-new");

        p.oAuthClient.findUnique.mockResolvedValueOnce(created);
        expect(await svc.getGlobalSystemClient()).toBe(created);
        expect(p.oAuthClient.create).toHaveBeenCalledTimes(1);
    });
});
