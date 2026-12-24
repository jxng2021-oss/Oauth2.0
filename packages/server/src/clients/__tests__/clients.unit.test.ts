import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import bcrypt from "bcrypt";

vi.mock("../../lib/prisma.js", () => {
    const m = () => ({
        create: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
        createMany: vi.fn(),
        upsert: vi.fn(),
    });
    return {
        prisma: {
            oAuthClient: m(),
            redirectUri: m(),
            authorizationCode: m(),
            accessToken: m(),
            refreshToken: m(),
            signingKey: m(),
            webhookSubscription: m(),
            apiKey: m(),
            auditLog: m(),
            applicationOAuthProvider: m(),
            user: m(),
            workspace: m(),
            application: m(),
            $transaction: vi.fn(),
        },
    };
});

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        log: vi.fn(),
        logApplicationUpdated: vi.fn(),
        logApplicationDeleted: vi.fn(),
        logOAuthClientSecretRotated: vi.fn(),
    },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForClient: vi.fn() },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: { isInternalAdmin: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeAllTokensForClient: vi.fn(), revokeSessionById: vi.fn() },
}));

vi.mock("../../applications/application.repository.js", () => ({
    applicationRepository: { purgeDeactivatedBefore: vi.fn() },
}));

import { prisma } from "../../lib/prisma.js";
import { clientRepository } from "../client.repository.js";
import {
    clientService,
    validateScopes,
    validateRedirectUris,
    validatePlatform,
    buildSecret,
} from "../client.service.js";
import { clientController } from "../client.controller.js";
import { clientSessionsController } from "../client-sessions.controller.js";
import { clientOAuthProviderService } from "../client-oauth-provider.service.js";
import { encryptionService } from "../../lib/encryption.service.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";
import { permissionService } from "../../admin-rbac/permission.service.js";
import { tokenService } from "../../token/index.js";
import { applicationRepository } from "../../applications/application.repository.js";
import { env } from "../../lib/env.js";

const p = prisma as any;
const NOW = new Date("2026-06-01T00:00:00Z");

function client(overrides: Record<string, unknown> = {}): any {
    return {
        id: "row-1",
        clientId: "public-1",
        applicationId: "app-1",
        name: "Web",
        clientType: "CONFIDENTIAL",
        enabled: true,
        clientSecretHash: "$2b$04$hash",
        redirectUris: [{ redirectUri: "https://app.example.com/cb" }],
        application: { id: "app-1", ownerId: "owner-1", isActive: true },
        ...overrides,
    };
}

