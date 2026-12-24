import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn(), sadd: vi.fn(), expire: vi.fn(), smembers: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        application: { findUnique: vi.fn() },
        user: { findUnique: vi.fn() },
        passkeyCredential: { count: vi.fn() },
        userSecurityPromptDismissal: { findMany: vi.fn() },
        userConsent: { findUnique: vi.fn(), findFirst: vi.fn() },
        oAuthClient: { findUnique: vi.fn() },
        authorizationCode: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logSecurityEnrollmentRequired: vi.fn(), logAuthCodeGenerated: vi.fn(), logAuthCodeReplay: vi.fn() },
}));

import {
    consentFlowService,
    markSecurityStepPending,
    isSecurityStepPending,
    markSecurityFeatureSatisfied,
} from "../services/consent-flow.service.js";
import { securityPolicyService } from "../services/security-policy.service.js";
import { authorizationCodeService, type OAuthSession } from "../services/authorization-code.service.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { auditService } from "../../audit/audit.service.js";
import { env } from "../../lib/env.js";

const p = prisma as any;
const r = redis as any;
const NOW = new Date("2026-06-01T00:00:00Z");
const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");

const SESSION: OAuthSession = {
    clientId: "row-1",
    applicationId: "app-1",
    redirectUri: "https://rp.example.com/cb",
    state: "st-123",
    codeChallenge: "challenge",
    codeChallengeMethod: "S256",
    scope: "openid email",
    nonce: "n-1",
};

type AppPolicy = {
    mfaEnabled: boolean;
    mfaPolicy: "OPTIONAL" | "REQUIRED";
    passkeysEnabled: boolean;
    passkeysPolicy: "OPTIONAL" | "REQUIRED";
};
const NO_POLICY: AppPolicy = {
    mfaEnabled: false,
    mfaPolicy: "OPTIONAL",
    passkeysEnabled: false,
    passkeysPolicy: "OPTIONAL",
};

function arrange(
    opts: { app?: Partial<AppPolicy> | null; mfaEnabled?: boolean; passkeys?: number; dismissed?: string[] } = {}
) {
    const app = opts.app === null ? null : { ...NO_POLICY, ...opts.app };
    p.application.findUnique.mockImplementation(({ select }: any) =>
        Promise.resolve(
            app &&
                (select.mfaPolicy && !select.mfaEnabled
                    ? { mfaPolicy: app.mfaPolicy, passkeysPolicy: app.passkeysPolicy }
                    : app)
        )
    );
    p.user.findUnique.mockResolvedValue({ mfaEnabled: opts.mfaEnabled ?? false });
    p.passkeyCredential.count.mockResolvedValue(opts.passkeys ?? 0);
    p.userSecurityPromptDismissal.findMany.mockResolvedValue((opts.dismissed ?? []).map((feature) => ({ feature })));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    r.smembers.mockResolvedValue([]);
    p.oAuthClient.findUnique.mockResolvedValue({
        application: { name: "Acme", appearance: "dark", logoUri: "https://acme/logo.png" },
    });
});
afterEach(() => vi.useRealTimers());

