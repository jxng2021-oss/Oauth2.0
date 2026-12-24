import type { AuthCore } from "./client.js";
import type { Passkey, PasskeyRegistrationOptions } from "./types.js";
import { accountRequest } from "./account.js";

/** Lists the passkeys registered to the user behind this access token. */
export async function listPasskeys(authcore: AuthCore, accessToken: string): Promise<Passkey[]> {
    return accountRequest(authcore, accessToken, "GET", "/oauth/account/passkeys");
}

/**
 * Starts passkey registration and returns a WebAuthn challenge to run in the user's browser —
 * this SDK can't perform the ceremony itself, since `navigator.credentials.create()` only exists
 * client-side. Requires `confirmSecurityVerification(authcore, accessToken, "passkey_register", code)`
 * to have succeeded first. Pass the result straight to the browser (e.g.
 * `@simplewebauthn/browser`'s `startRegistration()`), then send what it returns to your own
 * frontend-facing route and relay it to `verifyPasskeyRegistration()`.
 */
export async function getPasskeyRegistrationOptions(
    authcore: AuthCore,
    accessToken: string
): Promise<PasskeyRegistrationOptions> {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/passkeys/register/options");
}

/**
 * Finishes passkey registration with the attestation response the browser produced from
 * `getPasskeyRegistrationOptions()`'s challenge. `name` is a user-facing label (e.g. "MacBook
 * Touch ID") — defaults to `"Passkey"` if omitted.
 */
export async function verifyPasskeyRegistration(
    authcore: AuthCore,
    accessToken: string,
    attestationResponse: Record<string, unknown>,
    name?: string
): Promise<Passkey> {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/passkeys/register/verify", {
        response: attestationResponse,
        name,
    });
}

/** Removes one of the user's passkeys by id (from `listPasskeys()`). */
export async function removePasskey(
    authcore: AuthCore,
    accessToken: string,
    passkeyId: string
): Promise<{ message: string }> {
    return accountRequest(authcore, accessToken, "DELETE", `/oauth/account/passkeys/${encodeURIComponent(passkeyId)}`);
}