function rr(extra: Record<string, unknown> = {}) {
    const req: any = {
        params: { id: "row-1" },
        user: { id: "owner-1" },
        body: {},
        ip: "203.0.113.2",
        get: () => "ua",
        ...extra,
    };
    const res: any = { json: vi.fn() };
    return { req, res, next: vi.fn() };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("client validators", () => {
    it("validateScopes accepts known scopes and rejects unknown ones naming them", () => {
        expect(() => validateScopes("openid  profile email offline_access")).not.toThrow();
        expect(() => validateScopes("openid admin root")).toThrow(
            expect.objectContaining({ statusCode: 400, code: "invalid_scope", message: "Invalid scopes: admin, root" })
        );
    });

    it("validateRedirectUris rejects malformed URIs and an empty list", () => {
        expect(() => validateRedirectUris(["https://a.example/cb", "myapp://cb"])).not.toThrow();
        expect(() => validateRedirectUris(["not a url"])).toThrow(
            expect.objectContaining({ code: "invalid_redirect_uri", message: "Invalid redirect URI: not a url" })
        );
        expect(() => validateRedirectUris([])).toThrow(
            expect.objectContaining({ code: "invalid_redirect_uri", message: "At least one redirect URI is required" })
        );
    });

    it("validatePlatform only accepts the supported platforms", () => {
        for (const ok of ["web", "ios", "android", "desktop", "other"])
            expect(() => validatePlatform(ok)).not.toThrow();
        expect(() => validatePlatform("tv")).toThrow(
            expect.objectContaining({ statusCode: 400, code: "invalid_platform" })
        );
    });

    it("buildSecret gives public clients no secret and confidential clients a 256-bit secret with a matching bcrypt hash", async () => {
        expect(await buildSecret("PUBLIC")).toEqual({});
        const { rawSecret, clientSecretHash } = await buildSecret("CONFIDENTIAL");
        expect(rawSecret).toMatch(/^[0-9a-f]{64}$/);
        expect(clientSecretHash).not.toContain(rawSecret!);
        expect(await bcrypt.compare(rawSecret!, clientSecretHash!)).toBe(true);
    });
});

describe("clientService", () => {
    it("createForApplication validates input before writing anything", async () => {
        await expect(
            clientService.createForApplication("app-1", {
                name: "x",
                platform: "web",
                clientType: "PUBLIC",
                allowedScopes: "openid evil",
                redirectUris: ["https://a/cb"],
            })
        ).rejects.toMatchObject({ code: "invalid_scope" });
        await expect(
            clientService.createForApplication("app-1", {
                name: "x",
                platform: "fridge",
                clientType: "PUBLIC",
                allowedScopes: "openid",
                redirectUris: ["https://a/cb"],
            })
        ).rejects.toMatchObject({ code: "invalid_platform" });
        expect(p.oAuthClient.create).not.toHaveBeenCalled();
    });

    it("createForApplication creates a public client with auth method NONE, no secret, and the given redirect URIs", async () => {
        p.oAuthClient.create.mockImplementation(({ data }: any) => Promise.resolve({ id: "row-2", ...data }));
        const { client: c, rawSecret } = await clientService.createForApplication("app-1", {
            name: "iOS",
            platform: "ios",
            clientType: "PUBLIC",
            allowedScopes: "openid profile",
            redirectUris: ["myapp://cb"],
        });

        expect(rawSecret).toBeUndefined();
        const { data, include } = p.oAuthClient.create.mock.calls[0][0];
        expect(data).toMatchObject({
            applicationId: "app-1",
            name: "iOS",
            platform: "ios",
            clientType: "PUBLIC",
            allowedScopes: "openid profile",
            clientSecretHash: undefined,
            tokenEndpointAuthMethod: "NONE",
            grantTypes: ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
            responseTypes: ["CODE"],
            redirectUris: { create: [{ redirectUri: "myapp://cb" }] },
        });
        expect(data.clientId).toMatch(/^[0-9a-f-]{36}$/);
        expect(include).toEqual({ redirectUris: true, application: true });
        expect(c.id).toBe("row-2");
    });

    it("createForApplication gives a confidential client CLIENT_SECRET_POST and returns the raw secret once, storing only its hash", async () => {
        p.oAuthClient.create.mockImplementation(({ data }: any) => Promise.resolve({ id: "row-3", ...data }));
        const { rawSecret } = await clientService.createForApplication("app-1", {
            name: "Server",
            platform: "web",
            clientType: "CONFIDENTIAL",
            allowedScopes: "openid",
            redirectUris: ["https://a/cb"],
        });
        const { data } = p.oAuthClient.create.mock.calls[0][0];
        expect(data.tokenEndpointAuthMethod).toBe("CLIENT_SECRET_POST");
        expect(await bcrypt.compare(rawSecret!, data.clientSecretHash)).toBe(true);
    });

    it("rotateSecret refuses non-owners with 403 before reading the client", async () => {
        p.oAuthClient.findUnique.mockResolvedValueOnce({ application: { ownerId: "someone-else" } });
        await expect(clientService.rotateSecret("row-1", "owner-1")).rejects.toMatchObject({
            statusCode: 403,
            code: "forbidden",
        });
        expect(p.oAuthClient.update).not.toHaveBeenCalled();
    });

    it("rotateSecret 404s when the client vanished and 400s for public clients", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } })
            .mockResolvedValueOnce(null);
        await expect(clientService.rotateSecret("row-1", "owner-1")).rejects.toMatchObject({
            statusCode: 404,
            code: "client_not_found",
        });

        p.oAuthClient.findUnique
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } })
            .mockResolvedValueOnce(client({ clientType: "PUBLIC" }));
        await expect(clientService.rotateSecret("row-1", "owner-1")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_operation",
        });
        expect(p.oAuthClient.update).not.toHaveBeenCalled();
    });

    it("validateCredentials rejects unknown, disabled, or deactivated-application clients with 401 invalid_client", async () => {
        for (const c of [null, client({ enabled: false }), client({ application: { isActive: false } })]) {
            p.oAuthClient.findUnique.mockResolvedValueOnce(c);
            await expect(clientService.validateCredentials("public-1", "s")).rejects.toMatchObject({
                statusCode: 401,
                code: "invalid_client",
            });
        }
        expect(p.oAuthClient.findUnique).toHaveBeenCalledWith({
            where: { clientId: "public-1" },
            include: { redirectUris: true, application: true },
        });
    });

    it("validateCredentials checks a confidential client's secret against its bcrypt hash", async () => {
        const hash = await bcrypt.hash("right-secret", 4);
        p.oAuthClient.findUnique.mockResolvedValue(client({ clientSecretHash: hash }));
        await expect(clientService.validateCredentials("public-1", "wrong-secret")).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_client",
            message: "Invalid client credentials",
        });
        await expect(clientService.validateCredentials("public-1", "right-secret")).resolves.toMatchObject({
            id: "row-1",
        });
    });

    it("validateCredentials fails closed (500) for a confidential client with no stored secret", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(client({ clientSecretHash: null }));
        await expect(clientService.validateCredentials("public-1", "anything")).rejects.toMatchObject({
            statusCode: 500,
            code: "system_error",
        });
    });

    it("validateCredentials does not require a secret for a public client", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(client({ clientType: "PUBLIC", clientSecretHash: null }));
        await expect(clientService.validateCredentials("public-1", "")).resolves.toMatchObject({
            clientType: "PUBLIC",
        });
    });

    it("validateRedirectUri requires an exact match with a registered URI", () => {
        const c = client();
        expect(() => clientService.validateRedirectUri(c, "https://app.example.com/cb")).not.toThrow();
        for (const bad of [
            "https://app.example.com/cb/",
            "https://app.example.com/cb?x=1",
            "https://evil.example.com/cb",
        ]) {
            expect(() => clientService.validateRedirectUri(c, bad)).toThrow(
                expect.objectContaining({ code: "invalid_redirect_uri" })
            );
        }
    });

    it("sanitize strips the secret hash", () => {
        const s = clientService.sanitize(client());
        expect(s).not.toHaveProperty("clientSecretHash");
        expect(s.id).toBe("row-1");
    });
});

