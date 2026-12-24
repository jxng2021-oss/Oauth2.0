import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        signingKey: {
            create: vi.fn(),
            findFirst: vi.fn(),
            findMany: vi.fn(),
            findUnique: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        oAuthClient: { findUniqueOrThrow: vi.fn(), findUnique: vi.fn() },
    },
}));

vi.mock("../../metrics/metrics.service.js", () => ({
    metricsService: { incrementJwksUnknownKidCacheHit: vi.fn(), incrementJwksUnknownKidCacheMiss: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logSigningKeyRotated: vi.fn() },
}));

import { keyService, deriveKeyStatus } from "../key.service.js";
import { keyRepository } from "../key.repository.js";
import { jwksController } from "../jwks.controller.js";
import { encryptionService } from "../../lib/encryption.service.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { auditService } from "../../audit/audit.service.js";

const sk = prisma.signingKey as any;
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-06-01T00:00:00Z");

const { publicKey: PUB_PEM, privateKey: PRIV_PEM } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

// A signing-key row exactly as the repository would have stored it (private key encrypted).
function storedRow(overrides: Record<string, unknown> = {}) {
    const { encrypted, iv, authTag } = encryptionService.encrypt(PRIV_PEM);
    return {
        id: "row-1",
        kid: "kid-1",
        oauthClientId: "client-row-1",
        publicKey: PUB_PEM,
        privateKey: encrypted,
        encryptionIv: `${iv}:${authTag}`,
        algorithm: "RS256",
        isActive: true,
        isRevoked: false,
        activeUntil: new Date(NOW.getTime() + 5 * DAY),
        expiresAt: new Date(NOW.getTime() + 15 * DAY),
        createdAt: new Date(NOW.getTime() - 5 * DAY),
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("deriveKeyStatus", () => {
    const future = new Date(NOW.getTime() + DAY);
    const past = new Date(NOW.getTime() - DAY);
    it.each([
        [{ isActive: true, activeUntil: future, expiresAt: future }, "active"],
        [{ isActive: true, activeUntil: past, expiresAt: future }, "deprecated"],
        [{ isActive: true, activeUntil: past, expiresAt: past }, "expired"],
        [{ isActive: true, activeUntil: null, expiresAt: null }, "expired"],
        [{ isActive: false, activeUntil: future, expiresAt: future }, "deprecated"],
        [{ isActive: false, activeUntil: past, expiresAt: past }, "expired"],
        [{ isActive: false, activeUntil: past, expiresAt: future }, "inactive"],
        [{ isActive: false, activeUntil: null, expiresAt: null }, "inactive"],
    ])("%o -> %s", (key, expected) => {
        expect(deriveKeyStatus(key as any, NOW)).toBe(expected);
    });
});

describe("keyRepository", () => {
    it("create encrypts the private key at rest and sets a 10-day active / 20-day total window", async () => {
        sk.create.mockImplementation(({ data }: any) => Promise.resolve({ id: "row-1", ...data }));
        await keyRepository.create({
            kid: "k",
            oauthClientId: "c",
            publicKey: PUB_PEM,
            privateKey: PRIV_PEM,
            algorithm: "RS256",
        });

        const { data } = sk.create.mock.calls[0][0];
        expect(data.privateKey).not.toContain("PRIVATE KEY");
        const [iv, tag] = data.encryptionIv.split(":");
        expect(encryptionService.decrypt(data.privateKey, iv, tag)).toBe(PRIV_PEM);
        expect(data.isActive).toBe(true);
        expect(data.activeUntil).toEqual(new Date(NOW.getTime() + 10 * DAY));
        expect(data.expiresAt).toEqual(new Date(NOW.getTime() + 20 * DAY));
    });

    it("findActive queries only active, in-window keys for that client", async () => {
        await keyRepository.findActive("c");
        expect(sk.findFirst).toHaveBeenCalledWith({
            where: { oauthClientId: "c", isActive: true, activeUntil: { gt: NOW } },
            orderBy: { createdAt: "desc" },
        });
    });

    it("findValidForVerification excludes expired and revoked keys and exposes the public client id", async () => {
        sk.findFirst.mockResolvedValueOnce({ ...storedRow(), oauthClient: { clientId: "public-1" } });
        const k = await keyRepository.findValidForVerification("kid-1");
        expect(sk.findFirst.mock.calls[0][0].where).toEqual({ kid: "kid-1", expiresAt: { gt: NOW }, isRevoked: false });
        expect(k).toEqual({
            kid: "kid-1",
            publicKey: PUB_PEM,
            algorithm: "RS256",
            oauthClientId: "client-row-1",
            publicClientId: "public-1",
        });

        sk.findFirst.mockResolvedValueOnce(null);
        expect(await keyRepository.findValidForVerification("nope")).toBeNull();
    });

    it("findActiveWithDecryptedKey decrypts the stored private key", async () => {
        sk.findFirst.mockResolvedValueOnce(storedRow());
        const k = await keyRepository.findActiveWithDecryptedKey("client-row-1");
        expect(k?.decryptedPrivateKey).toBe(PRIV_PEM);
    });

    it("findActiveWithDecryptedKey / findByKidWithDecryptedKey return null for a missing row or a row without an IV", async () => {
        sk.findFirst.mockResolvedValueOnce(null);
        expect(await keyRepository.findActiveWithDecryptedKey("c")).toBeNull();
        sk.findFirst.mockResolvedValueOnce(storedRow({ encryptionIv: null }));
        expect(await keyRepository.findActiveWithDecryptedKey("c")).toBeNull();
        sk.findUnique.mockResolvedValueOnce(null);
        expect(await keyRepository.findByKidWithDecryptedKey("k")).toBeNull();
        sk.findUnique.mockResolvedValueOnce(storedRow({ encryptionIv: null }));
        expect(await keyRepository.findByKidWithDecryptedKey("k")).toBeNull();
    });

    it("decryption fails loudly when the ciphertext was tampered with", async () => {
        const row = storedRow();
        const tampered = (row.privateKey[0] === "0" ? "1" : "0") + row.privateKey.slice(1);
        sk.findUnique.mockResolvedValueOnce({ ...row, privateKey: tampered });
        await expect(keyRepository.findByKidWithDecryptedKey("kid-1")).rejects.toThrow();
    });

    it("deleteExpiredKeys deletes keys past expiresAt and returns the count", async () => {
        sk.deleteMany.mockResolvedValue({ count: 2 });
        expect(await keyRepository.deleteExpiredKeys()).toBe(2);
        expect(sk.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: NOW } } });
    });

    it("deactivateAll / deactivateById mark keys inactive and stamp rotatedAt", async () => {
        await keyRepository.deactivateAll("c");
        expect(sk.updateMany).toHaveBeenCalledWith({
            where: { oauthClientId: "c", isActive: true },
            data: { isActive: false, rotatedAt: NOW },
        });
        await keyRepository.deactivateById("row-1");
        expect(sk.update).toHaveBeenCalledWith({ where: { id: "row-1" }, data: { isActive: false, rotatedAt: NOW } });
    });
});

