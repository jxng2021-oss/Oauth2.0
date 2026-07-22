import { decodeProtectedHeader, jwtVerify } from "jose";
import { InvalidTokenError } from "./errors.js";
import type { JwksClient } from "./jwks.js";
import type { AccessTokenClaims, IdTokenClaims } from "./types.js";

function getKid(token: string): string {

    let header;
    try {
        header = decodeProtectedHeader(token);
    } catch {
        throw new InvalidTokenError("Token is not a valid JWT");
    }

    if (!header.kid) {
        throw new InvalidTokenError("Token is missing a `kid` header");
    }

    return header.kid;
}

export async function verifyAccessToken(
    token: string,
    jwks: JwksClient,
    options: { issuer: string; audience: string }
): Promise<AccessTokenClaims> {

    const kid = getKid(token);
    const key = await jwks.getKey(kid);

    try {
        const { payload } = await jwtVerify(token, key, {
            algorithms: ["RS256"],
            issuer: options.issuer,
            audience: options.audience,
        });
        return payload as unknown as AccessTokenClaims;
    } catch (err) {
        throw new InvalidTokenError(`Access token verification failed: ${(err as Error).message}`);
    }
}

export async function verifyIdToken(
    token: string,
    jwks: JwksClient,
    options: { issuer: string; audience: string; nonce?: string }
): Promise<IdTokenClaims> {

    const kid = getKid(token);
    const key = await jwks.getKey(kid);

    let payload: IdTokenClaims;
    try {
        const result = await jwtVerify(token, key, {
            algorithms: ["RS256"],
            issuer: options.issuer,
            audience: options.audience,
        });
        payload = result.payload as unknown as IdTokenClaims;
    } catch (err) {
        throw new InvalidTokenError(`ID token verification failed: ${(err as Error).message}`);
    }

    if (options.nonce !== undefined && payload.nonce !== options.nonce) {
        throw new InvalidTokenError("ID token nonce does not match the expected value");
    }

    return payload;
}
