import jwt from "jsonwebtoken";
import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { keyService } from "../keys/key.service.js";
import { AppError } from "../middleware/error.middleware.js";
import { env } from "../lib/env.js";
import { blacklistService } from "./blacklist.service.js";
import { auditService } from "../audit/audit.service.js";
import { metricsService } from "../metrics/metrics.service.js";

export interface TokenPayload {
    sub: string; // user id
    clientId: string; // OAuthClient.clientId (the public OAuth client_id, not the internal row id)
    // Standard OIDC/OAuth claims (Ticket SEC-009, Finding OAUTH-06), additive
    // alongside clientId — do not remove clientId until every internal consumer of it is
    // confirmed migrated to aud (track separately; verifyAccessToken's kid/clientId
    // defense-in-depth check above still reads clientId directly).
    aud: string; // = clientId, standard claim name for the same value
    iss: string; // matches the discovery document's issuer (env.AUTH_SERVER_URL)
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
    aud: string; // client_id
    iss: string; // auth server URL
    jti?: string;
    iat?: string;
    exp?: string;
}

export interface TokenSet {
    accessToken: string;
    // Only present when the granted scope includes "openid" (Finding OAUTH-07, Ticket
    // SEC-011) — an OIDC ID token is meaningless (and shouldn't be minted) for a request that
    // never asked for identity claims.
    idToken?: string;
    // Only absent when OAuthClient.offlineAccessRequired is true and the granted scope doesn't
    // include "offline_access" (Finding OAUTH-12, Ticket SEC-014) — default false for every
    // client today, so this is always present unless a client has opted in to the policy.
    refreshToken?: string;
    expiresIn: number;
    tokenType: "Bearer";
    scope: string;
}

const BLACKLIST_PREFIX = "blacklist:";
const BLACKLIST_TTL = 60 * 60 * 24; // 24 hrs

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

// Returned (not thrown) from inside a rotation transaction when reuse is detected. Throwing
// inside prisma.$transaction rolls the transaction back, which silently undid the family
// revocation and left the successor token usable; returning lets the revocation commit, and the
// caller throws the same error right after the transaction (caught by the integration suite).
const REUSE_DETECTED = Symbol("refresh-token-reuse-detected");

// On refresh-token reuse, the access tokens already handed out (possibly to whoever replayed the
// stolen token) must stop working too. verifyAccessToken checks the blacklist, not the
// access_tokens.revokedAt column, so live ones are blacklisted as well as marked revoked.
async function revokeLiveAccessTokens(
    tx: Pick<typeof prisma, "accessToken">,
    pipeline: ReturnType<typeof redis.pipeline>,
    where: { userId: string; oauthClientId?: string }
): Promise<void> {
    const now = new Date();
    const live = await tx.accessToken.findMany({
        where: { ...where, revokedAt: null, expiresAt: { gt: now } },
        select: { tokenHash: true },
    });
    for (const t of live) {
        pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
    }
    await tx.accessToken.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: now } });
}

// Finding RTOK-08 / Ticket SEC-042 — absolute-lifetime ceiling for refresh tokens, independent
// of how often they're rotated. Confirmed with the team as 30 days. Set once at initial
// issuance and carried forward unchanged by every subsequent rotation (see the
// `absoluteExpiresAt: stored.absoluteExpiresAt` — never recomputed — at each rotation site).
const ABSOLUTE_REFRESH_LIFETIME_SECONDS = 30 * 24 * 60 * 60;

