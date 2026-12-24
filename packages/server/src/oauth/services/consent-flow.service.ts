import { prisma } from "../../lib/prisma.js";
import { env } from "../../lib/env.js";
import { auditService } from "../../audit/audit.service.js";
import { authorizationCodeService, type OAuthSession } from "./authorization-code.service.js";
import { securityPolicyService, type SecurityFeature } from "./security-policy.service.js";
import { passkeyRepository } from "../../passkeys/passkey.repository.js";
import { redis } from "../../lib/redis.js";

const SECURITY_STEP_PENDING_TTL = 60 * 5; // 5 mins
const SECURITY_STEP_SATISFIED_TTL = 60 * 10; // matches OAuth session TTL

// Marks that `userId` has just completed primary auth for `sessionId` and is allowed to hit the
// /oauth/security/* endpoints without a full dashboard session — mirrors mfa:pending:{userId}'s
// existing role, scoped additionally to the OAuth session so it can't be reused across flows.
export async function markSecurityStepPending(sessionId: string, userId: string): Promise<void> {
    await redis.setex(`security-step:pending:${sessionId}:${userId}`, SECURITY_STEP_PENDING_TTL, "1");
}

export async function isSecurityStepPending(sessionId: string, userId: string): Promise<boolean> {
    return (await redis.get(`security-step:pending:${sessionId}:${userId}`)) !== null;
}

// A user who just finished enrolling or verifying a feature (say, MFA) in THIS OAuth session
// shouldn't be immediately asked to verify it again the moment continueAuthorization re-runs —
// they just proved possession seconds ago. Tracked per-session (not globally) so it never
// weakens future logins, which always re-evaluate fresh.
export async function markSecurityFeatureSatisfied(sessionId: string, feature: SecurityFeature): Promise<void> {
    const key = `security-step:satisfied:${sessionId}`;
    await redis.sadd(key, feature);
    await redis.expire(key, SECURITY_STEP_SATISFIED_TTL);
}

async function getSatisfiedFeatures(sessionId: string): Promise<Set<SecurityFeature>> {
    const members = await redis.smembers(`security-step:satisfied:${sessionId}`);
    return new Set(members as SecurityFeature[]);
}

