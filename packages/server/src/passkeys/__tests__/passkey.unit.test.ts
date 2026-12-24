import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@simplewebauthn/server", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@simplewebauthn/server")>();
    return {
        ...actual,
        verifyRegistrationResponse: vi.fn(),
        verifyAuthenticationResponse: vi.fn(),
    };
});

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), del: vi.fn(), setex: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        user: { findUnique: vi.fn() },
        passkeyCredential: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logPasskeyFailed: vi.fn(),
        logPasskeyRegistered: vi.fn(),
        logPasskeyRemoved: vi.fn(),
        logPasskeyVerified: vi.fn(),
        logLogin: vi.fn(),
    },
}));

vi.mock("../../session/session.service.js", () => ({
    sessionService: { createSession: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { IssueDirectLoginTokenSet: vi.fn() },
}));

vi.mock("../../clients/system-client.service.js", () => ({
    systemClientService: { getGlobalSystemClient: vi.fn() },
}));

vi.mock("../../security/security-verification.service.js", () => ({
    securityVerificationService: { consumeVerification: vi.fn() },
}));

vi.mock("../../oauth/services/authorization-code.service.js", () => ({
    authorizationCodeService: { getOAuthSession: vi.fn() },
}));

vi.mock("../../oauth/services/consent-flow.service.js", () => ({
    consentFlowService: { continueAuthorization: vi.fn() },
}));

vi.mock("../../users/user.service.js", () => ({
    userServices: {
        sanitize: (u: any) => {
            const { passwordHash, mfaSecret, ...safe } = u;
            return safe;
        },
    },
}));

import { verifyRegistrationResponse, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { passkeyService } from "../passkey.service.js";
import { passkeyRepository } from "../passkey.repository.js";
import { passkeyController } from "../passkey.controller.js";
import { redis } from "../../lib/redis.js";
import { prisma } from "../../lib/prisma.js";
import { auditService } from "../../audit/audit.service.js";
import { sessionService } from "../../session/session.service.js";
import { tokenService } from "../../token/index.js";
import { systemClientService } from "../../clients/system-client.service.js";
import { securityVerificationService } from "../../security/security-verification.service.js";
import { authorizationCodeService } from "../../oauth/services/authorization-code.service.js";
import { consentFlowService } from "../../oauth/services/consent-flow.service.js";
import { env } from "../../lib/env.js";

const cred = prisma.passkeyCredential as any;
const NOW = new Date("2026-06-01T00:00:00Z");
const PUBKEY = new Uint8Array([1, 2, 3, 4, 5]);

const STORED = {
    id: "pk-1",
    userId: "u1",
    credentialId: "cred-abc",
    publicKey: isoBase64URL.fromBuffer(PUBKEY),
    counter: 5n,
    transports: "internal,hybrid",
    name: "Laptop",
    deviceType: "multiDevice",
    backedUp: true,
    createdAt: NOW,
    lastUsedAt: null,
};

const USER = { id: "u1", email: "u1@example.com", role: "USER", isActive: true, passwordHash: "h", mfaSecret: "s" };

function reqRes(extra: Record<string, unknown> = {}) {
    const req: any = {
        user: { id: "u1" },
        ip: "203.0.113.9",
        get: () => "ua",
        headers: {},
        params: {},
        body: {},
        ...extra,
    };
    const res: any = { json: vi.fn(), cookie: vi.fn() };
    res.status = vi.fn(() => res);
    const next = vi.fn();
    return { req, res, next };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe("passkeyService.generateRegistrationOptionsFor", () => {
    it("requires resident keys + user verification, excludes existing credentials and stores the challenge for 5 minutes", async () => {
        cred.findMany.mockResolvedValue([{ credentialId: "existing-1" }]);
        const options = await passkeyService.generateRegistrationOptionsFor("u1", "u1@example.com");

        expect(cred.findMany).toHaveBeenCalledWith({ where: { userId: "u1" }, orderBy: { createdAt: "desc" } });
        expect(options.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
        expect(options.excludeCredentials?.map((c) => c.id)).toEqual(["existing-1"]);
        expect(options.user.name).toBe("u1@example.com");
        expect(options.rp.id).toBe(env.PASSKEY_RP_ID ?? new URL(env.AUTH_SERVER_URL).hostname);
        expect(redis.setex).toHaveBeenCalledWith("passkey:reg-challenge:u1", 300, options.challenge);
    });
});

describe("passkeyService.verifyRegistration", () => {
    it("rejects with 400 invalid_state when no challenge is pending", async () => {
        (redis.get as any).mockResolvedValue(null);
        await expect(passkeyService.verifyRegistration("u1", {} as any, "x")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_state",
        });
        expect(verifyRegistrationResponse).not.toHaveBeenCalled();
    });

    it("rejects with 400 verification_failed when the library reports unverified", async () => {
        (redis.get as any).mockResolvedValue("chal");
        (verifyRegistrationResponse as any).mockResolvedValue({ verified: false });
        await expect(passkeyService.verifyRegistration("u1", {} as any, "x")).rejects.toMatchObject({
            statusCode: 400,
            code: "verification_failed",
        });
        expect(redis.del).toHaveBeenCalledWith("passkey:reg-challenge:u1");
        expect(cred.create).not.toHaveBeenCalled();
    });

    it("verifies against the stored challenge and the first-party origins, then persists the credential", async () => {
        (redis.get as any).mockResolvedValue("chal");
        (verifyRegistrationResponse as any).mockResolvedValue({
            verified: true,
            registrationInfo: {
                credential: { id: "cred-new", publicKey: PUBKEY, counter: 0, transports: ["usb", "nfc"] },
                credentialDeviceType: "singleDevice",
                credentialBackedUp: false,
            },
        });
        cred.create.mockImplementation(({ data }: any) => Promise.resolve({ id: "pk-2", ...data }));

        const created = await passkeyService.verifyRegistration("u1", { id: "resp" } as any, "YubiKey");

        const args = (verifyRegistrationResponse as any).mock.calls[0][0];
        expect(args.expectedChallenge).toBe("chal");
        expect(args.expectedOrigin).toEqual([env.ACCOUNTS_URL, env.CONSOLE_URL, env.OAUTH_URL]);
        expect(cred.create).toHaveBeenCalledWith({
            data: {
                userId: "u1",
                credentialId: "cred-new",
                publicKey: isoBase64URL.fromBuffer(PUBKEY),
                counter: 0n,
                deviceType: "singleDevice",
                backedUp: false,
                transports: "usb,nfc",
                name: "YubiKey",
            },
        });
        expect(created.id).toBe("pk-2");
    });
});

describe("passkeyService.generateLoginOptions", () => {
    it("requires user verification and stores the challenge under a fresh state id", async () => {
        const { options, stateId } = await passkeyService.generateLoginOptions();
        expect(options.userVerification).toBe("required");
        expect(options.allowCredentials ?? []).toEqual([]);
        expect(stateId).toMatch(/^[0-9a-f-]{36}$/);
        expect(redis.setex).toHaveBeenCalledWith(`passkey:auth-challenge:${stateId}`, 300, options.challenge);
    });
});

describe("passkeyService.verifyLogin", () => {
    const response = { id: "cred-abc" } as any;

    it("rejects an unknown/expired state with 400 invalid_state", async () => {
        (redis.get as any).mockResolvedValue(null);
        await expect(passkeyService.verifyLogin("st", response)).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_state",
        });
    });

    it("consumes the challenge and rejects an unregistered credential with 401", async () => {
        (redis.get as any).mockResolvedValue("chal");
        cred.findUnique.mockResolvedValue(null);
        await expect(passkeyService.verifyLogin("st", response)).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_credential",
        });
        expect(redis.del).toHaveBeenCalledWith("passkey:auth-challenge:st");
        expect(cred.findUnique).toHaveBeenCalledWith({ where: { credentialId: "cred-abc" } });
    });

    it("rejects with 401 verification_failed when the assertion does not verify and does not bump the counter", async () => {
        (redis.get as any).mockResolvedValue("chal");
        cred.findUnique.mockResolvedValue(STORED);
        (verifyAuthenticationResponse as any).mockResolvedValue({ verified: false });
        await expect(passkeyService.verifyLogin("st", response)).rejects.toMatchObject({
            statusCode: 401,
            code: "verification_failed",
        });
        expect(cred.update).not.toHaveBeenCalled();
    });

    it("verifies with the stored public key/counter/transports, persists the new counter and returns the user", async () => {
        (redis.get as any).mockResolvedValue("chal");
        cred.findUnique.mockResolvedValue(STORED);
        (verifyAuthenticationResponse as any).mockResolvedValue({
            verified: true,
            authenticationInfo: { newCounter: 6 },
        });
        (prisma.user.findUnique as any).mockResolvedValue(USER);

        const user = await passkeyService.verifyLogin("st", response);

        const args = (verifyAuthenticationResponse as any).mock.calls[0][0];
        expect(args.expectedChallenge).toBe("chal");
        expect(args.credential.id).toBe("cred-abc");
        expect(Array.from(args.credential.publicKey)).toEqual(Array.from(PUBKEY));
        expect(args.credential.counter).toBe(5);
        expect(args.credential.transports).toEqual(["internal", "hybrid"]);
        expect(cred.update).toHaveBeenCalledWith({ where: { id: "pk-1" }, data: { counter: 6n, lastUsedAt: NOW } });
        expect(user).toBe(USER);
    });

    it("passes undefined transports when none were stored", async () => {
        (redis.get as any).mockResolvedValue("chal");
        cred.findUnique.mockResolvedValue({ ...STORED, transports: null });
        (verifyAuthenticationResponse as any).mockResolvedValue({
            verified: true,
            authenticationInfo: { newCounter: 6 },
        });
        (prisma.user.findUnique as any).mockResolvedValue(USER);
        await passkeyService.verifyLogin("st", response);
        expect((verifyAuthenticationResponse as any).mock.calls[0][0].credential.transports).toBeUndefined();
    });

    it("rejects 404 when the credential's user no longer exists and 403 when deactivated", async () => {
        (redis.get as any).mockResolvedValue("chal");
        cred.findUnique.mockResolvedValue(STORED);
        (verifyAuthenticationResponse as any).mockResolvedValue({
            verified: true,
            authenticationInfo: { newCounter: 6 },
        });

        (prisma.user.findUnique as any).mockResolvedValueOnce(null);
        await expect(passkeyService.verifyLogin("st", response)).rejects.toMatchObject({
            statusCode: 404,
            code: "user_not_found",
        });

        (prisma.user.findUnique as any).mockResolvedValueOnce({ ...USER, isActive: false });
        await expect(passkeyService.verifyLogin("st", response)).rejects.toMatchObject({
            statusCode: 403,
            code: "account_inactive",
        });
    });
});

