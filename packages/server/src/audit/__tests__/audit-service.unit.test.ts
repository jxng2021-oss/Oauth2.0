import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for auditService: the fire-and-forget log() primitive and every convenience
 * wrapper's mapping onto an audit row (category / severity / action / status / actor /
 * resource / metadata). auditRepository is mocked at the module boundary.
 */

vi.mock("../audit.repository.js", () => ({
    auditRepository: { create: vi.fn() },
}));

import { auditService } from "../audit.service.js";
import { auditRepository } from "../audit.repository.js";

const create = auditRepository.create as unknown as ReturnType<typeof vi.fn>;
const IP = "10.0.0.1";
const UA = "test-agent";

beforeEach(() => {
    vi.resetAllMocks();
    create.mockResolvedValue({});
});

describe("auditService.log", () => {
    it("defaults severity to INFO when the caller does not set one", async () => {
        await auditService.log({ category: "ACCOUNT", action: "LOGIN", status: "SUCCESS", actorId: "u-1" });
        expect(create).toHaveBeenCalledWith({
            severity: "INFO",
            category: "ACCOUNT",
            action: "LOGIN",
            status: "SUCCESS",
            actorId: "u-1",
        });
    });

    it("keeps an explicit severity", async () => {
        await auditService.log({ category: "ACCOUNT", severity: "CRITICAL", action: "LOGIN", status: "SUCCESS" });
        expect(create.mock.calls[0][0].severity).toBe("CRITICAL");
    });

    it("never rejects to the caller when the write fails; the failure is logged instead", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        create.mockRejectedValue(new Error("db down"));

        await expect(
            auditService.log({ category: "ACCOUNT", action: "LOGIN", status: "SUCCESS" })
        ).resolves.toBeUndefined();
        // Let the detached .catch handler run.
        await new Promise((r) => setImmediate(r));

        expect(consoleError).toHaveBeenCalledWith("Audit log failed:", expect.any(Error));
        consoleError.mockRestore();
    });
});

type Case = [string, () => Promise<unknown>, Record<string, unknown>];

