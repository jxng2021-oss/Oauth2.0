import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Unit coverage for google-auth.service.ts and github-auth.service.ts beyond the PKCE/nonce and
 * verified-email regression suites: provider-not-configured handling, one-time state
 * consumption, every failure leg of the token/userinfo exchange (outbound fetch is mocked), and
 * the account resolution/linking rules in findOrCreateUser (match by provider id first, then
 * link by verified email, else provision a new user with an unusable password, optionally
 * with a personal workspace).
 */

const env = vi.hoisted(() => ({
    GOOGLE_CLIENT_ID: "g-id" as string | undefined,
    GOOGLE_CLIENT_SECRET: "g-secret",
    GOOGLE_REDIRECT_URI: "https://auth.example/users/auth/google/callback",
    GITHUB_CLIENT_ID: "gh-id" as string | undefined,
    GITHUB_CLIENT_SECRET: "gh-secret",
    GITHUB_REDIRECT_URI: "https://auth.example/users/auth/github/callback",
}));

vi.mock("../../lib/env.js", () => ({ env }));

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("../../lib/redis.js", () => ({
    redis: {
        setex: vi.fn(async (k: string, _t: number, v: string) => {
            store.set(k, v);
            return "OK";
        }),
        get: vi.fn(async (k: string) => store.get(k) ?? null),
        del: vi.fn(async (k: string) => (store.delete(k) ? 1 : 0)),
    },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() } },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: { findByEmail: vi.fn() },
}));

vi.mock("../../workspaces/workspace.service.js", () => ({
    workspaceService: { createPersonalWorkspace: vi.fn() },
}));

import { googleAuthService } from "../google-auth.service.js";
import { githubAuthService } from "../github-auth.service.js";
import { prisma } from "../../lib/prisma.js";
import { userRepository } from "../user.repository.js";
import { workspaceService } from "../../workspaces/workspace.service.js";

const db = prisma.user as any;
const originalFetch = global.fetch;

function jsonResponse(body: unknown, ok = true, status = ok ? 200 : 400) {
    return { ok, status, json: async () => body, text: async () => JSON.stringify(body) } as any;
}

