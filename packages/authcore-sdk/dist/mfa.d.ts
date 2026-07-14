import type { AuthCore } from "./client.js";
import type { MfaEnableResult, MfaSetupResult } from "./types.js";
/**
 * Starts TOTP MFA enrollment for the user behind this access token and returns a QR code +
 * secret to show them. Requires `confirmSecurityVerification(authcore, accessToken, "mfa_enable", code)`
 * to have succeeded first. Have the user scan the QR code with their authenticator app, then
 * call `enableMFA()` with the 6-digit code it produces.
 */
export declare function addMFA(authcore: AuthCore, accessToken: string): Promise<MfaSetupResult>;
/**
 * Confirms the TOTP code from the authenticator app added via `addMFA()` and turns MFA on.
 * Returns one-time backup codes — show them to the user now, they can't be retrieved again.
 */
export declare function enableMFA(authcore: AuthCore, accessToken: string, totpCode: string): Promise<MfaEnableResult>;
/** Turns MFA off. Requires a current TOTP code to confirm the user still controls the second factor. */
export declare function disableMFA(authcore: AuthCore, accessToken: string, totpCode: string): Promise<{
    message: string;
}>;
//# sourceMappingURL=mfa.d.ts.map