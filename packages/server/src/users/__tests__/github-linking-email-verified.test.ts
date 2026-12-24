import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

/**
 * Regression coverage for Finding SOCIAL-01 / Ticket SEC-038
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, exchangeCodeWithCredentials preferred profile.email (GitHub's public-profile
 * field, unconfirmed verification status) whenever non-null, only falling back to the explicitly-
 * verified /user/emails list when profile.email was empty — unlike google-auth.service.ts, which
 * correctly gates on email_verified. An attacker able to get an arbitrary email into their own
 * GitHub account's public profile-email field could cause AuthCore to auto-link/take over an
 * existing account at that address, without that address ever being confirmed as verified for
 * *their* GitHub account. This suite drives the ticket's own required scenario: a GitHub account
 * whose public profile.email matches an existing AuthCore account (not otherwise linked to this
 * GitHub account), but whose actual verified primary email (per /user/emails) is a different
 * address — confirms the resolved linking email is always the verified one, never profile.email.
 */

const originalFetch = global.fetch;

vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() } },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { setex: vi.fn(), get: vi.fn(), del: vi.fn() },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: { findByEmail: vi.fn() },
}));

vi.mock("../../workspaces/workspace.service.js", () => ({
    workspaceService: { createPersonalWorkspace: vi.fn() },
}));

import { githubAuthService } from "../github-auth.service.js";
import { userRepository } from "../user.repository.js";
import { prisma } from "../../lib/prisma.js";

const VICTIM_EMAIL = "victim@example.com"; // an existing AuthCore account, not linked to this GitHub account
const ATTACKER_VERIFIED_EMAIL = "attacker-real-verified@example.com";

function mockGitHubResponses(params: {
    publicProfileEmail: string | null;
    verifiedEmails: Array<{ email: string; primary: boolean; verified: boolean }>;
}) {
    global.fetch = vi.fn(async (url: string | URL) => {
        const href = url.toString();

        if (href.includes("/login/oauth/access_token")) {
            return new Response(
                JSON.stringify({ access_token: "gh-token", token_type: "bearer", scope: "read:user user:email" }),
                { status: 200 }
            );
        }

        if (href === "https://api.github.com/user") {
            return new Response(
                JSON.stringify({
                    id: 42,
                    login: "attacker",
                    name: "Attacker",
                    email: params.publicProfileEmail,
                    avatar_url: null,
                }),
                { status: 200 }
            );
        }

        if (href === "https://api.github.com/user/emails") {
            return new Response(JSON.stringify(params.verifiedEmails), { status: 200 });
        }

        throw new Error(`Unexpected fetch: ${href}`);
    }) as any;
}

describe("GitHub account linking always uses the verified /user/emails address, never profile.email (SEC-038 / SOCIAL-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });

    it("ticket's required scenario: profile.email matches an existing unrelated account, but the verified email is different — resolves to the verified email, not profile.email", async () => {
        mockGitHubResponses({
            publicProfileEmail: VICTIM_EMAIL, // spoofed/unconfirmed public field
            verifiedEmails: [{ email: ATTACKER_VERIFIED_EMAIL, primary: true, verified: true }],
        });

        const { email } = await githubAuthService.exchangeCodeWithCredentials({
            clientId: "client",
            clientSecret: "secret",
            redirectUri: "https://example.com/callback",
            code: "auth-code",
        });

        expect(email).toBe(ATTACKER_VERIFIED_EMAIL);
        expect(email).not.toBe(VICTIM_EMAIL);
    });

    it("findOrCreateUser given the resolved verified email never touches the victim's account", async () => {
        mockGitHubResponses({
            publicProfileEmail: VICTIM_EMAIL,
            verifiedEmails: [{ email: ATTACKER_VERIFIED_EMAIL, primary: true, verified: true }],
        });

        const { profile, email } = await githubAuthService.exchangeCodeWithCredentials({
            clientId: "client",
            clientSecret: "secret",
            redirectUri: "https://example.com/callback",
            code: "auth-code",
        });

        (prisma.user.findUnique as any).mockResolvedValue(null); // no existing user with this githubId
        (userRepository.findByEmail as any).mockResolvedValue(null); // no existing user at the VERIFIED email
        (prisma.user.create as any).mockResolvedValue({ id: "new-user", email });

        await githubAuthService.findOrCreateUser(profile, email, false);

        // The victim's email was never looked up or linked to — only the verified email was.
        expect(userRepository.findByEmail).toHaveBeenCalledWith(email);
        expect(userRepository.findByEmail).not.toHaveBeenCalledWith(VICTIM_EMAIL);
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("a public profile.email with no verified /user/emails entry at all is rejected (unchanged fail-closed behavior)", async () => {
        mockGitHubResponses({
            publicProfileEmail: VICTIM_EMAIL,
            verifiedEmails: [{ email: "unverified@example.com", primary: true, verified: false }],
        });

        await expect(
            githubAuthService.exchangeCodeWithCredentials({
                clientId: "client",
                clientSecret: "secret",
                redirectUri: "https://example.com/callback",
                code: "auth-code",
            })
        ).rejects.toMatchObject({ statusCode: 403, code: "email_not_verified" });
    });

    it("the normal case (profile.email happens to equal the genuinely verified email) still succeeds", async () => {
        mockGitHubResponses({
            publicProfileEmail: ATTACKER_VERIFIED_EMAIL,
            verifiedEmails: [{ email: ATTACKER_VERIFIED_EMAIL, primary: true, verified: true }],
        });

        const { email } = await githubAuthService.exchangeCodeWithCredentials({
            clientId: "client",
            clientSecret: "secret",
            redirectUri: "https://example.com/callback",
            code: "auth-code",
        });

        expect(email).toBe(ATTACKER_VERIFIED_EMAIL);
    });
});