describe("googleAuthService", () => {
    let errSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
        env.GOOGLE_CLIENT_ID = "g-id";
        errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        global.fetch = originalFetch;
        errSpy.mockRestore();
    });

    it("getAuthUrl fails with google_oauth_not_configured when credentials are missing", async () => {
        env.GOOGLE_CLIENT_ID = undefined;
        await expect(googleAuthService.getAuthUrl("accounts")).rejects.toMatchObject({
            statusCode: 500,
            code: "google_oauth_not_configured",
        });
    });

    it("getAuthUrl stores the app in a one-time 5-minute state and requests select_account", async () => {
        const url = new URL(await googleAuthService.getAuthUrl("console"));
        const state = url.searchParams.get("state")!;
        expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
        expect(url.searchParams.get("client_id")).toBe("g-id");
        expect(url.searchParams.get("prompt")).toBe("select_account");
        expect(url.searchParams.get("scope")).toBe("openid email profile");
        expect(JSON.parse(store.get(`google_oauth_state:${state}`)!).app).toBe("console");
    });

    it("buildAuthUrl omits PKCE and nonce parameters when none are supplied", () => {
        const url = new URL(
            googleAuthService.buildAuthUrl({ clientId: "c", redirectUri: "https://r.example/cb", state: "s" })
        );
        expect(url.searchParams.has("code_challenge")).toBe(false);
        expect(url.searchParams.has("nonce")).toBe(false);
    });

    it("consumeState is single-use: a second use of the same state is rejected", async () => {
        store.set("google_oauth_state:abc", JSON.stringify({ app: "accounts", codeVerifier: "v", nonce: "n" }));
        await expect(googleAuthService.consumeState("abc")).resolves.toEqual({
            app: "accounts",
            codeVerifier: "v",
            nonce: "n",
        });
        await expect(googleAuthService.consumeState("abc")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_state",
        });
    });

    it("exchangeCode fails with google_auth_failed when the token endpoint rejects the code", async () => {
        global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse({ error: "invalid_grant" }, false)) as any;
        await expect(googleAuthService.exchangeCode("bad-code", "v")).rejects.toMatchObject({
            statusCode: 401,
            code: "google_auth_failed",
        });
        expect((global.fetch as any).mock.calls).toHaveLength(1);
    });

    it("exchangeCode fails when userinfo cannot be fetched", async () => {
        global.fetch = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({ access_token: "at" }))
            .mockResolvedValueOnce(jsonResponse({}, false, 500)) as any;
        await expect(googleAuthService.exchangeCode("code")).rejects.toMatchObject({
            code: "google_auth_failed",
            message: "Failed to fetch Google account info",
        });
        expect((global.fetch as any).mock.calls[1][1].headers).toEqual({ Authorization: "Bearer at" });
    });

    it("exchangeCode returns the userinfo profile on success", async () => {
        const profile = { sub: "g-1", email: "a@b.co", email_verified: true };
        global.fetch = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({ access_token: "at" }))
            .mockResolvedValueOnce(jsonResponse(profile)) as any;
        await expect(googleAuthService.exchangeCode("code")).resolves.toEqual(profile);
    });

    it("exchangeCode fails with not-configured before any network call", async () => {
        env.GOOGLE_CLIENT_ID = undefined;
        global.fetch = vi.fn() as any;
        await expect(googleAuthService.exchangeCode("code")).rejects.toMatchObject({
            code: "google_oauth_not_configured",
        });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    describe("findOrCreateUser", () => {
        const profile = {
            sub: "g-1",
            email: "Alice@Example.com",
            email_verified: true,
            given_name: "Alice",
            family_name: "L",
            picture: "https://p",
        };

        it("refuses a Google account whose email is not verified", async () => {
            await expect(
                googleAuthService.findOrCreateUser({ ...profile, email_verified: false })
            ).rejects.toMatchObject({ statusCode: 403, code: "email_not_verified" });
            expect(db.findUnique).not.toHaveBeenCalled();
        });

        it("returns the user already linked to this Google id without touching others", async () => {
            db.findUnique.mockResolvedValue({ id: "u-linked" });
            await expect(googleAuthService.findOrCreateUser(profile)).resolves.toEqual({ id: "u-linked" });
            expect(db.findUnique).toHaveBeenCalledWith({ where: { googleId: "g-1" } });
            expect(userRepository.findByEmail).not.toHaveBeenCalled();
        });

        it("links an existing account with the same (normalised) email and marks it verified", async () => {
            db.findUnique.mockResolvedValue(null);
            (userRepository.findByEmail as any).mockResolvedValue({ id: "u-pw" });
            db.update.mockResolvedValue({ id: "u-pw", googleId: "g-1" });

            await googleAuthService.findOrCreateUser(profile);

            expect(userRepository.findByEmail).toHaveBeenCalledWith("alice@example.com");
            expect(db.update).toHaveBeenCalledWith({
                where: { id: "u-pw" },
                data: { googleId: "g-1", emailVerified: true },
            });
            expect(db.create).not.toHaveBeenCalled();
        });

        it("provisions a new verified user with an unusable random password and a personal workspace", async () => {
            db.findUnique.mockResolvedValue(null);
            (userRepository.findByEmail as any).mockResolvedValue(null);
            db.create.mockResolvedValue({ id: "u-new" });

            await googleAuthService.findOrCreateUser(profile);

            const { data } = db.create.mock.calls[0][0];
            expect(data).toMatchObject({
                email: "alice@example.com",
                googleId: "g-1",
                givenName: "Alice",
                familyName: "L",
                picture: "https://p",
                emailVerified: true,
            });
            expect(data.passwordHash).toMatch(/^[0-9a-f]{64}$/);
            expect(workspaceService.createPersonalWorkspace).toHaveBeenCalledWith("u-new");
        });

        it("does not provision a workspace for third-party end users", async () => {
            db.findUnique.mockResolvedValue(null);
            (userRepository.findByEmail as any).mockResolvedValue(null);
            db.create.mockResolvedValue({ id: "u-new" });
            await googleAuthService.findOrCreateUser(profile, false);
            expect(workspaceService.createPersonalWorkspace).not.toHaveBeenCalled();
        });
    });
});

