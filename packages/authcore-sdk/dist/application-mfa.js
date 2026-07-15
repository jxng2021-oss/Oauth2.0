import { accountRequest } from "./account.js";
/**
 * Endpoint paths for Application-scoped MFA — whether the current authenticated user has
 * activated MFA usage for *this* Application, as opposed to the global `/oauth/account/mfa/*`
 * endpoints in `mfa.ts`, which manage the user's AuthCore-wide TOTP credential.
 *
 * These do not exist on the AuthCore backend yet as of this SDK version (assumed paths, following
 * the same `/oauth/account/mfa/*` convention as the global endpoints). Centralized here so they
 * only need to change in one place once the backend implements them.
 */
const APPLICATION_MFA_ENDPOINTS = {
    status: "/oauth/account/mfa/application",
    activation: "/oauth/account/mfa/application/activation",
    verifyActivation: "/oauth/account/mfa/application/activation/verify",
};
/** Raw HTTP call behind `req.authcore.mfa.getStatus()` — see {@link AuthenticatedMfaApi.getStatus}. */
export async function getApplicationMfaStatus(authcore, accessToken) {
    return accountRequest(authcore, accessToken, "GET", APPLICATION_MFA_ENDPOINTS.status);
}
/**
 * Raw HTTP call behind `req.authcore.mfa.beginActivation()` — see
 * {@link AuthenticatedMfaApi.beginActivation}.
 */
export async function beginApplicationMfaActivation(authcore, accessToken, input) {
    return accountRequest(authcore, accessToken, "POST", APPLICATION_MFA_ENDPOINTS.activation, input);
}
/**
 * Raw HTTP call behind `req.authcore.mfa.verifyActivation()` — see
 * {@link AuthenticatedMfaApi.verifyActivation}.
 */
export async function verifyApplicationMfaActivation(authcore, accessToken, input) {
    return accountRequest(authcore, accessToken, "POST", APPLICATION_MFA_ENDPOINTS.verifyActivation, input);
}
/**
 * Raw HTTP call behind `req.authcore.mfa.disableForApplication()` — see
 * {@link AuthenticatedMfaApi.disableForApplication}. Only ever disables the Application-scoped
 * preference; never touches the user's global AuthCore MFA credential. If the Application's MFA
 * policy is `"required"`, the backend rejects this and the SDK surfaces it as an
 * `AccountActionError` (e.g. `code: "MFA_REQUIRED_BY_APPLICATION"`).
 */
export async function disableApplicationMfa(authcore, accessToken) {
    return accountRequest(authcore, accessToken, "DELETE", APPLICATION_MFA_ENDPOINTS.status);
}
/**
 * Builds the `req.authcore.mfa` object attached by `requireAuth`/`optionalAuth`. Binds the
 * functions above to this one request's verified access token so application code never has to
 * pass a token, userId, or applicationId itself. Built fresh per request from a local closure —
 * nothing here is shared mutable state, so concurrent requests never see each other's tokens.
 */
export function createAuthenticatedMfaApi(authcore, accessToken) {
    return {
        getStatus: () => getApplicationMfaStatus(authcore, accessToken),
        beginActivation: (input) => beginApplicationMfaActivation(authcore, accessToken, input),
        verifyActivation: (input) => verifyApplicationMfaActivation(authcore, accessToken, input),
        disableForApplication: () => disableApplicationMfa(authcore, accessToken),
    };
}
//# sourceMappingURL=application-mfa.js.map