describe("passkeyRepository", () => {
    it("countByUserId counts the user's credentials", async () => {
        cred.count.mockResolvedValue(3);
        expect(await passkeyRepository.countByUserId("u1")).toBe(3);
        expect(cred.count).toHaveBeenCalledWith({ where: { userId: "u1" } });
    });

    it("findById / delete address the row by id", async () => {
        await passkeyRepository.findById("pk-1");
        expect(cred.findUnique).toHaveBeenCalledWith({ where: { id: "pk-1" } });
        await passkeyRepository.delete("pk-1");
        expect(cred.delete).toHaveBeenCalledWith({ where: { id: "pk-1" } });
    });
});

describe("passkeyController management endpoints", () => {
    it("list returns only display metadata (never public keys or counters)", async () => {
        cred.findMany.mockResolvedValue([STORED]);
        const { req, res, next } = reqRes();
        await passkeyController.list(req, res, next);
        expect(res.json).toHaveBeenCalledWith([
            { id: "pk-1", name: "Laptop", deviceType: "multiDevice", backedUp: true, createdAt: NOW, lastUsedAt: null },
        ]);
    });

    it("list forwards repository errors", async () => {
        cred.findMany.mockRejectedValue(new Error("db"));
        const { req, res, next } = reqRes();
        await passkeyController.list(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
    });

    it("registerOptions is refused when the step-up verification is missing", async () => {
        (securityVerificationService.consumeVerification as any).mockRejectedValue(
            Object.assign(new Error("nope"), { statusCode: 403 })
        );
        const { req, res, next } = reqRes();
        await passkeyController.registerOptions(req, res, next);
        expect(securityVerificationService.consumeVerification).toHaveBeenCalledWith("u1", "passkey_register");
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
        expect(redis.setex).not.toHaveBeenCalled();
    });

    it("registerOptions returns 404 user_not_found when the user row is gone", async () => {
        (securityVerificationService.consumeVerification as any).mockResolvedValue(undefined);
        (prisma.user.findUnique as any).mockResolvedValue(null);
        const { req, res, next } = reqRes();
        await passkeyController.registerOptions(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "user_not_found" });
    });

    it("registerOptions returns options for the signed-in user after step-up", async () => {
        (securityVerificationService.consumeVerification as any).mockResolvedValue(undefined);
        (prisma.user.findUnique as any).mockResolvedValue(USER);
        cred.findMany.mockResolvedValue([]);
        const { req, res, next } = reqRes();
        await passkeyController.registerOptions(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.json.mock.calls[0][0].user.name).toBe("u1@example.com");
    });

    it("registerVerify rejects a body without a response object (400 validation_error)", async () => {
        const { req, res, next } = reqRes({ body: { name: "x" } });
        await passkeyController.registerVerify(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "validation_error" });
    });

    it("registerVerify defaults a blank name to 'Passkey', audits success and returns 201 without key material", async () => {
        (redis.get as any).mockResolvedValue("chal");
        (verifyRegistrationResponse as any).mockResolvedValue({
            verified: true,
            registrationInfo: {
                credential: { id: "cred-new", publicKey: PUBKEY, counter: 0 },
                credentialDeviceType: "singleDevice",
                credentialBackedUp: false,
            },
        });
        cred.create.mockImplementation(({ data }: any) => Promise.resolve({ id: "pk-2", createdAt: NOW, ...data }));
        const { req, res, next } = reqRes({ body: { response: { id: "x" }, name: "   " } });

        await passkeyController.registerVerify(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(cred.create.mock.calls[0][0].data.name).toBe("Passkey");
        expect(cred.create.mock.calls[0][0].data.transports).toBeUndefined();
        expect(auditService.logPasskeyRegistered).toHaveBeenCalledWith("u1", "203.0.113.9", "ua");
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith({
            id: "pk-2",
            name: "Passkey",
            deviceType: "singleDevice",
            backedUp: false,
            createdAt: NOW,
        });
    });

    it("remove deletes only the caller's own passkey and audits it", async () => {
        (securityVerificationService.consumeVerification as any).mockResolvedValue(undefined);
        cred.findUnique.mockResolvedValue(STORED);
        const { req, res, next } = reqRes({ params: { id: "pk-1" } });
        await passkeyController.remove(req, res, next);
        expect(securityVerificationService.consumeVerification).toHaveBeenCalledWith("u1", "passkey_remove");
        expect(cred.delete).toHaveBeenCalledWith({ where: { id: "pk-1" } });
        expect(auditService.logPasskeyRemoved).toHaveBeenCalledWith("u1", "203.0.113.9", "ua");
        expect(res.json).toHaveBeenCalledWith({ message: "Passkey removed" });
    });

    it("remove answers 404 (not 403) for another user's passkey and deletes nothing", async () => {
        (securityVerificationService.consumeVerification as any).mockResolvedValue(undefined);
        cred.findUnique.mockResolvedValue({ ...STORED, userId: "someone-else" });
        const { req, res, next } = reqRes({ params: { id: "pk-1" } });
        await passkeyController.remove(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "not_found" });
        expect(cred.delete).not.toHaveBeenCalled();
    });
});

