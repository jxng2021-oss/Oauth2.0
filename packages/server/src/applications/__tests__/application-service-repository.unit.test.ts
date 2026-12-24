import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import bcrypt from "bcrypt";

/**
 * Unit coverage for applicationService (register / update / sign-in-method validation) and
 * applicationRepository (projections, ownership check, purge cascade, retention purge) against
 * a mocked Prisma client. Real scope/redirect validation and real bcrypt secret hashing.
 */

const { prismaMock, txMock } = vi.hoisted(() => {
    const txMock = {
        application: { create: vi.fn() },
        oAuthClient: { create: vi.fn() },
    };
    const model = () => ({
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
        updateMany: vi.fn(),
    });
    return {
        txMock,
        prismaMock: {
            $transaction: vi.fn(),
            application: model(),
            oAuthClient: model(),
            authorizationCode: model(),
            accessToken: model(),
            refreshToken: model(),
            userConsent: model(),
            redirectUri: model(),
            signingKey: model(),
            webhookSubscription: model(),
            apiKey: model(),
            auditLog: model(),
            applicationOAuthProvider: model(),
        },
    };
});

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { applicationService } from "../application.service.js";
import { applicationRepository } from "../application.repository.js";

const NOW = new Date("2026-06-15T12:00:00Z");

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    // Interactive transaction: run the callback against the tx client.
    prismaMock.$transaction.mockImplementation(async (arg: any) => (typeof arg === "function" ? arg(txMock) : arg));
    txMock.application.create.mockImplementation(async ({ data }: any) => ({ id: "app-1", ...data }));
    txMock.oAuthClient.create.mockImplementation(async ({ data }: any) => ({ id: "client-1", ...data }));
});

afterEach(() => {
    vi.useRealTimers();
});

describe("applicationService.validateSignInMethods", () => {
    it("normalises extra whitespace", () => {
        expect(applicationService.validateSignInMethods("  email   google ")).toBe("email google");
    });

    it("rejects an empty method list", () => {
        expect(() => applicationService.validateSignInMethods("   ")).toThrow(
            expect.objectContaining({
                statusCode: 400,
                code: "invalid_sign_in_methods",
                message: "At least one sign-in method is required",
            })
        );
    });

    it("rejects unknown methods and names them", () => {
        expect(() => applicationService.validateSignInMethods("email facebook sms")).toThrow(
            expect.objectContaining({
                statusCode: 400,
                code: "invalid_sign_in_methods",
                message: "Invalid sign-in methods: facebook, sms",
            })
        );
    });
});

