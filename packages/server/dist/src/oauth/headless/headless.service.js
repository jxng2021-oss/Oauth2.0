import crypto from "crypto";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { AppError } from "../../middleware/error.middleware";
import { tokenService } from "../../token";
import { userServices } from "../../users/user.service";
import { userRepository } from "../../users/user.repository";
import { mfaService } from "../../users/mfa.service";
import { passkeyService } from "../../passkeys/passkey.service";
import { passkeyRepository } from "../../passkeys/passkey.repository";
import { emailService } from "../../email/email.service";
import { auditService } from "../../audit/audit.service";
import { clientRepository } from "../../clients/client.repository";
import { googleAuthService } from "../../users/google-auth.service";
import { githubAuthService } from "../../users/github-auth.service";
import { env } from "../../lib/env";
const MFA_PENDING_PREFIX = "headless:mfa-pending:";
const MFA_PENDING_TTL_SECONDS = 300;
const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;
const SOCIAL_STATE_PREFIX = "headless:social-state:";
const SOCIAL_STATE_TTL_SECONDS = 10 * 60;
const SOCIAL_EXCHANGE_PREFIX = "headless:social-exchange:";
const SOCIAL_EXCHANGE_TTL_SECONDS = 60;
function assertRedirectUriRegistered(client, redirectUri) {
    const registered = client.redirectUris.some((r) => r.redirectUri === redirectUri);
    if (!registered) {
        throw new AppError(400, "invalid_redirect_uri", "redirectUri is not registered for this application");
    }
}
async function issueTokensFor(client, user) {
    const tokens = await tokenService.IssueTokenSet({
        userId: user.id,
        oauthClientId: client.id,
        publicClientId: client.publicClientId,
        scope: client.allowedScopes,
        role: user.role,
        email: user.email,
        name: user.givenName && user.familyName ? `${user.givenName} ${user.familyName}` : undefined,
        givenName: user.givenName ?? undefined,
        familyName: user.familyName ?? undefined,
        picture: user.picture ?? undefined,
        emailVerified: user.emailVerified,
    });
    return {
        accessToken: tokens.accessToken,
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
    };
}
export const headlessService = {
    async login(client, email, password, ip, userAgent) {
        const user = await userServices.validateCredentials(email, password, ip, userAgent);
        if (user.mfaEnabled) {
            await redis.setex(`${MFA_PENDING_PREFIX}${user.id}`, MFA_PENDING_TTL_SECONDS, client.id);
            const hasPasskey = (await passkeyRepository.countByUserId(user.id)) > 0;
            return { mfaRequired: true, userId: user.id, hasPasskey };
        }
        await auditService.logLogin(user.id, ip, userAgent);
        return issueTokensFor(client, user);
    },
    async verifyMfa(userId, totpCode, ip, userAgent) {
        const pendingKey = `${MFA_PENDING_PREFIX}${userId}`;
        const clientId = await redis.get(pendingKey);
        if (!clientId) {
            throw new AppError(400, "invalid_state", "MFA session expired or invalid — please sign in again");
        }
        const valid = await mfaService.verifyTotp(userId, totpCode);
        if (!valid) {
            await auditService.logMfaEvent(userId, "MFA_FAILED", ip, userAgent);
            throw new AppError(401, "invalid_totp", "Invalid TOTP code");
        }
        await redis.del(pendingKey);
        await auditService.logMfaEvent(userId, "MFA_VERIFIED", ip, userAgent);
        const [user, client] = await Promise.all([
            userRepository.findById(userId),
            clientRepository.findByClientId(clientId),
        ]);
        if (!user)
            throw new AppError(404, "user_not_found", "User not found");
        if (!client)
            throw new AppError(400, "invalid_client", "Client no longer exists");
        await auditService.logLogin(user.id, ip, userAgent);
        return issueTokensFor(client, user);
    },
    // Passkey login is already fully account-scoped (usernameless/discoverable) — this just
    // issues tokens for the calling client instead of the dashboard's system client.
    async passkeyLoginOptions() {
        return passkeyService.generateLoginOptions();
    },
    async passkeyLoginVerify(client, stateId, response, ip, userAgent) {
        const user = await passkeyService.verifyLogin(stateId, response);
        await auditService.logLogin(user.id, ip, userAgent);
        return issueTokensFor(client, user);
    },
    async signupStart(params) {
        await userServices.startSignup(params);
    },
    async signupVerify(client, email, code, ip, userAgent) {
        const user = await userServices.verifySignupCodeHeadless(email, code);
        await auditService.logLogin(user.id, ip, userAgent);
        return issueTokensFor(client, user);
    },
    async magicLinkRequest(client, email, redirectUri) {
        assertRedirectUriRegistered(client, redirectUri);
        const user = await userRepository.findByEmail(email);
        // Always behave the same regardless of whether the account exists, to avoid email
        // enumeration.
        if (!user || !user.isActive)
            return;
        const rawToken = crypto.randomBytes(32).toString("hex");
        const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
        await prisma.magicLinkToken.create({
            data: {
                userId: user.id,
                oauthClientId: client.id,
                tokenHash,
                redirectUri,
                expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MS),
            },
        });
        const linkUrl = `${redirectUri}${redirectUri.includes("?") ? "&" : "?"}magic_link_token=${rawToken}`;
        await emailService.sendMagicLinkEmail(user.email, linkUrl, client.name);
    },
    async magicLinkVerify(rawToken, ip, userAgent) {
        const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
        const stored = await prisma.magicLinkToken.findUnique({ where: { tokenHash } });
        if (!stored || stored.used || stored.expiresAt < new Date()) {
            throw new AppError(400, "invalid_token", "This sign-in link is invalid or has expired");
        }
        await prisma.magicLinkToken.update({ where: { tokenHash }, data: { used: true } });
        const [user, client] = await Promise.all([
            userRepository.findById(stored.userId),
            clientRepository.findByClientId(stored.oauthClientId),
        ]);
        if (!user || !user.isActive) {
            throw new AppError(403, "account_inactive", "This account is inactive");
        }
        if (!client) {
            throw new AppError(400, "invalid_client", "Client no longer exists");
        }
        await auditService.logLogin(user.id, ip, userAgent);
        return issueTokensFor(client, user);
    },
    // No client resolution needed — rotateRefreshToken derives the owning client from the
    // stored refresh token itself.
    async refresh(rawRefreshToken) {
        const rotated = await tokenService.rotateRefreshToken(rawRefreshToken);
        return {
            accessToken: rotated.accessToken,
            idToken: rotated.idToken,
            refreshToken: rotated.refreshToken,
            expiresIn: rotated.expiresIn,
        };
    },
    // ── Social sign-in bridge ──
    // A full-page redirect (like any "Continue with Google" button), not a fetch call — CORS
    // doesn't apply to browser navigations. AuthCore's own shared Google/GitHub app credentials
    // are used (same ones the dashboard uses), not a developer's bring-your-own credentials —
    // that flow is specific to the /oauth/authorize + federated-identity broker used by the
    // full redirect-based OAuth flow, which headless sign-in deliberately bypasses.
    //
    // Google/GitHub only redirect back to a URL that's pre-registered in *their* app console —
    // that's GOOGLE_REDIRECT_URI/GITHUB_REDIRECT_URI, already used by the dashboard's own social
    // login. Rather than requiring a second URL to be registered there, this reuses that same
    // callback and the dashboard's googleCallback/githubCallback controllers detect a headless
    // state (see isHeadlessSocialState below) and delegate here instead of the dashboard path.
    async socialStart(provider, client, redirectUri) {
        assertRedirectUriRegistered(client, redirectUri);
        const state = crypto.randomBytes(24).toString("hex");
        await redis.setex(`${SOCIAL_STATE_PREFIX}${state}`, SOCIAL_STATE_TTL_SECONDS, JSON.stringify({ oauthClientId: client.id, redirectUri }));
        return provider === "google"
            ? googleAuthService.buildAuthUrl({ clientId: requireGoogleClientId(), redirectUri: requireGoogleRedirectUri(), state })
            : githubAuthService.buildAuthUrl({ clientId: requireGithubClientId(), redirectUri: requireGithubRedirectUri(), state });
    },
    // True if this `state` belongs to a headless sign-in attempt rather than the dashboard's
    // own social login — checked by authController.googleCallback/githubCallback first.
    async isHeadlessSocialState(state) {
        return (await redis.exists(`${SOCIAL_STATE_PREFIX}${state}`)) === 1;
    },
    // Resolves the user, issues a short-lived one-time exchange code, and returns where to send
    // the browser next — the controller performs the actual redirect.
    async socialCallback(provider, code, state) {
        const stateKey = `${SOCIAL_STATE_PREFIX}${state}`;
        const raw = await redis.get(stateKey);
        if (!raw) {
            throw new AppError(400, "invalid_state", "Sign-in session expired or invalid — please try again");
        }
        await redis.del(stateKey);
        const { oauthClientId, redirectUri } = JSON.parse(raw);
        const user = provider === "google"
            ? await googleAuthService.findOrCreateUser(await googleAuthService.exchangeCode(code), false)
            : await (async () => {
                const { profile, email } = await githubAuthService.exchangeCode(code);
                return githubAuthService.findOrCreateUser(profile, email, false);
            })();
        const exchangeCode = crypto.randomBytes(24).toString("hex");
        await redis.setex(`${SOCIAL_EXCHANGE_PREFIX}${exchangeCode}`, SOCIAL_EXCHANGE_TTL_SECONDS, JSON.stringify({ userId: user.id, oauthClientId }));
        const url = new URL(redirectUri);
        url.searchParams.set("social_code", exchangeCode);
        return { redirectUri: url.toString() };
    },
    async socialExchange(exchangeCode, ip, userAgent) {
        const key = `${SOCIAL_EXCHANGE_PREFIX}${exchangeCode}`;
        const raw = await redis.get(key);
        if (!raw) {
            throw new AppError(400, "invalid_code", "This sign-in attempt has expired — please try again");
        }
        await redis.del(key);
        const { userId, oauthClientId } = JSON.parse(raw);
        const [user, client] = await Promise.all([
            userRepository.findById(userId),
            clientRepository.findByClientId(oauthClientId),
        ]);
        if (!user || !user.isActive)
            throw new AppError(403, "account_inactive", "This account is inactive");
        if (!client)
            throw new AppError(400, "invalid_client", "Client no longer exists");
        await auditService.logLogin(user.id, ip, userAgent);
        return issueTokensFor(client, user);
    },
};
function requireGoogleClientId() {
    if (!env.GOOGLE_CLIENT_ID)
        throw new AppError(500, "google_oauth_not_configured", "Sign in with Google is not configured on this server");
    return env.GOOGLE_CLIENT_ID;
}
function requireGoogleRedirectUri() {
    if (!env.GOOGLE_REDIRECT_URI)
        throw new AppError(500, "google_oauth_not_configured", "Sign in with Google is not configured on this server");
    return env.GOOGLE_REDIRECT_URI;
}
function requireGithubClientId() {
    if (!env.GITHUB_CLIENT_ID)
        throw new AppError(500, "github_oauth_not_configured", "Sign in with GitHub is not configured on this server");
    return env.GITHUB_CLIENT_ID;
}
function requireGithubRedirectUri() {
    if (!env.GITHUB_REDIRECT_URI)
        throw new AppError(500, "github_oauth_not_configured", "Sign in with GitHub is not configured on this server");
    return env.GITHUB_REDIRECT_URI;
}
