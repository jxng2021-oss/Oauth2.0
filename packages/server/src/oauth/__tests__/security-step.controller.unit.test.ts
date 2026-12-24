import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn(), sadd: vi.fn(), expire: vi.fn(), smembers: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        user: { findUnique: vi.fn() },
        userSecurityPromptDismissal: { upsert: vi.fn() },
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logMfaEvent: vi.fn(),
        logPasskeyRegistered: vi.fn(),
        logPasskeyFailed: vi.fn(),
        logPasskeyVerified: vi.fn(),
        logSecurityEnrollmentSkipped: vi.fn(),
    },
}));

vi.mock("../../users/mfa.service.js", () => ({
    mfaService: { setupMfa: vi.fn(), enableMfa: vi.fn(), verifyTotp: vi.fn(), verifyBackupCode: vi.fn() },
}));

vi.mock("../../passkeys/passkey.service.js", () => ({
    passkeyService: {
        generateRegistrationOptionsFor: vi.fn(),
        verifyRegistration: vi.fn(),
        generateLoginOptions: vi.fn(),
        verifyLogin: vi.fn(),
    },
}));

vi.mock("../services/security-policy.service.js", () => ({
    securityPolicyService: { evaluate: vi.fn() },
}));

// Keep the real pending/satisfied Redis-marker helpers; only the "what's next" resolution is stubbed.
vi.mock("../services/consent-flow.service.js", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../services/consent-flow.service.js")>();
    return { ...actual, consentFlowService: { continueAuthorization: vi.fn() } };
});

import { securityStepController } from "../controllers/security-step.controller.js";
import { consentFlowService } from "../services/consent-flow.service.js";
import { securityPolicyService } from "../services/security-policy.service.js";
import { mfaService } from "../../users/mfa.service.js";
import { passkeyService } from "../../passkeys/passkey.service.js";
import { auditService } from "../../audit/audit.service.js";
import { redis } from "../../lib/redis.js";
import { prisma } from "../../lib/prisma.js";

const r = redis as any;
const SESSION = {
    clientId: "row-1",
    applicationId: "app-1",
    redirectUri: "https://rp/cb",
    state: "st",
    codeChallenge: "c",
    codeChallengeMethod: "S256",
    scope: "openid",
    nonce: "n",
};
const CTX = { applicationId: "app-1", oauthClientId: "row-1", correlationId: "s1" };
const BASE = { session_id: "s1", user_id: "u1" };

// Simulates Redis: the security-step pending marker exists only for (s1, u1), and the OAuth session exists.
function pendingFor(sessionId = "s1", userId = "u1") {
    r.get.mockImplementation((key: string) => {
        if (key === `security-step:pending:${sessionId}:${userId}`) return Promise.resolve("1");
        if (key === "oauth:session:s1") return Promise.resolve(JSON.stringify(SESSION));
        return Promise.resolve(null);
    });
}

function rr(body: Record<string, unknown>) {
    const req: any = { body, ip: "203.0.113.7", get: () => "ua" };
    const res: any = { json: vi.fn() };
    return { req, res, next: vi.fn() };
}

type Handler = (req: any, res: any, next: any) => Promise<void>;

beforeEach(() => {
    vi.clearAllMocks();
    pendingFor();
    (consentFlowService.continueAuthorization as any).mockResolvedValue({ redirect: "https://next-step" });
});