describe("passkeyController login endpoints", () => {
    function primeSuccessfulAssertion() {
        (redis.get as any).mockResolvedValue("chal");
        cred.findUnique.mockResolvedValue(STORED);
        (verifyAuthenticationResponse as any).mockResolvedValue({
            verified: true,
            authenticationInfo: { newCounter: 6 },
        });
        (prisma.user.findUnique as any).mockResolvedValue(USER);
    }

    it("loginOptions returns options and a state id", async () => {
        const { req, res, next } = reqRes();
        await passkeyController.loginOptions(req, res, next);
        const body = res.json.mock.calls[0][0];
        expect(body.stateId).toBeTruthy();
        expect(body.options.challenge).toBeTruthy();
    });

    it("loginOptions forwards errors", async () => {
        (redis.setex as any).mockRejectedValueOnce(new Error("redis down"));
        const { req, res, next } = reqRes();
        await passkeyController.loginOptions(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
    });

    it("loginVerify rejects a body missing stateId with 400", async () => {
        const { req, res, next } = reqRes({ body: { response: {} } });
        await passkeyController.loginVerify(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "validation_error" });
    });

    it("loginVerify audits an anonymous failure and propagates the error when the assertion fails", async () => {
        (redis.get as any).mockResolvedValue(null);
        const { req, res, next } = reqRes({ body: { stateId: "st", response: { id: "cred-abc" } } });
        await passkeyController.loginVerify(req, res, next);
        expect(auditService.logPasskeyFailed).toHaveBeenCalledWith(undefined, "203.0.113.9", "ua");
        expect(next.mock.calls[0][0]).toMatchObject({ code: "invalid_state" });
        expect(res.cookie).not.toHaveBeenCalled();
    });

    it("loginVerify with a sessionId resumes the OAuth flow instead of issuing dashboard cookies", async () => {
        primeSuccessfulAssertion();
        const oauthSession = { applicationId: "app-1", clientId: "client-1" };
        (authorizationCodeService.getOAuthSession as any).mockResolvedValue(oauthSession);
        (consentFlowService.continueAuthorization as any).mockResolvedValue({ redirect: "https://rp/cb?code=1" });
        const { req, res, next } = reqRes({
            body: { stateId: "st", response: { id: "cred-abc" }, sessionId: "oauth-sess" },
        });

        await passkeyController.loginVerify(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(auditService.logPasskeyVerified).toHaveBeenCalledWith("u1", "203.0.113.9", "ua", {
            applicationId: "app-1",
            oauthClientId: "client-1",
            correlationId: "oauth-sess",
        });
        expect(consentFlowService.continueAuthorization).toHaveBeenCalledWith({
            sessionId: "oauth-sess",
            oauthSession,
            userId: "u1",
            ip: "203.0.113.9",
            userAgent: "ua",
        });
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://rp/cb?code=1" });
        expect(res.cookie).not.toHaveBeenCalled();
        expect(sessionService.createSession).not.toHaveBeenCalled();
    });

    it("loginVerify without a sessionId creates a session, sets httpOnly cookies for the origin's app and returns the sanitized user", async () => {
        primeSuccessfulAssertion();
        (systemClientService.getGlobalSystemClient as any).mockResolvedValue({ id: "sys-row", clientId: "sys-public" });
        (sessionService.createSession as any).mockResolvedValue("sess-raw");
        (tokenService.IssueDirectLoginTokenSet as any).mockResolvedValue({ accessToken: "AT", refreshToken: "RT" });
        const { req, res, next } = reqRes({
            body: { stateId: "st", response: { id: "cred-abc" } },
            headers: { origin: new URL(env.CONSOLE_URL).origin },
        });

        await passkeyController.loginVerify(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(tokenService.IssueDirectLoginTokenSet).toHaveBeenCalledWith({
            userId: "u1",
            oauthClientId: "sys-row",
            publicClientId: "sys-public",
            role: "USER",
            email: "u1@example.com",
        });
        expect(res.cookie).toHaveBeenCalledWith(
            "session_token",
            "sess-raw",
            expect.objectContaining({ httpOnly: true, secure: false, sameSite: "lax", maxAge: 7 * 24 * 3600 * 1000 })
        );
        expect(res.cookie).toHaveBeenCalledWith(
            "console_access_token",
            "AT",
            expect.objectContaining({ httpOnly: true, path: "/", maxAge: 15 * 60 * 1000 })
        );
        expect(res.cookie).toHaveBeenCalledWith(
            "console_refresh_token",
            "RT",
            expect.objectContaining({ httpOnly: true, path: "/" })
        );
        expect(auditService.logLogin).toHaveBeenCalledWith("u1", "203.0.113.9", "ua");
        const body = res.json.mock.calls[0][0];
        expect(body.user.id).toBe("u1");
        expect(body.user).not.toHaveProperty("passwordHash");
        expect(body.user).not.toHaveProperty("mfaSecret");
    });

    it("loginVerify sets Secure/SameSite=None cookies and scopes admin cookies to /internal-admin in production", async () => {
        vi.stubEnv("NODE_ENV", "production");
        primeSuccessfulAssertion();
        (systemClientService.getGlobalSystemClient as any).mockResolvedValue({ id: "sys-row", clientId: "sys-public" });
        (sessionService.createSession as any).mockResolvedValue("sess-raw");
        (tokenService.IssueDirectLoginTokenSet as any).mockResolvedValue({ accessToken: "AT", refreshToken: "RT" });
        const { req, res, next } = reqRes({
            body: { stateId: "st", response: { id: "cred-abc" } },
            headers: { origin: new URL(env.ADMIN_URL).origin },
        });

        await passkeyController.loginVerify(req, res, next);

        expect(res.cookie).toHaveBeenCalledWith(
            "session_token",
            "sess-raw",
            expect.objectContaining({ secure: true, sameSite: "none" })
        );
        expect(res.cookie).toHaveBeenCalledWith(
            "admin_access_token",
            "AT",
            expect.objectContaining({ secure: true, sameSite: "none", path: "/internal-admin" })
        );
        expect(res.cookie).toHaveBeenCalledWith(
            "admin_refresh_token",
            "RT",
            expect.objectContaining({ path: "/internal-admin" })
        );
    });
});