describe("applicationService.register", () => {
    const base = { name: "Acme", clientType: "PUBLIC" as const };

    it("creates the application and a default PKCE-required Web client atomically, scoped to owner and workspace", async () => {
        const { application, defaultClient, rawSecret } = await applicationService.register("owner-1", "ws-1", base);

        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(txMock.application.create).toHaveBeenCalledWith({
            data: {
                name: "Acme",
                description: undefined,
                logoUri: undefined,
                websiteUri: undefined,
                signInMethods: "email",
                appearance: "light",
                ownerId: "owner-1",
                workspaceId: "ws-1",
            },
        });
        const clientData = txMock.oAuthClient.create.mock.calls[0][0].data;
        expect(clientData).toMatchObject({
            applicationId: "app-1",
            name: "Web",
            platform: "web",
            clientType: "PUBLIC",
            allowedScopes: "",
            clientSecretHash: undefined,
            grantTypes: ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
            responseTypes: ["CODE"],
            tokenEndpointAuthMethod: "NONE",
            pkceRequired: true,
            redirectUris: { create: [] },
        });
        expect(clientData.clientId).toMatch(/^[0-9a-f-]{36}$/);
        expect(application.id).toBe("app-1");
        expect(defaultClient.id).toBe("client-1");
        expect(rawSecret).toBeUndefined();
    });

    it("for a CONFIDENTIAL client, stores only a bcrypt hash of the secret and returns the raw secret once", async () => {
        const { rawSecret } = await applicationService.register("owner-1", "ws-1", {
            ...base,
            clientType: "CONFIDENTIAL",
            platform: "ios",
            allowedScopes: "openid email",
            redirectUris: ["https://acme.example/cb"],
            signInMethods: "email google",
            appearance: "dark",
        });

        const clientData = txMock.oAuthClient.create.mock.calls[0][0].data;
        expect(rawSecret).toMatch(/^[0-9a-f]{64}$/);
        expect(clientData.clientSecretHash).not.toBe(rawSecret);
        expect(await bcrypt.compare(rawSecret!, clientData.clientSecretHash)).toBe(true);
        expect(clientData).toMatchObject({
            name: "iOS",
            platform: "ios",
            tokenEndpointAuthMethod: "CLIENT_SECRET_POST",
            allowedScopes: "openid email",
            redirectUris: { create: [{ redirectUri: "https://acme.example/cb" }] },
        });
        expect(txMock.application.create.mock.calls[0][0].data).toMatchObject({
            signInMethods: "email google",
            appearance: "dark",
        });
    });

    it("rejects an unknown scope before writing anything", async () => {
        await expect(
            applicationService.register("owner-1", "ws-1", { ...base, allowedScopes: "openid admin" })
        ).rejects.toMatchObject({ statusCode: 400, code: "invalid_scope" });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("rejects a malformed redirect URI before writing anything", async () => {
        await expect(
            applicationService.register("owner-1", "ws-1", { ...base, redirectUris: ["not a url"] })
        ).rejects.toMatchObject({ statusCode: 400, code: "invalid_redirect_uri" });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("rejects invalid sign-in methods before writing anything", async () => {
        await expect(
            applicationService.register("owner-1", "ws-1", { ...base, signInMethods: "carrier-pigeon" })
        ).rejects.toMatchObject({ statusCode: 400, code: "invalid_sign_in_methods" });
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it.each([
        ["android", "Android"],
        ["desktop", "Desktop"],
        ["other", "Other"],
    ] as const)("names the default client after the %s platform", async (platform, name) => {
        await applicationService.register("owner-1", "ws-1", { ...base, platform });
        expect(txMock.oAuthClient.create.mock.calls[0][0].data.name).toBe(name);
    });
});

describe("applicationService.update", () => {
    it("rejects a caller who does not own the application with 403 and never writes", async () => {
        prismaMock.application.findUnique.mockResolvedValue({ ownerId: "someone-else" });

        await expect(applicationService.update("app-1", "attacker", { name: "pwned" })).rejects.toMatchObject({
            statusCode: 403,
            code: "forbidden",
        });
        expect(prismaMock.application.update).not.toHaveBeenCalled();
    });

    it("rejects with 403 when the application does not exist", async () => {
        prismaMock.application.findUnique.mockResolvedValue(null);
        await expect(applicationService.update("nope", "owner-1", { name: "x" })).rejects.toMatchObject({
            statusCode: 403,
        });
    });

    it("normalises sign-in methods and writes the update for the owner", async () => {
        prismaMock.application.findUnique.mockResolvedValue({ ownerId: "owner-1" });
        prismaMock.application.update.mockResolvedValue({ id: "app-1" });

        await applicationService.update("app-1", "owner-1", { name: "New", signInMethods: " email  github " });

        expect(prismaMock.application.findUnique).toHaveBeenCalledWith({
            where: { id: "app-1" },
            select: { ownerId: true },
        });
        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { name: "New", signInMethods: "email github" },
        });
    });

    it("rejects invalid sign-in methods on update", async () => {
        prismaMock.application.findUnique.mockResolvedValue({ ownerId: "owner-1" });
        await expect(applicationService.update("app-1", "owner-1", { signInMethods: "fax" })).rejects.toMatchObject({
            code: "invalid_sign_in_methods",
        });
        expect(prismaMock.application.update).not.toHaveBeenCalled();
    });

    it("sanitize returns the application unchanged", () => {
        const app = { id: "app-1" } as any;
        expect(applicationService.sanitize(app)).toBe(app);
    });
});

describe("applicationRepository", () => {
    it("create writes exactly the supplied application fields", async () => {
        const data = {
            name: "Acme",
            description: "d",
            logoUri: "https://l",
            websiteUri: "https://w",
            signInMethods: "email",
            appearance: "light",
            ownerId: "owner-1",
            workspaceId: "ws-1",
        };
        prismaMock.application.create.mockResolvedValue({ id: "app-1", ...data });
        await applicationRepository.create(data);
        expect(prismaMock.application.create).toHaveBeenCalledWith({ data });
    });

    it("findAll returns every application newest first", async () => {
        prismaMock.application.findMany.mockResolvedValue([]);
        await applicationRepository.findAll();
        expect(prismaMock.application.findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" } });
    });

    it("findAllByOwnerSummary excludes the system app, scopes to owner+workspace, and flags missing provider credentials", async () => {
        prismaMock.application.findMany.mockResolvedValue([
            {
                id: "app-1",
                name: "Acme",
                description: null,
                logoUri: null,
                isActive: true,
                deactivatedAt: null,
                createdAt: NOW,
                signInMethods: "email google github",
                oauthProviders: [{ provider: "github" }],
                _count: { oauthClients: 2 },
            },
        ]);

        const rows = await applicationRepository.findAllByOwnerSummary("owner-1", "ws-1");

        expect(prismaMock.application.findMany.mock.calls[0][0].where).toEqual({
            ownerId: "owner-1",
            workspaceId: "ws-1",
            name: { not: "system" },
        });
        expect(rows).toEqual([
            {
                id: "app-1",
                name: "Acme",
                description: null,
                logoUri: null,
                isActive: true,
                deactivatedAt: null,
                createdAt: NOW,
                oauthClientCount: 2,
                missingOAuthProviders: ["google"],
            },
        ]);
        expect(rows[0]).not.toHaveProperty("signInMethods");
    });

    it("deactivate stamps deactivatedAt; activate clears it", async () => {
        await applicationRepository.deactivate("app-1");
        await applicationRepository.activate("app-1");
        expect(prismaMock.application.update).toHaveBeenNthCalledWith(1, {
            where: { id: "app-1" },
            data: { isActive: false, deactivatedAt: NOW },
        });
        expect(prismaMock.application.update).toHaveBeenNthCalledWith(2, {
            where: { id: "app-1" },
            data: { isActive: true, deactivatedAt: null },
        });
    });

    it("isOwner is true only for the matching owner", async () => {
        prismaMock.application.findUnique.mockResolvedValue({ ownerId: "owner-1" });
        expect(await applicationRepository.isOwner("app-1", "owner-1")).toBe(true);
        expect(await applicationRepository.isOwner("app-1", "owner-2")).toBe(false);
    });

    it("purgeOne deletes every artifact under the application's clients but only detaches audit logs", async () => {
        prismaMock.oAuthClient.findMany.mockResolvedValue([{ id: "c-1" }, { id: "c-2" }]);
        const marker = (name: string) => vi.fn((args: any) => ({ op: name, args }));
        prismaMock.authorizationCode.deleteMany = marker("authorizationCode.deleteMany");
        prismaMock.accessToken.deleteMany = marker("accessToken.deleteMany");
        prismaMock.refreshToken.deleteMany = marker("refreshToken.deleteMany");
        prismaMock.userConsent.deleteMany = marker("userConsent.deleteMany");
        prismaMock.redirectUri.deleteMany = marker("redirectUri.deleteMany");
        prismaMock.signingKey.deleteMany = marker("signingKey.deleteMany");
        prismaMock.webhookSubscription.deleteMany = marker("webhookSubscription.deleteMany");
        prismaMock.apiKey.deleteMany = marker("apiKey.deleteMany");
        prismaMock.auditLog.updateMany = marker("auditLog.updateMany");
        prismaMock.applicationOAuthProvider.deleteMany = marker("applicationOAuthProvider.deleteMany");
        prismaMock.oAuthClient.deleteMany = marker("oAuthClient.deleteMany");
        prismaMock.application.delete = marker("application.delete");

        await applicationRepository.purgeOne("app-1");

        expect(prismaMock.oAuthClient.findMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1" },
            select: { id: true },
        });
        const ops = prismaMock.$transaction.mock.calls[0][0] as { op: string; args: any }[];
        const byClient = { where: { oauthClientId: { in: ["c-1", "c-2"] } } };
        expect(ops).toEqual([
            { op: "authorizationCode.deleteMany", args: byClient },
            { op: "accessToken.deleteMany", args: byClient },
            { op: "refreshToken.deleteMany", args: byClient },
            { op: "userConsent.deleteMany", args: { where: { applicationId: "app-1" } } },
            { op: "redirectUri.deleteMany", args: byClient },
            { op: "signingKey.deleteMany", args: byClient },
            { op: "webhookSubscription.deleteMany", args: byClient },
            { op: "apiKey.deleteMany", args: byClient },
            { op: "auditLog.updateMany", args: { ...byClient, data: { oauthClientId: null } } },
            { op: "applicationOAuthProvider.deleteMany", args: { where: { applicationId: "app-1" } } },
            { op: "auditLog.updateMany", args: { where: { applicationId: "app-1" }, data: { applicationId: null } } },
            { op: "oAuthClient.deleteMany", args: { where: { applicationId: "app-1" } } },
            { op: "application.delete", args: { where: { id: "app-1" } } },
        ]);
    });

    it("purgeDeactivatedBefore purges each expired application and returns their ids", async () => {
        const cutoff = new Date("2026-05-16T12:00:00Z");
        prismaMock.application.findMany.mockResolvedValue([{ id: "app-1" }, { id: "app-2" }]);
        const purge = vi.spyOn(applicationRepository, "purgeOne").mockResolvedValue(undefined);

        const ids = await applicationRepository.purgeDeactivatedBefore(cutoff);

        expect(prismaMock.application.findMany).toHaveBeenCalledWith({
            where: { isActive: false, deactivatedAt: { lte: cutoff } },
            select: { id: true },
        });
        expect(purge.mock.calls).toEqual([["app-1"], ["app-2"]]);
        expect(ids).toEqual(["app-1", "app-2"]);
        purge.mockRestore();
    });
});
