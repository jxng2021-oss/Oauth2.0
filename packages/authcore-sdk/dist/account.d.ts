import type { AuthCore } from "./client.js";
/**
 * Shared caller for the `/oauth/account/*` self-service endpoints (MFA, Passkeys, security
 * verification) — every one of them is a Bearer-token-authenticated JSON request against the
 * issuer, so this is the one place that builds the request and maps a non-2xx response to
 * {@link AccountActionError}.
 */
export declare function accountRequest<T>(authcore: AuthCore, accessToken: string, method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T>;
//# sourceMappingURL=account.d.ts.map