const cases: Case[] = [
    [
        "logLogin",
        () => auditService.logLogin("u-1", IP, UA),
        {
            category: "ACCOUNT",
            severity: "INFO",
            action: "LOGIN",
            status: "SUCCESS",
            actorId: "u-1",
            ip: IP,
            userAgent: UA,
        },
    ],
    [
        "logLoginFailed",
        () => auditService.logLoginFailed(undefined, IP, UA, "bad_password"),
        {
            category: "ACCOUNT",
            severity: "WARNING",
            action: "FAILED_LOGIN",
            status: "FAILURE",
            actorId: undefined,
            metadata: { reason: "bad_password" },
        },
    ],
    [
        "logTokenIssued",
        () => auditService.logTokenIssued("u-1", "c-1", IP, UA, "corr-1"),
        {
            action: "TOKEN_ISSUED",
            status: "SUCCESS",
            oauthClientId: "c-1",
            resourceType: "OAUTH_CLIENT",
            resourceId: "c-1",
            correlationId: "corr-1",
        },
    ],
    [
        "logTokenRefreshed",
        () => auditService.logTokenRefreshed("u-1", "c-1", IP, UA),
        { action: "TOKEN_REFRESHED", oauthClientId: "c-1", resourceType: "OAUTH_CLIENT", resourceId: "c-1" },
    ],
    [
        "logTokenRevoked (with client)",
        () => auditService.logTokenRevoked("u-1", "c-1"),
        { action: "TOKEN_REVOKED", oauthClientId: "c-1", resourceType: "OAUTH_CLIENT", resourceId: "c-1" },
    ],
    [
        "logTokenRevoked (no client)",
        () => auditService.logTokenRevoked("u-1"),
        { action: "TOKEN_REVOKED", oauthClientId: undefined, resourceType: undefined, resourceId: undefined },
    ],
    [
        "logSessionRevoked",
        () => auditService.logSessionRevoked("u-1", "others", IP, UA, "s-1"),
        { action: "SESSION_REVOKED", resourceType: "SESSION", resourceId: "s-1", metadata: { scope: "others" } },
    ],
    [
        "logSsoSessionRevoked",
        () => auditService.logSsoSessionRevoked("u-1", IP, UA),
        { action: "SSO_SESSION_REVOKED", resourceType: "SESSION", actorId: "u-1" },
    ],
    [
        "logTokenReuseDetected",
        () => auditService.logTokenReuseDetected("u-1", IP, UA),
        {
            severity: "CRITICAL",
            action: "TOKEN_REUSE_DETECTED",
            status: "FAILURE",
            metadata: { reason: "Refresh token reused - all sessions revoked" },
        },
    ],
    [
        "logAuthCodeGenerated",
        () => auditService.logAuthCodeGenerated("u-1", "c-1", IP, UA, "corr-1"),
        { action: "AUTH_CODE_GENERATED", status: "SUCCESS", oauthClientId: "c-1", correlationId: "corr-1" },
    ],
    [
        "logAuthCodeReplay",
        () => auditService.logAuthCodeReplay("u-1", "c-1", IP, UA, "corr-1"),
        {
            severity: "WARNING",
            action: "AUTH_CODE_REPLAY",
            status: "FAILURE",
            oauthClientId: "c-1",
            correlationId: "corr-1",
        },
    ],
    [
        "logClientAuthMethodMismatch",
        () => auditService.logClientAuthMethodMismatch("c-1", "CLIENT_SECRET_POST", "missing_secret", IP, UA),
        {
            severity: "WARNING",
            action: "CLIENT_AUTH_METHOD_MISMATCH",
            status: "FAILURE",
            oauthClientId: "c-1",
            metadata: { registeredMethod: "CLIENT_SECRET_POST", reason: "missing_secret" },
        },
    ],
    [
        "logConsentGranted",
        () => auditService.logConsentGranted("u-1", "app-1", "openid email", IP, UA, "corr-1"),
        {
            action: "CONSENT_GRANTED",
            applicationId: "app-1",
            resourceType: "APPLICATION",
            resourceId: "app-1",
            metadata: { scopes: "openid email" },
            correlationId: "corr-1",
        },
    ],
    [
        "logConsentRevoked",
        () => auditService.logConsentRevoked("u-1", "app-1"),
        { action: "CONSENT_REVOKED", actorId: "u-1", applicationId: "app-1", resourceType: "APPLICATION" },
    ],
    [
        "logConsentSuspended",
        () => auditService.logConsentSuspended("dev-1", "u-1", "app-1"),
        { action: "CONSENT_SUSPENDED", actorId: "dev-1", targetUserId: "u-1", applicationId: "app-1" },
    ],
    [
        "logConsentUnsuspended",
        () => auditService.logConsentUnsuspended("dev-1", "u-1", "app-1"),
        { action: "CONSENT_UNSUSPENDED", actorId: "dev-1", targetUserId: "u-1", applicationId: "app-1" },
    ],
    [
        "logConsentDeleted",
        () => auditService.logConsentDeleted("dev-1", "u-1", "app-1"),
        { action: "CONSENT_DELETED", actorId: "dev-1", targetUserId: "u-1", applicationId: "app-1" },
    ],
    [
        "logMfaEvent (success)",
        () => auditService.logMfaEvent("u-1", "MFA_ENABLED", IP, UA, { applicationId: "app-1" }),
        { severity: "INFO", action: "MFA_ENABLED", status: "SUCCESS", applicationId: "app-1" },
    ],
    [
        "logMfaEvent (failure)",
        () => auditService.logMfaEvent("u-1", "MFA_FAILED"),
        { severity: "WARNING", action: "MFA_FAILED", status: "FAILURE" },
    ],
    [
        "logMfaChallengeInvalid",
        () => auditService.logMfaChallengeInvalid(undefined, IP, UA),
        {
            severity: "WARNING",
            action: "MFA_FAILED",
            status: "FAILURE",
            metadata: { reason: "invalid_challenge_token_continuity" },
        },
    ],
    [
        "logPasskeyRegistered",
        () => auditService.logPasskeyRegistered("u-1", IP, UA, { oauthClientId: "c-1" }),
        { action: "PASSKEY_REGISTERED", status: "SUCCESS", oauthClientId: "c-1" },
    ],
    [
        "logPasskeyRemoved",
        () => auditService.logPasskeyRemoved("u-1"),
        { severity: "WARNING", action: "PASSKEY_REMOVED", status: "SUCCESS" },
    ],
    [
        "logPasskeyVerified",
        () => auditService.logPasskeyVerified("u-1", IP, UA, { correlationId: "corr-1" }),
        { action: "PASSKEY_VERIFIED", correlationId: "corr-1" },
    ],
    [
        "logPasskeyFailed",
        () => auditService.logPasskeyFailed(undefined),
        { severity: "WARNING", action: "PASSKEY_FAILED", status: "FAILURE" },
    ],
    [
        "logSecurityEnrollmentRequired (mfa)",
        () => auditService.logSecurityEnrollmentRequired("u-1", "mfa"),
        { action: "MFA_ENROLLMENT_REQUIRED", status: "PENDING" },
    ],
    [
        "logSecurityEnrollmentRequired (passkey)",
        () => auditService.logSecurityEnrollmentRequired("u-1", "passkey", IP, UA, { applicationId: "app-1" }),
        { action: "PASSKEY_ENROLLMENT_REQUIRED", status: "PENDING", applicationId: "app-1" },
    ],
    [
        "logSecurityEnrollmentSkipped",
        () => auditService.logSecurityEnrollmentSkipped("u-1", "passkey", "app-1", IP, UA, "corr-1"),
        {
            action: "SECURITY_ENROLLMENT_SKIPPED",
            applicationId: "app-1",
            resourceType: "APPLICATION",
            metadata: { feature: "passkey" },
            correlationId: "corr-1",
        },
    ],
    [
        "logApplicationSecurityPolicyUpdated",
        () =>
            auditService.logApplicationSecurityPolicyUpdated("dev-1", "app-1", {
                mfaEnabled: { from: false, to: true },
            }),
        {
            category: "CONSOLE",
            action: "APPLICATION_SECURITY_POLICY_UPDATED",
            applicationId: "app-1",
            metadata: { changes: { mfaEnabled: { from: false, to: true } } },
        },
    ],
    [
        "logIdentityEvent",
        () =>
            auditService.logIdentityEvent(
                "dev-1",
                "USER_ROLE_ASSIGNED",
                "app-1",
                "ROLE",
                "role-1",
                { userId: "u-1" },
                IP,
                UA
            ),
        {
            category: "CONSOLE",
            action: "USER_ROLE_ASSIGNED",
            applicationId: "app-1",
            resourceType: "ROLE",
            resourceId: "role-1",
            metadata: { userId: "u-1" },
        },
    ],
    [
        "logApplicationCreated",
        () => auditService.logApplicationCreated("dev-1", "app-1"),
        { category: "CONSOLE", action: "APPLICATION_CREATED", applicationId: "app-1", resourceId: "app-1" },
    ],
    [
        "logApplicationUpdated",
        () => auditService.logApplicationUpdated("dev-1", "app-1", IP, UA, { field: "name" }),
        { category: "CONSOLE", action: "APPLICATION_UPDATED", applicationId: "app-1", metadata: { field: "name" } },
    ],
    [
        "logApplicationDeleted",
        () => auditService.logApplicationDeleted("dev-1", "app-1"),
        { category: "CONSOLE", severity: "WARNING", action: "APPLICATION_DELETED", applicationId: "app-1" },
    ],
    [
        "logOAuthClientSecretRotated",
        () => auditService.logOAuthClientSecretRotated("dev-1", "c-1"),
        {
            category: "CONSOLE",
            severity: "WARNING",
            action: "OAUTH_CLIENT_SECRET_ROTATED",
            oauthClientId: "c-1",
            resourceType: "OAUTH_CLIENT",
        },
    ],
    [
        "logWebhookCreated",
        () => auditService.logWebhookCreated("dev-1", "wh-1", "c-1"),
        {
            category: "CONSOLE",
            action: "WEBHOOK_CREATED",
            oauthClientId: "c-1",
            resourceType: "WEBHOOK",
            resourceId: "wh-1",
        },
    ],
    [
        "logWebhookUpdated",
        () => auditService.logWebhookUpdated("dev-1", "wh-1", "c-1"),
        { action: "WEBHOOK_UPDATED", resourceType: "WEBHOOK", resourceId: "wh-1" },
    ],
    [
        "logWebhookDeleted",
        () => auditService.logWebhookDeleted("dev-1", "wh-1", "c-1"),
        { severity: "WARNING", action: "WEBHOOK_DELETED", resourceType: "WEBHOOK", resourceId: "wh-1" },
    ],
    [
        "logApiKeyCreated",
        () => auditService.logApiKeyCreated("dev-1", "k-1", "c-1"),
        { action: "API_KEY_CREATED", resourceType: "API_KEY", resourceId: "k-1", oauthClientId: "c-1" },
    ],
    [
        "logApiKeyRevoked",
        () => auditService.logApiKeyRevoked("dev-1", "k-1", "c-1"),
        { severity: "WARNING", action: "API_KEY_REVOKED", resourceType: "API_KEY", resourceId: "k-1" },
    ],
    [
        "logPasswordChanged",
        () => auditService.logPasswordChanged("u-1"),
        { severity: "WARNING", action: "PASSWORD_CHANGED", status: "SUCCESS" },
    ],
    [
        "logPasswordResetRequested",
        () => auditService.logPasswordResetRequested(undefined),
        { severity: "INFO", action: "PASSWORD_RESET_REQUESTED", actorId: undefined },
    ],
    [
        "logPasswordResetCompleted",
        () => auditService.logPasswordResetCompleted("u-1"),
        { severity: "WARNING", action: "PASSWORD_RESET_COMPLETED" },
    ],
    [
        "logSecurityRevocationCascade",
        () =>
            auditService.logSecurityRevocationCascade("u-1", "admin_suspend", {
                sessionsRevoked: 1,
                refreshTokensRevoked: 2,
                accessTokensBlacklisted: 3,
            }),
        {
            severity: "WARNING",
            action: "SECURITY_REVOCATION_CASCADE",
            metadata: {
                trigger: "admin_suspend",
                sessionsRevoked: 1,
                refreshTokensRevoked: 2,
                accessTokensBlacklisted: 3,
            },
        },
    ],
    [
        "logSigningKeyRotated",
        () => auditService.logSigningKeyRotated("c-1", "kid-1"),
        {
            category: "CONSOLE",
            severity: "WARNING",
            action: "SIGNING_KEY_ROTATED",
            oauthClientId: "c-1",
            resourceType: "SIGNING_KEY",
            resourceId: "kid-1",
        },
    ],
    [
        "logAccountLocked",
        () => auditService.logAccountLocked("u-1", IP, UA, { attempts: 5 }),
        { severity: "WARNING", action: "ACCOUNT_LOCKED", status: "FAILURE", metadata: { attempts: 5 } },
    ],
    [
        "logAccountUnlocked",
        () => auditService.logAccountUnlocked("u-1"),
        { action: "ACCOUNT_UNLOCKED", status: "SUCCESS" },
    ],
    [
        "logRateLimitExceeded",
        () => auditService.logRateLimitExceeded(IP, UA, { bucket: "auth" }),
        {
            category: "CONSOLE",
            severity: "WARNING",
            action: "RATE_LIMIT_EXCEEDED",
            status: "FAILURE",
            ip: IP,
            metadata: { bucket: "auth" },
        },
    ],
];

describe("auditService convenience wrappers", () => {
    it.each(cases)("%s writes the expected audit row", async (_name, invoke, expected) => {
        await invoke();
        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0][0]).toMatchObject(expected);
    });

    it("wrappers that take no explicit severity are recorded as INFO", async () => {
        await auditService.logTokenIssued("u-1", "c-1");
        await auditService.logConsentGranted("u-1", "app-1", "openid");
        for (const [row] of create.mock.calls) expect(row.severity).toBe("INFO");
    });

    it("an actor-less security event (client auth mismatch) never attributes an actor", async () => {
        await auditService.logClientAuthMethodMismatch("c-1", "NONE", "unexpected_secret");
        expect(create.mock.calls[0][0]).not.toHaveProperty("actorId");
    });
});
