import type { AuthCore } from "./client.js";
import type { MfaEnableResult, MfaSetupResult } from "./types.js";
import { accountRequest } from "./account.js";

/**
 * Starts TOTP MFA enrollment for the user behind this access token and returns a QR code +
 * secret to show them. Requires `confirmSecurityVerification(authcore, accessToken, "mfa_enable", code)`
 * to have succeeded first. Have the user scan the QR code with their authenticator app, then
 * call `enableMFA()` with the 6-digit code it produces.
 */
export async function addMFA(authcore: AuthCore, accessToken: string): Promise<MfaSetupResult> {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/mfa/setup");
}

/**
 * Confirms the TOTP code from the authenticator app added via `addMFA()` and turns MFA on.
 * Returns one-time backup codes — show them to the user now, they can't be retrieved again.
 */
export async function enableMFA(authcore: AuthCore, accessToken: string, totpCode: string): Promise<MfaEnableResult> {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/mfa/enable", { totpCode });
}

/** Turns MFA off. Requires a current TOTP code to confirm the user still controls the second factor. */
export async function disableMFA(
    authcore: AuthCore,
    accessToken: string,
    totpCode: string
): Promise<{ message: string }> {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/mfa/disable", { totpCode });
}
