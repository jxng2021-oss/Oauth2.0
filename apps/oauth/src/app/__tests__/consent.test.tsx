import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OAuthConsentPage from "../consent/page";
import { routerPush, setSearchParams } from "../../test/setup";

vi.mock("axios", async (importOriginal) => {
    const actual = await importOriginal<typeof import("axios")>();
    return { default: { ...actual.default, post: vi.fn(), isAxiosError: actual.default.isAxiosError } };
});
const post = vi.mocked(axios.post);

const approvedScopes = () => (post.mock.calls[0][1] as { approved_scopes: string }).approved_scopes.split(" ").sort();

describe("hosted consent screen", () => {
    beforeEach(() => {
        post.mockReset();
        post.mockResolvedValue({ data: { redirect: "https://app.example.test/callback?code=x" } });
        setSearchParams({ session_id: "sess-123", client_name: "Acme", scope: "openid profile email offline_access" });
    });

    it("approves every requested scope by default", async () => {
        render(<OAuthConsentPage />);
        await userEvent.setup().click(await screen.findByRole("button", { name: "Allow Acme" }));

        expect(post.mock.calls[0][0]).toBe("http://api.test/oauth/consent");
        expect(post.mock.calls[0][1]).toMatchObject({ session_id: "sess-123" });
        expect(approvedScopes()).toEqual(["email", "offline_access", "openid", "profile"]);
        expect(post.mock.calls[0][2]).toEqual({ withCredentials: true });
        expect(routerPush).toHaveBeenCalledWith("https://app.example.test/callback?code=x");
    });

    it("lets the user withhold optional scopes, but never openid", async () => {
        render(<OAuthConsentPage />);
        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: /Stay signed in/ }));
        await user.click(screen.getByRole("button", { name: /Identity verification/ }));
        await user.click(screen.getByRole("button", { name: "Allow Acme" }));

        expect(approvedScopes()).toEqual(["email", "openid", "profile"]);
    });

    it("deny sends only the session id to /oauth/deny", async () => {
        render(<OAuthConsentPage />);
        await userEvent.setup().click(await screen.findByRole("button", { name: "Deny access" }));

        expect(post).toHaveBeenCalledTimes(1);
        expect(post.mock.calls[0][0]).toBe("http://api.test/oauth/deny");
        expect(post.mock.calls[0][1]).toEqual({ session_id: "sess-123" });
    });
});