describe("keyService.getActiveKey / generateAndStore", () => {
    it("returns the existing active key without generating a new one", async () => {
        sk.findFirst.mockResolvedValueOnce(storedRow());
        const k = await keyService.getActiveKey("client-row-1");
        expect(k.kid).toBe("kid-1");
        expect(sk.create).not.toHaveBeenCalled();
    });

    it("lazily provisions an RSA key and caches only its public half under the public client id", async () => {
        sk.findFirst.mockResolvedValueOnce(null);
        let created: any;
        sk.create.mockImplementation(({ data }: any) => {
            created = { id: "row-new", ...data };
            return Promise.resolve(created);
        });
        sk.findUnique.mockImplementation(() => Promise.resolve(created));
        (prisma.oAuthClient.findUniqueOrThrow as any).mockResolvedValue({ clientId: "public-1" });

        const k = await keyService.getActiveKey("client-row-1");

        expect(k.decryptedPrivateKey).toContain("BEGIN PRIVATE KEY");
        expect(k.algorithm).toBe("RS256");
        expect(crypto.createPublicKey(k.publicKey).asymmetricKeyDetails?.modulusLength).toBe(2048);
        expect(prisma.oAuthClient.findUniqueOrThrow).toHaveBeenCalledWith({
            where: { id: "client-row-1" },
            select: { clientId: true },
        });
        const [cacheKey, ttl, payload] = (redis.setex as any).mock.calls[0];
        expect(cacheKey).toBe(`keys:kid:v2:${k.kid}`);
        expect(ttl).toBe(3600);
        expect(JSON.parse(payload)).toEqual({
            kid: k.kid,
            publicKey: k.publicKey,
            algorithm: "RS256",
            clientId: "public-1",
        });
        expect(payload).not.toContain("PRIVATE");
    });

    it("generateAndStore throws if the freshly created key cannot be read back", async () => {
        sk.create.mockResolvedValue({ kid: "k" });
        sk.findUnique.mockResolvedValue(null);
        await expect(keyService.generateAndStore("c")).rejects.toThrow("Failed to retrieve created key");
        expect(redis.setex).not.toHaveBeenCalled();
    });
});

