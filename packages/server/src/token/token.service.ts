import jwt from "jsonwebtoken"
import crypto from "crypto"
import { prisma } from "../lib/prisma.js"
import { redis } from "../lib/redis.js"
import { keyService } from "../keys/key.service.js"
import { AppError } from "../middleware/error.middleware.js"
import { env } from "../lib/env.js"
import { blacklistService } from "./blacklist.service.js"
import { auditService } from "../audit/audit.service.js"

export interface TokenPayload {
    sub: string;    // user id
    clientId: string;   // OAuthClient.clientId (the public OAuth client_id, not the internal row id)
    scope: string;
    role: string;
    // Unique per token — without this, two tokens signed for the same user+client+scope+role
    // within the same second (jwt's `iat` only has 1s resolution, and RS256 signing is
    // deterministic) come out byte-identical and collide on the DB's unique tokenHash index.
    jti?: string;
    iat?: number;
    exp?: number;
    kid?: number;
}

export interface IdTokenPayload {
    sub: string;
    email: string;
    name?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
    email_verified: boolean;
    nonce?: string;
    aud: string;    // client_id
    iss: string;    // auth server URL
    jti?: string;
    iat?: string;
    exp?: string
}

export interface TokenSet {
    accessToken: string;
    idToken: string;
    refreshToken: string;
    expiresIn: number;
    tokenType: "Bearer";
    scope: string;
}

const BLACKLIST_PREFIX = "blacklist:";
const BLACKLIST_TTL = 60 * 60 * 24 // 24 hrs

// Grace-period handling for the cookie refresh-token rotation race: two authenticated
// requests firing near-simultaneously with an expired access token both read the same
// refresh-token cookie before either response updates it. Without this, the second
// request sees the first request's already-rotated (revokedAt set) token and falsely
// triggers reuse detection, blowing away the user's legitimate session.
const REFRESH_GRACE_PREFIX = "refresh_grace:";
const REFRESH_GRACE_TTL_SECONDS = 10;
const REFRESH_LOCK_PREFIX = "refresh_lock:";
const REFRESH_LOCK_TTL_MS = 5000;
const REFRESH_LOCK_POLL_INTERVAL_MS = 100;
const REFRESH_LOCK_POLL_ATTEMPTS = 20;

