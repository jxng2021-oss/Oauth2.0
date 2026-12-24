import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { env } from "../lib/env.js";
import { AppError } from "../middleware/error.middleware.js";
import { userRepository } from "./user.repository.js";
import { workspaceService } from "../workspaces/workspace.service.js";
import { normalizeEmail } from "../lib/email.js";
import type { User } from "../generated/prisma/client.js";

const STATE_PREFIX = "google_oauth_state:";
const STATE_TTL_SECONDS = 5 * 60;

export type ConsoleApp = "console" | "accounts";

interface StateData {
    app: ConsoleApp;
    codeVerifier: string;
    nonce: string;
}

// PKCE (Ticket SEC-039, matrix rows SOC-04/SOC-05) — defense-in-depth against authorization-code
// interception on the outbound leg of first-party social login, on top of the existing
// confidential client-secret-based exchange. code_verifier per RFC 7636 (43-128 chars from the
// unreserved URL-safe alphabet; base64url of 32 random bytes satisfies this).
function generateCodeVerifier(): string {
    return crypto.randomBytes(32).toString("base64url");
}

function codeChallengeFromVerifier(verifier: string): string {
    return crypto.createHash("sha256").update(verifier).digest("base64url");
}

interface GoogleTokenResponse {
    access_token: string;
    id_token: string;
    expires_in: number;
    token_type: string;
}

interface GoogleUserInfo {
    sub: string;
    email: string;
    email_verified: boolean;
    given_name?: string;
    family_name?: string;
    picture?: string;
}

function requireGoogleConfig() {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
        throw new AppError(500, "google_oauth_not_configured", "Sign in with Google is not configured on this server");
    }

    return {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        redirectUri: env.GOOGLE_REDIRECT_URI,
    };
}

