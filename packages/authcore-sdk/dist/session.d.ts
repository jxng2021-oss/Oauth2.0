import type { AccessTokenClaims, SessionPayload } from "./types.js";
export interface CookieOptions {
    httpOnly: boolean;
    secure: boolean;
    sameSite: "lax" | "strict" | "none";
    path: string;
    maxAge?: number;
}
/** Reads a bearer token from an Authorization header, or falls back to a named cookie. */
export declare function extractBearerToken(headers: {
    authorization?: string;
}, cookies?: Record<string, string | undefined>, cookieName?: string): string | null;
export declare function isExpired(claims: Pick<AccessTokenClaims, "exp">, skewSeconds?: number): boolean;
export declare function buildSessionCookieOptions(overrides?: Partial<CookieOptions>): CookieOptions;
/** Encrypts a session payload into an opaque string suitable for storing in a cookie. */
export declare function encryptSession(secret: string, payload: SessionPayload): string;
/** Decrypts a cookie value produced by {@link encryptSession}. Returns `null` if it's missing, malformed, or tampered with. */
export declare function decryptSession(secret: string, cookieValue: string): SessionPayload | null;
export declare function requireSessionSecret(secret: string | undefined): string;
//# sourceMappingURL=session.d.ts.map