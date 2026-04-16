import jwt from "jsonwebtoken"
import crypto from "crypto"
import { prisma } from "../lib/prisma"
import { redis } from "../lib/redis"
import { keyService } from "../keys/key.service"
import { AppError } from "../middleware/error.middleware"
import { env } from "../lib/env"
import { blacklistService } from "./blacklist.service"

export interface TokenPayload {
    sub: string;    // user id
    clientId: string;   // oauth client id (the UUID, not DB int)
    scope: string;
    role: string;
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

export const tokenService = {

    // Issue a full token set
    async IssueTokenSet(params: {
        userId: string;
        clientId: string;
        clientUuid: string;
        scope: string;
        role: string;
        email: string;
        name?: string;
        givenName?: string;
        familyName?: string;
        picture?: string;
        emailVerified: boolean;
        nonce?: string;
    }): Promise<TokenSet> {

        const activeKey = await keyService.getActiveKey();

        let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;

        try {

            // Try to create a KeyObject (jsonwebtoken accepts this)
            privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
            console.log('✅ Converted to KeyObject successfully');
        } catch (err) {
            console.log('Failed to convert to KeyObject, using PEM string');
        }


        const expiresIn = this.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);

        // Access token 
        const accessPayload: TokenPayload = {
            sub: params.userId,
            clientId: params.clientUuid,
            scope: params.scope,
            role: params.role,
        };

        const accessToken = jwt.sign(accessPayload, privateKey, {
            algorithm: "RS256",
            expiresIn: env.JWT_ACCESS_TOKEN_EXPIRY as jwt.SignOptions["expiresIn"],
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
            aud: params.clientUuid,
            iss: env.AUTH_SERVER_URL,
        };

        const idToken = jwt.sign(IdPayload, privateKey, {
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
                clientId: params.clientId,
                userId: params.userId,
                scope: params.scope,
                expiresAt: accessExpiresAt,
            },
        });

        await prisma.refreshToken.create({
            data: {
                tokenHash: refreshTokenHash,
                clientId: params.clientId,
                userId: params.userId,
                family: crypto.randomUUID(),
                expiresAt: refreshExpiresAt,
            },
        });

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
        clientId: string;
        clientUuid: string;
        role: string;
        email: string;
    }): Promise<Omit<TokenSet, 'idToken' | 'scope'>> {

        const activeKey = await keyService.getActiveKey();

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
            clientId: params.clientUuid,
            scope: "openid profile email",  // Default scope for dashboard
            role: params.role,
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
                clientId: params.clientId,
                userId: params.userId,
                scope: "openid profile email",
                expiresAt: accessExpiresAt,
            },
        });

        await prisma.refreshToken.create({
            data: {
                tokenHash: refreshTokenHash,
                clientId: params.clientId,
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
        console.log("kid", kid);

        if (!kid) {
            throw new AppError(401, "invalid_token", "Token missing kid header");
        }

        // Get the public key for this kid
        const key = await keyService.getKeyByKid(kid);

        try {

            const payload = jwt.verify(token, key.publicKey, {
                algorithms: ["RS256"],
            }) as TokenPayload;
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
            include: { user: true, client: true },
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

        // Revoke old refresh token
        await prisma.refreshToken.update({
            where: { tokenHash: incomingHash },
            data: { revokedAt: new Date() },
        });

        // Issue new token set
        return this.IssueTokenSet({
            userId: stored.userId,
            clientId: stored.clientId,
            clientUuid: stored.client.id,
            scope: stored.client.allowedScopes,
            role: stored.user.role,
            email: stored.user.email,
            name: stored.user.givenName && stored.user.familyName ? `${stored.user.givenName} ${stored.user.familyName}` : undefined,
            givenName: stored.user.givenName ?? undefined,
            familyName: stored.user.familyName ?? undefined,
            picture: stored.user.picture ?? undefined,
            emailVerified: stored.user.emailVerified,
        });
    },

    // Revoke a single token 
    async revokeToken(token: string, tokenType: "ACCESS" | "REFRESH"): Promise<void> {

        const tokenHash = this.hash(token);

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

    async revokeAllUserTokensForClient(
        userId: string,
        clientId: string
    ): Promise<void> {

        const [accessTokens, refreshTokens] = await Promise.all([
            prisma.accessToken.findMany({ where: { userId, clientId } }),
            prisma.refreshToken.findMany({ where: { userId, clientId, revokedAt: null } }),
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
            where: { userId, clientId },
            data: { revokedAt: new Date() },
        });
    }
}