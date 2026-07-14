import type { AuthCore } from "./client.js";
import type { SecurityVerificationAction } from "./types.js";
/**
 * Emails the user a 6-digit code, required before `addMFA()`/`getPasskeyRegistrationOptions()`
 * will succeed — proves whoever's driving the enrollment actually has access to the account's
 * inbox, not just a valid access token. Confirm it with `confirmSecurityVerification()` within
 * 10 minutes.
 */
export declare function requestSecurityVerification(authcore: AuthCore, accessToken: string, action: SecurityVerificationAction): Promise<{
    message: string;
}>;
/**
 * Confirms the code emailed by `requestSecurityVerification()`. On success, `action` is unlocked
 * for the next 5 minutes — enough time to call `addMFA()`/`enableMFA()` or
 * `getPasskeyRegistrationOptions()`/`verifyPasskeyRegistration()`.
 */
export declare function confirmSecurityVerification(authcore: AuthCore, accessToken: string, action: SecurityVerificationAction, code: string): Promise<{
    message: string;
}>;
//# sourceMappingURL=security-verification.d.ts.map