export const googleAuthService = {
    /**
     * Builds the redirect URL to Google's consent screen, for an arbitrary client_id/redirect_uri
     * pair. Used both for AuthCore's own shared dashboard app (via getAuthUrl below) and for a
     * developer's own Google OAuth app (via the federated identity service).
     */
    buildAuthUrl(params: {
        clientId: string;
        redirectUri: string;
        state: string;
        codeChallenge?: string;
        nonce?: string;
    }): string {
        const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        url.searchParams.set("client_id", params.clientId);
        url.searchParams.set("redirect_uri", params.redirectUri);
        url.searchParams.set("response_type", "code");
        url.searchParams.set("scope", "openid email profile");
        url.searchParams.set("state", params.state);
        url.searchParams.set("prompt", "select_account");

        if (params.codeChallenge) {
            url.searchParams.set("code_challenge", params.codeChallenge);
            url.searchParams.set("code_challenge_method", "S256");
        }

        // Sent outbound as defense-in-depth (Ticket SEC-039); not currently validated against
        // the returned id_token's nonce claim, since this codebase deliberately never decodes
        // the ID token at all — it resolves identity via the userinfo REST call instead (see
        // Findings SOC-07/SOC-08 in OAUTH-OIDC-SECURITY-REVIEW.md, a separate, still-open gap).
        if (params.nonce) {
            url.searchParams.set("nonce", params.nonce);
        }

        return url.toString();
    },

    /**
     * Builds the redirect URL to Google's consent screen for AuthCore's own dashboard login.
     * `app` is threaded through via a one-time state token (stored in Redis, not the
     * querystring) so the callback knows which frontend (console vs accounts) to send the user
     * back to and can't be tampered with.
     */
    async getAuthUrl(app: ConsoleApp): Promise<string> {
        const { clientId, redirectUri } = requireGoogleConfig();

        const state = crypto.randomBytes(24).toString("hex");
        const codeVerifier = generateCodeVerifier();
        const nonce = crypto.randomBytes(16).toString("hex");
        const stateData: StateData = { app, codeVerifier, nonce };

        await redis.setex(`${STATE_PREFIX}${state}`, STATE_TTL_SECONDS, JSON.stringify(stateData));

        return this.buildAuthUrl({
            clientId,
            redirectUri,
            state,
            codeChallenge: codeChallengeFromVerifier(codeVerifier),
            nonce,
        });
    },

    /** Recovers which frontend app initiated the flow and the PKCE verifier, consuming the one-time state token. */
    async consumeState(state: string): Promise<StateData> {
        const key = `${STATE_PREFIX}${state}`;
        const raw = await redis.get(key);

        if (!raw) {
            throw new AppError(400, "invalid_state", "Google sign-in session expired or invalid — please try again");
        }

        await redis.del(key);
        return JSON.parse(raw) as StateData;
    },

    /**
     * Exchanges a Google authorization code for the signed-in user's profile, using an explicit
     * client_id/client_secret/redirect_uri triple — either AuthCore's own shared dashboard app
     * (see exchangeCode) or a developer's own Google OAuth app (federated identity service).
     */
    async exchangeCodeWithCredentials(params: {
        clientId: string;
        clientSecret: string;
        redirectUri: string;
        code: string;
        codeVerifier?: string;
    }): Promise<GoogleUserInfo> {
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                code: params.code,
                client_id: params.clientId,
                client_secret: params.clientSecret,
                redirect_uri: params.redirectUri,
                grant_type: "authorization_code",
                ...(params.codeVerifier ? { code_verifier: params.codeVerifier } : {}),
            }),
        });

        if (!tokenRes.ok) {
            console.error("Google token exchange failed:", tokenRes.status, await tokenRes.text());
            throw new AppError(401, "google_auth_failed", "Failed to exchange Google authorization code");
        }

        const tokens = (await tokenRes.json()) as GoogleTokenResponse;

        const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: { Authorization: `Bearer ${tokens.access_token}` },
        });

        if (!userInfoRes.ok) {
            console.error("Google userinfo fetch failed:", userInfoRes.status, await userInfoRes.text());
            throw new AppError(401, "google_auth_failed", "Failed to fetch Google account info");
        }

        return (await userInfoRes.json()) as GoogleUserInfo;
    },

    /** Exchanges a code for AuthCore's own shared dashboard Google app. */
    async exchangeCode(code: string, codeVerifier?: string): Promise<GoogleUserInfo> {
        const { clientId, clientSecret, redirectUri } = requireGoogleConfig();
        return this.exchangeCodeWithCredentials({ clientId, clientSecret, redirectUri, code, codeVerifier });
    },

    /**
     * Finds the existing user for this Google account (by googleId, then by email), or
     * provisions a new one. `provisionWorkspace` should only be true for AuthCore's own
     * dashboard login — third-party applications' end users (headless social sign-in) must
     * never get a developer workspace created for them.
     */
    async findOrCreateUser(profile: GoogleUserInfo, provisionWorkspace = true): Promise<User> {
        if (!profile.email_verified) {
            throw new AppError(403, "email_not_verified", "Your Google account's email is not verified");
        }

        const email = normalizeEmail(profile.email);

        const byGoogleId = await prisma.user.findUnique({ where: { googleId: profile.sub } });
        if (byGoogleId) return byGoogleId;

        const byEmail = await userRepository.findByEmail(email);

        if (byEmail) {
            // Existing password-based account signing in with Google for the first time — link it.
            return prisma.user.update({
                where: { id: byEmail.id },
                data: { googleId: profile.sub, emailVerified: true },
            });
        }

        // New account. passwordHash is NOT NULL in the schema, so we fill it with a random,
        // unusable value — this user can never log in via password until they set one.
        const unusablePasswordHash = crypto.randomBytes(32).toString("hex");

        const user = await prisma.user.create({
            data: {
                email,
                googleId: profile.sub,
                passwordHash: unusablePasswordHash,
                givenName: profile.given_name,
                familyName: profile.family_name,
                picture: profile.picture,
                emailVerified: true,
            },
        });

        // Dashboard logins are signed by the single global AuthCore system client
        // (see systemClientService), not a per-user one.
        if (provisionWorkspace) {
            await workspaceService.createPersonalWorkspace(user.id);
        }

        return user;
    },
};