export const tokenService = {
    // Issue a full token set
    async IssueTokenSet(params: {
        userId: string;
        oauthClientId: string; // OAuthClient.id — internal FK / key lookup
        publicClientId: string; // OAuthClient.clientId — public OAuth client_id, used in JWT claims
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
        // OAuthClient.offlineAccessRequired (Finding OAUTH-12, Ticket SEC-014) — when true, a
        // refresh token is only issued if the granted scope includes "offline_access". Default
        // false (undefined here has the same effect) preserves today's always-issue behavior.
        offlineAccessRequired?: boolean;
    }): Promise<TokenSet> {
        const activeKey = await keyService.getActiveKey(params.oauthClientId);

        let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;

        try {
            // Try to create a KeyObject (jsonwebtoken accepts this)
            privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
            console.log("Converted to KeyObject successfully");
        } catch (err) {
            console.log("Failed to convert to KeyObject, using PEM string");
        }

        const expiresIn = params.accessTokenLifetimeSeconds ?? this.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);
        const refreshExpiresIn = params.refreshTokenLifetimeSeconds ?? this.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY);

        // Access token
        const accessPayload: TokenPayload = {
            sub: params.userId,
            clientId: params.publicClientId,
            aud: params.publicClientId,
            iss: env.AUTH_SERVER_URL,
            scope: params.scope,
            role: params.role,
            jti: crypto.randomUUID(),
        };

        const accessToken = jwt.sign(accessPayload, privateKey, {
            algorithm: "RS256",
            expiresIn,
            keyid: activeKey.kid,
        });

        // ID Token — only for requests that actually asked for identity claims (Finding
        // OAUTH-07, Ticket SEC-011). Over-issuing an id_token to a scope like "read write" that
        // never requested "openid" hands out identity claims (email, name, picture) to a
        // resource-only integration that has no protocol reason to receive them.
        const requestedOpenid = params.scope.split(" ").includes("openid");

        let idToken: string | undefined;

        if (requestedOpenid) {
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

            idToken = jwt.sign(IdPayload, privateKey, {
                algorithm: "RS256",
                expiresIn,
                keyid: activeKey.kid,
            });
        } else {
            // Transition-period observability (per the ticket's own requirement): surfaces any
            // integration that would newly stop receiving an id_token, so real usage can be
            // confirmed absent before/after this ships. No client in this codebase is currently
            // configured without "openid" in its allowedScopes (verified during implementation),
            // so this is not expected to fire in practice — a lightweight console.warn, matching
            // the existing precedent for transition-visibility logging (see
            // application.middleware.ts's cross-tenant-access-denied warning), is proportionate
            // rather than a new permanent audit-log event for what should be a rare/legacy case.
            console.warn(
                `[id-token-withheld] scope="${params.scope}" does not include "openid" — no id_token issued for client=${params.publicClientId} user=${params.userId}`
            );
        }

        // Refresh token (opaque) — only minted when the client either doesn't require
        // "offline_access" for a refresh token (default, today's only behavior) or the granted
        // scope actually includes it (Finding OAUTH-12, Ticket SEC-014). If reuseRefreshToken is
        // set (refreshRotationEnabled:false on this client — see rotateRefreshToken), we hand
        // back the SAME raw value the caller already has instead of minting + storing a new
        // one: there's nothing to rotate.
        const grantsOfflineAccess = !params.offlineAccessRequired || params.scope.split(" ").includes("offline_access");

        let rawRefreshToken: string | undefined;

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

        if (grantsOfflineAccess) {
            rawRefreshToken = params.reuseRefreshToken ?? crypto.randomBytes(64).toString("hex");
            const refreshTokenHash = this.hash(rawRefreshToken);
            const refreshExpiresAt = new Date(Date.now() + refreshExpiresIn * 1000);

            if (!params.reuseRefreshToken) {
                await prisma.refreshToken.create({
                    data: {
                        tokenHash: refreshTokenHash,
                        oauthClientId: params.oauthClientId,
                        userId: params.userId,
                        family: crypto.randomUUID(),
                        scope: params.scope,
                        expiresAt: refreshExpiresAt,
                        absoluteExpiresAt: new Date(Date.now() + ABSOLUTE_REFRESH_LIFETIME_SECONDS * 1000),
                        ipAddress: params.ip,
                        userAgent: params.userAgent,
                    },
                });
            }
        } else {
            // Transition-period observability, same pattern as the id_token-withholding warning
            // above — no client in this codebase has offlineAccessRequired set today (the field
            // defaults to false for every existing/new client), so this is not expected to fire.
            console.warn(
                `[refresh-token-withheld] scope="${params.scope}" does not include "offline_access" for a client requiring it — no refresh_token issued for client=${params.publicClientId} user=${params.userId}`
            );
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
    }): Promise<Omit<TokenSet, "idToken" | "scope">> {
        const activeKey = await keyService.getActiveKey(params.oauthClientId);

        let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;

        try {
            // Try to create a KeyObject (jsonwebtoken accepts this)
            privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
            console.log("✅ Converted to KeyObject successfully");
        } catch (err) {
            console.log("Failed to convert to KeyObject, using PEM string");
        }

        const expiresIn = this.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);

        // Access token only (no id_token)
        const accessPayload: TokenPayload = {
            sub: params.userId,
            clientId: params.publicClientId,
            aud: params.publicClientId,
            iss: env.AUTH_SERVER_URL,
            scope: "openid profile email", // Default scope for dashboard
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
                absoluteExpiresAt: new Date(Date.now() + ABSOLUTE_REFRESH_LIFETIME_SECONDS * 1000),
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
    // expectedOAuthClientId: the client authenticated at the token endpoint. A refresh token may
    // only be redeemed by the client it was issued to (RFC 6749 section 6); the token endpoint
    // always passes it.
    // Scope for tokens issued from a refresh token: what the user granted (stored on the token),
    // further limited to what the client is still allowed now. Never wider than either.
    refreshScope(stored: { scope: string | null; oauthClient: { allowedScopes: string } }): string {
        const allowed = stored.oauthClient.allowedScopes.split(" ");
        return (stored.scope ?? stored.oauthClient.allowedScopes)
            .split(" ")
            .filter((s) => s && allowed.includes(s))
            .join(" ");
    },

    async rotateRefreshToken(
        rawRefreshToken: string,
        expectedOAuthClientId?: string
    ): Promise<{
        accessToken: string;
        idToken?: string;
        refreshToken?: string;
        expiresIn: number;
        tokenType: "Bearer";
        scope: string;
    }> {
        const incomingHash = this.hash(rawRefreshToken);

        // A cheap, non-transactional read solely to decide which branch applies (the
        // refreshRotationEnabled:false branch below needs no locking — it never revokes or
        // creates a row, so there is nothing to race) and to give a fast not-found error without
        // acquiring a lock for a token that doesn't exist at all.
        const preCheck = await prisma.refreshToken.findUnique({
            where: { tokenHash: incomingHash },
            include: { user: true, oauthClient: true },
        });

        if (!preCheck) {
            throw new AppError(401, "invalid_grant", "Refresh token not found");
        }

        // Before anything is rotated or revoked: another client must not be able to redeem this
        // token (getting tokens for its owner) or burn its family by presenting it.
        if (expectedOAuthClientId !== undefined && preCheck.oauthClientId !== expectedOAuthClientId) {
            throw new AppError(400, "invalid_grant", "Refresh token was not issued to this client");
        }

        // refreshRotationEnabled:false trades away reuse-detection for this client — reusing
        // the same refresh token means there's no "old, now-revoked" token left to compare a
        // stolen copy against, so there's no revoke-old/issue-new race to protect against here.
        // Default (true) is today's only behavior: single-use rotation, handled below.
        if (!preCheck.oauthClient.refreshRotationEnabled) {
            if (preCheck.revokedAt) {
                await this.revokeFamilyTokens(preCheck.family!);
                throw new AppError(401, "invalid_grant", "Refresh token reuse detected — all sessions revoked");
            }

            if (preCheck.expiresAt < new Date()) {
                throw new AppError(401, "invalid_grant", "Refresh token has expired");
            }

            return this.IssueTokenSet({
                userId: preCheck.userId,
                oauthClientId: preCheck.oauthClient.id,
                publicClientId: preCheck.oauthClient.clientId,
                scope: this.refreshScope(preCheck),
                role: preCheck.user.role,
                email: preCheck.user.email,
                name:
                    preCheck.user.givenName && preCheck.user.familyName
                        ? `${preCheck.user.givenName} ${preCheck.user.familyName}`
                        : undefined,
                givenName: preCheck.user.givenName ?? undefined,
                familyName: preCheck.user.familyName ?? undefined,
                picture: preCheck.user.picture ?? undefined,
                emailVerified: preCheck.user.emailVerified,
                ip: preCheck.ipAddress ?? undefined,
                userAgent: preCheck.userAgent ?? undefined,
                accessTokenLifetimeSeconds: preCheck.oauthClient.accessTokenLifetimeSeconds,
                refreshTokenLifetimeSeconds: preCheck.oauthClient.refreshTokenLifetimeSeconds,
                reuseRefreshToken: rawRefreshToken,
                offlineAccessRequired: preCheck.oauthClient.offlineAccessRequired,
            });
        }

        // Finding OAUTH-04 / Ticket SEC-041 — same $transaction + Redis-lock + grace-cache
        // pattern already proven in rotateCookieRefreshToken, ported here to close the JSON/API
        // path's concurrent-request race: revoke-old and issue-new used to be two separate,
        // non-transactional Prisma calls, so two concurrent requests could both read the token
        // as still-valid before either write landed, each minting its own new token/family fork.
        // Porting this also fixes a latent correctness bug: the old code minted the new refresh
        // token via IssueTokenSet, which always assigns a brand-new random family — silently
        // breaking family-based reuse-revocation on every JSON-path rotation. The inline token
        // issuance below correctly carries the family forward instead, as rotateCookieRefreshToken
        // already does.
        const graceKey = `${REFRESH_GRACE_PREFIX}${incomingHash}`;

        const cached = await redis.get(graceKey);
        if (cached) return JSON.parse(cached);

        const lockKey = `${REFRESH_LOCK_PREFIX}${incomingHash}`;
        const gotLock = (await redis.set(lockKey, "1", "PX", REFRESH_LOCK_TTL_MS, "NX")) === "OK";

        if (!gotLock) {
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
                const stored = await tx.refreshToken.findUnique({
                    where: { tokenHash: incomingHash },
                    include: { user: true, oauthClient: true },
                });

                if (!stored) {
                    throw new AppError(401, "invalid_grant", "Refresh token not found");
                }

                if (stored.revokedAt) {
                    // The rotation that revoked this token may have completed (and cached its
                    // result) between our initial cache read and acquiring the lock.
                    const raceWinner = await redis.get(graceKey);
                    if (raceWinner) {
                        return JSON.parse(raceWinner);
                    }

                    // Token reuse detected — revoke entire family.
                    await tx.refreshToken.updateMany({
                        where: { family: stored.family!, revokedAt: null },
                        data: { revokedAt: new Date() },
                    });

                    const pipeline = redis.pipeline();
                    const familyTokens = await tx.refreshToken.findMany({ where: { family: stored.family! } });
                    for (const t of familyTokens) {
                        pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
                    }
                    await revokeLiveAccessTokens(tx, pipeline, {
                        userId: stored.userId,
                        oauthClientId: stored.oauthClientId,
                    });
                    await pipeline.exec();

                    return REUSE_DETECTED;
                }

                if (stored.expiresAt < new Date()) {
                    throw new AppError(401, "invalid_grant", "Refresh token has expired");
                }

                // Finding RTOK-08 / Ticket SEC-042 — absolute ceiling, independent of rotation
                // frequency. Checked here, not just at initial issuance, since a continuously-
                // rotated token would otherwise never hit a natural cutoff at all (expiresAt
                // resets on every rotation; absoluteExpiresAt never does).
                if (stored.absoluteExpiresAt < new Date()) {
                    metricsService.incrementRefreshTokenAbsoluteCeilingHit();
                    throw new AppError(
                        401,
                        "invalid_grant",
                        "Refresh token has reached its absolute lifetime limit — please sign in again"
                    );
                }

                // Revoke the old token
                await tx.refreshToken.update({
                    where: { tokenHash: incomingHash },
                    data: { revokedAt: new Date() },
                });

                await redis.setex(`${BLACKLIST_PREFIX}${incomingHash}`, BLACKLIST_TTL, "1");

                const activeKey = await keyService.getActiveKey(stored.oauthClient.id);

                let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;

                try {
                    privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
                } catch (err) {
                    // fall back to PEM string
                }

                const expiresIn =
                    stored.oauthClient.accessTokenLifetimeSeconds ?? this.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);
                const refreshExpiresIn =
                    stored.oauthClient.refreshTokenLifetimeSeconds ?? this.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY);
                const scope = this.refreshScope(stored);

                const accessPayload: TokenPayload = {
                    sub: stored.userId,
                    clientId: stored.oauthClient.clientId,
                    aud: stored.oauthClient.clientId,
                    iss: env.AUTH_SERVER_URL,
                    scope,
                    role: stored.user.role,
                    jti: crypto.randomUUID(),
                };

                const newAccessToken = jwt.sign(accessPayload, privateKey, {
                    algorithm: "RS256",
                    expiresIn,
                    keyid: activeKey.kid,
                });

                // Same "only issue an id_token when openid was actually requested" rule as
                // IssueTokenSet (Finding OAUTH-07, Ticket SEC-011).
                let newIdToken: string | undefined;

                if (scope.split(" ").includes("openid")) {
                    const idPayload: IdTokenPayload = {
                        sub: stored.userId,
                        email: stored.user.email,
                        name:
                            stored.user.givenName && stored.user.familyName
                                ? `${stored.user.givenName} ${stored.user.familyName}`
                                : undefined,
                        given_name: stored.user.givenName ?? undefined,
                        family_name: stored.user.familyName ?? undefined,
                        picture: stored.user.picture ?? undefined,
                        email_verified: stored.user.emailVerified,
                        aud: stored.oauthClient.clientId,
                        iss: env.AUTH_SERVER_URL,
                        jti: crypto.randomUUID(),
                    };

                    newIdToken = jwt.sign(idPayload, privateKey, {
                        algorithm: "RS256",
                        expiresIn,
                        keyid: activeKey.kid,
                    });
                }

                const newAccessTokenHash = this.hash(newAccessToken);
                await tx.accessToken.create({
                    data: {
                        tokenHash: newAccessTokenHash,
                        oauthClientId: stored.oauthClient.id,
                        userId: stored.userId,
                        scope,
                        expiresAt: new Date(Date.now() + expiresIn * 1000),
                    },
                });

                // Same "only mint a refresh token when offline_access is actually granted" rule
                // as IssueTokenSet (Finding OAUTH-12, Ticket SEC-014).
                let newRawRefreshToken: string | undefined;
                const grantsOfflineAccess =
                    !stored.oauthClient.offlineAccessRequired || scope.split(" ").includes("offline_access");

                if (grantsOfflineAccess) {
                    newRawRefreshToken = crypto.randomBytes(64).toString("hex");
                    const newRefreshTokenHash = this.hash(newRawRefreshToken);
                    const newRefreshExpiresAt = new Date(Date.now() + refreshExpiresIn * 1000);

                    await tx.refreshToken.create({
                        data: {
                            tokenHash: newRefreshTokenHash,
                            oauthClientId: stored.oauthClient.id,
                            userId: stored.userId,
                            family: stored.family, // Keep the same family!
                            scope, // the granted scope travels with the chain
                            expiresAt: newRefreshExpiresAt,
                            absoluteExpiresAt: stored.absoluteExpiresAt, // Never extended by rotation
                            // The /oauth/token refresh call is normally made server-to-server too,
                            // so its own req.ip/UA wouldn't be the real device — carry forward the
                            // info captured back when this chain's very first token was issued
                            // from a genuine browser request instead.
                            ipAddress: stored.ipAddress,
                            userAgent: stored.userAgent,
                        },
                    });
                } else {
                    console.warn(
                        `[refresh-token-withheld] scope="${scope}" does not include "offline_access" for a client requiring it — no refresh_token issued for client=${stored.oauthClient.clientId} user=${stored.userId}`
                    );
                }

                return {
                    accessToken: newAccessToken,
                    idToken: newIdToken,
                    refreshToken: newRawRefreshToken,
                    expiresIn,
                    tokenType: "Bearer" as const,
                    scope,
                };
            });

            if (result === REUSE_DETECTED) {
                throw new AppError(401, "invalid_grant", "Refresh token reuse detected — all sessions revoked");
            }

            // Cache the result under the *old* token's hash so a request that arrives just
            // after this one (with the same now-rotated token) reuses it instead of racing
            // into false reuse detection.
            await redis.setex(graceKey, REFRESH_GRACE_TTL_SECONDS, JSON.stringify(result));

            return result;
        } finally {
            if (gotLock) await redis.del(lockKey);
        }
    },

    // Rotate a first-party (cookie-based) refresh token, used transparently by the auth middleware
    async rotateCookieRefreshToken(
        rawRefreshToken: string,
        ip?: string,
        userAgent?: string
    ): Promise<{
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

                    const pipeline = redis.pipeline();
                    await revokeLiveAccessTokens(tx, pipeline, { userId: storedToken.userId });

                    const familyTokens = await tx.refreshToken.findMany({
                        where: { family: storedToken.family },
                    });

                    for (const t of familyTokens) {
                        pipeline.setex(`${BLACKLIST_PREFIX}${t.tokenHash}`, BLACKLIST_TTL, "1");
                    }
                    await pipeline.exec();

                    await auditService.logTokenReuseDetected(storedToken.userId, ip, userAgent);

                    return REUSE_DETECTED;
                }

                if (storedToken.expiresAt < new Date()) {
                    throw new AppError(401, "invalid_grant", "Refresh token expired");
                }

                // Finding RTOK-08 / Ticket SEC-042 — absolute ceiling, independent of rotation
                // frequency. See the matching check/comment in rotateRefreshToken above.
                if (storedToken.absoluteExpiresAt < new Date()) {
                    metricsService.incrementRefreshTokenAbsoluteCeilingHit();
                    throw new AppError(
                        401,
                        "invalid_grant",
                        "Refresh token has reached its absolute lifetime limit — please sign in again"
                    );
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
                    aud: storedToken.oauthClient.clientId,
                    iss: env.AUTH_SERVER_URL,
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
                const newRefreshExpiresAt = new Date(
                    Date.now() + this.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY) * 1000
                );

                await tx.refreshToken.create({
                    data: {
                        tokenHash: newRefreshTokenHash,
                        oauthClientId: storedToken.oauthClientId,
                        userId: storedToken.userId,
                        family: storedToken.family, // Keep the same family!
                        expiresAt: newRefreshExpiresAt,
                        absoluteExpiresAt: storedToken.absoluteExpiresAt, // Never extended by rotation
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

            if (result === REUSE_DETECTED) {
                throw new AppError(401, "invalid_grant", "Token reuse detected - all sessions revoked");
            }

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
    // requestingUserId, when passed, enforces that the token being revoked belongs to the
    // caller (Finding OAUTH-11, Ticket SEC-013) — under this endpoint's session-based auth
    // model, an authenticated user has no business revoking a token they don't own. A
    // non-owned token is treated identically to an unknown one (returns null, same as the
    // !existing branch below) rather than a distinct "forbidden" outcome, so the response never
    // leaks whether a given token exists or who it belongs to, consistent with RFC 7009's own
    // "revoking an unknown token is not an error" no-op semantic. Left undefined by callers that
    // source the token from the caller's own cookie jar (e.g. auth.controller.ts's logout),
    // where possession already guarantees ownership and no separate check is needed.
    async revokeToken(
        token: string,
        tokenType: "ACCESS" | "REFRESH",
        requestingUserId?: string
    ): Promise<{ userId: string; oauthClientId: string } | null> {
        const tokenHash = this.hash(token);

        const existing =
            tokenType === "REFRESH"
                ? await prisma.refreshToken.findUnique({ where: { tokenHash } })
                : await prisma.accessToken.findUnique({ where: { tokenHash } });

        // RFC 7009 — revoking an unknown/already-revoked token is not an error, just a no-op
        if (!existing) return null;

        if (requestingUserId !== undefined && existing.userId !== requestingUserId) {
            return null;
        }

        // Add to Redis blacklist for fast lookup
        await redis.setex(`${BLACKLIST_PREFIX}${tokenHash}`, BLACKLIST_TTL, "1");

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
    async revokeAllUserTokens(
        userId: string
    ): Promise<{ refreshTokensRevoked: number; accessTokensBlacklisted: number }> {
        const [accessToken, refreshToken] = await Promise.all([
            prisma.accessToken.findMany({ where: { userId } }),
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

        const result = await prisma.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
        });

        return { refreshTokensRevoked: result.count, accessTokensBlacklisted: accessToken.length };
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

    async revokeAllUserTokensForClient(userId: string, oauthClientId: string): Promise<void> {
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
    async revokeAllTokensForClient(
        oauthClientId: string
    ): Promise<{ accessTokensBlacklisted: number; refreshTokensRevoked: number }> {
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

        const [, refreshResult] = await Promise.all([
            prisma.accessToken.updateMany({
                where: { oauthClientId, revokedAt: null },
                data: { revokedAt: new Date() },
            }),
            prisma.refreshToken.updateMany({
                where: { oauthClientId, revokedAt: null },
                data: { revokedAt: new Date() },
            }),
        ]);

        return { accessTokensBlacklisted: accessTokens.length, refreshTokensRevoked: refreshResult.count };
    },

    // Revoke every access/refresh token issued under ANY OAuth client belonging to an
    // Application, for every user — used when an Application itself is deactivated (Finding
    // SESSION-03, Ticket SEC-047), so deactivation immediately invalidates already-issued
    // credentials instead of merely blocking new issuance. Reuses revokeAllTokensForClient
    // (the existing per-client primitive) across every client under the Application, per the
    // ticket's own "wiring, not new revocation logic" scope. Note: UserSession/session_token
    // (the AuthCore dashboard login session for accounts/console/admin) is deliberately not
    // touched here — it is never created as part of a third-party Application's OAuth flow
    // (confirmed: sessionService.createSession is only ever called from the dashboard
    // login/passkey-login paths), so there is nothing Application-scoped to revoke there.
    async revokeAllTokensForApplication(applicationId: string): Promise<{
        accessTokensBlacklisted: number;
        refreshTokensRevoked: number;
        clientsAffected: number;
    }> {
        const clients = await prisma.oAuthClient.findMany({ where: { applicationId }, select: { id: true } });

        let accessTokensBlacklisted = 0;
        let refreshTokensRevoked = 0;

        for (const { id: oauthClientId } of clients) {
            const result = await this.revokeAllTokensForClient(oauthClientId);
            accessTokensBlacklisted += result.accessTokensBlacklisted;
            refreshTokensRevoked += result.refreshTokensRevoked;
        }

        return { accessTokensBlacklisted, refreshTokensRevoked, clientsAffected: clients.length };
    },
};
