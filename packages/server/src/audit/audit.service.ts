import { auditRepository } from "./audit.repository";
import type { AuditAction } from "../generated/prisma/enums";

export const auditService = {

    async log(data: {
        userId?: string;
        clientId?: string;
        action: AuditAction;
        status: "success" | "failure" | "pending";
        ip?: string;
        userAgent?: string;
        details?: Record<string, unknown>;
    }) {

        auditRepository.create(data).catch((err) => {
            console.error("Audit log failed:", err);
        });
    },

    // Convinience methods
    async logLogin(userId: string, ip?: string, userAgent?: string) {
        return await this.log({ userId, action: "LOGIN", status: "success", ip, userAgent });
    },

    async logLoginFailed(userId: string | undefined, ip?: string, userAgent?: string, reason?: string) {
        return await this.log({
            userId,
            action: "FAILED_LOGIN",
            status: "failure",
            ip,
            userAgent,
            details: { reason },
        });
    },

    async logTokenIssued(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({ userId, clientId, action: "TOKEN_ISSUED", status: "success", ip, userAgent });
    },

    async logTokenRefreshed(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({ userId, clientId, action: "TOKEN_REFRESHED", status: "success", ip, userAgent });
    },

    async logTokenRevoked(userId: string, ip?: string, userAgent?: string) {
        return await this.log({ userId, action: "TOKEN_REVOKED", status: "success", ip, userAgent });
    },

    async logTokenReuseDetected(userId: string, ip?: string) {
    return this.log({
        userId,
        action: "TOKEN_REUSE_DETECTED" as AuditAction,
        status: "failure",
        ip,
        details: { reason: "Refresh token reused - all sessions revoked" }
    });
},

    async logAuthCodeGenerated(userId: string, clientId: string, ip?: string, userAgent?: string) {
        return await this.log({ userId, clientId, action: "AUTH_CODE_GENERATED", status: "success", ip, userAgent });
    },

    async logConsentGranted(userId: string, clientId: string, scopes: string) {
        return await this.log({
            userId,
            clientId,
            action: "CONSENT_GRANTED",
            status: "success",
            details: { scopes },
        });
    },

    async logConsentRevoked(userId: string, clientId: string) {
        return await this.log({ userId, clientId, action: "CONSENT_REVOKED", status: "success" });
    },

    async logMfaEvent(
        userId: string,
        action: "MFA_SETUP" | "MFA_ENABLED" | "MFA_DISABLED" | "MFA_VERIFIED" | "MFA_FAILED",
        ip?: string
    ) {
        return await this.log({
            userId,
            action,
            status: action === "MFA_FAILED" ? "failure" : "success",
            ip,
        });
    },

    async logClientRegistered(userId: string, clientId: string) {
        return await this.log({ userId, clientId, action: "CLIENT_REGISTERED", status: "success" });
    },

    async logClientSecretRotated(userId: string, clientId: string) {
        return await this.log({ userId, clientId, action: "CLIENT_SECRET_ROTATED", status: "success" });
    },

    async logPasswordChanged(userId: string, ip?: string) {
        return await this.log({ userId, action: "PASSWORD_CHANGED", status: "success", ip });
    },

    async logPasswordResetRequested(userId: string | undefined, ip?: string) {
        return await  this.log({ userId, action: "PASSWORD_RESET_REQUESTED", status: "success", ip });
    },

    async logPasswordResetCompleted(userId: string, ip?: string) {
        return await this.log({ userId, action: "PASSWORD_RESET_COMPLETED", status: "success", ip });
    },

    async logKeyRotated(ip?: string) {
        return await this.log({ action: "KEY_ROTATED", status: "success", ip });
    },

    async logAccountLocked(userId: string, ip?: string) {
        return await this.log({ userId, action: "ACCOUNT_LOCKED", status: "failure", ip });
    },

    async logAccountUnlocked(userId: string) {
        return await this.log({ userId, action: "ACCOUNT_UNLOCKED", status: "success" });
    },

    async logRateLimitExceeded(ip?: string, details?: Record<string, unknown>) {
        return await this.log({ action: "RATE_LIMIT_EXCEEDED", status: "failure", ip, details });
    },
};