export const consentFlowService = {
    /**
     * Given an already-authenticated user and the pending OAuth request, evaluates this
     * Application's MFA/Passkey security policy first, then either issues an authorization code
     * directly (if the user already granted this client every requested scope) or returns a
     * redirect to a security step or the consent screen. Shared by the password-login callback,
     * the SSO (silent/account-picker) flows, and every /oauth/security/* resume endpoint, so all
     * of them stay in sync on "what's next."
     */
    async continueAuthorization(params: {
        sessionId: string;
        oauthSession: OAuthSession;
        userId: string;
        ip?: string;
        userAgent?: string;
    }): Promise<{ redirect: string }> {
        const { sessionId, oauthSession, userId, ip, userAgent } = params;

        const satisfiedThisSession = await getSatisfiedFeatures(sessionId);
        const securityStep = await securityPolicyService.evaluate(
            userId,
            oauthSession.applicationId,
            satisfiedThisSession
        );

        if (securityStep) {
            await markSecurityStepPending(sessionId, userId);

            if (
                securityStep.type === "enroll" &&
                (await isPolicyRequired(oauthSession.applicationId, securityStep.feature))
            ) {
                await auditService.logSecurityEnrollmentRequired(userId, securityStep.feature, ip, userAgent, {
                    applicationId: oauthSession.applicationId,
                    oauthClientId: oauthSession.clientId,
                    correlationId: sessionId,
                });
            }

            const displayData = await getApplicationDisplayData(oauthSession.clientId);

            const securityUrl = new URL(`${env.OAUTH_URL}/security/${securityStep.type}`);
            securityUrl.searchParams.set("session_id", sessionId);
            securityUrl.searchParams.set("user_id", userId);
            securityUrl.searchParams.set("feature", securityStep.feature);
            securityUrl.searchParams.set("client_name", displayData.name);
            securityUrl.searchParams.set("scope", oauthSession.scope);
            securityUrl.searchParams.set("appearance", displayData.appearance);
            if (displayData.logoUri) securityUrl.searchParams.set("logo_uri", displayData.logoUri);

            if (securityStep.type === "verify") {
                const methods = await availableVerificationMethods(userId, securityStep.feature);
                securityUrl.searchParams.set("available_methods", methods.join(","));
            }

            return { redirect: securityUrl.toString() };
        }

        // Consent is granted per-Application, not per-OAuthClient — approving "Apple" once
        // covers every OAuth client under it.
        const existingConsent = await prisma.userConsent.findUnique({
            where: { userId_applicationId: { userId, applicationId: oauthSession.applicationId } },
        });

        const hasFullConsent =
            existingConsent?.isActive &&
            oauthSession.scope.split(" ").every((s) => existingConsent.scopes.split(" ").includes(s));

        if (!hasFullConsent) {
            const displayData = await getApplicationDisplayData(oauthSession.clientId);

            const consentUrl = new URL(`${env.OAUTH_URL}/consent`);
            consentUrl.searchParams.set("session_id", sessionId);
            consentUrl.searchParams.set("user_id", userId);
            consentUrl.searchParams.set("client_name", displayData.name);
            consentUrl.searchParams.set("scope", oauthSession.scope);
            consentUrl.searchParams.set("appearance", displayData.appearance);
            if (displayData.logoUri) {
                consentUrl.searchParams.set("logo_uri", displayData.logoUri);
            }

            return { redirect: consentUrl.toString() };
        }

        const rawCode = await authorizationCodeService.generateCode({
            clientId: oauthSession.clientId,
            userId,
            redirectUri: oauthSession.redirectUri,
            scope: oauthSession.scope,
            codeChallenge: oauthSession.codeChallenge,
            codeChallengeMethod: oauthSession.codeChallengeMethod,
            nonce: oauthSession.nonce,
            correlationId: sessionId,
            ip,
            userAgent,
        });

        await auditService.logAuthCodeGenerated(userId, oauthSession.clientId, ip, userAgent, sessionId);

        await authorizationCodeService.deleteOAuthSession(sessionId);

        const redirectUrl = new URL(oauthSession.redirectUri);
        redirectUrl.searchParams.set("code", rawCode);
        redirectUrl.searchParams.set("state", oauthSession.state);

        return { redirect: redirectUrl.toString() };
    },
};

// Shared by the consent redirect and every security-step redirect — both need the same
// name/appearance/logo branding for the hosted pages.
async function getApplicationDisplayData(
    oauthClientId: string
): Promise<{ name: string; appearance: string; logoUri: string | null }> {
    const oauthClient = await prisma.oAuthClient.findUnique({
        where: { id: oauthClientId },
        select: { application: { select: { name: true, appearance: true, logoUri: true } } },
    });
    return {
        name: oauthClient?.application.name ?? "Unknown App",
        appearance: oauthClient?.application.appearance ?? "light",
        logoUri: oauthClient?.application.logoUri ?? null,
    };
}

async function isPolicyRequired(applicationId: string, feature: "mfa" | "passkey"): Promise<boolean> {
    const application = await prisma.application.findUnique({
        where: { id: applicationId },
        select: { mfaPolicy: true, passkeysPolicy: true },
    });
    if (!application) return false;
    return feature === "mfa" ? application.mfaPolicy === "REQUIRED" : application.passkeysPolicy === "REQUIRED";
}

// What the hosted /security/verify page should offer — computed from what the user actually has
// enrolled, so a user with both TOTP and a passkey sees both options (passkey listed first, per
// the passkey-satisfies-MFA priority).
async function availableVerificationMethods(userId: string, feature: "mfa" | "passkey"): Promise<string[]> {
    const [user, passkeyCount] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true } }),
        passkeyRepository.countByUserId(userId),
    ]);

    const methods: string[] = [];
    if (passkeyCount > 0) methods.push("passkey");
    if (feature === "mfa" && user?.mfaEnabled) {
        methods.push("totp", "backup_code");
    }
    return methods;
}
