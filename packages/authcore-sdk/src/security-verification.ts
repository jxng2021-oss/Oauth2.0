import type { AuthCore } from "./client.js";
import type { SecurityVerificationAction } from "./types.js";
import { accountRequest } from "./account.js";

/**
 * Emails the user a 6-digit code, required before `addMFA()`/`getPasskeyRegistrationOptions()`
 * will succeed — proves whoever's driving the enrollment actually has access to the account's
 * inbox, not just a valid access token. Confirm it with `confirmSecurityVerification()` within
 * 10 minutes.
 */
export async function requestSecurityVerification(
    authcore: AuthCore,
    accessToken: string,
    action: SecurityVerificationAction
): Promise<{ message: string }> {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/security-verification/request", { action });
}

/**
 * Confirms the code emailed by `requestSecurityVerification()`. On success, `action` is unlocked
 * for the next 5 minutes — enough time to call `addMFA()`/`enableMFA()` or
 * `getPasskeyRegistrationOptions()`/`verifyPasskeyRegistration()`.
 */
export async function confirmSecurityVerification(
    authcore: AuthCore,
    accessToken: string,
    action: SecurityVerificationAction,
    code: string
): Promise<{ message: string }> {
    return accountRequest(authcore, accessToken, "POST", "/oauth/account/security-verification/confirm", {
        action,
        code,
    });
}