describe("githubAuthService", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
        env.GITHUB_CLIENT_ID = "gh-id";
    });

    afterEach(() => {
        global.fetch = originalFetch;
    });

    it("getAuthUrl fails with github_oauth_not_configured when credentials are missing", async () => {
        env.GITHUB_CLIENT_ID = undefined;
        await expect(githubAuthService.getAuthUrl("accounts")).rejects.toMatchObject({
            code: "github_oauth_not_configured",
        });
    });

    it("getAuthUrl requests read:user and user:email and stores the state for 5 minutes", async () => {
        const url = new URL(await githubAuthService.getAuthUrl("accounts"));
        expect(url.searchParams.get("scope")).toBe("read:user user:email");
        const state = url.searchParams.get("state")!;
        expect(JSON.parse(store.get(`github_oauth_state:${state}`)!).app).toBe("accounts");
    });

    it("buildAuthUrl omits PKCE when no challenge is given", () => {
        const url = new URL(
            githubAuthService.buildAuthUrl({ clientId: "c", redirectUri: "https://r.example/cb", state: "s" })
        );
        expect(url.searchParams.has("code_challenge")).toBe(false);
    });

    it("consumeState rejects an unknown or reused state", async () => {
        store.set("github_oauth_state:s", JSON.stringify({ app: "console", codeVerifier: "v" }));
        await expect(githubAuthService.consumeState("s")).resolves.toEqual({ app: "console", codeVerifier: "v" });
        await expect(githubAuthService.consumeState("s")).rejects.toMatchObject({ code: "invalid_state" });
    });

    it("exchangeCode fails when the token endpoint returns an HTTP error", async () => {
        global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse({}, false)) as any;
        await expect(githubAuthService.exchangeCode("c")).rejects.toMatchObject({
            code: "github_auth_failed",
            message: "Failed to exchange GitHub authorization code",
        });
    });

    it("exchangeCode fails when GitHub returns 200 without an access token (e.g. bad_verification_code)", async () => {
        global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse({ error: "bad_verification_code" })) as any;
        await expect(githubAuthService.exchangeCode("c")).rejects.toMatchObject({
            message: "GitHub did not grant an access token",
        });
    });

    it("exchangeCode fails when the /user call fails", async () => {
        global.fetch = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({ access_token: "at" }))
            .mockResolvedValueOnce(jsonResponse({}, false, 500)) as any;
        await expect(githubAuthService.exchangeCode("c")).rejects.toMatchObject({
            message: "Failed to fetch GitHub account info",
        });
    });

    it("exchangeCode refuses login when /user/emails itself fails (no verified email can be established)", async () => {
        global.fetch = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({ access_token: "at" }))
            .mockResolvedValueOnce(jsonResponse({ id: 1, login: "al", email: "public@x.io" }))
            .mockResolvedValueOnce(jsonResponse({}, false, 403)) as any;
        await expect(githubAuthService.exchangeCode("c")).rejects.toMatchObject({
            statusCode: 403,
            code: "email_not_verified",
        });
    });

    it("exchangeCode ignores a verified-but-not-primary email and a primary-but-unverified email", async () => {
        global.fetch = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({ access_token: "at" }))
            .mockResolvedValueOnce(jsonResponse({ id: 1, login: "al" }))
            .mockResolvedValueOnce(
                jsonResponse([
                    { email: "secondary@x.io", primary: false, verified: true },
                    { email: "primary@x.io", primary: true, verified: false },
                ])
            ) as any;
        await expect(githubAuthService.exchangeCode("c")).rejects.toMatchObject({ code: "email_not_verified" });
    });

    it("exchangeCode sends the GitHub API headers with the bearer token", async () => {
        global.fetch = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({ access_token: "at" }))
            .mockResolvedValueOnce(jsonResponse({ id: 1, login: "al" }))
            .mockResolvedValueOnce(jsonResponse([{ email: "p@x.io", primary: true, verified: true }])) as any;

        await expect(githubAuthService.exchangeCode("c")).resolves.toEqual({
            profile: { id: 1, login: "al" },
            email: "p@x.io",
        });

        const calls = (global.fetch as any).mock.calls;
        expect(calls[1][0]).toBe("https://api.github.com/user");
        expect(calls[2][0]).toBe("https://api.github.com/user/emails");
        expect(calls[2][1].headers).toEqual({
            Authorization: "Bearer at",
            Accept: "application/vnd.github+json",
            "User-Agent": "AuthCore",
        });
    });

    describe("findOrCreateUser", () => {
        const profile = { id: 42, login: "octo", name: "Mona Lisa Octocat", email: null, avatar_url: "https://avatar" };

        it("returns the account already linked to this GitHub id (as a string)", async () => {
            db.findUnique.mockResolvedValue({ id: "u-linked" });
            await expect(githubAuthService.findOrCreateUser(profile, "x@y.io")).resolves.toEqual({ id: "u-linked" });
            expect(db.findUnique).toHaveBeenCalledWith({ where: { githubId: "42" } });
        });

        it("links an existing account matching the verified email", async () => {
            db.findUnique.mockResolvedValue(null);
            (userRepository.findByEmail as any).mockResolvedValue({ id: "u-pw" });
            await githubAuthService.findOrCreateUser(profile, "X@Y.io");
            expect(userRepository.findByEmail).toHaveBeenCalledWith("x@y.io");
            expect(db.update).toHaveBeenCalledWith({
                where: { id: "u-pw" },
                data: { githubId: "42", emailVerified: true },
            });
        });

        it("creates a user splitting the display name into given/family names, with a workspace", async () => {
            db.findUnique.mockResolvedValue(null);
            (userRepository.findByEmail as any).mockResolvedValue(null);
            db.create.mockResolvedValue({ id: "u-new" });

            await githubAuthService.findOrCreateUser(profile, "x@y.io");

            const { data } = db.create.mock.calls[0][0];
            expect(data).toMatchObject({
                email: "x@y.io",
                githubId: "42",
                givenName: "Mona",
                familyName: "Lisa Octocat",
                picture: "https://avatar",
                emailVerified: true,
            });
            expect(data.passwordHash).toMatch(/^[0-9a-f]{64}$/);
            expect(workspaceService.createPersonalWorkspace).toHaveBeenCalledWith("u-new");
        });

        it("falls back to the login as given name with no family name, and skips the workspace when asked", async () => {
            db.findUnique.mockResolvedValue(null);
            (userRepository.findByEmail as any).mockResolvedValue(null);
            db.create.mockResolvedValue({ id: "u-new" });

            await githubAuthService.findOrCreateUser({ ...profile, name: null }, "x@y.io", false);

            const { data } = db.create.mock.calls[0][0];
            expect(data.givenName).toBe("octo");
            expect(data.familyName).toBeUndefined();
            expect(workspaceService.createPersonalWorkspace).not.toHaveBeenCalled();
        });
    });
});