describe("every security-step endpoint", () => {
    const endpoints: Array<[string, Handler, Record<string, unknown>]> = [
        ["startMfaEnrollment", securityStepController.startMfaEnrollment, {}],
        ["confirmMfaEnrollment", securityStepController.confirmMfaEnrollment, { totpCode: "123456" }],
        ["verifyMfa", securityStepController.verifyMfa, { totpCode: "123456" }],
        ["startPasskeyEnrollment", securityStepController.startPasskeyEnrollment, {}],
        ["confirmPasskeyEnrollment", securityStepController.confirmPasskeyEnrollment, { response: { id: "x" } }],
        ["startPasskeyVerification", securityStepController.startPasskeyVerification, {}],
        [
            "confirmPasskeyVerification",
            securityStepController.confirmPasskeyVerification,
            { stateId: "st", response: { id: "x" } },
        ],
        ["skip", securityStepController.skip, { feature: "mfa" }],
    ];

    it.each(endpoints)(
        "%s rejects a body without session_id/user_id (400 validation_error)",
        async (_n, handler, extra) => {
            const { req, res, next } = rr({ ...extra });
            await handler(req, res, next);
            expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "validation_error" });
            expect(res.json).not.toHaveBeenCalled();
        }
    );

    it.each(endpoints)(
        "%s refuses (401 invalid_state) a user with no pending security step for this OAuth session",
        async (_n, handler, extra) => {
            const { req, res, next } = rr({ session_id: "s1", user_id: "attacker", ...extra });
            await handler(req, res, next);
            expect(r.get).toHaveBeenCalledWith("security-step:pending:s1:attacker");
            expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401, code: "invalid_state" });
            expect(res.json).not.toHaveBeenCalled();
            expect(mfaService.setupMfa).not.toHaveBeenCalled();
            expect(mfaService.enableMfa).not.toHaveBeenCalled();
            expect(passkeyService.verifyLogin).not.toHaveBeenCalled();
            expect(consentFlowService.continueAuthorization).not.toHaveBeenCalled();
        }
    );
});

describe("MFA enrollment", () => {
    it("startMfaEnrollment returns the TOTP setup and audits MFA_SETUP", async () => {
        (mfaService.setupMfa as any).mockResolvedValue({ qrCode: "data:qr", secret: "SECRET" });
        const { req, res, next } = rr(BASE);
        await securityStepController.startMfaEnrollment(req, res, next);
        expect(mfaService.setupMfa).toHaveBeenCalledWith("u1");
        expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_SETUP", "203.0.113.7", "ua");
        expect(res.json).toHaveBeenCalledWith({ qrCode: "data:qr", secret: "SECRET" });
    });

    it("confirmMfaEnrollment requires a totpCode", async () => {
        const { req, res, next } = rr(BASE);
        await securityStepController.confirmMfaEnrollment(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ code: "validation_error" });
    });

    it("confirmMfaEnrollment with a wrong code audits MFA_FAILED and does not resume or mark satisfied", async () => {
        (mfaService.enableMfa as any).mockRejectedValue(
            Object.assign(new Error("bad code"), { statusCode: 400, code: "invalid_code" })
        );
        const { req, res, next } = rr({ ...BASE, totpCode: "000000" });
        await securityStepController.confirmMfaEnrollment(req, res, next);
        expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_FAILED", "203.0.113.7", "ua", CTX);
        expect(next.mock.calls[0][0]).toMatchObject({ code: "invalid_code" });
        expect(r.sadd).not.toHaveBeenCalled();
        expect(consentFlowService.continueAuthorization).not.toHaveBeenCalled();
    });

    it("confirmMfaEnrollment enables MFA, marks MFA satisfied for this session, resumes and returns backup codes", async () => {
        (mfaService.enableMfa as any).mockResolvedValue(["b1", "b2"]);
        const { req, res, next } = rr({ ...BASE, totpCode: "123456" });
        await securityStepController.confirmMfaEnrollment(req, res, next);
        expect(mfaService.enableMfa).toHaveBeenCalledWith("u1", "123456");
        expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_ENABLED", "203.0.113.7", "ua", CTX);
        expect(r.sadd).toHaveBeenCalledWith("security-step:satisfied:s1", "mfa");
        expect(consentFlowService.continueAuthorization).toHaveBeenCalledWith({
            sessionId: "s1",
            oauthSession: SESSION,
            userId: "u1",
            ip: "203.0.113.7",
            userAgent: "ua",
        });
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://next-step", backupCodes: ["b1", "b2"] });
    });
});

