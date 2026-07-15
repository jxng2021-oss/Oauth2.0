import crypto from "crypto"
import { prisma } from "../lib/prisma.js"
import { redis } from "../lib/redis.js"
import { env } from "../lib/env.js"
import { AppError } from "../middleware/error.middleware.js"
import { userRepository } from "./user.repository.js"
import { workspaceService } from "../workspaces/workspace.service.js"
import { normalizeEmail } from "../lib/email.js"
import type { User } from "../generated/prisma/client.js"
import type { ConsoleApp } from "./google-auth.service.js"

const STATE_PREFIX = "github_oauth_state:";
const STATE_TTL_SECONDS = 5 * 60;

interface GitHubTokenResponse {
    access_token: string;
    token_type: string;
    scope: string;
}

interface GitHubUser {
    id: number;
    login: string;
    name: string | null;
    email: string | null;
    avatar_url: string | null;
}

interface GitHubEmail {
    email: string;
    primary: boolean;
    verified: boolean;
}

function requireGitHubConfig() {

    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.GITHUB_REDIRECT_URI) {
        throw new AppError(
            500,
            "github_oauth_not_configured",
            "Sign in with GitHub is not configured on this server"
        );
    }

    return {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        redirectUri: env.GITHUB_REDIRECT_URI,
    };
}

export const githubAuthService = {

    /**
     * Builds the redirect URL to GitHub's consent screen, for an arbitrary client_id/redirect_uri
     * pair. Used both for AuthCore's own shared dashboard app (via getAuthUrl below) and for a
     * developer's own GitHub OAuth app (via the federated identity service).
     */
    buildAuthUrl(params: { clientId: string; redirectUri: string; state: string }): string {

        const url = new URL("https://github.com/login/oauth/authorize");
        url.searchParams.set("client_id", params.clientId);
        url.searchParams.set("redirect_uri", params.redirectUri);
        url.searchParams.set("scope", "read:user user:email");
        url.searchParams.set("state", params.state);

        return url.toString();
    },

    /**
     * Builds the redirect URL to GitHub's consent screen for AuthCore's own dashboard login.
     * `app` is threaded through via a one-time state token (stored in Redis, not the
     * querystring) so the callback knows which frontend (console vs accounts) to send the user
     * back to and can't be tampered with.
     */
    async getAuthUrl(app: ConsoleApp): Promise<string> {

        const { clientId, redirectUri } = requireGitHubConfig();

        const state = crypto.randomBytes(24).toString("hex");
        await redis.setex(`${STATE_PREFIX}${state}`, STATE_TTL_SECONDS, app);

        return this.buildAuthUrl({ clientId, redirectUri, state });
    },

    /** Recovers which frontend app initiated the flow, consuming the one-time state token. */
    async consumeState(state: string): Promise<ConsoleApp> {

        const key = `${STATE_PREFIX}${state}`;
        const app = await redis.get(key);

        if (!app) {
            throw new AppError(400, "invalid_state", "GitHub sign-in session expired or invalid — please try again");
        }

        await redis.del(key);
        return app as ConsoleApp;
    },

    /**
     * Exchanges a GitHub authorization code for the signed-in user's profile, using an explicit
     * client_id/client_secret/redirect_uri triple — either AuthCore's own shared dashboard app
     * (see exchangeCode) or a developer's own GitHub OAuth app (federated identity service).
     */
    async exchangeCodeWithCredentials(params: {
        clientId: string;
        clientSecret: string;
        redirectUri: string;
        code: string;
    }): Promise<{ profile: GitHubUser; email: string }> {

        const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Accept: "application/json",
            },
            body: new URLSearchParams({
                code: params.code,
                client_id: params.clientId,
                client_secret: params.clientSecret,
                redirect_uri: params.redirectUri,
            }),
        });

        if (!tokenRes.ok) {
            throw new AppError(401, "github_auth_failed", "Failed to exchange GitHub authorization code");
        }

        const tokens = (await tokenRes.json()) as GitHubTokenResponse & { error?: string };

        if (!tokens.access_token) {
            throw new AppError(401, "github_auth_failed", "GitHub did not grant an access token");
        }

        const headers = {
            Authorization: `Bearer ${tokens.access_token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "AuthCore",
        };

        const userRes = await fetch("https://api.github.com/user", { headers });

        if (!userRes.ok) {
            throw new AppError(401, "github_auth_failed", "Failed to fetch GitHub account info");
        }

        const profile = (await userRes.json()) as GitHubUser;

        // GitHub only returns `email` on the profile if the user has made it public —
        // fall back to the emails endpoint to find their verified primary address.
        let email = profile.email;

        if (!email) {

            const emailsRes = await fetch("https://api.github.com/user/emails", { headers });

            if (emailsRes.ok) {
                const emails = (await emailsRes.json()) as GitHubEmail[];
                email = emails.find((e) => e.primary && e.verified)?.email ?? null;
            }
        }

        if (!email) {
            throw new AppError(403, "email_not_verified", "Your GitHub account has no verified email address");
        }

        return { profile, email };
    },

    /** Exchanges a code for AuthCore's own shared dashboard GitHub app. */
    async exchangeCode(code: string): Promise<{ profile: GitHubUser; email: string }> {
        const { clientId, clientSecret, redirectUri } = requireGitHubConfig();
        return this.exchangeCodeWithCredentials({ clientId, clientSecret, redirectUri, code });
    },

    /**
     * Finds the existing user for this GitHub account (by githubId, then by email), or
     * provisions a new one. `provisionWorkspace` should only be true for AuthCore's own
     * dashboard login — third-party applications' end users (headless social sign-in) must
     * never get a developer workspace created for them.
     */
    async findOrCreateUser(profile: GitHubUser, rawEmail: string, provisionWorkspace = true): Promise<User> {

        const email = normalizeEmail(rawEmail);
        const githubId = String(profile.id);

        const byGithubId = await prisma.user.findUnique({ where: { githubId } });
        if (byGithubId) return byGithubId;

        const byEmail = await userRepository.findByEmail(email);

        if (byEmail) {
            // Existing account (password or another provider) signing in with GitHub for the
            // first time — link it.
            return prisma.user.update({
                where: { id: byEmail.id },
                data: { githubId, emailVerified: true },
            });
        }

        const [givenName, ...rest] = (profile.name ?? profile.login).split(" ");
        const familyName = rest.join(" ") || undefined;

        // New account. passwordHash is NOT NULL in the schema, so we fill it with a random,
        // unusable value — this user can never log in via password until they set one.
        const unusablePasswordHash = crypto.randomBytes(32).toString("hex");

        const user = await prisma.user.create({
            data: {
                email,
                githubId,
                passwordHash: unusablePasswordHash,
                givenName,
                familyName,
                picture: profile.avatar_url,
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