describe("keyService.getKeyByKid", () => {
    it("returns a cached public key without touching the DB", async () => {
        (redis.get as any).mockResolvedValue(
            JSON.stringify({ kid: "kid-1", publicKey: "p", algorithm: "RS256", clientId: "public-1" })
        );
        expect(await keyService.getKeyByKid("kid-1")).toEqual({
            kid: "kid-1",
            publicKey: "p",
            algorithm: "RS256",
            clientId: "public-1",
        });
        expect(sk.findFirst).not.toHaveBeenCalled();
    });

    it("on a cache miss loads from the DB and caches the public key for an hour", async () => {
        (redis.get as any).mockResolvedValue(null);
        sk.findFirst.mockResolvedValue({ ...storedRow(), oauthClient: { clientId: "public-1" } });
        const k = await keyService.getKeyByKid("kid-1");
        expect(k).toEqual({ kid: "kid-1", publicKey: PUB_PEM, algorithm: "RS256", clientId: "public-1" });
        expect(redis.setex).toHaveBeenCalledWith("keys:kid:v2:kid-1", 3600, JSON.stringify(k));
    });
});

describe("keyService.rotateKeys", () => {
    it("deactivates current keys, evicts their cache entries, issues a new key and purges expired keys", async () => {
        sk.findMany.mockResolvedValueOnce([{ kid: "old-1" }, { kid: "old-2" }]);
        let created: any;
        sk.create.mockImplementation(({ data }: any) => (created = { id: "row-new", ...data }));
        sk.findUnique.mockImplementation(() => Promise.resolve(created));
        (prisma.oAuthClient.findUniqueOrThrow as any).mockResolvedValue({ clientId: "public-1" });
        sk.deleteMany.mockResolvedValue({ count: 3 });
        const log = vi.spyOn(console, "log").mockImplementation(() => {});

        const k = await keyService.rotateKeys("client-row-1");

        expect(sk.updateMany).toHaveBeenCalledWith({
            where: { oauthClientId: "client-row-1", isActive: true },
            data: { isActive: false, rotatedAt: NOW },
        });
        expect(redis.del).toHaveBeenCalledWith("keys:kid:v2:old-1");
        expect(redis.del).toHaveBeenCalledWith("keys:kid:v2:old-2");
        expect(sk.create.mock.calls[0][0].data.oauthClientId).toBe("client-row-1");
        expect(k.kid).toBe(created.kid);
        expect(sk.deleteMany).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith(expect.stringContaining("Deleted 3 expired keys"));
        log.mockRestore();
    });

    it("does not log when nothing expired", async () => {
        sk.findMany.mockResolvedValueOnce([]);
        let created: any;
        sk.create.mockImplementation(({ data }: any) => (created = { id: "row-new", ...data }));
        sk.findUnique.mockImplementation(() => Promise.resolve(created));
        (prisma.oAuthClient.findUniqueOrThrow as any).mockResolvedValue({ clientId: "public-1" });
        sk.deleteMany.mockResolvedValue({ count: 0 });
        const log = vi.spyOn(console, "log").mockImplementation(() => {});
        await keyService.rotateKeys("client-row-1");
        expect(log).not.toHaveBeenCalled();
        log.mockRestore();
    });
});