describe("clientRepository", () => {
    it("findById delegates to the internal-id lookup with the joined application", async () => {
        await clientRepository.findById("row-1");
        expect(p.oAuthClient.findUnique).toHaveBeenCalledWith({
            where: { id: "row-1" },
            include: { redirectUris: true, application: true },
        });
    });

    it("findAllByApplication selects only the list-page summary fields", async () => {
        p.oAuthClient.findMany.mockResolvedValue([]);
        await clientRepository.findAllByApplication("app-1");
        expect(p.oAuthClient.findMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1" },
            select: {
                id: true,
                name: true,
                platform: true,
                clientId: true,
                enabled: true,
                clientType: true,
                createdAt: true,
            },
            orderBy: { createdAt: "asc" },
        });
    });

    it("update replaces redirect URIs wholesale when provided, then updates the remaining fields", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(client());
        await clientRepository.update("row-1", { name: "New", redirectUris: ["https://a/1", "https://a/2"] });
        expect(p.redirectUri.deleteMany).toHaveBeenCalledWith({ where: { oauthClientId: "row-1" } });
        expect(p.redirectUri.createMany).toHaveBeenCalledWith({
            data: [
                { oauthClientId: "row-1", redirectUri: "https://a/1" },
                { oauthClientId: "row-1", redirectUri: "https://a/2" },
            ],
        });
        expect(p.oAuthClient.update).toHaveBeenCalledWith({ where: { id: "row-1" }, data: { name: "New" } });
    });

    it("update leaves redirect URIs alone when not provided", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(client());
        await clientRepository.update("row-1", { enabled: false });
        expect(p.redirectUri.deleteMany).not.toHaveBeenCalled();
        expect(p.oAuthClient.update).toHaveBeenCalledWith({ where: { id: "row-1" }, data: { enabled: false } });
    });

    it("isOwner is false for a missing client", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(null);
        expect(await clientRepository.isOwner("row-1", "owner-1")).toBe(false);
    });

    it("deleteOne removes the client's dependent rows and nulls (not deletes) audit references in one transaction", async () => {
        for (const model of [
            "authorizationCode",
            "accessToken",
            "refreshToken",
            "redirectUri",
            "signingKey",
            "webhookSubscription",
            "apiKey",
        ]) {
            p[model].deleteMany.mockReturnValue(`del:${model}`);
        }
        p.auditLog.updateMany.mockReturnValue("null:auditLog");
        p.oAuthClient.delete.mockReturnValue("del:client");

        await clientRepository.deleteOne("row-1");

        const ops = p.$transaction.mock.calls[0][0];
        expect(ops).toEqual([
            "del:authorizationCode",
            "del:accessToken",
            "del:refreshToken",
            "del:redirectUri",
            "del:signingKey",
            "del:webhookSubscription",
            "del:apiKey",
            "null:auditLog",
            "del:client",
        ]);
        expect(p.auditLog.updateMany).toHaveBeenCalledWith({
            where: { oauthClientId: "row-1" },
            data: { oauthClientId: null },
        });
        expect(p.oAuthClient.delete).toHaveBeenCalledWith({ where: { id: "row-1" } });
        expect(p.auditLog.deleteMany).not.toHaveBeenCalled();
    });
});