export const tokenService = {

    // Issue a full token set
    async IssueTokenSet(params: {
        userId: string;
        oauthClientId: string;   // OAuthClient.id — internal FK / key lookup
        publicClientId: string;  // OAuthClient.clientId — public OAuth client_id, used in JWT claims
        scope: string;
        role: string;
        email: string;
        name?: string;
        givenName?: string;
        familyName?: string;
        picture?: string;
        emailVerified: boolean;
        nonce?: string;
        ip?: string;
        userAgent?: string;
        // Per-client overrides (OAuthClient.accessTokenLifetimeSeconds / refreshTokenLifetimeSeconds)
        // — null/undefined falls back to the platform-wide JWT_ACCESS_TOKEN_EXPIRY /
        // JWT_REFRESH_TOKEN_EXPIRY env vars, same as before this field existed.
        accessTokenLifetimeSeconds?: number | null;
        refreshTokenLifetimeSeconds?: number | null;
        // Set only by rotateRefreshToken when the client has refreshRotationEnabled:false —
        // reuses this exact raw refresh token instead of minting a new one.
        reuseRefreshToken?: string;
    }): Promise<TokenSet> {

        const activeKey = await keyService.getActiveKey(params.oauthClientId);

        let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;

        try {

            // Try to create a KeyObject (jsonwebtoken accepts this)
            privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
            console.log('Converted to KeyObject successfully');
        } catch (err) {
            console.log('Failed to convert to KeyObject, using PEM string');
        }


        const expiresIn = params.accessTokenLifetimeSeconds ?? this.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);
        const refreshExpiresIn = params.refreshTokenLifetimeSeconds ?? this.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY);

        // Access token
        const accessPayload: TokenPayload = {
            sub: params.userId,
            clientId: params.publicClientId,
            scope: params.scope,
            role: params.role,
            jti: crypto.randomUUID(),
        };

        const accessToken = jwt.sign(accessPayload, privateKey, {
            algorithm: "RS256",
            expiresIn,
            keyid: activeKey.kid,
        });

        // ID Token
        const IdPayload: IdTokenPayload = {
            sub: params.userId,
            email: params.email,
            name: params.name,
            given_name: params.givenName,
            family_name: params.familyName,
            picture: params.picture,
            email_verified: params.emailVerified,
            nonce: params.nonce,
            aud: params.publicClientId,
            iss: env.AUTH_SERVER_URL,
            jti: crypto.randomUUID(),
        };

        const idToken = jwt.sign(IdPayload, privateKey, {
            algorithm: "RS256",
            expiresIn,
            keyid: activeKey.kid,
        });

        // Refresh token (opaque). If reuseRefreshToken is set (refreshRotationEnabled:false on
        // this client — see rotateRefreshToken), we hand back the SAME raw value the caller
        // already has instead of minting + storing a new one: there's nothing to rotate.
        const rawRefreshToken = params.reuseRefreshToken ?? crypto.randomBytes(64).toString("hex");
        const refreshTokenHash = this.hash(rawRefreshToken);
        const refreshExpiresAt = new Date(Date.now() + refreshExpiresIn * 1000);

        // Store hashes in Postgres
        const accessTokenHash = this.hash(accessToken);
        const accessExpiresAt = new Date(Date.now() + expiresIn * 1000);

        await prisma.accessToken.create({
            data: {
                tokenHash: accessTokenHash,
                oauthClientId: params.oauthClientId,
                userId: params.userId,
                scope: params.scope,
                expiresAt: accessExpiresAt,
            },
        });

        if (!params.reuseRefreshToken) {
            await prisma.refreshToken.create({
                data: {
                    tokenHash: refreshTokenHash,
                    oauthClientId: params.oauthClientId,
                    userId: params.userId,
                    family: crypto.randomUUID(),
                    expiresAt: refreshExpiresAt,
                    ipAddress: params.ip,
                    userAgent: params.userAgent,
                },
            });
        }

        return {
            accessToken,
            idToken,
            refreshToken: rawRefreshToken,
            expiresIn,
            tokenType: "Bearer",
            scope: params.scope,
        };
    },

    async IssueDirectLoginTokenSet(params: {
        userId: string;
        oauthClientId: string;
        publicClientId: string;
        role: string;
        email: string;
    }): Promise<Omit<TokenSet, 'idToken' | 'scope'>> {

        const activeKey = await keyService.getActiveKey(params.oauthClientId);

        let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;

        try {

            // Try to create a KeyObject (jsonwebtoken accepts this)
            privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
            console.log('✅ Converted to KeyObject successfully');
        } catch (err) {
            console.log('Failed to convert to KeyObject, using PEM string');
        }

        const expiresIn = this.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);

        // Access token only (no id_token)
        const accessPayload: TokenPayload = {
            sub: params.userId,
            clientId: params.publicClientId,
            scope: "openid profile email",  // Default scope for dashboard
            role: params.role,
            jti: crypto.randomUUID(),
        };

        const accessToken = jwt.sign(accessPayload, privateKey, {
            algorithm: "RS256",
            expiresIn: env.JWT_ACCESS_TOKEN_EXPIRY as jwt.SignOptions["expiresIn"],
            keyid: activeKey.kid,
        });

        // Refresh token (opaque)
        const rawRefreshToken = crypto.randomBytes(64).toString("hex");
        const refreshTokenHash = this.hash(rawRefreshToken);
        const refreshExpiresAt = new Date(Date.now() + this.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY) * 1000);

        // Store hashes in Postgres
        const accessTokenHash = this.hash(accessToken);
        const accessExpiresAt = new Date(Date.now() + expiresIn * 1000);

        await prisma.accessToken.create({
            data: {
                tokenHash: accessTokenHash,
                oauthClientId: params.oauthClientId,
                userId: params.userId,
                scope: "openid profile email",
                expiresAt: accessExpiresAt,
            },
        });

        await prisma.refreshToken.create({
            data: {
                tokenHash: refreshTokenHash,
                oauthClientId: params.oauthClientId,
                userId: params.userId,
                family: crypto.randomUUID(),
                expiresAt: refreshExpiresAt,
            },
        });

        return {
            accessToken,
            refreshToken: rawRefreshToken,
            expiresIn,
            tokenType: "Bearer",
        };
    },


    // Verify an access token 
    async verifyAccessToken(token: string): Promise<TokenPayload> {

        // Check blacklist first
        const tokenHash = this.hash(token);
        const isBlacklisted = await blacklistService.isBlacklisted(tokenHash);

        if (isBlacklisted) {
            throw new AppError(401, "token_revoked", "Token has been revoked");
        }

        // Decode header to get kid 
        const decoded = jwt.decode(token, { complete: true });

        if (!decoded || typeof decoded === "string") {
            throw new AppError(401, "invalid_token", "Invalid token format");
        }

        const kid = decoded.header.kid;

        if (!kid) {
            throw new AppError(401, "invalid_token", "Token missing kid header");
        }

        // Get the public key for this kid
        const key = await keyService.getKeyByKid(kid);

        try {

            const payload = jwt.verify(token, key.publicKey, {
                algorithms: ["RS256"],
            }) as TokenPayload;

            // Defense-in-depth: a kid alone doesn't prove the key belongs to the client
            // the payload claims, now that every application has its own signing key —
            // reject any token whose kid/clientId pairing doesn't match what was issued.
            if (key.clientId !== payload.clientId) {
                throw new AppError(401, "invalid_token", "Signing key does not belong to this client");
            }

            return payload;
        } catch (err) {
            if (err instanceof jwt.TokenExpiredError) {
                throw new AppError(401, "token_expired", "Token has expired");
            }
            throw new AppError(401, "invalid_token", "Token verification failed");
        }
    },

    // Refresh token rotation
    async rotateRefreshToken(rawRefreshToken: string): Promise<{
        accessToken: string;
        idToken: string;
        refreshToken: string;
        expiresIn: number;
        tokenType: "Bearer";
        scope: string;
    }> {

        const incomingHash = this.hash(rawRefreshToken);

        const stored = await prisma.refreshToken.findUnique({
            where: { tokenHash: incomingHash },
            include: { user: true, oauthClient: true },
        });

        if (!stored) {
            throw new AppError(401, "invalid_grant", "Refresh token not found");
        }

        if (stored.revokedAt) {

            // Token reuse detected — revoke entire family
            await this.revokeFamilyTokens(stored.family!);
            throw new AppError(
                401,
                "invalid_grant",
                "Refresh token reuse detected — all sessions revoked"
            );
        }

        if (stored.expiresAt < new Date()) {
            throw new AppError(401, "invalid_grant", "Refresh token has expired");
        }

        // refreshRotationEnabled:false trades away reuse-detection for this client — reusing
        // the same refresh token means there's no "old, now-revoked" token left to compare a
        // stolen copy against. Default (true) is today's only behavior: single-use rotation.
        if (!stored.oauthClient.refreshRotationEnabled) {
            return this.IssueTokenSet({
                userId: stored.userId,
                oauthClientId: stored.oauthClient.id,
                publicClientId: stored.oauthClient.clientId,
                scope: stored.oauthClient.allowedScopes,
                role: stored.user.role,
                email: stored.user.email,
                name: stored.user.givenName && stored.user.familyName ? `${stored.user.givenName} ${stored.user.familyName}` : undefined,
                givenName: stored.user.givenName ?? undefined,
                familyName: stored.user.familyName ?? undefined,
                picture: stored.user.picture ?? undefined,
                emailVerified: stored.user.emailVerified,
                ip: stored.ipAddress ?? undefined,
                userAgent: stored.userAgent ?? undefined,
                accessTokenLifetimeSeconds: stored.oauthClient.accessTokenLifetimeSeconds,
                refreshTokenLifetimeSeconds: stored.oauthClient.refreshTokenLifetimeSeconds,
                reuseRefreshToken: rawRefreshToken,
            });
        }

        // Revoke old refresh token
        await prisma.refreshToken.update({
            where: { tokenHash: incomingHash },
            data: { revokedAt: new Date() },
        });

        // Issue new token set
        return this.IssueTokenSet({
            userId: stored.userId,
            oauthClientId: stored.oauthClient.id,
            publicClientId: stored.oauthClient.clientId,
            scope: stored.oauthClient.allowedScopes,
            role: stored.user.role,
            email: stored.user.email,
            name: stored.user.givenName && stored.user.familyName ? `${stored.user.givenName} ${stored.user.familyName}` : undefined,
            givenName: stored.user.givenName ?? undefined,
            familyName: stored.user.familyName ?? undefined,
            picture: stored.user.picture ?? undefined,
            emailVerified: stored.user.emailVerified,
            // The /oauth/token refresh call is normally made server-to-server too, so its own
            // req.ip/UA wouldn't be the real device — carry forward the info captured back when
            // this chain's very first token was issued from a genuine browser request instead.
            ip: stored.ipAddress ?? undefined,
            userAgent: stored.userAgent ?? undefined,
            accessTokenLifetimeSeconds: stored.oauthClient.accessTokenLifetimeSeconds,
            refreshTokenLifetimeSeconds: stored.oauthClient.refreshTokenLifetimeSeconds,
        });
    },

    // Rotate a first-party (cookie-based) refresh token, used transparently by the auth middleware
    async rotateCookieRefreshToken(rawRefreshToken: string, ip?: string, userAgent?: string): Promise<{
        accessToken: string;
        refreshToken: string;
        expiresIn: number;
        sub: string;
        clientId: string;
        scope: string;
        role: string;
    }> {

        const tokenHash = this.hash(rawRefreshToken);
        const graceKey = `${REFRESH_GRACE_PREFIX}${tokenHash}`;

        // Fast path: this exact token was already rotated moments ago by a concurrent
        // request (e.g. two requests firing at once with an expired access token) —
        // hand back that request's result instead of re-deriving one.
        const cached = await redis.get(graceKey);
        if (cached) {
            return JSON.parse(cached);
        }

        const lockKey = `${REFRESH_LOCK_PREFIX}${tokenHash}`;
        const gotLock = (await redis.set(lockKey, "1", "PX", REFRESH_LOCK_TTL_MS, "NX")) === "OK";

        if (!gotLock) {

            // Another request is mid-rotation for this same token. Wait for it to
            // finish and reuse its result rather than racing it into a false reuse flag.
            for (let attempt = 0; attempt < REFRESH_LOCK_POLL_ATTEMPTS; attempt++) {
                await new Promise((resolve) => setTimeout(resolve, REFRESH_LOCK_POLL_INTERVAL_MS));
                const polled = await redis.get(graceKey);
                if (polled) return JSON.parse(polled);
            }
            // Lock holder never finished / crashed before caching a result — fall through
            // to the normal path below, which will correctly detect genuine reuse.
        }

        try {

            const result = await prisma.$transaction(async (tx) => {

                const storedToken = await tx.refreshToken.findUnique({
                    where: { tokenHash },
                    include: { user: true, oauthClient: { include: { application: true } } },
                });

                const isRevoked = await tx.tokenBlacklist.findUnique({
                    where: { tokenHash },
                });

                if (isRevoked) {
                    throw new AppError(403, "invalid_grant", "Refresh token has been revoked");
                }

                if (!storedToken) {
                    throw new AppError(403, "invalid_grant", "Invalid refresh token");
                }

                // Only the internal "system" application uses cookie-based refresh
                if (storedToken.oauthClient.application.name !== "system") {
                    throw new AppError(403, "invalid_grant", "This endpoint is only for internal apps");
                }

                if (storedToken.revokedAt) {

                    // One last check: the rotation that revoked this token may have
                    // completed (and cached its result) between our initial cache read
                    // and acquiring the lock.
                    const raceWinner = await redis.get(graceKey);
                    if (raceWinner) {
                        return JSON.parse(raceWinner);
                    }

                    // Token reuse detected — revoke entire family + all access tokens
                    await tx.refreshToken.updateMany({
                        where: { family: storedToken.family, revokedAt: null },
                        data: { revokedAt: new Date() },
                    });

                    await tx.accessToken.updateMany({
                        where: { userId: storedToken.userId },
                        data: { revokedAt: new Date() },
                    });

                    const pipeline = redis.pipeline();
                    const familyTokens = await tx.refreshToken.findMany({
                        where: { family: storedToken.family },
                    });

                    for (const t of familyTokens) {
                        pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
                    }
                    await pipeline.exec();

                    await auditService.logTokenReuseDetected(storedToken.userId, ip, userAgent);

                    throw new AppError(401, "invalid_grant", "Token reuse detected - all sessions revoked");
                }

                if (storedToken.expiresAt < new Date()) {
                    throw new AppError(401, "invalid_grant", "Refresh token expired");
                }

                // Revoke the old token
                await tx.refreshToken.update({
                    where: { tokenHash },
                    data: { revokedAt: new Date() },
                });

                await redis.setex(`${BLACKLIST_PREFIX}${tokenHash}`, BLACKLIST_TTL, "1");

                const activeKey = await keyService.getActiveKey(storedToken.oauthClientId);

                let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;

                try {
                    privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
                } catch (err) {
                    // fall back to PEM string
                }

                const expiresIn = this.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);
                const scope = "openid profile email";

                const accessPayload: TokenPayload = {
                    sub: storedToken.userId,
                    clientId: storedToken.oauthClient.clientId,
                    scope,
                    role: storedToken.user.role,
                    jti: crypto.randomUUID(),
                };

                const newAccessToken = jwt.sign(accessPayload, privateKey, {
                    algorithm: "RS256",
                    expiresIn: env.JWT_ACCESS_TOKEN_EXPIRY as jwt.SignOptions["expiresIn"],
                    keyid: activeKey.kid,
                });

                const newRawRefreshToken = crypto.randomBytes(64).toString("hex");
                const newRefreshTokenHash = this.hash(newRawRefreshToken);
                const newRefreshExpiresAt = new Date(Date.now() + this.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY) * 1000);

                await tx.refreshToken.create({
                    data: {
                        tokenHash: newRefreshTokenHash,
                        oauthClientId: storedToken.oauthClientId,
                        userId: storedToken.userId,
                        family: storedToken.family, // Keep the same family!
                        expiresAt: newRefreshExpiresAt,
                    },
                });

                const newAccessTokenHash = this.hash(newAccessToken);
                await tx.accessToken.create({
                    data: {
                        tokenHash: newAccessTokenHash,
                        oauthClientId: storedToken.oauthClientId,
                        userId: storedToken.userId,
                        scope,
                        expiresAt: new Date(Date.now() + expiresIn * 1000),
                    },
                });

                return {
                    accessToken: newAccessToken,
                    refreshToken: newRawRefreshToken,
                    expiresIn,
                    sub: storedToken.userId,
                    clientId: storedToken.oauthClientId,
                    scope,
                    role: storedToken.user.role,
                };
            });

            // Cache the result under the *old* token's hash so a request that arrives
            // just after this one (with the same now-rotated cookie) reuses it instead
            // of racing into false reuse detection.
            await redis.setex(graceKey, REFRESH_GRACE_TTL_SECONDS, JSON.stringify(result));

            await auditService.logTokenRefreshed(result.sub, result.clientId, ip, userAgent);

            return result;
        } finally {
            if (gotLock) await redis.del(lockKey);
        }
    },

    // Revoke a single token
    async revokeToken(token: string, tokenType: "ACCESS" | "REFRESH"): Promise<{ userId: string; oauthClientId: string } | null> {

        const tokenHash = this.hash(token);

        const existing = tokenType === "REFRESH"
            ? await prisma.refreshToken.findUnique({ where: { tokenHash } })
            : await prisma.accessToken.findUnique({ where: { tokenHash } });

        // RFC 7009 — revoking an unknown/already-revoked token is not an error, just a no-op
        if (!existing) return null;

        // Add to Redis blacklist for fast lookup
        await redis.setex(
            `${BLACKLIST_PREFIX}${tokenHash}`,
            BLACKLIST_TTL,
            "1"
        );

        // Mark in Postgres
        await prisma.tokenBlacklist.upsert({
            where: { tokenHash },
            create: { tokenHash, tokenType },
            update: { revokedAt: new Date() },
        });

        if (tokenType === "REFRESH") {
            await prisma.refreshToken.update({
                where: { tokenHash },
                data: { revokedAt: new Date() },
            });
        } else {
            await prisma.accessToken.update({
                where: { tokenHash },
                data: { revokedAt: new Date() },
            });
        }

        return { userId: existing.userId, oauthClientId: existing.oauthClientId };
    },

    // Revoke all tokens for a user
    async revokeAllUserTokens(userId: string): Promise<void> {

        const [accessToken, refreshToken] = await Promise.all([
            prisma.accessToken.findMany({ where: { userId }}),
            prisma.refreshToken.findMany({ where: { userId, revokedAt: null } }),
        ]);

        const pipeline = redis.pipeline();

        for (const t of accessToken) {
            pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
        }

        for (const t of refreshToken) {
            pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
        }

        await pipeline.exec();

        await prisma.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    },

    // Revoke an entire refresh token family 
    async revokeFamilyTokens(family: string): Promise<void> {

        const familyTokens = await prisma.refreshToken.findMany({
            where: { family, revokedAt: null },
        });

        const pipeline = redis.pipeline();

        for (const t of familyTokens) {
            pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
        }

        await pipeline.exec();

        await prisma.refreshToken.updateMany({
            where: { family },
            data: { revokedAt: new Date() },
        });
    },

    // Helpers
    hash(value: string): string {
        return crypto.createHash("sha256").update(value).digest("hex");
    },

    parseExpiry(expiry: string): number {
        
        const units: Record<string, number> = {
            s: 1,
            m: 60,
            h: 3600,
            d: 86400,
        };

        const match = expiry.match(/^(\d+)([smhd])$/);

        if (!match) {
            throw new AppError(500, "invalid_expiry", `Invalid expiry format: ${expiry}`);
        }

        return parseInt(match[1]) * units[match[2]];
    },

    // Revokes a single "session" for an application — a session, as the console's per-application
    // Sessions page shows it, is one active (non-revoked) RefreshToken row: rotation always
    // revokes the predecessor and issues a fresh row, so at any point exactly one row per
    // continuous login exists. Scoped to oauthClientId so a session id can't be used to revoke
    // a row belonging to a different application.
    async revokeSessionById(id: string, oauthClientId: string): Promise<{ userId: string }> {

        const session = await prisma.refreshToken.findUnique({ where: { id } });

        if (!session || session.oauthClientId !== oauthClientId || session.revokedAt) {
            throw new AppError(404, "session_not_found", "Session not found");
        }

        await redis.setex(`${BLACKLIST_PREFIX}${session.tokenHash}`, BLACKLIST_TTL, "1");

        await prisma.refreshToken.update({
            where: { id },
            data: { revokedAt: new Date() },
        });

        return { userId: session.userId };
    },

    async revokeAllUserTokensForClient(
        userId: string,
        oauthClientId: string
    ): Promise<void> {

        const [accessTokens, refreshTokens] = await Promise.all([
            prisma.accessToken.findMany({ where: { userId, oauthClientId } }),
            prisma.refreshToken.findMany({ where: { userId, oauthClientId, revokedAt: null } }),
        ]);

        const pipeline = redis.pipeline();

        for (const t of accessTokens) {
            pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
        }

        for (const t of refreshTokens) {
            pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
        }

        await pipeline.exec();

        await prisma.refreshToken.updateMany({
            where: { userId, oauthClientId },
            data: { revokedAt: new Date() },
        });
    },

    // Revoke every access/refresh token for a user across EVERY OAuth client belonging to an
    // Application — consent is granted per-Application now, so revoking/suspending a user's
    // access to "Apple" must kill their tokens on Web, iOS, and Android at once, not just one.
    async revokeAllUserTokensForApplication(userId: string, applicationId: string): Promise<void> {

        const clients = await prisma.oAuthClient.findMany({ where: { applicationId }, select: { id: true } });

        for (const { id: oauthClientId } of clients) {
            await this.revokeAllUserTokensForClient(userId, oauthClientId);
        }
    },

    // Revoke every access/refresh token ever issued to an OAuth client (all users) -
    // used when a client is deactivated, so in-flight tokens stop working
    // immediately instead of trailing off as they naturally expire.
    async revokeAllTokensForClient(oauthClientId: string): Promise<void> {

        const [accessTokens, refreshTokens] = await Promise.all([
            prisma.accessToken.findMany({ where: { oauthClientId, revokedAt: null } }),
            prisma.refreshToken.findMany({ where: { oauthClientId, revokedAt: null } }),
        ]);

        const pipeline = redis.pipeline();

        for (const t of accessTokens) {
            pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
        }

        for (const t of refreshTokens) {
            pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
        }

        await pipeline.exec();

        await prisma.tokenBlacklist.createMany({
            data: [
                ...accessTokens.map((t) => ({ tokenHash: t.tokenHash, tokenType: "ACCESS" as const })),
                ...refreshTokens.map((t) => ({ tokenHash: t.tokenHash, tokenType: "REFRESH" as const })),
            ],
            skipDuplicates: true,
        });

        await Promise.all([
            prisma.accessToken.updateMany({
                where: { oauthClientId, revokedAt: null },
                data: { revokedAt: new Date() },
            }),
            prisma.refreshToken.updateMany({
                where: { oauthClientId, revokedAt: null },
                data: { revokedAt: new Date() },
            }),
        ]);
    },
}