describe("keyService.listKeys / getJwks", () => {
    it("listKeys returns kid/status/timing only, never key material", async () => {
        sk.findMany.mockResolvedValue([
            storedRow(),
            storedRow({ kid: "kid-0", isActive: false, activeUntil: new Date(NOW.getTime() - DAY) }),
        ]);
        const keys = await keyService.listKeys("client-row-1");
        expect(sk.findMany).toHaveBeenCalledWith({
            where: { oauthClientId: "client-row-1", expiresAt: { gt: NOW } },
            orderBy: { createdAt: "desc" },
        });
        expect(keys.map((k) => [k.kid, k.status])).toEqual([
            ["kid-1", "active"],
            ["kid-0", "inactive"],
        ]);
        for (const k of keys) {
            expect(Object.keys(k).sort()).toEqual(["activeUntil", "createdAt", "expiresAt", "kid", "status"]);
        }
    });

    it("getJwks publishes RSA public JWKs (no private parameters) and flags keys past their active phase as deprecated", async () => {
        sk.findFirst.mockResolvedValueOnce(storedRow());
        sk.findMany.mockResolvedValue([
            storedRow(),
            storedRow({ kid: "kid-0", activeUntil: new Date(NOW.getTime() - DAY) }),
        ]);

        const { keys } = (await keyService.getJwks("client-row-1")) as { keys: any[] };

        expect(keys).toHaveLength(2);
        const pubJwk = crypto.createPublicKey(PUB_PEM).export({ format: "jwk" });
        expect(keys[0]).toEqual({ ...pubJwk, kid: "kid-1", use: "sig", alg: "RS256" });
        expect(keys[1]).toMatchObject({ kid: "kid-0", status: "deprecated" });
        for (const k of keys) {
            for (const priv of ["d", "p", "q", "dp", "dq", "qi"]) expect(k).not.toHaveProperty(priv);
        }
    });
});

describe("keyService.getKeyStatus", () => {
    it("404s for an unknown kid", async () => {
        sk.findUnique.mockResolvedValue(null);
        await expect(keyService.getKeyStatus("nope")).rejects.toMatchObject({ statusCode: 404, code: "key_not_found" });
    });

    it.each([
        [
            "active, 3 days left",
            { isActive: true, activeUntil: 3 * DAY, expiresAt: 13 * DAY },
            { status: "active", daysRemainingActive: 3, daysRemainingTotal: 0 },
        ],
        [
            "active flag but past active phase",
            { isActive: true, activeUntil: -DAY, expiresAt: 2 * DAY },
            { status: "deprecated", daysRemainingActive: 0, daysRemainingTotal: 2 },
        ],
        [
            "active flag, fully expired",
            { isActive: true, activeUntil: -2 * DAY, expiresAt: -DAY },
            { status: "expired", daysRemainingActive: 0, daysRemainingTotal: 0 },
        ],
        [
            "rotated out, still within window",
            { isActive: false, activeUntil: 4 * DAY, expiresAt: 14 * DAY },
            { status: "deprecated", daysRemainingActive: 0, daysRemainingTotal: 4 },
        ],
        [
            "rotated out and expired",
            { isActive: false, activeUntil: -2 * DAY, expiresAt: -DAY },
            { status: "expired", daysRemainingActive: 0, daysRemainingTotal: 0 },
        ],
        [
            "rotated out, between phases",
            { isActive: false, activeUntil: -DAY, expiresAt: DAY },
            { status: "inactive", daysRemainingActive: 0, daysRemainingTotal: 0 },
        ],
        [
            "rotated out, no dates",
            { isActive: false, activeUntil: null, expiresAt: null },
            { status: "inactive", daysRemainingActive: 0, daysRemainingTotal: 0 },
        ],
        [
            "active flag, no dates",
            { isActive: true, activeUntil: null, expiresAt: null },
            { status: "expired", daysRemainingActive: 0, daysRemainingTotal: 0 },
        ],
    ])("%s", async (_name, k: any, expected) => {
        const at = (v: number | null) => (v === null ? null : new Date(NOW.getTime() + v));
        sk.findUnique.mockResolvedValue(
            storedRow({ isActive: k.isActive, activeUntil: at(k.activeUntil), expiresAt: at(k.expiresAt) })
        );
        expect(await keyService.getKeyStatus("kid-1")).toEqual(expected);
    });
});

