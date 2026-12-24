import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../middleware/error.middleware.js";
import { auditService } from "../../audit/audit.service.js";
import { mfaService } from "../../users/mfa.service.js";
import { passkeyService } from "../../passkeys/passkey.service.js";
import { authorizationCodeService } from "../services/authorization-code.service.js";
import {
    consentFlowService,
    isSecurityStepPending,
    markSecurityFeatureSatisfied,
} from "../services/consent-flow.service.js";
import { securityPolicyService } from "../services/security-policy.service.js";

// Every endpoint here resumes the OAuth flow (like /oauth/callback and /oauth/consent) rather
// than issuing a full AuthCore dashboard session — proof of identity is the Redis
// security-step:pending:{sessionId}:{userId} record set by consentFlowService.continueAuthorization
// when it first redirected here, not a Bearer token. This mirrors mfa:pending:{userId}'s existing
// role for the legacy dashboard-only MFA step, just scoped to this OAuth session too.
async function requirePending(sessionId: string, userId: string): Promise<void> {
    if (!(await isSecurityStepPending(sessionId, userId))) {
        throw new AppError(401, "invalid_state", "Security step session expired or invalid — please sign in again");
    }
}

async function resume(sessionId: string, userId: string, req: Request) {
    const oauthSession = await authorizationCodeService.getOAuthSession(sessionId);
    return consentFlowService.continueAuthorization({
        sessionId,
        oauthSession,
        userId,
        ip: req.ip,
        userAgent: req.get("User-Agent"),
    });
}

const baseSchema = z.object({ session_id: z.string().min(1), user_id: z.string().min(1) });

