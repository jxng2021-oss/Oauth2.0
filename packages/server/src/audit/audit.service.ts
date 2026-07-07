import { auditRepository } from "./audit.repository";
import type { AuditAction, AuditCategory, AuditSeverity, AuditStatus, AuditResourceType } from "../generated/prisma/enums";

export const auditService = {

    async log(data: {
        category: AuditCategory;
        severity?: AuditSeverity;
        action: AuditAction;
        status: AuditStatus;
        actorId?: string;
        targetUserId?: string;
        clientId?: string;
        workspaceId?: string;
        resourceType?: AuditResourceType;
        resourceId?: string;
        correlationId?: string;
        ip?: string;
        userAgent?: string;
        metadata?: Record<string, unknown>;
    }) {

        auditRepository.create({ severity: "INFO", ...data }).catch((err) => {
            console.error("Audit log failed:", err);
        });
    },

    // Convinience methods
    async logLogin(userId: string, ip?: string, userAgent?: string) {
        return await this.log({ category: "ACCOUNT", action: "LOGIN", status: "SUCCESS", actorId: userId, ip, userAgent });
    },

    async logLoginFailed(userId: string | undefined, ip?: string, userAgent?: string, reason?: string) {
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

    async logTokenIssued(userId: string, clientId: string, ip?: string, userAgent?: string, correlationId?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "TOKEN_ISSUED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            correlationId,
            ip,
            userAgent,
        });
    },

    async logTokenRefreshed(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "TOKEN_REFRESHED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logTokenRevoked(userId: string, clientId?: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "TOKEN_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: clientId ? "CLIENT" : undefined,
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logSessionRevoked(
        userId: string,
        scope: "single" | "others" | "all" | "logout",
        ip?: string,
        userAgent?: string,
        sessionId?: string
    ) {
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

    async logTokenReuseDetected(userId: string, ip?: string, userAgent?: string) {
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

    async logAuthCodeGenerated(userId: string, clientId: string, ip?: string, userAgent?: string, correlationId?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "AUTH_CODE_GENERATED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            correlationId,
            ip,
            userAgent,
        });
    },

    async logConsentGranted(userId: string, clientId: string, scopes: string, ip?: string, userAgent?: string, correlationId?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_GRANTED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            correlationId,
            ip,
            userAgent,
            metadata: { scopes },
        });
    },

    async logConsentRevoked(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    // Developer-initiated: actorId is the developer performing the action, targetUserId is the
    // end user whose access to the developer's application was affected.
    async logConsentSuspended(actorId: string, targetUserId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_SUSPENDED",
            status: "SUCCESS",
            actorId,
            targetUserId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logConsentUnsuspended(actorId: string, targetUserId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_UNSUSPENDED",
            status: "SUCCESS",
            actorId,
            targetUserId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logConsentDeleted(actorId: string, targetUserId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "ACCOUNT",
            action: "CONSENT_DELETED",
            status: "SUCCESS",
            actorId,
            targetUserId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logMfaEvent(
        userId: string,
        action: "MFA_SETUP" | "MFA_ENABLED" | "MFA_DISABLED" | "MFA_VERIFIED" | "MFA_FAILED",
        ip?: string,
        userAgent?: string
    ) {
        return await this.log({
            category: "ACCOUNT",
            severity: action === "MFA_FAILED" ? "WARNING" : "INFO",
            action,
            status: action === "MFA_FAILED" ? "FAILURE" : "SUCCESS",
            actorId: userId,
            ip,
            userAgent,
        });
    },

    async logClientCreated(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            action: "CLIENT_CREATED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logClientUpdated(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            action: "CLIENT_UPDATED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logClientDeleted(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "CLIENT_DELETED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logClientSecretRotated(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "CLIENT_SECRET_ROTATED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "CLIENT",
            resourceId: clientId,
            ip,
            userAgent,
        });
    },

    async logWebhookCreated(userId: string, webhookId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            action: "WEBHOOK_CREATED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "WEBHOOK",
            resourceId: webhookId,
            ip,
            userAgent,
        });
    },

    async logWebhookUpdated(userId: string, webhookId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            action: "WEBHOOK_UPDATED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "WEBHOOK",
            resourceId: webhookId,
            ip,
            userAgent,
        });
    },

    async logWebhookDeleted(userId: string, webhookId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "WEBHOOK_DELETED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "WEBHOOK",
            resourceId: webhookId,
            ip,
            userAgent,
        });
    },

    async logApiKeyCreated(userId: string, apiKeyId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            action: "API_KEY_CREATED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "API_KEY",
            resourceId: apiKeyId,
            ip,
            userAgent,
        });
    },

    async logApiKeyRevoked(userId: string, apiKeyId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "API_KEY_REVOKED",
            status: "SUCCESS",
            actorId: userId,
            clientId,
            resourceType: "API_KEY",
            resourceId: apiKeyId,
            ip,
            userAgent,
        });
    },

    async logPasswordChanged(userId: string, ip?: string, userAgent?: string) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "PASSWORD_CHANGED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },

    async logPasswordResetRequested(userId: string | undefined, ip?: string, userAgent?: string) {
        return await this.log({ category: "ACCOUNT", action: "PASSWORD_RESET_REQUESTED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },

    async logPasswordResetCompleted(userId: string, ip?: string, userAgent?: string) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "PASSWORD_RESET_COMPLETED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },

    async logSigningKeyRotated(clientId: string, kid: string, ip?: string, userAgent?: string) {
        return await this.log({
            category: "CONSOLE",
            severity: "WARNING",
            action: "SIGNING_KEY_ROTATED",
            status: "SUCCESS",
            clientId,
            resourceType: "SIGNING_KEY",
            resourceId: kid,
            ip,
            userAgent,
        });
    },

    async logAccountLocked(userId: string, ip?: string, userAgent?: string) {
        return await this.log({ category: "ACCOUNT", severity: "WARNING", action: "ACCOUNT_LOCKED", status: "FAILURE", actorId: userId, ip, userAgent });
    },

    async logAccountUnlocked(userId: string, ip?: string, userAgent?: string) {
        return await this.log({ category: "ACCOUNT", action: "ACCOUNT_UNLOCKED", status: "SUCCESS", actorId: userId, ip, userAgent });
    },

    async logRateLimitExceeded(ip?: string, userAgent?: string, metadata?: Record<string, unknown>) {
        return await this.log({ category: "CONSOLE", severity: "WARNING", action: "RATE_LIMIT_EXCEEDED", status: "FAILURE", ip, userAgent, metadata });
    },
};