describe("MFA verification", () => {
    it("requires a TOTP or backup code", async () => {
        const { req, res, next } = rr(BASE);
        await securityStepController.verifyMfa(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({
            statusCode: 400,
            code: "validation_error",
            message: "totpCode or backupCode required",
        });
    });

    it("an incorrect TOTP code is a 401 and is audited as MFA_FAILED", async () => {
        (mfaService.verifyTotp as any).mockResolvedValue(false);
        const { req, res, next } = rr({ ...BASE, totpCode: "000000" });
        await securityStepController.verifyMfa(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401, code: "invalid_code" });
        expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_FAILED", "203.0.113.7", "ua", CTX);
        expect(r.sadd).not.toHaveBeenCalled();
    });

    it("a valid TOTP code marks MFA satisfied and resumes", async () => {
        (mfaService.verifyTotp as any).mockResolvedValue(true);
        const { req, res, next } = rr({ ...BASE, totpCode: "123456" });
        await securityStepController.verifyMfa(req, res, next);
        expect(mfaService.verifyTotp).toHaveBeenCalledWith("u1", "123456");
        expect(mfaService.verifyBackupCode).not.toHaveBeenCalled();
        expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_VERIFIED", "203.0.113.7", "ua", CTX);
        expect(r.sadd).toHaveBeenCalledWith("security-step:satisfied:s1", "mfa");
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://next-step" });
    });

    it("falls back to the backup code when no TOTP code is given", async () => {
        (mfaService.verifyBackupCode as any).mockResolvedValue(true);
        const { req, res, next } = rr({ ...BASE, backupCode: "bk-1" });
        await securityStepController.verifyMfa(req, res, next);
        expect(mfaService.verifyBackupCode).toHaveBeenCalledWith("u1", "bk-1");
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://next-step" });
    });
});

describe("passkey enrollment", () => {
    it("startPasskeyEnrollment 404s for a missing user", async () => {
        (prisma.user.findUnique as any).mockResolvedValue(null);
        const { req, res, next } = rr(BASE);
        await securityStepController.startPasskeyEnrollment(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "user_not_found" });
    });

    it("startPasskeyEnrollment returns registration options for the pending user", async () => {
        (prisma.user.findUnique as any).mockResolvedValue({ id: "u1", email: "u1@x.io" });
        (passkeyService.generateRegistrationOptionsFor as any).mockResolvedValue({ challenge: "c" });
        const { req, res, next } = rr(BASE);
        await securityStepController.startPasskeyEnrollment(req, res, next);
        expect(passkeyService.generateRegistrationOptionsFor).toHaveBeenCalledWith("u1", "u1@x.io");
        expect(res.json).toHaveBeenCalledWith({ challenge: "c" });
    });

    it("confirmPasskeyEnrollment registers (default name 'Passkey'), audits, marks passkey satisfied and resumes", async () => {
        const { req, res, next } = rr({ ...BASE, response: { id: "cred" } });
        await securityStepController.confirmPasskeyEnrollment(req, res, next);
        expect(passkeyService.verifyRegistration).toHaveBeenCalledWith("u1", { id: "cred" }, "Passkey");
        expect(auditService.logPasskeyRegistered).toHaveBeenCalledWith("u1", "203.0.113.7", "ua", CTX);
        expect(r.sadd).toHaveBeenCalledWith("security-step:satisfied:s1", "passkey");
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://next-step" });
    });

    it("confirmPasskeyEnrollment uses the trimmed name given and does not mark satisfied when registration fails", async () => {
        (passkeyService.verifyRegistration as any).mockRejectedValueOnce(
            Object.assign(new Error("x"), { code: "verification_failed" })
        );
        const { req, res, next } = rr({ ...BASE, response: { id: "cred" }, name: "  Work laptop " });
        await securityStepController.confirmPasskeyEnrollment(req, res, next);
        expect(passkeyService.verifyRegistration).toHaveBeenCalledWith("u1", { id: "cred" }, "Work laptop");
        expect(next.mock.calls[0][0]).toMatchObject({ code: "verification_failed" });
        expect(r.sadd).not.toHaveBeenCalled();
    });
});

