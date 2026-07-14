import { AccountActionError } from "./errors.js";
import { parseJsonResponse } from "./utils.js";
/**
 * Shared caller for the `/oauth/account/*` self-service endpoints (MFA, Passkeys, security
 * verification) — every one of them is a Bearer-token-authenticated JSON request against the
 * issuer, so this is the one place that builds the request and maps a non-2xx response to
 * {@link AccountActionError}.
 */
export async function accountRequest(authcore, accessToken, method, path, body) {
    const res = await authcore.config.fetch(`${authcore.config.issuer}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const json = await parseJsonResponse(res);
    if (!res.ok) {
        throw new AccountActionError(json?.error ?? "account_action_failed", json?.message ?? `Request to ${path} failed: ${res.status} ${res.statusText}`, res.status);
    }
    return json;
}
//# sourceMappingURL=account.js.map