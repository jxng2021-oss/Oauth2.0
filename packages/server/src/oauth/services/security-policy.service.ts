import { prisma } from "../../lib/prisma.js";
import { passkeyRepository } from "../../passkeys/passkey.repository.js";

export type SecurityFeature = "mfa" | "passkey";
export type SecurityStepType = "enroll" | "verify" | "prompt";

export interface SecurityStep {
    type: SecurityStepType;
    feature: SecurityFeature;
}

// Given a user + application, decides what (if anything) must happen before the OAuth flow can
// continue past primary authentication — mirrors consent-flow.service.ts's "what's next" shape,
// just for security policy instead of consent. Enabling a flag on the Application never
// auto-enrolls any user — enrollment stays a per-User credential (see mfa.service.ts /
// passkey.service.ts), this only decides whether this login demands it.
export const securityPolicyService = {
    async evaluate(
        userId: string,
        applicationId: string,
        satisfiedThisSession?: Set<SecurityFeature>
    ): Promise<SecurityStep | null> {
        const [application, user, passkeyCount, dismissals] = await Promise.all([
            prisma.application.findUnique({
                where: { id: applicationId },
                select: { mfaEnabled: true, mfaPolicy: true, passkeysEnabled: true, passkeysPolicy: true },
            }),
            prisma.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true } }),
            passkeyRepository.countByUserId(userId),
            prisma.userSecurityPromptDismissal.findMany({
                where: { userId, applicationId },
                select: { feature: true },
            }),
        ]);

        if (!application || !user) return null;

        const hasPasskey = passkeyCount > 0;
        const dismissedFeatures = new Set(dismissals.map((d) => d.feature));

        const passkeyStep: SecurityStep | null =
            application.passkeysEnabled && !satisfiedThisSession?.has("passkey")
                ? wrap(
                      "passkey",
                      evaluateFeature({
                          enrolled: hasPasskey,
                          policy: application.passkeysPolicy,
                          dismissed: dismissedFeatures.has("PASSKEY"),
                      })
                  )
                : null;

        // Passkey-satisfies-MFA: once the user already has a passkey enrolled, verifying it this
        // login is treated as strong-enough auth to also cover the app's MFA requirement — no
        // redundant independent TOTP step. This only suppresses MFA when the user actually HAS a
        // passkey (i.e. they're about to be asked to *verify* one); it does not let an Optional,
        // not-yet-enrolled passkey prompt silently skip a Required MFA enrollment.
        const passkeySatisfiesMfa = application.passkeysEnabled && hasPasskey;

        const mfaStep: SecurityStep | null =
            application.mfaEnabled && !passkeySatisfiesMfa && !satisfiedThisSession?.has("mfa")
                ? wrap(
                      "mfa",
                      evaluateFeature({
                          enrolled: user.mfaEnabled,
                          policy: application.mfaPolicy,
                          dismissed: dismissedFeatures.has("MFA"),
                      })
                  )
                : null;

        // "enroll"/"verify" are mandatory for this login (Required, or Optional-but-already-
        // enrolled); "prompt" is the only skippable/soft step. Mandatory steps always win over a
        // prompt, and between two mandatory (or two prompt) steps, passkey is evaluated first.
        const candidates = [passkeyStep, mfaStep].filter((s): s is SecurityStep => s !== null);
        const mandatory = candidates.find((s) => s.type !== "prompt");

        return mandatory ?? candidates[0] ?? null;
    },

    // Used by Phase 3's passkey login endpoints to know whether a passkey verification should
    // also clear an app's MFA requirement for this login.
    async wouldPasskeySatisfyMfa(applicationId: string): Promise<boolean> {
        const application = await prisma.application.findUnique({
            where: { id: applicationId },
            select: { passkeysEnabled: true },
        });
        return !!application?.passkeysEnabled;
    },

    // Read-only consultation for mfa.service.ts's disableMfa (Finding MFA-04, Ticket SEC-031) —
    // does not change evaluate()'s own logic, just answers a narrower question: would removing
    // the user's TOTP credential leave them non-compliant with some Application's mfaPolicy:
    // REQUIRED that they have an active OAuth relationship with (an active, unexpired
    // UserConsent)? A passkey is treated as an alternative compliant method here too, mirroring
    // evaluate()'s own passkeySatisfiesMfa rule — a user who already has one is never blocked.
    async hasActiveRequiredMfaDependency(userId: string): Promise<boolean> {
        const hasPasskey = (await passkeyRepository.countByUserId(userId)) > 0;
        if (hasPasskey) return false;

        const dependency = await prisma.userConsent.findFirst({
            where: {
                userId,
                isActive: true,
                OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                application: { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            },
            select: { id: true },
        });

        return dependency !== null;
    },
};

function wrap(feature: SecurityFeature, type: SecurityStepType | null): SecurityStep | null {
    return type ? { type, feature } : null;
}

function evaluateFeature(params: {
    enrolled: boolean;
    policy: "OPTIONAL" | "REQUIRED";
    dismissed: boolean;
}): SecurityStepType | null {
    const { enrolled, policy, dismissed } = params;

    if (policy === "REQUIRED") {
        return enrolled ? "verify" : "enroll";
    }

    // OPTIONAL
    if (enrolled) return "verify";
    if (dismissed) return null;
    return "prompt";
}