describe("passkey verification", () => {
    it("startPasskeyVerification returns login options and state id", async () => {
        (passkeyService.generateLoginOptions as any).mockResolvedValue({ options: { challenge: "c" }, stateId: "st" });
        const { req, res, next } = rr(BASE);
        await securityStepController.startPasskeyVerification(req, res, next);
        expect(res.json).toHaveBeenCalledWith({ options: { challenge: "c" }, stateId: "st" });
    });

    it("a failed assertion is audited and propagated", async () => {
        (passkeyService.verifyLogin as any).mockRejectedValue(
            Object.assign(new Error("x"), { statusCode: 401, code: "verification_failed" })
        );
        const { req, res, next } = rr({ ...BASE, stateId: "st", response: { id: "c" } });
        await securityStepController.confirmPasskeyVerification(req, res, next);
        expect(auditService.logPasskeyFailed).toHaveBeenCalledWith("u1", "203.0.113.7", "ua", CTX);
        expect(next.mock.calls[0][0]).toMatchObject({ code: "verification_failed" });
        expect(r.sadd).not.toHaveBeenCalled();
    });

    it("rejects a valid passkey that belongs to a different account than the one being signed in", async () => {
        (passkeyService.verifyLogin as any).mockResolvedValue({ id: "someone-else" });
        const { req, res, next } = rr({ ...BASE, stateId: "st", response: { id: "c" } });
        await securityStepController.confirmPasskeyVerification(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401, code: "invalid_credential" });
        expect(auditService.logPasskeyFailed).toHaveBeenCalledWith("u1", "203.0.113.7", "ua", CTX);
        expect(auditService.logPasskeyVerified).not.toHaveBeenCalled();
        expect(r.sadd).not.toHaveBeenCalled();
        expect(consentFlowService.continueAuthorization).not.toHaveBeenCalled();
    });

    it("the user's own passkey marks passkey satisfied and resumes", async () => {
        (passkeyService.verifyLogin as any).mockResolvedValue({ id: "u1" });
        const { req, res, next } = rr({ ...BASE, stateId: "st", response: { id: "c" } });
        await securityStepController.confirmPasskeyVerification(req, res, next);
        expect(passkeyService.verifyLogin).toHaveBeenCalledWith("st", { id: "c" });
        expect(auditService.logPasskeyVerified).toHaveBeenCalledWith("u1", "203.0.113.7", "ua", CTX);
        expect(r.sadd).toHaveBeenCalledWith("security-step:satisfied:s1", "passkey");
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://next-step" });
    });
});

describe("skip", () => {
    it("rejects an unknown feature value", async () => {
        const { req, res, next } = rr({ ...BASE, feature: "sms" });
        await securityStepController.skip(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ code: "validation_error" });
    });

    it.each([
        ["no step is due", null],
        ["the step is mandatory (enroll)", { type: "enroll", feature: "mfa" }],
        ["the step is mandatory (verify)", { type: "verify", feature: "mfa" }],
        ["the prompt is for the other feature", { type: "prompt", feature: "passkey" }],
    ])("refuses to skip (400 not_skippable) when %s, re-evaluated server-side", async (_n, step) => {
        (securityPolicyService.evaluate as any).mockResolvedValue(step);
        const { req, res, next } = rr({ ...BASE, feature: "mfa" });
        await securityStepController.skip(req, res, next);
        expect(securityPolicyService.evaluate).toHaveBeenCalledWith("u1", "app-1");
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "not_skippable" });
        expect(prisma.userSecurityPromptDismissal.upsert).not.toHaveBeenCalled();
    });

    it.each([
        ["mfa", "MFA"],
        ["passkey", "PASSKEY"],
    ])("records a dismissal for an optional %s prompt, audits it and resumes", async (feature, stored) => {
        (securityPolicyService.evaluate as any).mockResolvedValue({ type: "prompt", feature });
        const { req, res, next } = rr({ ...BASE, feature });
        await securityStepController.skip(req, res, next);
        expect(prisma.userSecurityPromptDismissal.upsert).toHaveBeenCalledWith({
            where: { userId_applicationId_feature: { userId: "u1", applicationId: "app-1", feature: stored } },
            update: { dismissedAt: expect.any(Date) },
            create: { userId: "u1", applicationId: "app-1", feature: stored },
        });
        expect(auditService.logSecurityEnrollmentSkipped).toHaveBeenCalledWith(
            "u1",
            feature,
            "app-1",
            "203.0.113.7",
            "ua",
            "s1"
        );
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://next-step" });
    });
});