describe("securityPolicyService.evaluate", () => {
    it("returns null when the application or user does not exist", async () => {
        arrange({ app: null });
        expect(await securityPolicyService.evaluate("u1", "app-1")).toBeNull();
        arrange();
        p.user.findUnique.mockResolvedValue(null);
        expect(await securityPolicyService.evaluate("u1", "app-1")).toBeNull();
    });

    it("returns null when neither feature is enabled", async () => {
        arrange();
        expect(await securityPolicyService.evaluate("u1", "app-1")).toBeNull();
    });

    it.each([
        [
            "required MFA, not enrolled -> enroll",
            { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            false,
            0,
            [],
            { type: "enroll", feature: "mfa" },
        ],
        [
            "required MFA, enrolled -> verify",
            { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            true,
            0,
            [],
            { type: "verify", feature: "mfa" },
        ],
        [
            "optional MFA, enrolled -> verify",
            { mfaEnabled: true, mfaPolicy: "OPTIONAL" },
            true,
            0,
            [],
            { type: "verify", feature: "mfa" },
        ],
        [
            "optional MFA, not enrolled -> prompt",
            { mfaEnabled: true, mfaPolicy: "OPTIONAL" },
            false,
            0,
            [],
            { type: "prompt", feature: "mfa" },
        ],
        [
            "optional MFA, prompt dismissed -> nothing",
            { mfaEnabled: true, mfaPolicy: "OPTIONAL" },
            false,
            0,
            ["MFA"],
            null,
        ],
        [
            "required passkey, none -> enroll",
            { passkeysEnabled: true, passkeysPolicy: "REQUIRED" },
            false,
            0,
            [],
            { type: "enroll", feature: "passkey" },
        ],
        [
            "optional passkey, has one -> verify",
            { passkeysEnabled: true, passkeysPolicy: "OPTIONAL" },
            false,
            1,
            [],
            { type: "verify", feature: "passkey" },
        ],
        [
            "optional passkey dismissed -> nothing",
            { passkeysEnabled: true, passkeysPolicy: "OPTIONAL" },
            false,
            0,
            ["PASSKEY"],
            null,
        ],
    ])("%s", async (_n, app, mfaEnabled, passkeys, dismissed, expected) => {
        arrange({ app: app as any, mfaEnabled, passkeys, dismissed });
        expect(await securityPolicyService.evaluate("u1", "app-1")).toEqual(expected);
    });

    it("an enrolled passkey satisfies a required MFA policy (only the passkey is verified)", async () => {
        arrange({
            app: { mfaEnabled: true, mfaPolicy: "REQUIRED", passkeysEnabled: true, passkeysPolicy: "OPTIONAL" },
            passkeys: 2,
        });
        expect(await securityPolicyService.evaluate("u1", "app-1")).toEqual({ type: "verify", feature: "passkey" });
    });

    it("an optional passkey prompt does not let the user skip a required MFA enrollment (mandatory wins)", async () => {
        arrange({
            app: { mfaEnabled: true, mfaPolicy: "REQUIRED", passkeysEnabled: true, passkeysPolicy: "OPTIONAL" },
            passkeys: 0,
        });
        expect(await securityPolicyService.evaluate("u1", "app-1")).toEqual({ type: "enroll", feature: "mfa" });
    });

    it("with two prompts, the passkey prompt comes first", async () => {
        arrange({
            app: { mfaEnabled: true, mfaPolicy: "OPTIONAL", passkeysEnabled: true, passkeysPolicy: "OPTIONAL" },
        });
        expect(await securityPolicyService.evaluate("u1", "app-1")).toEqual({ type: "prompt", feature: "passkey" });
    });

    it("features already satisfied in this OAuth session are not asked again", async () => {
        arrange({
            app: { mfaEnabled: true, mfaPolicy: "REQUIRED", passkeysEnabled: true, passkeysPolicy: "REQUIRED" },
            mfaEnabled: true,
            passkeys: 0,
        });
        expect(await securityPolicyService.evaluate("u1", "app-1", new Set(["passkey"]))).toEqual({
            type: "verify",
            feature: "mfa",
        });
        expect(await securityPolicyService.evaluate("u1", "app-1", new Set(["passkey", "mfa"]))).toBeNull();
    });

    it("wouldPasskeySatisfyMfa reflects whether passkeys are enabled for the application", async () => {
        p.application.findUnique.mockResolvedValueOnce({ passkeysEnabled: true });
        expect(await securityPolicyService.wouldPasskeySatisfyMfa("app-1")).toBe(true);
        p.application.findUnique.mockResolvedValueOnce(null);
        expect(await securityPolicyService.wouldPasskeySatisfyMfa("app-1")).toBe(false);
    });

    it("hasActiveRequiredMfaDependency is false for a user with a passkey without querying consents", async () => {
        p.passkeyCredential.count.mockResolvedValue(1);
        expect(await securityPolicyService.hasActiveRequiredMfaDependency("u1")).toBe(false);
        expect(p.userConsent.findFirst).not.toHaveBeenCalled();
    });

    it("hasActiveRequiredMfaDependency looks for an active, unexpired consent to an MFA-required application", async () => {
        p.passkeyCredential.count.mockResolvedValue(0);
        p.userConsent.findFirst.mockResolvedValueOnce({ id: "c1" });
        expect(await securityPolicyService.hasActiveRequiredMfaDependency("u1")).toBe(true);
        expect(p.userConsent.findFirst).toHaveBeenCalledWith({
            where: {
                userId: "u1",
                isActive: true,
                OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }],
                application: { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            },
            select: { id: true },
        });
        p.userConsent.findFirst.mockResolvedValueOnce(null);
        expect(await securityPolicyService.hasActiveRequiredMfaDependency("u1")).toBe(false);
    });
});

describe("security-step Redis markers", () => {
    it("pending marker is scoped to (session, user) and lives 5 minutes", async () => {
        await markSecurityStepPending("s1", "u1");
        expect(r.setex).toHaveBeenCalledWith("security-step:pending:s1:u1", 300, "1");
        r.get.mockResolvedValueOnce("1");
        expect(await isSecurityStepPending("s1", "u1")).toBe(true);
        expect(r.get).toHaveBeenCalledWith("security-step:pending:s1:u1");
        r.get.mockResolvedValueOnce(null);
        expect(await isSecurityStepPending("s1", "u2")).toBe(false);
    });

    it("satisfied features are stored per OAuth session with a 10 minute expiry", async () => {
        await markSecurityFeatureSatisfied("s1", "mfa");
        expect(r.sadd).toHaveBeenCalledWith("security-step:satisfied:s1", "mfa");
        expect(r.expire).toHaveBeenCalledWith("security-step:satisfied:s1", 600);
    });
});

describe("consentFlowService.continueAuthorization", () => {
    const params = { sessionId: "s1", oauthSession: SESSION, userId: "u1", ip: "203.0.113.8", userAgent: "ua" };

    it("redirects to the enroll page for a required feature, marks the step pending and audits the requirement", async () => {
        arrange({ app: { mfaEnabled: true, mfaPolicy: "REQUIRED" } });
        const { redirect } = await consentFlowService.continueAuthorization(params);

        const url = new URL(redirect);
        expect(`${url.origin}${url.pathname}`).toBe(`${new URL(env.OAUTH_URL).origin}/security/enroll`);
        expect(Object.fromEntries(url.searchParams)).toEqual({
            session_id: "s1",
            user_id: "u1",
            feature: "mfa",
            client_name: "Acme",
            scope: "openid email",
            appearance: "dark",
            logo_uri: "https://acme/logo.png",
        });
        expect(r.setex).toHaveBeenCalledWith("security-step:pending:s1:u1", 300, "1");
        expect(auditService.logSecurityEnrollmentRequired).toHaveBeenCalledWith("u1", "mfa", "203.0.113.8", "ua", {
            applicationId: "app-1",
            oauthClientId: "row-1",
            correlationId: "s1",
        });
        expect(p.authorizationCode.create).not.toHaveBeenCalled();
    });

    it("for verify steps lists the methods the user actually has (passkey first, then TOTP + backup codes)", async () => {
        arrange({ app: { mfaEnabled: true, mfaPolicy: "REQUIRED" }, mfaEnabled: true });
        const a = new URL((await consentFlowService.continueAuthorization(params)).redirect);
        expect(a.pathname).toBe("/security/verify");
        expect(a.searchParams.get("available_methods")).toBe("totp,backup_code");
        expect(auditService.logSecurityEnrollmentRequired).not.toHaveBeenCalled();

        arrange({ app: { passkeysEnabled: true, passkeysPolicy: "REQUIRED" }, mfaEnabled: true, passkeys: 1 });
        const b = new URL((await consentFlowService.continueAuthorization(params)).redirect);
        expect(b.searchParams.get("feature")).toBe("passkey");
        expect(b.searchParams.get("available_methods")).toBe("passkey");
    });

    it("a prompt step uses the prompt page and is not audited as a requirement; unknown client branding falls back to defaults", async () => {
        arrange({ app: { passkeysEnabled: true, passkeysPolicy: "OPTIONAL" } });
        p.oAuthClient.findUnique.mockResolvedValue(null);
        const url = new URL((await consentFlowService.continueAuthorization(params)).redirect);
        expect(url.pathname).toBe("/security/prompt");
        expect(url.searchParams.get("client_name")).toBe("Unknown App");
        expect(url.searchParams.get("appearance")).toBe("light");
        expect(url.searchParams.has("logo_uri")).toBe(false);
        expect(url.searchParams.has("available_methods")).toBe(false);
        expect(auditService.logSecurityEnrollmentRequired).not.toHaveBeenCalled();
    });

    it("a feature satisfied earlier in this session (from Redis) is not re-requested", async () => {
        arrange({ app: { mfaEnabled: true, mfaPolicy: "REQUIRED" }, mfaEnabled: true });
        r.smembers.mockResolvedValue(["mfa"]);
        p.userConsent.findUnique.mockResolvedValue(null);
        const url = new URL((await consentFlowService.continueAuthorization(params)).redirect);
        expect(r.smembers).toHaveBeenCalledWith("security-step:satisfied:s1");
        expect(url.pathname).toBe("/consent");
    });

    it("redirects to consent when the user has no consent, an inactive one, or one missing a requested scope", async () => {
        arrange();
        for (const consent of [
            null,
            { isActive: false, scopes: "openid email" },
            { isActive: true, scopes: "openid" },
        ]) {
            p.userConsent.findUnique.mockResolvedValueOnce(consent);
            const url = new URL((await consentFlowService.continueAuthorization(params)).redirect);
            expect(url.pathname).toBe("/consent");
            expect(Object.fromEntries(url.searchParams)).toEqual({
                session_id: "s1",
                user_id: "u1",
                client_name: "Acme",
                scope: "openid email",
                appearance: "dark",
                logo_uri: "https://acme/logo.png",
            });
        }
        expect(p.userConsent.findUnique).toHaveBeenCalledWith({
            where: { userId_applicationId: { userId: "u1", applicationId: "app-1" } },
        });
        expect(p.authorizationCode.create).not.toHaveBeenCalled();
    });

    it("consent redirect omits logo_uri when the application has none", async () => {
        arrange();
        p.userConsent.findUnique.mockResolvedValue(null);
        p.oAuthClient.findUnique.mockResolvedValue({
            application: { name: "Acme", appearance: "light", logoUri: null },
        });
        const url = new URL((await consentFlowService.continueAuthorization(params)).redirect);
        expect(url.searchParams.has("logo_uri")).toBe(false);
    });

    it("with full prior consent, issues a single-use code (stored hashed), audits, ends the OAuth session and redirects with code + state", async () => {
        arrange();
        p.userConsent.findUnique.mockResolvedValue({ isActive: true, scopes: "openid email profile" });

        const url = new URL((await consentFlowService.continueAuthorization(params)).redirect);

        expect(`${url.origin}${url.pathname}`).toBe("https://rp.example.com/cb");
        const code = url.searchParams.get("code")!;
        expect(code).toMatch(/^[0-9a-f]{64}$/);
        expect(url.searchParams.get("state")).toBe("st-123");
        expect(p.authorizationCode.create).toHaveBeenCalledWith({
            data: {
                codeHash: sha(code),
                oauthClientId: "row-1",
                userId: "u1",
                redirectUri: "https://rp.example.com/cb",
                scope: "openid email",
                codeChallenge: "challenge",
                codeChallengeMethod: "S256",
                nonce: "n-1",
                correlationId: "s1",
                ipAddress: "203.0.113.8",
                userAgent: "ua",
                expiresAt: new Date(NOW.getTime() + 10 * 60 * 1000),
            },
        });
        expect(auditService.logAuthCodeGenerated).toHaveBeenCalledWith("u1", "row-1", "203.0.113.8", "ua", "s1");
        expect(r.del).toHaveBeenCalledWith("oauth:session:s1");
    });
});

describe("authorizationCodeService (session storage + non-PKCE checks)", () => {
    it("stores the OAuth session for 10 minutes and reads it back", async () => {
        await authorizationCodeService.storeOAuthSession("s1", SESSION);
        expect(r.setex).toHaveBeenCalledWith("oauth:session:s1", 600, JSON.stringify(SESSION));
        r.get.mockResolvedValueOnce(JSON.stringify(SESSION));
        expect(await authorizationCodeService.getOAuthSession("s1")).toEqual(SESSION);
    });

    it("an expired/unknown OAuth session is a 400 invalid_request", async () => {
        r.get.mockResolvedValueOnce(null);
        await expect(authorizationCodeService.getOAuthSession("nope")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_request",
        });
    });

    const stored = (o: Record<string, unknown> = {}) => ({
        codeHash: sha("raw"),
        oauthClientId: "row-1",
        userId: "u1",
        redirectUri: "https://rp.example.com/cb",
        expiresAt: new Date(NOW.getTime() + 60_000),
        codeChallenge: "x",
        codeChallengeMethod: "S256",
        ...o,
    });
    const consume = (o: Record<string, unknown> = {}) =>
        authorizationCodeService.consumeCode({
            rawCode: "raw",
            clientId: "row-1",
            redirectUri: "https://rp.example.com/cb",
            ...o,
        } as any);

    it("looks codes up by hash and rejects unknown codes", async () => {
        p.authorizationCode.findUnique.mockResolvedValue(null);
        await expect(consume()).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_grant",
            message: "Authorization code not found",
        });
        expect(p.authorizationCode.findUnique).toHaveBeenCalledWith({ where: { codeHash: sha("raw") } });
    });

    it("rejects expired codes", async () => {
        p.authorizationCode.findUnique.mockResolvedValue(stored({ expiresAt: new Date(NOW.getTime() - 1) }));
        await expect(consume()).rejects.toMatchObject({
            code: "invalid_grant",
            message: "Authorization code has expired",
        });
    });

    it("rejects a code redeemed by a different client", async () => {
        p.authorizationCode.findUnique.mockResolvedValue(stored({ oauthClientId: "other-client" }));
        await expect(consume()).rejects.toMatchObject({
            code: "invalid_grant",
            message: "Code was not issued to this client",
        });
    });

    it("rejects a redirect_uri that differs from the one the code was issued for", async () => {
        p.authorizationCode.findUnique.mockResolvedValue(stored());
        await expect(consume({ redirectUri: "https://rp.example.com/cb2" })).rejects.toMatchObject({
            code: "invalid_grant",
            message: "redirect_uri mismatch",
        });
        expect(p.authorizationCode.updateMany).not.toHaveBeenCalled();
    });
});
