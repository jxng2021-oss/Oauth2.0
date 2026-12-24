// Signup through the real UI: form -> emailed 6-digit code (read from Mailpit) -> dashboard.
import { expect, test } from "@playwright/test";
import { ACCOUNTS, ApiClient, newUser, resetRateLimits } from "../support/api";
import { inbox, waitForCode } from "../support/mail";

test.beforeEach(resetRateLimits);

test("a new user signs up with an emailed code and lands on the dashboard", async ({ page }) => {
    const user = newUser("signup");
    await page.goto(`${ACCOUNTS}/auth/signup`);
    await page.locator('input[name="givenName"]').fill(user.givenName);
    await page.locator('input[name="familyName"]').fill(user.familyName);
    await page.locator('input[name="username"]').fill(user.username);
    await page.locator('input[name="email"]').fill(user.email);
    await page.locator('input[name="password"]').fill(user.password);
    const mark = await inbox(user.email);
    await page.getByRole("button", { name: "Create account" }).click();

    // The account does not exist until the emailed code is confirmed.
    const code = await waitForCode(user.email, mark);
    const digits = page.locator('input[maxlength="1"]');
    await expect(digits).toHaveCount(6);
    for (const [i, d] of [...code].entries()) await digits.nth(i).fill(d);

    await page.waitForURL(`${ACCOUNTS}/dashboard`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(user.givenName);
    await expect(page.getByText("Email verified")).toBeVisible();
});

test("a wrong signup code is rejected and creates no account", async ({ page }) => {
    const user = newUser("badcode");
    await page.goto(`${ACCOUNTS}/auth/signup`);
    await page.locator('input[name="givenName"]').fill(user.givenName);
    await page.locator('input[name="familyName"]').fill(user.familyName);
    await page.locator('input[name="username"]').fill(user.username);
    await page.locator('input[name="email"]').fill(user.email);
    await page.locator('input[name="password"]').fill(user.password);
    const mark = await inbox(user.email);
    await page.getByRole("button", { name: "Create account" }).click();
    const real = await waitForCode(user.email, mark);
    const wrong = real === "000000" ? "111111" : "000000";
    const digits = page.locator('input[maxlength="1"]');
    for (const [i, d] of [...wrong].entries()) await digits.nth(i).fill(d);

    await expect(page.getByText(/incorrect verification code/i)).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/signup/);
    // No account exists: the password cannot be used to sign in.
    await expect(
        new ApiClient().call("POST", "/users/login", { email: user.email, password: user.password })
    ).rejects.toThrow(/-> 4\d\d/);
});
