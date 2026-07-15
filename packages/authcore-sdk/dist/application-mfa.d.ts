import type { AuthCore } from "./client.js";
import type { AuthenticatedMfaApi, BeginMfaActivationInput, BeginMfaActivationResult, DisableApplicationMfaResult, MfaStatus, VerifyMfaActivationInput, VerifyMfaActivationResult } from "./types.js";
/** Raw HTTP call behind `req.authcore.mfa.getStatus()` — see {@link AuthenticatedMfaApi.getStatus}. */
export declare function getApplicationMfaStatus(authcore: AuthCore, accessToken: string): Promise<MfaStatus>;
/**
 * Raw HTTP call behind `req.authcore.mfa.beginActivation()` — see
 * {@link AuthenticatedMfaApi.beginActivation}.
 */
export declare function beginApplicationMfaActivation(authcore: AuthCore, accessToken: string, input?: BeginMfaActivationInput): Promise<BeginMfaActivationResult>;
/**
 * Raw HTTP call behind `req.authcore.mfa.verifyActivation()` — see
 * {@link AuthenticatedMfaApi.verifyActivation}.
 */
export declare function verifyApplicationMfaActivation(authcore: AuthCore, accessToken: string, input: VerifyMfaActivationInput): Promise<VerifyMfaActivationResult>;
/**
 * Raw HTTP call behind `req.authcore.mfa.disableForApplication()` — see
 * {@link AuthenticatedMfaApi.disableForApplication}. Only ever disables the Application-scoped
 * preference; never touches the user's global AuthCore MFA credential. If the Application's MFA
 * policy is `"required"`, the backend rejects this and the SDK surfaces it as an
 * `AccountActionError` (e.g. `code: "MFA_REQUIRED_BY_APPLICATION"`).
 */
export declare function disableApplicationMfa(authcore: AuthCore, accessToken: string): Promise<DisableApplicationMfaResult>;
/**
 * Builds the `req.authcore.mfa` object attached by `requireAuth`/`optionalAuth`. Binds the
 * functions above to this one request's verified access token so application code never has to
 * pass a token, userId, or applicationId itself. Built fresh per request from a local closure —
 * nothing here is shared mutable state, so concurrent requests never see each other's tokens.
 */
export declare function createAuthenticatedMfaApi(authcore: AuthCore, accessToken: string): AuthenticatedMfaApi;
//# sourceMappingURL=application-mfa.d.ts.map