describe("clientController", () => {
    it("getOne 404s for an unknown client", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(null);
        const { req, res, next } = rr();
        await clientController.getOne(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "client_not_found" });
    });

    it("getOne returns the sanitized client to its owner without an admin check", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(client());
        const { req, res, next } = rr();
        await clientController.getOne(req, res, next);
        expect(permissionService.isInternalAdmin).not.toHaveBeenCalled();
        expect(res.json.mock.calls[0][0]).not.toHaveProperty("clientSecretHash");
        expect(res.json.mock.calls[0][0].id).toBe("row-1");
    });

    it("getOne lets an internal admin read another owner's client and forbids everyone else", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(client());
        (permissionService.isInternalAdmin as any).mockResolvedValueOnce(true);
        const a = rr({ user: { id: "admin-1" } });
        await clientController.getOne(a.req, a.res, a.next);
        expect(a.res.json).toHaveBeenCalled();

        (permissionService.isInternalAdmin as any).mockResolvedValueOnce(false);
        const b = rr({ user: { id: "stranger" } });
        await clientController.getOne(b.req, b.res, b.next);
        expect(b.next.mock.calls[0][0]).toMatchObject({ statusCode: 403, code: "forbidden" });
        expect(b.res.json).not.toHaveBeenCalled();
    });

    it("update 404s for an unknown client", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(null);
        const { req, res, next } = rr({ body: { name: "x" } });
        await clientController.update(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "invalid_client_id" });
    });

    it("update rejects a body that fails the schema (e.g. non-positive lifetime) with 400", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(client());
        const { req, res, next } = rr({ body: { accessTokenLifetimeSeconds: -5 } });
        await clientController.update(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "validation_error" });
        expect(p.oAuthClient.update).not.toHaveBeenCalled();
    });

    it("update ignores refreshRotationEnabled from self-service callers (not in the schema)", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } })
            .mockResolvedValue(client());
        const { req, res, next } = rr({ body: { name: "Renamed", refreshRotationEnabled: false } });
        await clientController.update(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(p.oAuthClient.update).toHaveBeenCalledWith({ where: { id: "row-1" }, data: { name: "Renamed" } });
    });

    it("update forbids non-owners", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } });
        const { req, res, next } = rr({ user: { id: "stranger" }, body: { name: "x" } });
        await clientController.update(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403, code: "forbidden" });
        expect(p.oAuthClient.update).not.toHaveBeenCalled();
    });

    it("update validates scopes and redirect URIs it is given", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } });
        const a = rr({ body: { allowedScopes: "openid superuser" } });
        await clientController.update(a.req, a.res, a.next);
        expect(a.next.mock.calls[0][0]).toMatchObject({ code: "invalid_scope" });

        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } });
        const b = rr({ body: { redirectUris: [] } });
        await clientController.update(b.req, b.res, b.next);
        expect(b.next.mock.calls[0][0]).toMatchObject({ code: "invalid_redirect_uri" });
        expect(p.oAuthClient.update).not.toHaveBeenCalled();
    });

    it("update with an ordinary change audits, fires application.updated and returns the sanitized client without revocation", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } })
            .mockResolvedValue(client({ name: "Renamed" }));
        const { req, res, next } = rr({ body: { name: "Renamed", enabled: true } });
        await clientController.update(req, res, next);

        expect(tokenService.revokeAllTokensForClient).not.toHaveBeenCalled();
        expect(auditService.logApplicationUpdated).toHaveBeenCalledWith(
            "owner-1",
            "app-1",
            "203.0.113.2",
            "ua",
            undefined
        );
        expect(webhookService.deliverEventForClient).toHaveBeenCalledWith("application.updated", "row-1", {
            clientId: "row-1",
            name: "Renamed",
        });
        const body = res.json.mock.calls[0][0];
        expect(body).not.toHaveProperty("clientSecretHash");
        expect(body).not.toHaveProperty("revoked");
    });

    it("update disabling an enabled client revokes its tokens and reports the counts", async () => {
        const revoked = { accessTokensBlacklisted: 2, refreshTokensRevoked: 3 };
        (tokenService.revokeAllTokensForClient as any).mockResolvedValue(revoked);
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } })
            .mockResolvedValue(client({ enabled: false }));
        const { req, res, next } = rr({ body: { enabled: false } });
        await clientController.update(req, res, next);

        expect(tokenService.revokeAllTokensForClient).toHaveBeenCalledWith("row-1");
        expect(auditService.logApplicationUpdated).toHaveBeenCalledWith("owner-1", "app-1", "203.0.113.2", "ua", {
            revoked,
        });
        expect(res.json.mock.calls[0][0].revoked).toEqual(revoked);
    });

    it("rotateSecret 404s for an unknown client", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(null);
        const { req, res, next } = rr();
        await clientController.rotateSecret(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "client_not_found" });
    });

    it("rotateSecret returns the new raw secret once, stores its hash and audits", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } })
            .mockResolvedValueOnce(client());
        const { req, res, next } = rr();
        await clientController.rotateSecret(req, res, next);

        expect(next).not.toHaveBeenCalled();
        const body = res.json.mock.calls[0][0];
        expect(body.clientSecret).toMatch(/^[0-9a-f]{64}$/);
        expect(body.client).not.toHaveProperty("clientSecretHash");
        const { where, data } = p.oAuthClient.update.mock.calls[0][0];
        expect(where).toEqual({ id: "row-1" });
        expect(await bcrypt.compare(body.clientSecret, data.clientSecretHash)).toBe(true);
        expect(auditService.logOAuthClientSecretRotated).toHaveBeenCalledWith("owner-1", "row-1", "203.0.113.2", "ua");
    });

    it("deleteOne 404s for an unknown client", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(null);
        const { req, res, next } = rr();
        await clientController.deleteOne(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "client_not_found" });
    });

    it("deleteOne forbids a non-owner non-admin and deletes nothing", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } });
        (permissionService.isInternalAdmin as any).mockResolvedValue(false);
        const { req, res, next } = rr({ user: { id: "stranger" } });
        await clientController.deleteOne(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403, code: "forbidden" });
        expect(p.$transaction).not.toHaveBeenCalled();
        expect(auditService.logApplicationDeleted).not.toHaveBeenCalled();
    });

    it("deleteOne lets the owner delete, auditing first", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } });
        const { req, res, next } = rr();
        await clientController.deleteOne(req, res, next);
        expect(permissionService.isInternalAdmin).not.toHaveBeenCalled();
        expect(auditService.logApplicationDeleted).toHaveBeenCalledWith("owner-1", "app-1", "203.0.113.2", "ua");
        expect(p.$transaction).toHaveBeenCalledTimes(1);
        expect(res.json).toHaveBeenCalledWith({ message: "OAuth client deleted" });
    });

    it("deleteOne lets an internal admin delete another owner's client", async () => {
        p.oAuthClient.findUnique
            .mockResolvedValueOnce(client())
            .mockResolvedValueOnce({ application: { ownerId: "owner-1" } });
        (permissionService.isInternalAdmin as any).mockResolvedValue(true);
        const { req, res, next } = rr({ user: { id: "admin-1" } });
        await clientController.deleteOne(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(p.$transaction).toHaveBeenCalledTimes(1);
    });

    it("listAll returns every client sanitized", async () => {
        p.oAuthClient.findMany.mockResolvedValue([client(), client({ id: "row-2" })]);
        const { req, res, next } = rr();
        await clientController.listAll(req, res, next);
        expect(p.oAuthClient.findMany).toHaveBeenCalledWith({
            include: { redirectUris: true, application: true },
            orderBy: { createdAt: "desc" },
        });
        const body = res.json.mock.calls[0][0];
        expect(body.map((c: any) => c.id)).toEqual(["row-1", "row-2"]);
        for (const c of body) expect(c).not.toHaveProperty("clientSecretHash");
    });

    it("listAll forwards errors", async () => {
        p.oAuthClient.findMany.mockRejectedValue(new Error("db"));
        const { req, res, next } = rr();
        await clientController.listAll(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
    });
});

