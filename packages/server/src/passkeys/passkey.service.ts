import crypto from "crypto";
import {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
    type RegistrationResponseJSON,
    type AuthenticationResponseJSON,
    type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { isoUint8Array, isoBase64URL } from "@simplewebauthn/server/helpers";
import { redis } from "../lib/redis.js";
import { env } from "../lib/env.js";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { passkeyRepository } from "./passkey.repository.js";
import type { User } from "../generated/prisma/client.js";

// One shared set of passkey credentials per user (accounts + console dashboards, and — via the
// hosted oauth app's /security/enroll and /security/verify pages — mid-OAuth-flow for
// Application-level Passkey enforcement, see oauth/services/security-policy.service.ts). Not a
// separate per-application credential; an Application's policy only gates whether
// enrollment/verification is required, the ceremonies themselves are identical everywhere.
const RP_NAME = env.PASSKEY_RP_NAME;
const RP_ID = env.PASSKEY_RP_ID ?? new URL(env.AUTH_SERVER_URL).hostname;
const EXPECTED_ORIGINS = [env.ACCOUNTS_URL, env.CONSOLE_URL, env.OAUTH_URL];

const REG_CHALLENGE_PREFIX = "passkey:reg-challenge:";
const AUTH_CHALLENGE_PREFIX = "passkey:auth-challenge:";
const CHALLENGE_TTL_SECONDS = 300;

// Explicit allowlist of accepted WebAuthn/COSE signature algorithms (Finding PASSKEY-04, Ticket
// SEC-036) — previously relied entirely on @simplewebauthn/server's own default, an inherited
// library choice rather than an intentional, auditable one. Values match that library's current
// default exactly (EdDSA, ES256, RS256; see @simplewebauthn/server's
// defaultSupportedAlgorithmIDs), so this is a code-explicitness change only, not a policy change.
const SUPPORTED_ALGORITHM_IDS = [-8, -7, -257];

export const passkeyService = {
    async generateRegistrationOptionsFor(userId: string, userEmail: string) {
        const existing = await passkeyRepository.findByUserId(userId);

        const options = await generateRegistrationOptions({
            rpName: RP_NAME,
            rpID: RP_ID,
            userID: isoUint8Array.fromUTF8String(userId),
            userName: userEmail,
            attestationType: "none",
            supportedAlgorithmIDs: SUPPORTED_ALGORITHM_IDS,
            // Resident/discoverable credentials so login can be usernameless. userVerification:
            // "required" (Finding PASSKEY-01, Ticket SEC-033) — passkey login is treated as a
            // full MFA-equivalent bypass (see security-policy.service.ts's passkeySatisfiesMfa),
            // so the ceremony itself must actually demand biometric/PIN verification, not merely
            // authenticator presence.
            authenticatorSelection: { residentKey: "required", userVerification: "required" },
            excludeCredentials: existing.map((c: any) => ({ id: c.credentialId })),
        });

        await redis.setex(`${REG_CHALLENGE_PREFIX}${userId}`, CHALLENGE_TTL_SECONDS, options.challenge);

        return options;
    },

    async verifyRegistration(userId: string, response: RegistrationResponseJSON, name: string) {
        const expectedChallenge = await redis.get(`${REG_CHALLENGE_PREFIX}${userId}`);

        if (!expectedChallenge) {
            throw new AppError(400, "invalid_state", "Registration session expired — please try again");
        }

        // Deleted immediately upon retrieval — strictly single-use regardless of ceremony
        // outcome (Finding PASSKEY-02, Ticket SEC-034), mirroring verifyLogin's already-correct
        // pattern below. Previously this ran only after a successful verifyRegistrationResponse
        // call, leaving the challenge live and retryable until its TTL expired if verification
        // threw or returned unverified.
        await redis.del(`${REG_CHALLENGE_PREFIX}${userId}`);

        const verification = await verifyRegistrationResponse({
            response,
            expectedChallenge,
            expectedOrigin: EXPECTED_ORIGINS,
            expectedRPID: RP_ID,
        });

        if (!verification.verified || !verification.registrationInfo) {
            throw new AppError(400, "verification_failed", "Passkey registration could not be verified");
        }

        const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;

        return passkeyRepository.create({
            userId,
            credentialId: credential.id,
            publicKey: isoBase64URL.fromBuffer(credential.publicKey),
            counter: BigInt(credential.counter),
            deviceType: credentialDeviceType,
            backedUp: credentialBackedUp,
            transports: credential.transports?.join(","),
            name,
        });
    },

    // Usernameless — no allowCredentials passed, so the browser presents a picker of whatever
    // discoverable credentials it has for this RP rather than requiring an email/username first.
    async generateLoginOptions(): Promise<{
        options: Awaited<ReturnType<typeof generateAuthenticationOptions>>;
        stateId: string;
    }> {
        const options = await generateAuthenticationOptions({
            rpID: RP_ID,
            // See the matching comment in generateRegistrationOptionsFor above — SEC-033.
            userVerification: "required",
        });

        const stateId = crypto.randomUUID();
        await redis.setex(`${AUTH_CHALLENGE_PREFIX}${stateId}`, CHALLENGE_TTL_SECONDS, options.challenge);

        return { options, stateId };
    },

    async verifyLogin(stateId: string, response: AuthenticationResponseJSON): Promise<User> {
        const expectedChallenge = await redis.get(`${AUTH_CHALLENGE_PREFIX}${stateId}`);

        if (!expectedChallenge) {
            throw new AppError(400, "invalid_state", "Sign-in session expired — please try again");
        }

        await redis.del(`${AUTH_CHALLENGE_PREFIX}${stateId}`);

        const stored = await passkeyRepository.findByCredentialId(response.id);

        if (!stored) {
            throw new AppError(401, "invalid_credential", "This passkey isn't registered with AuthCore");
        }

        const verification = await verifyAuthenticationResponse({
            response,
            expectedChallenge,
            expectedOrigin: EXPECTED_ORIGINS,
            expectedRPID: RP_ID,
            credential: {
                id: stored.credentialId,
                publicKey: isoBase64URL.toBuffer(stored.publicKey),
                counter: Number(stored.counter),
                transports: stored.transports
                    ? (stored.transports.split(",") as AuthenticatorTransportFuture[])
                    : undefined,
            },
        });

        if (!verification.verified) {
            throw new AppError(401, "verification_failed", "Passkey sign-in could not be verified");
        }

        await passkeyRepository.updateCounter(stored.id, BigInt(verification.authenticationInfo.newCounter));

        const user = await prisma.user.findUnique({ where: { id: stored.userId } });

        if (!user) {
            throw new AppError(404, "user_not_found", "Account not found");
        }

        if (!user.isActive) {
            throw new AppError(403, "account_inactive", "This account has been deactivated");
        }

        return user;
    },
};
