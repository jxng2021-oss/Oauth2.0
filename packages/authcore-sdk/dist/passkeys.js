import { accountRequest } from "./account.js";
/** Lists the passkeys registered to the user behind this access token. */
export async function listPasskeys(authcore, accessToken) {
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
export async function getPasskeyRegistrationOptions(authcore, accessToken) {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/passkeys/register/options");
}
/**
 * Finishes passkey registration with the attestation response the browser produced from
 * `getPasskeyRegistrationOptions()`'s challenge. `name` is a user-facing label (e.g. "MacBook
 * Touch ID") — defaults to `"Passkey"` if omitted.
 */
export async function verifyPasskeyRegistration(authcore, accessToken, attestationResponse, name) {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/passkeys/register/verify", {
        response: attestationResponse,
        name,
    });
}
/** Removes one of the user's passkeys by id (from `listPasskeys()`). */
export async function removePasskey(authcore, accessToken, passkeyId) {
    return accountRequest(authcore, accessToken, "DELETE", `/oauth/account/passkeys/${encodeURIComponent(passkeyId)}`);
}
//# sourceMappingURL=passkeys.js.map