describe("clientSessionsController", () => {
    const CHROME =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    it("list returns this client's live refresh-token sessions with a display name and parsed device", async () => {
        const createdAt = new Date("2026-05-01T00:00:00Z");
        const expiresAt = new Date("2026-07-01T00:00:00Z");
        const base = { ipAddress: "198.51.100.1", createdAt, expiresAt };
        p.refreshToken.findMany.mockResolvedValue([
            {
                ...base,
                id: "rt-1",
                userId: "u1",
                userAgent: CHROME,
                user: { email: "a@x.io", username: "ally", givenName: "Ada", familyName: "Lovelace" },
            },
            {
                ...base,
                id: "rt-2",
                userId: "u2",
                userAgent: null,
                user: { email: "b@x.io", username: "bob", givenName: null, familyName: null },
            },
            {
                ...base,
                id: "rt-3",
                userId: "u3",
                userAgent: "",
                user: { email: "c@x.io", username: null, givenName: null, familyName: null },
            },
            {
                ...base,
                id: "rt-4",
                userId: "u4",
                userAgent: "curl/8.0",
                user: { email: "d@x.io", username: null, givenName: "Dee", familyName: null },
            },
            {
                ...base,
                id: "rt-5",
                userId: "u5",
                userAgent:
                    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
                user: { email: "e@x.io", username: null, givenName: null, familyName: "Eve" },
            },
        ]);
        const { req, res, next } = rr();
        await clientSessionsController.list(req, res, next);

        expect(p.refreshToken.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { oauthClientId: "row-1", revokedAt: null, expiresAt: { gt: NOW } },
                orderBy: { createdAt: "desc" },
            })
        );
        const { sessions } = res.json.mock.calls[0][0];
        expect(sessions.map((s: any) => s.name)).toEqual(["Ada Lovelace", "bob", "c@x.io", "Dee", "Eve"]);
        expect(sessions[0].device).toEqual({ browser: "Chrome 120.0.0.0", os: "Windows 10", deviceType: "desktop" });
        expect(sessions[1].device).toEqual({ browser: "Unknown", os: "Unknown", deviceType: "desktop" });
        expect(sessions[3].device).toEqual({ browser: "Unknown", os: "Unknown", deviceType: "desktop" });
        expect(sessions[4].device).toMatchObject({ os: "iOS 17.0", deviceType: "mobile" });
        expect(sessions[0]).toEqual(
            expect.objectContaining({
                id: "rt-1",
                userId: "u1",
                email: "a@x.io",
                ipAddress: "198.51.100.1",
                createdAt,
                expiresAt,
            })
        );
        expect(sessions[0]).not.toHaveProperty("tokenHash");
    });

    it("list forwards DB errors", async () => {
        p.refreshToken.findMany.mockRejectedValue(new Error("db"));
        const { req, res, next } = rr();
        await clientSessionsController.list(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
    });

    it("revoke requires a session id", async () => {
        const { req, res, next } = rr({ params: { id: "row-1" } });
        await clientSessionsController.revoke(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "missing_session" });
        expect(tokenService.revokeSessionById).not.toHaveBeenCalled();
    });

    it("revoke revokes the session scoped to this client, audits it and fires session.revoked", async () => {
        (tokenService.revokeSessionById as any).mockResolvedValue({ userId: "u9" });
        const { req, res, next } = rr({ params: { id: "row-1", sessionId: "rt-1" } });
        await clientSessionsController.revoke(req, res, next);

        expect(tokenService.revokeSessionById).toHaveBeenCalledWith("rt-1", "row-1");
        expect(auditService.log).toHaveBeenCalledWith({
            category: "CONSOLE",
            action: "SESSION_REVOKED",
            status: "SUCCESS",
            actorId: "owner-1",
            targetUserId: "u9",
            oauthClientId: "row-1",
            resourceType: "SESSION",
            resourceId: "rt-1",
            ip: "203.0.113.2",
            userAgent: "ua",
        });
        expect(webhookService.deliverEventForClient).toHaveBeenCalledWith("session.revoked", "row-1", {
            clientId: "row-1",
            userId: "u9",
            sessionId: "rt-1",
        });
        expect(res.json).toHaveBeenCalledWith({ message: "Session revoked" });
    });

    it("revoke propagates a not-found from the token service without auditing", async () => {
        (tokenService.revokeSessionById as any).mockRejectedValue(Object.assign(new Error("nf"), { statusCode: 404 }));
        const { req, res, next } = rr({ params: { id: "row-1", sessionId: "rt-x" } });
        await clientSessionsController.revoke(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404 });
        expect(auditService.log).not.toHaveBeenCalled();
    });
});