describe("jwksController", () => {
    function rr(params: Record<string, string>) {
        const req: any = { params, ip: "203.0.113.4", get: () => "ua" };
        const res: any = { json: vi.fn(), setHeader: vi.fn() };
        return { req, res, next: vi.fn() };
    }

    it("getJwks 404s for an unknown client without provisioning a key", async () => {
        (prisma.oAuthClient.findUnique as any).mockResolvedValue(null);
        const { req, res, next } = rr({ id: "ghost" });
        await jwksController.getJwks(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "client_not_found" });
        expect(sk.create).not.toHaveBeenCalled();
        expect(sk.findFirst).not.toHaveBeenCalled();
    });

    it("getJwks serves the JWKS with a 1-hour public cache header", async () => {
        (prisma.oAuthClient.findUnique as any).mockResolvedValue({ id: "client-row-1" });
        sk.findFirst.mockResolvedValueOnce(storedRow());
        sk.findMany.mockResolvedValue([storedRow()]);
        const { req, res, next } = rr({ id: "client-row-1" });
        await jwksController.getJwks(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "public, max-age=3600");
        expect(res.json.mock.calls[0][0].keys[0].kid).toBe("kid-1");
    });

    it("rotateKeys audits the rotation and returns only the new kid and timestamp", async () => {
        sk.findMany.mockResolvedValueOnce([]);
        let created: any;
        sk.create.mockImplementation(({ data }: any) => (created = { id: "row-new", ...data }));
        sk.findUnique.mockImplementation(() => Promise.resolve(created));
        (prisma.oAuthClient.findUniqueOrThrow as any).mockResolvedValue({ clientId: "public-1" });
        sk.deleteMany.mockResolvedValue({ count: 0 });
        const { req, res, next } = rr({ id: "client-row-1" });

        await jwksController.rotateKeys(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(auditService.logSigningKeyRotated).toHaveBeenCalledWith(
            "client-row-1",
            created.kid,
            "203.0.113.4",
            "ua"
        );
        expect(res.json).toHaveBeenCalledWith({
            message: "Key rotated successfully",
            kid: created.kid,
            createdAt: created.createdAt,
        });
    });

    it("rotateKeys forwards failures and does not audit", async () => {
        sk.updateMany.mockRejectedValue(new Error("db"));
        const { req, res, next } = rr({ id: "client-row-1" });
        await jwksController.rotateKeys(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
        expect(auditService.logSigningKeyRotated).not.toHaveBeenCalled();
    });

    it("listKeys wraps the key list", async () => {
        sk.findMany.mockResolvedValue([storedRow()]);
        const { req, res, next } = rr({ id: "client-row-1" });
        await jwksController.listKeys(req, res, next);
        expect(res.json.mock.calls[0][0].keys[0]).toMatchObject({ kid: "kid-1", status: "active" });
    });

    it("listKeys forwards errors", async () => {
        sk.findMany.mockRejectedValue(new Error("db"));
        const { req, res, next } = rr({ id: "c" });
        await jwksController.listKeys(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
    });

    it("getHealth reports the active kid and algorithm without key material", async () => {
        sk.findFirst.mockResolvedValueOnce(storedRow());
        const { req, res, next } = rr({ id: "client-row-1" });
        await jwksController.getHealth(req, res, next);
        expect(res.json).toHaveBeenCalledWith({
            status: "ok",
            activeKid: "kid-1",
            createdAt: storedRow().createdAt,
            algorithm: "RS256",
        });
    });

    it("getHealth forwards errors", async () => {
        sk.findFirst.mockRejectedValue(new Error("db"));
        const { req, res, next } = rr({ id: "c" });
        await jwksController.getHealth(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
    });

    it("getKeyStatus returns the status for a kid owned by the route's client", async () => {
        sk.findUnique.mockResolvedValue(storedRow());
        const { req, res, next } = rr({ id: "client-row-1", kid: "kid-1" });
        await jwksController.getKeyStatus(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.json.mock.calls[0][0].status).toBe("active");
    });

    it("getKeyStatus answers an unknown kid with the same 404 as another client's kid (no existence oracle)", async () => {
        sk.findUnique.mockResolvedValue(null);
        const { req, res, next } = rr({ id: "client-row-1", kid: "no-such-kid" });
        await jwksController.getKeyStatus(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({
            statusCode: 404,
            code: "key_not_found",
            message: "No key found for kid no-such-kid",
        });
        expect(res.json).not.toHaveBeenCalled();
    });

    it("getKeyStatus 404s (not leaks) a kid belonging to another client", async () => {
        sk.findUnique.mockResolvedValue(storedRow({ oauthClientId: "other-client" }));
        const { req, res, next } = rr({ id: "client-row-1", kid: "kid-1" });
        await jwksController.getKeyStatus(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "key_not_found" });
        expect(res.json).not.toHaveBeenCalled();
    });
});
