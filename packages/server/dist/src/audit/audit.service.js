import { auditRepository } from "./audit.repository.js";
export const auditService = {
    async log(data) {
        auditRepository.create({ severity: "INFO", ...data }).catch((err) => {
            console.error("Audit log failed:", err);
        });
    },
    // Convinience methods
    async logLogin(userId, ip, userAgent) {
        return await this.log({ category: "ACCOUNT", action: "LOGIN", status: "SUCCESS", actorId: userId, ip, userAgent });
    },
    async logLoginFailed(userId, ip, userAgent, reason) {
        return await this.log({
            category: "ACCOUNT",
            severity: "WARNING",
            action: "FAILED_LOGIN",
            status: "FAILURE",
            actorId: userId,
            ip,
            userAgent,
            metadata: { reason },
        });
    },
    async logTokenIssued(userId, oauthClientId, ip, userAgent, correlationId) {
        return await this.log({
            category: "ACCOUNT",
            action: "TOKEN_ISSUED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "OAUTH_CLIENT",
            resourceId: oauthClientId,
            correlationId,
            ip,
            userAgent,
        });
    },
    async logTokenRefreshed(userId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            action: "TOKEN_REFRESHED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "OAUTH_CLIENT",
            resourceId: oauthClientId,
            ip,
            userAgent,
        });
    },
    async logTokenRevoked(userId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            action: "TOKEN_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: oauthClientId ? "OAUTH_CLIENT" : undefined,
            resourceId: oauthClientId,
            ip,
            userAgent,
        });
    },
    async logSessionRevoked(userId, scope, ip, userAgent, sessionId) {
        return await this.log({
            category: "ACCOUNT",
            action: "SESSION_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            resourceType: "SESSION",
            resourceId: sessionId,
            ip,
            userAgent,
            metadata: { scope },
        });
    },
    // Finding SESSION-01, Ticket SEC-044 — distinct from logSessionRevoked (the dashboard
    // session_token): this is the browser-wide SSO account-picker entry, a different resource
    // with a different consequence (no longer silently re-authenticatable via the picker).
    async logSsoSessionRevoked(userId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            action: "SSO_SESSION_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            resourceType: "SESSION",
            ip,
            userAgent,
        });
    },
    async logTokenReuseDetected(userId, ip, userAgent) {
        return this.log({
            category: "ACCOUNT",
            severity: "CRITICAL",
            action: "TOKEN_REUSE_DETECTED",
            status: "FAILURE",
            actorId: userId,
            ip,
            userAgent,
            metadata: { reason: "Refresh token reused - all sessions revoked" }
        });
    },
    async logAuthCodeGenerated(userId, oauthClientId, ip, userAgent, correlationId) {
        return await this.log({
            category: "ACCOUNT",
            action: "AUTH_CODE_GENERATED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "OAUTH_CLIENT",
            resourceId: oauthClientId,
            correlationId,
            ip,
            userAgent,
        });
    },
    // Fired when an authorization code fails redemption because it was already consumed —
    // either a stale double-click/network-retry from the legitimate client, or a genuine
    // concurrent-redemption/replay attempt (see Finding OAUTH-02, Ticket SEC-007). Not
    // necessarily malicious on its own (unlike logTokenReuseDetected's refresh-token-family
    // signal), so this is WARNING, not CRITICAL, and does not trigger any automatic revocation.
    async logAuthCodeReplay(userId, oauthClientId, ip, userAgent, correlationId) {
        return await this.log({
            category: "ACCOUNT",
            severity: "WARNING",
            action: "AUTH_CODE_REPLAY",
            status: "FAILURE",
            actorId: userId,
            oauthClientId,
            resourceType: "OAUTH_CLIENT",
            resourceId: oauthClientId,
            correlationId,
            ip,
            userAgent,
        });
    },
    // Fired when a token-endpoint request's presented authentication (secret present/absent)
    // doesn't match the client's registered tokenEndpointAuthMethod (Finding OAUTH-05, Ticket
    // SEC-008) — kept distinct from a generic invalid_client/bad-secret failure so operators can
    // tell "someone's misconfigured client" apart from "an attacker probing method confusion"
    // during rollout, per the ticket's own observability requirement. No actorId: this fires
    // before any user identity is known, only the client is.
    async logClientAuthMethodMismatch(oauthClientId, registeredMethod, reason, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            severity: "WARNING",
            action: "CLIENT_AUTH_METHOD_MISMATCH",
            status: "FAILURE",
            oauthClientId,
            resourceType: "OAUTH_CLIENT",
            resourceId: oauthClientId,
            ip,
            userAgent,
            metadata: { registeredMethod, reason },
        });
    },
    // Consent is granted per Application (covers every OAuth client under it), not per
    // OAuthClient — see prisma/schema.prisma's UserConsent model comment.
    async logConsentGranted(userId, applicationId, scopes, ip, userAgent, correlationId) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_GRANTED",
            status: "SUCCESS",
            actorId: userId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            correlationId,
            ip,
            userAgent,
            metadata: { scopes },
        });
    },
    async logConsentRevoked(userId, applicationId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
        });
    },
    // Developer-initiated: actorId is the developer performing the action, targetUserId is the
    // end user whose access to the developer's application was affected.
    async logConsentSuspended(actorId, targetUserId, applicationId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_SUSPENDED",
            status: "SUCCESS",
            actorId,
            targetUserId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
        });
    },
    async logConsentUnsuspended(actorId, targetUserId, applicationId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_UNSUSPENDED",
            status: "SUCCESS",
            actorId,
            targetUserId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
        });
    },
    async logConsentDeleted(actorId, targetUserId, applicationId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_DELETED",
            status: "SUCCESS",
            actorId,
            targetUserId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
        });
    },
    async logMfaEvent(userId, action, ip, userAgent, ctx) {
        return await this.log({
            category: "ACCOUNT",
            severity: action === "MFA_FAILED" ? "WARNING" : "INFO",
            action,
            status: action === "MFA_FAILED" ? "FAILURE" : "SUCCESS",
            actorId: userId,
            ip,
            userAgent,
            ...ctx,
        });
    },
    // Finding SESSION-07/MFA-05, Ticket SEC-052 — a rejected legacy dashboard-login MFA step-2
    // attempt lacking a valid, matching challenge-token continuity is logged distinctly from an
    // ordinary wrong-TOTP-code failure, per the ticket's own "potential attack signal"
    // observability requirement. Reuses the existing MFA_FAILED action (same category/severity
    // as any other MFA failure) with a distinguishing metadata reason, rather than adding a new
    // AuditAction enum value for what is still fundamentally a failed-MFA-attempt event.
    async logMfaChallengeInvalid(userId, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            severity: "WARNING",
            action: "MFA_FAILED",
            status: "FAILURE",
            actorId: userId,
            ip,
            userAgent,
            metadata: { reason: "invalid_challenge_token_continuity" },
        });
    },
    async logPasskeyRegistered(userId, ip, userAgent, ctx) {
        return await this.log({ category: "ACCOUNT", action: "PASSKEY_REGISTERED", status: "SUCCESS", actorId: userId, ip, userAgent, ...ctx });
    },
    async logPasskeyRemoved(userId, ip, userAgent) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "PASSKEY_REMOVED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },
    async logPasskeyVerified(userId, ip, userAgent, ctx) {
        return await this.log({ category: "ACCOUNT", action: "PASSKEY_VERIFIED", status: "SUCCESS", actorId: userId, ip, userAgent, ...ctx });
    },
    async logPasskeyFailed(userId, ip, userAgent, ctx) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "PASSKEY_FAILED", status: "FAILURE", actorId: userId, ip, userAgent, ...ctx });
    },
    // Fires when an Application's Required MFA/Passkey policy blocks a login pending
    // enrollment — distinct from MFA_FAILED/PASSKEY_FAILED, which are verification failures.
    async logSecurityEnrollmentRequired(userId, feature, ip, userAgent, ctx) {
        return await this.log({
            category: "ACCOUNT",
            action: feature === "mfa" ? "MFA_ENROLLMENT_REQUIRED" : "PASSKEY_ENROLLMENT_REQUIRED",
            status: "PENDING",
            actorId: userId,
            ip,
            userAgent,
            ...ctx,
        });
    },
    async logSecurityEnrollmentSkipped(userId, feature, applicationId, ip, userAgent, correlationId) {
        return await this.log({
            category: "ACCOUNT",
            action: "SECURITY_ENROLLMENT_SKIPPED",
            status: "SUCCESS",
            actorId: userId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            correlationId,
            ip,
            userAgent,
            metadata: { feature },
        });
    },
    // Developer-side: enabling/disabling MFA or Passkeys, or changing Optional<->Required —
    // fired alongside (not instead of) the generic logApplicationUpdated call so it's both in
    // the general timeline and separately filterable.
    async logApplicationSecurityPolicyUpdated(actorId, applicationId, changes, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            action: "APPLICATION_SECURITY_POLICY_UPDATED",
            status: "SUCCESS",
            actorId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
            metadata: { changes },
        });
    },
    // Application-level Identity Management (Roles, Permissions, Groups, user↔role
    // assignments) — one shared helper since all of these are simple "actor did X to a
    // resourceType/resourceId within an application" events.
    async logIdentityEvent(actorId, action, applicationId, resourceType, resourceId, metadata, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            action,
            status: "SUCCESS",
            actorId,
            applicationId,
            resourceType,
            resourceId,
            ip,
            userAgent,
            metadata,
        });
    },
    async logApplicationCreated(userId, applicationId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            action: "APPLICATION_CREATED",
            status: "SUCCESS",
            actorId: userId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
        });
    },
    async logApplicationUpdated(userId, applicationId, ip, userAgent, metadata) {
        return await this.log({
            category: "CONSOLE",
            action: "APPLICATION_UPDATED",
            status: "SUCCESS",
            actorId: userId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
            metadata,
        });
    },
    async logApplicationDeleted(userId, applicationId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "APPLICATION_DELETED",
            status: "SUCCESS",
            actorId: userId,
            applicationId,
            resourceType: "APPLICATION",
            resourceId: applicationId,
            ip,
            userAgent,
        });
    },
    async logOAuthClientSecretRotated(userId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "OAUTH_CLIENT_SECRET_ROTATED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "OAUTH_CLIENT",
            resourceId: oauthClientId,
            ip,
            userAgent,
        });
    },
    async logWebhookCreated(userId, webhookId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            action: "WEBHOOK_CREATED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "WEBHOOK",
            resourceId: webhookId,
            ip,
            userAgent,
        });
    },
    async logWebhookUpdated(userId, webhookId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            action: "WEBHOOK_UPDATED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "WEBHOOK",
            resourceId: webhookId,
            ip,
            userAgent,
        });
    },
    async logWebhookDeleted(userId, webhookId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "WEBHOOK_DELETED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "WEBHOOK",
            resourceId: webhookId,
            ip,
            userAgent,
        });
    },
    async logApiKeyCreated(userId, apiKeyId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            action: "API_KEY_CREATED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "API_KEY",
            resourceId: apiKeyId,
            ip,
            userAgent,
        });
    },
    async logApiKeyRevoked(userId, apiKeyId, oauthClientId, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "API_KEY_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            oauthClientId,
            resourceType: "API_KEY",
            resourceId: apiKeyId,
            ip,
            userAgent,
        });
    },
    async logPasswordChanged(userId, ip, userAgent) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "PASSWORD_CHANGED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },
    async logPasswordResetRequested(userId, ip, userAgent) {
        return await this.log({ category: "ACCOUNT", action: "PASSWORD_RESET_REQUESTED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },
    async logPasswordResetCompleted(userId, ip, userAgent) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "PASSWORD_RESET_COMPLETED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },
    // Fired once per changePassword/resetPassword call as the cascading revocation this ticket
    // (Finding AUTH-03, Ticket SEC-024) adds — a user's own remediation action must actually
    // terminate any attacker-held session/token, and this records exactly how many were, useful
    // for support/debugging per the ticket's own observability requirement.
    async logSecurityRevocationCascade(userId, 
    // "revoke_all_sessions" (Ticket SEC-051) and "admin_suspend" (Ticket SEC-049, retrofitted
    // to use the same shared primitive per SEC-051's own consolidation suggestion) added
    // alongside the original SEC-024 triggers.
    trigger, counts, ip, userAgent) {
        return await this.log({
            category: "ACCOUNT",
            severity: "WARNING",
            action: "SECURITY_REVOCATION_CASCADE",
            status: "SUCCESS",
            actorId: userId,
            ip,
            userAgent,
            metadata: { trigger, ...counts },
        });
    },
    async logSigningKeyRotated(oauthClientId, kid, ip, userAgent) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "SIGNING_KEY_ROTATED",
            status: "SUCCESS",
            oauthClientId,
            resourceType: "SIGNING_KEY",
            resourceId: kid,
            ip,
            userAgent,
        });
    },
    async logAccountLocked(userId, ip, userAgent, metadata) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "ACCOUNT_LOCKED", status: "FAILURE", actorId: userId, ip, userAgent, metadata });
    },
    async logAccountUnlocked(userId, ip, userAgent) {
        return await this.log({ category: "ACCOUNT", action: "ACCOUNT_UNLOCKED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },
    async logRateLimitExceeded(ip, userAgent, metadata) {
        return await this.log({ category: "CONSOLE", severity: "WARNING", action: "RATE_LIMIT_EXCEEDED", status: "FAILURE", ip, userAgent, metadata });
    },
};