describe("clientOAuthProviderService", () => {
    it("validate rejects credentials for a provider that is not a sign-in method", () => {
        expect(() =>
            clientOAuthProviderService.validate("email", [
                { provider: "google", providerClientId: "g", providerClientSecret: "s" },
            ])
        ).toThrow(expect.objectContaining({ statusCode: 400, code: "unused_oauth_credentials" }));
    });

    it("validate allows a sign-in method whose credentials are not configured yet", () => {
        expect(() =>
            clientOAuthProviderService.validate("email google github", [
                { provider: "github", providerClientId: "g", providerClientSecret: "s" },
            ])
        ).not.toThrow();
        expect(() => clientOAuthProviderService.validate("google", [])).not.toThrow();
    });

    it("getMissingOAuthProviders lists enabled social methods without credentials", () => {
        expect(clientOAuthProviderService.getMissingOAuthProviders("email google github", ["github"])).toEqual([
            "google",
        ]);
        expect(clientOAuthProviderService.getMissingOAuthProviders("email", [])).toEqual([]);
    });

    it("createForClient stores each provider secret encrypted (iv:tag:ciphertext), never in plaintext", async () => {
        await clientOAuthProviderService.createForClient("app-1", [
            { provider: "google", providerClientId: "gid", providerClientSecret: "g-secret" },
            { provider: "github", providerClientId: "hid", providerClientSecret: "h-secret" },
        ]);
        expect(p.applicationOAuthProvider.create).toHaveBeenCalledTimes(2);
        const { data } = p.applicationOAuthProvider.create.mock.calls[0][0];
        expect(data).toMatchObject({ applicationId: "app-1", provider: "google", providerClientId: "gid" });
        expect(data.providerClientSecretEnc).not.toContain("g-secret");
        const [iv, tag, enc] = data.providerClientSecretEnc.split(":");
        expect(encryptionService.decrypt(enc, iv, tag)).toBe("g-secret");
    });

    it("listForClient exposes client ids and the shared callback URL but no secrets", async () => {
        p.applicationOAuthProvider.findMany.mockResolvedValue([
            { provider: "google", providerClientId: "gid", providerClientSecretEnc: "x:y:z" },
        ]);
        expect(await clientOAuthProviderService.listForClient("app-1")).toEqual([
            {
                provider: "google",
                providerClientId: "gid",
                callbackUrl: `${env.AUTH_SERVER_URL}/oauth/providers/google/callback`,
            },
        ]);
        expect(p.applicationOAuthProvider.findMany).toHaveBeenCalledWith({ where: { applicationId: "app-1" } });
    });

    it("upsertForClient upserts by (application, provider) with a freshly encrypted secret", async () => {
        await clientOAuthProviderService.upsertForClient("app-1", "github", "hid", "h-secret");
        const arg = p.applicationOAuthProvider.upsert.mock.calls[0][0];
        expect(arg.where).toEqual({ applicationId_provider: { applicationId: "app-1", provider: "github" } });
        expect(arg.create).toMatchObject({ applicationId: "app-1", provider: "github", providerClientId: "hid" });
        expect(arg.update.providerClientId).toBe("hid");
        expect(arg.update.providerClientSecretEnc).toBe(arg.create.providerClientSecretEnc);
        const [iv, tag, enc] = arg.create.providerClientSecretEnc.split(":");
        expect(encryptionService.decrypt(enc, iv, tag)).toBe("h-secret");
    });

    it("removeForClient deletes only that provider for that application", async () => {
        await clientOAuthProviderService.removeForClient("app-1", "google");
        expect(p.applicationOAuthProvider.deleteMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1", provider: "google" },
        });
    });

    it("getDecryptedCredentials round-trips the stored secret and returns null when not configured", async () => {
        const { encrypted, iv, authTag } = encryptionService.encrypt("top-secret");
        p.applicationOAuthProvider.findUnique.mockResolvedValueOnce({
            providerClientId: "gid",
            providerClientSecretEnc: `${iv}:${authTag}:${encrypted}`,
        });
        expect(await clientOAuthProviderService.getDecryptedCredentials("app-1", "google")).toEqual({
            providerClientId: "gid",
            providerClientSecret: "top-secret",
        });

        p.applicationOAuthProvider.findUnique.mockResolvedValueOnce(null);
        expect(await clientOAuthProviderService.getDecryptedCredentials("app-1", "google")).toBeNull();
    });
});

