import type { AuthCore } from "./client.js";
import { AccountActionError } from "./errors.js";
import { parseJsonResponse } from "./utils.js";

/**
 * Shared caller for the `/oauth/account/*` self-service endpoints (MFA, Passkeys, security
 * verification) — every one of them is a Bearer-token-authenticated JSON request against the
 * issuer, so this is the one place that builds the request and maps a non-2xx response to
 * {@link AccountActionError}.
 */
export async function accountRequest<T>(
    authcore: AuthCore,
    accessToken: string,
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: unknown
): Promise<T> {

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
        throw new AccountActionError(
            (json?.error as string) ?? "account_action_failed",
            (json?.message as string) ?? `Request to ${path} failed: ${res.status} ${res.statusText}`,
            res.status
        );
    }

    return json as T;
}
