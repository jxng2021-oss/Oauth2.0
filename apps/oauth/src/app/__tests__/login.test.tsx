import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OAuthLoginPage from "../login/page";
import { routerPush, setSearchParams } from "../../test/setup";

vi.mock("axios", async (importOriginal) => {
    const actual = await importOriginal<typeof import("axios")>();
    return { default: { ...actual.default, post: vi.fn(), isAxiosError: actual.default.isAxiosError } };
});
const post = vi.mocked(axios.post);

async function fillAndSubmit() {
    const user = userEvent.setup();
    await user.type(await screen.findByPlaceholderText("you@example.com"), "ada@example.test");
    await user.type(screen.getByPlaceholderText("••••••••"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Continue" }));
}

describe("hosted login screen", () => {
    beforeEach(() => {
        post.mockReset();
        setSearchParams({ session_id: "sess-123", client_name: "Acme", scope: "openid email" });
    });

    it("signs in with credentials, then resumes the OAuth session with cookies", async () => {
        post.mockResolvedValueOnce({ data: {} }).mockResolvedValueOnce({ data: { redirect: "/consent?x=1" } });
        render(<OAuthLoginPage />);
        await fillAndSubmit();

        expect(post).toHaveBeenNthCalledWith(
            1,
            "http://api.test/users/login",
            { email: "ada@example.test", password: "correct horse battery", sessionId: "sess-123" },
            { withCredentials: true }
        );
        // The OAuth callback identifies the user from the session cookie, never from a client-supplied id.
        expect(post).toHaveBeenNthCalledWith(
            2,
            "http://api.test/oauth/callback",
            { session_id: "sess-123" },
            { withCredentials: true }
        );
        expect(routerPush).toHaveBeenCalledWith("/consent?x=1");
    });

    it("hands off to the MFA step with the challenge token when MFA is required", async () => {
        post.mockResolvedValueOnce({ data: { mfaRequired: true, userId: "u-1", challengeToken: "chal/tok+en" } });
        render(<OAuthLoginPage />);
        await fillAndSubmit();

        expect(post).toHaveBeenCalledTimes(1); // no OAuth callback before MFA is passed
        const target = routerPush.mock.calls[0][0] as string;
        expect(target.startsWith("/mfa?")).toBe(true);
        const params = new URLSearchParams(target.slice(5));
        expect(params.get("session_id")).toBe("sess-123");
        expect(params.get("challenge_token")).toBe("chal/tok+en");
    });

    it("shows the server's error and does not navigate on bad credentials", async () => {
        const err = Object.assign(new Error("401"), {
            isAxiosError: true,
            response: { data: { message: "Invalid email or password" } },
        });
        post.mockRejectedValueOnce(err);
        render(<OAuthLoginPage />);
        await fillAndSubmit();

        expect(await screen.findByText("Invalid email or password")).toBeInTheDocument();
        expect(routerPush).not.toHaveBeenCalled();
    });

    it("refuses to submit without an OAuth session", async () => {
        setSearchParams({ client_name: "Acme" });
        render(<OAuthLoginPage />);

        expect(await screen.findByText("Invalid authorization request, missing session")).toBeInTheDocument();
        await fillAndSubmit();
        expect(post).not.toHaveBeenCalled();
    });
});