export const securityStepController = {
    // ── MFA enrollment (TOTP) ──

    async startMfaEnrollment(req: Request, res: Response, next: NextFunction) {
        try {
            const body = baseSchema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await requirePending(body.data.session_id, body.data.user_id);

            const { qrCode, secret } = await mfaService.setupMfa(body.data.user_id);
            await auditService.logMfaEvent(body.data.user_id, "MFA_SETUP", req.ip, req.get("User-Agent"));

            res.json({ qrCode, secret });
        } catch (err) {
            next(err);
        }
    },

    async confirmMfaEnrollment(req: Request, res: Response, next: NextFunction) {
        try {
            const schema = baseSchema.extend({ totpCode: z.string().min(1) });
            const body = schema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await requirePending(body.data.session_id, body.data.user_id);

            const oauthSession = await authorizationCodeService.getOAuthSession(body.data.session_id);

            let backupCodes: string[];
            try {
                backupCodes = await mfaService.enableMfa(body.data.user_id, body.data.totpCode);
            } catch (err) {
                await auditService.logMfaEvent(body.data.user_id, "MFA_FAILED", req.ip, req.get("User-Agent"), {
                    applicationId: oauthSession.applicationId,
                    oauthClientId: oauthSession.clientId,
                    correlationId: body.data.session_id,
                });
                throw err;
            }

            await auditService.logMfaEvent(body.data.user_id, "MFA_ENABLED", req.ip, req.get("User-Agent"), {
                applicationId: oauthSession.applicationId,
                oauthClientId: oauthSession.clientId,
                correlationId: body.data.session_id,
            });

            // They just typed a valid TOTP code to complete enrollment — don't immediately
            // demand a second one to "verify" in the same login.
            await markSecurityFeatureSatisfied(body.data.session_id, "mfa");

            const { redirect } = await resume(body.data.session_id, body.data.user_id, req);

            res.json({ redirect, backupCodes });
        } catch (err) {
            next(err);
        }
    },

    // ── MFA verification (TOTP or backup code) ──

    async verifyMfa(req: Request, res: Response, next: NextFunction) {
        try {
            const schema = baseSchema.extend({ totpCode: z.string().optional(), backupCode: z.string().optional() });
            const body = schema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            if (!body.data.totpCode && !body.data.backupCode) {
                throw new AppError(400, "validation_error", "totpCode or backupCode required");
            }

            await requirePending(body.data.session_id, body.data.user_id);

            const oauthSession = await authorizationCodeService.getOAuthSession(body.data.session_id);
            const ctx = {
                applicationId: oauthSession.applicationId,
                oauthClientId: oauthSession.clientId,
                correlationId: body.data.session_id,
            };

            const valid = body.data.totpCode
                ? await mfaService.verifyTotp(body.data.user_id, body.data.totpCode)
                : await mfaService.verifyBackupCode(body.data.user_id, body.data.backupCode!);

            if (!valid) {
                await auditService.logMfaEvent(body.data.user_id, "MFA_FAILED", req.ip, req.get("User-Agent"), ctx);
                throw new AppError(401, "invalid_code", "Incorrect code");
            }

            await auditService.logMfaEvent(body.data.user_id, "MFA_VERIFIED", req.ip, req.get("User-Agent"), ctx);
            await markSecurityFeatureSatisfied(body.data.session_id, "mfa");

            const { redirect } = await resume(body.data.session_id, body.data.user_id, req);
            res.json({ redirect });
        } catch (err) {
            next(err);
        }
    },

    // ── Passkey enrollment ──

    async startPasskeyEnrollment(req: Request, res: Response, next: NextFunction) {
        try {
            const body = baseSchema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await requirePending(body.data.session_id, body.data.user_id);

            const user = await prisma.user.findUnique({ where: { id: body.data.user_id } });
            if (!user) throw new AppError(404, "user_not_found", "User not found");

            const options = await passkeyService.generateRegistrationOptionsFor(user.id, user.email);
            res.json(options);
        } catch (err) {
            next(err);
        }
    },

    async confirmPasskeyEnrollment(req: Request, res: Response, next: NextFunction) {
        try {
            const schema = baseSchema.extend({
                response: z.record(z.string(), z.unknown()),
                name: z.string().min(1).max(60).optional(),
            });
            const body = schema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await requirePending(body.data.session_id, body.data.user_id);

            const oauthSession = await authorizationCodeService.getOAuthSession(body.data.session_id);

            await passkeyService.verifyRegistration(
                body.data.user_id,
                body.data.response as never,
                body.data.name?.trim() || "Passkey"
            );

            await auditService.logPasskeyRegistered(body.data.user_id, req.ip, req.get("User-Agent"), {
                applicationId: oauthSession.applicationId,
                oauthClientId: oauthSession.clientId,
                correlationId: body.data.session_id,
            });

            // Registration ceremony already proved possession of the authenticator this login —
            // don't immediately demand a separate verification too.
            await markSecurityFeatureSatisfied(body.data.session_id, "passkey");

            const { redirect } = await resume(body.data.session_id, body.data.user_id, req);
            res.json({ redirect });
        } catch (err) {
            next(err);
        }
    },

    // ── Passkey verification ──

    async startPasskeyVerification(req: Request, res: Response, next: NextFunction) {
        try {
            const body = baseSchema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await requirePending(body.data.session_id, body.data.user_id);

            const { options, stateId } = await passkeyService.generateLoginOptions();
            res.json({ options, stateId });
        } catch (err) {
            next(err);
        }
    },

    async confirmPasskeyVerification(req: Request, res: Response, next: NextFunction) {
        try {
            const schema = baseSchema.extend({
                stateId: z.string().min(1),
                response: z.record(z.string(), z.unknown()),
            });
            const body = schema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await requirePending(body.data.session_id, body.data.user_id);

            const oauthSession = await authorizationCodeService.getOAuthSession(body.data.session_id);
            const ctx = {
                applicationId: oauthSession.applicationId,
                oauthClientId: oauthSession.clientId,
                correlationId: body.data.session_id,
            };

            let verifiedUser;
            try {
                verifiedUser = await passkeyService.verifyLogin(body.data.stateId, body.data.response as never);
            } catch (err) {
                await auditService.logPasskeyFailed(body.data.user_id, req.ip, req.get("User-Agent"), ctx);
                throw err;
            }

            // The passkey ceremony proves possession of *a* credential — confirm it belongs to
            // the same user who completed primary auth for this OAuth session, not just any
            // AuthCore account, before treating this session as verified.
            if (verifiedUser.id !== body.data.user_id) {
                await auditService.logPasskeyFailed(body.data.user_id, req.ip, req.get("User-Agent"), ctx);
                throw new AppError(401, "invalid_credential", "This passkey belongs to a different account");
            }

            await auditService.logPasskeyVerified(body.data.user_id, req.ip, req.get("User-Agent"), ctx);
            await markSecurityFeatureSatisfied(body.data.session_id, "passkey");

            const { redirect } = await resume(body.data.session_id, body.data.user_id, req);
            res.json({ redirect });
        } catch (err) {
            next(err);
        }
    },

    // ── Skip an Optional prompt ──

    async skip(req: Request, res: Response, next: NextFunction) {
        try {
            const schema = baseSchema.extend({ feature: z.enum(["mfa", "passkey"]) });
            const body = schema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await requirePending(body.data.session_id, body.data.user_id);

            const oauthSession = await authorizationCodeService.getOAuthSession(body.data.session_id);

            // Never trust the client's claim that this is skippable — re-evaluate server-side
            // and only honor the skip if the current step really is an (Optional, dismissible)
            // prompt for this exact feature.
            const currentStep = await securityPolicyService.evaluate(body.data.user_id, oauthSession.applicationId);

            if (!currentStep || currentStep.type !== "prompt" || currentStep.feature !== body.data.feature) {
                throw new AppError(400, "not_skippable", "This step cannot be skipped");
            }

            await prisma.userSecurityPromptDismissal.upsert({
                where: {
                    userId_applicationId_feature: {
                        userId: body.data.user_id,
                        applicationId: oauthSession.applicationId,
                        feature: body.data.feature === "mfa" ? "MFA" : "PASSKEY",
                    },
                },
                update: { dismissedAt: new Date() },
                create: {
                    userId: body.data.user_id,
                    applicationId: oauthSession.applicationId,
                    feature: body.data.feature === "mfa" ? "MFA" : "PASSKEY",
                },
            });

            await auditService.logSecurityEnrollmentSkipped(
                body.data.user_id,
                body.data.feature,
                oauthSession.applicationId,
                req.ip,
                req.get("User-Agent"),
                body.data.session_id
            );

            const { redirect } = await resume(body.data.session_id, body.data.user_id, req);
            res.json({ redirect });
        } catch (err) {
            next(err);
        }
    },
};
