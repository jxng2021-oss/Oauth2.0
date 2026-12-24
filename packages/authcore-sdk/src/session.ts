import crypto from "node:crypto";
import { ConfigurationError } from "./errors.js";
import type { AccessTokenClaims, SessionPayload } from "./types.js";

export interface CookieOptions {
    httpOnly: boolean;
    secure: boolean;
    sameSite: "lax" | "strict" | "none";
    path: string;
    maxAge?: number;
}

/** Reads a bearer token from an Authorization header, or falls back to a named cookie. */
export function extractBearerToken(
    headers: { authorization?: string },
    cookies?: Record<string, string | undefined>,
    cookieName = "authcore_access_token"
): string | null {

    const authHeader = headers.authorization;

    if (authHeader?.startsWith("Bearer ")) {
        return authHeader.slice("Bearer ".length).trim();
    }

    const cookieToken = cookies?.[cookieName];
    return cookieToken ?? null;
}

export function isExpired(claims: Pick<AccessTokenClaims, "exp">, skewSeconds = 0): boolean {
    return Date.now() / 1000 >= claims.exp - skewSeconds;
}

export function buildSessionCookieOptions(overrides: Partial<CookieOptions> = {}): CookieOptions {

    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        ...overrides,
    };
}

const ENCRYPTION_ALGORITHM = "aes-256-gcm";

function deriveKey(secret: string): Buffer {
    return crypto.createHash("sha256").update(secret).digest();
}

/** Encrypts a session payload into an opaque string suitable for storing in a cookie. */
export function encryptSession(secret: string, payload: SessionPayload): string {

    const key = deriveKey(secret);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, key, iv);

    const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return [iv, authTag, encrypted].map((buf) => buf.toString("base64url")).join(".");
}

/** Decrypts a cookie value produced by {@link encryptSession}. Returns `null` if it's missing, malformed, or tampered with. */
export function decryptSession(secret: string, cookieValue: string): SessionPayload | null {

    const parts = cookieValue.split(".");
    if (parts.length !== 3) return null;

    const [ivPart, tagPart, dataPart] = parts;

    try {
        const key = deriveKey(secret);
        const iv = Buffer.from(ivPart, "base64url");
        const authTag = Buffer.from(tagPart, "base64url");
        const data = Buffer.from(dataPart, "base64url");

        // Pin the GCM tag to the full 16 bytes (a truncated tag would otherwise be accepted).
        const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, key, iv, { authTagLength: 16 });
        decipher.setAuthTag(authTag);

        const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
        return JSON.parse(decrypted.toString("utf8")) as SessionPayload;
    } catch {
        // Wrong/rotated secret, corrupted cookie, or tampering — treat as no session.
        return null;
    }
}

export function requireSessionSecret(secret: string | undefined): string {

    if (!secret) {
        throw new ConfigurationError(
            "Session helpers require `sessionSecret` (or AUTHCORE_SESSION_SECRET) to be configured, at least 32 characters long"
        );
    }

    return secret;
}
