import crypto from "crypto";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { AppError } from "../../middleware/error.middleware.js";
import { auditService } from "../../audit/audit.service.js";

// OAuth session stored in redis while user logs in
export interface OAuthSession {
    clientId: string;
    // Owning Application id — consent is granted per-Application, not per-OAuthClient.
    applicationId: string;
    redirectUri: string;
    state: string;
    // Null only for a confidential client exempted from PKCE (see authorize.validator.ts).
    codeChallenge: string | null;
    codeChallengeMethod: string;
    scope: string;
    nonce: string;
}

const SESSION_TTL = 60 * 10; // 10 mins
const CODE_TTL = 60 * 10; // 10 mins code expiry

export const authorizationCodeService = {
    // Store OAuth params in Redis while user authenticates
    async storeOAuthSession(sessionId: string, params: OAuthSession): Promise<void> {
        await redis.setex(`oauth:session:${sessionId}`, SESSION_TTL, JSON.stringify(params));
    },

    async getOAuthSession(sessionId: string): Promise<OAuthSession> {
        const data = await redis.get(`oauth:session:${sessionId}`);

        if (!data) {
            throw new AppError(400, "invalid_request", "OAuth session expired or invalid");
        }
        return JSON.parse(data);
    },

    async deleteOAuthSession(sessionId: string): Promise<void> {
        await redis.del(`oauth:session:${sessionId}`);
    },

    // Generate and store authorization code
    async generateCode(params: {
        clientId: string;
        userId: string;
        redirectUri: string;
        scope: string;
        codeChallenge: string | null;
        codeChallengeMethod: string;
        nonce: string;
        correlationId?: string;
        ip?: string;
        userAgent?: string;
    }): Promise<string> {
        const rawCode = crypto.randomBytes(32).toString("hex");
        const codeHash = crypto.createHash("sha256").update(rawCode).digest("hex");

        await prisma.authorizationCode.create({
            data: {
                codeHash,
                oauthClientId: params.clientId,
                userId: params.userId,
                redirectUri: params.redirectUri,
                scope: params.scope,
                codeChallenge: params.codeChallenge,
                codeChallengeMethod: params.codeChallengeMethod,
                nonce: params.nonce,
                correlationId: params.correlationId,
                ipAddress: params.ip,
                userAgent: params.userAgent,
                expiresAt: new Date(Date.now() + CODE_TTL * 1000),
            },
        });

        return rawCode;
    },

    // Verify and consume authorization code
    async consumeCode(params: {
        rawCode: string;
        clientId: string;
        redirectUri: string;
        codeVerifier?: string;
        // Whether the redeeming client must use PKCE now (pkceIsRequired), so a code issued
        // without a challenge is refused if the client's policy was tightened since. Omitted =
        // required (fail safe).
        pkceRequired?: boolean;
        ip?: string;
        userAgent?: string;
    }): Promise<{
        userId: string;
        scope: string;
        nonce: string | null;
        correlationId: string | null;
        ip: string | null;
        userAgent: string | null;
    }> {
        const codeHash = crypto.createHash("sha256").update(params.rawCode).digest("hex");

        const stored = await prisma.authorizationCode.findUnique({
            where: { codeHash },
        });

        if (!stored) {
            throw new AppError(400, "invalid_grant", "Authorization code not found");
        }

        if (stored.expiresAt < new Date()) {
            throw new AppError(400, "invalid_grant", "Authorization code has expired");
        }

        if (stored.oauthClientId !== params.clientId) {
            throw new AppError(400, "invalid_grant", "Code was not issued to this client");
        }

        if (stored.redirectUri !== params.redirectUri) {
            throw new AppError(400, "invalid_grant", "redirect_uri mismatch");
        }

        // Verify PKCE. A code issued with a challenge needs the matching verifier. A code issued
        // without one is only redeemable by a client still exempt from PKCE, and never with a
        // verifier: accepting one would let an attacker who stripped the challenge from the
        // authorization request pass the token request off as PKCE-protected (RFC 9700 2.1.1).
        if (stored.codeChallenge) {
            if (!params.codeVerifier) {
                throw new AppError(400, "invalid_grant", "code_verifier is required for this authorization code");
            }
            this.verifyPkce(params.codeVerifier, stored.codeChallenge, stored.codeChallengeMethod);
        } else if (params.pkceRequired !== false) {
            throw new AppError(
                400,
                "invalid_grant",
                "This client requires PKCE; the authorization code was issued without it"
            );
        } else if (params.codeVerifier) {
            throw new AppError(
                400,
                "invalid_grant",
                "code_verifier sent for an authorization code issued without code_challenge"
            );
        }

        // Atomic single-use consumption (Finding OAUTH-02, Ticket SEC-007): the conditional
        // `where: { used: false }` makes the flip-to-used a single atomic statement, closing the
        // read-then-write race where two concurrent requests could both pass a separate `used`
        // check before either write committed. `count === 0` is now the single source of truth
        // for "already used" — it covers both a code that was already used before our initial
        // read above, and one consumed by a concurrent request in between that read and this
        // write; both are indistinguishable from here and both are a replay attempt.
        const result = await prisma.authorizationCode.updateMany({
            where: { codeHash, used: false },
            data: { used: true },
        });

        if (result.count === 0) {
            auditService.logAuthCodeReplay(
                stored.userId,
                stored.oauthClientId,
                params.ip,
                params.userAgent,
                stored.correlationId ?? undefined
            );
            throw new AppError(400, "invalid_grant", "Authorization code already used");
        }

        return {
            userId: stored.userId,
            scope: stored.scope,
            nonce: stored.nonce,
            correlationId: stored.correlationId,
            ip: stored.ipAddress,
            userAgent: stored.userAgent,
        };
    },

    // PKCE verification
    verifyPkce(codeVerifier: string, storedChallenge: string, method: string): void {
        if (method !== "S256") {
            throw new AppError(400, "invalid_grant", "Only S256 PKCE is supported");
        }

        const computed = crypto.createHash("sha256").update(codeVerifier).digest("base64url");

        if (computed !== storedChallenge) {
            throw new AppError(400, "invalid_grant", "PKCE verification failed");
        }
    },
};
