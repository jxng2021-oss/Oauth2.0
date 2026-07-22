import { decodeProtectedHeader, jwtVerify } from "jose";
import { InvalidTokenError } from "./errors.js";
function getKid(token) {
    let header;
    try {
        header = decodeProtectedHeader(token);
    }
    catch {
        throw new InvalidTokenError("Token is not a valid JWT");
    }
    if (!header.kid) {
        throw new InvalidTokenError("Token is missing a `kid` header");
    }
    return header.kid;
}
export async function verifyAccessToken(token, jwks, options) {
    const kid = getKid(token);
    const key = await jwks.getKey(kid);
    try {
        const { payload } = await jwtVerify(token, key, {
            algorithms: ["RS256"],
            issuer: options.issuer,
            audience: options.audience,
        });
        return payload;
    }
    catch (err) {
        throw new InvalidTokenError(`Access token verification failed: ${err.message}`);
    }
}
export async function verifyIdToken(token, jwks, options) {
    const kid = getKid(token);
    const key = await jwks.getKey(kid);
    let payload;
    try {
        const result = await jwtVerify(token, key, {
            algorithms: ["RS256"],
            issuer: options.issuer,
            audience: options.audience,
        });
        payload = result.payload;
    }
    catch (err) {
        throw new InvalidTokenError(`ID token verification failed: ${err.message}`);
    }
    if (options.nonce !== undefined && payload.nonce !== options.nonce) {
        throw new InvalidTokenError("ID token nonce does not match the expected value");
    }
    return payload;
}
//# sourceMappingURL=verify.js.map