describe("startClientRetentionJob", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("purges applications deactivated more than 30 days ago immediately and then daily", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        (applicationRepository.purgeDeactivatedBefore as any).mockResolvedValue(["a", "b"]);
        const log = vi.spyOn(console, "log").mockImplementation(() => {});
        const { startClientRetentionJob } = await import("../client-retention.job.js");

        startClientRetentionJob();
        await vi.advanceTimersByTimeAsync(0);
        expect(applicationRepository.purgeDeactivatedBefore).toHaveBeenCalledWith(
            new Date(NOW.getTime() - 30 * 24 * 3600 * 1000)
        );
        expect(log).toHaveBeenCalledWith(expect.stringContaining("purged 2 application(s)"));

        (applicationRepository.purgeDeactivatedBefore as any).mockResolvedValue([]);
        log.mockClear();
        await vi.advanceTimersByTimeAsync(24 * 3600 * 1000);
        expect(applicationRepository.purgeDeactivatedBefore).toHaveBeenCalledTimes(2);
        expect(log).not.toHaveBeenCalled();
        vi.clearAllTimers();
    });

    it("logs and swallows a purge failure instead of crashing the process", async () => {
        vi.useFakeTimers();
        (applicationRepository.purgeDeactivatedBefore as any).mockRejectedValue(new Error("db down"));
        const err = vi.spyOn(console, "error").mockImplementation(() => {});
        const { startClientRetentionJob } = await import("../client-retention.job.js");

        startClientRetentionJob();
        await vi.advanceTimersByTimeAsync(0);
        expect(err).toHaveBeenCalledWith("Client retention job failed:", expect.any(Error));
        vi.clearAllTimers();
    });
});
