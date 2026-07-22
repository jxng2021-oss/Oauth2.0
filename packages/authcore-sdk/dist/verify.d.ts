import type { JwksClient } from "./jwks.js";
import type { AccessTokenClaims, IdTokenClaims } from "./types.js";
export declare function verifyAccessToken(token: string, jwks: JwksClient, options: {
    issuer: string;
    audience: string;
}): Promise<AccessTokenClaims>;
export declare function verifyIdToken(token: string, jwks: JwksClient, options: {
    issuer: string;
    audience: string;
    nonce?: string;
}): Promise<IdTokenClaims>;
//# sourceMappingURL=verify.d.ts.map