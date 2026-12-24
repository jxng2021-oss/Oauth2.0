import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OAuthMfaPage from "../mfa/page";
import { routerPush, setSearchParams } from "../../test/setup";

vi.mock("axios", async (importOriginal) => {
    const actual = await importOriginal<typeof import("axios")>();
    return { default: { ...actual.default, post: vi.fn(), isAxiosError: actual.default.isAxiosError } };
});
const post = vi.mocked(axios.post);

const digitInputs = async () => {
    await screen.findByRole("button", { name: "Verify" });
    return screen.getAllByRole("textbox").filter((el) => el.getAttribute("maxlength") === "1");
};

describe("hosted MFA screen", () => {
    beforeEach(() => {
        post.mockReset();
        setSearchParams({ session_id: "sess-123", user_id: "u-1", challenge_token: "chal-1", client_name: "Acme" });
    });

    it("auto-submits six digits with the challenge token, then resumes OAuth with the new bearer token", async () => {
        post.mockResolvedValueOnce({ data: { accessToken: "at-1" } }).mockResolvedValueOnce({
            data: { redirect: "/done" },
        });
        render(<OAuthMfaPage />);
        const user = userEvent.setup();
        const inputs = await digitInputs();
        expect(inputs).toHaveLength(6);
        for (const [i, d] of [..."123456"].entries()) await user.type(inputs[i], d);

        expect(post).toHaveBeenNthCalledWith(
            1,
            "http://api.test/users/verify-mfa",
            { userId: "u-1", totpCode: "123456", sessionId: "sess-123", challengeToken: "chal-1" },
            { withCredentials: true }
        );
        expect(post).toHaveBeenNthCalledWith(
            2,
            "http://api.test/oauth/callback",
            { session_id: "sess-123" },
            { headers: { Authorization: "Bearer at-1" }, withCredentials: true }
        );
        expect(routerPush).toHaveBeenCalledWith("/done");
    });

    it("ignores non-digit input", async () => {
        render(<OAuthMfaPage />);
        const [first] = await digitInputs();
        await userEvent.setup().type(first, "a");
        expect(first).toHaveValue("");
    });

    it("clears the code and shows the error when verification fails", async () => {
        const err = Object.assign(new Error("401"), {
            isAxiosError: true,
            response: { data: { message: "Invalid code" } },
        });
        post.mockRejectedValueOnce(err);
        render(<OAuthMfaPage />);
        const user = userEvent.setup();
        const inputs = await digitInputs();
        for (const [i, d] of [..."999999"].entries()) await user.type(inputs[i], d);

        expect(await screen.findByText("Invalid code")).toBeInTheDocument();
        for (const input of await digitInputs()) expect(input).toHaveValue("");
        expect(routerPush).not.toHaveBeenCalled();
    });

    it("can verify with a backup code instead", async () => {
        post.mockResolvedValueOnce({ data: { accessToken: "at-2" } }).mockResolvedValueOnce({
            data: { redirect: "/done" },
        });
        render(<OAuthMfaPage />);
        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: "Use a backup code instead" }));
        await user.type(screen.getByPlaceholderText("Backup code"), "ABCD-EFGH");
        await user.click(screen.getByRole("button", { name: "Verify" }));

        expect(post.mock.calls[0][1]).toMatchObject({ backupCode: "ABCD-EFGH", challengeToken: "chal-1" });
        expect(post.mock.calls[0][1]).not.toHaveProperty("totpCode");
    });
});
