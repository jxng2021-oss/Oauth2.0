// Login with password + TOTP, and passkey sign-in through a virtual authenticator.
import { expect, test, type Page } from "@playwright/test";
import { ACCOUNTS, enableTotp, newUser, resetRateLimits, signUp, type TestUser } from "../support/api";
import { inbox, waitForCode } from "../support/mail";

test.beforeEach(resetRateLimits);

async function submitPassword(page: Page, user: TestUser) {
    await page.goto(`${ACCOUNTS}/auth/login`);
    await page.getByPlaceholder("you@example.com").fill(user.email);
    await page.getByPlaceholder("••••••••").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
}

test("password alone is not enough once TOTP MFA is enabled", async ({ page }) => {
    const user = newUser("totp");
    const api = await signUp(user);
    const totp = await enableTotp(api, user);

    await submitPassword(page, user);
    const digits = page.locator('input[maxlength="1"]');
    await expect(digits).toHaveCount(6);
    await expect(page).toHaveURL(/\/auth\/login/); // no dashboard before the second factor

    // A wrong code is rejected...
    for (const [i, d] of [..."000000"].entries()) await digits.nth(i).fill(d);
    await expect(page.getByText(/invalid/i).first()).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login/);

    // ...the current TOTP code gets in.
    const code = await totp();
    for (const [i, d] of [...code].entries()) await digits.nth(i).fill(d);
    await page.waitForURL(`${ACCOUNTS}/dashboard`);
    await expect(page.getByText("Two-factor auth")).toBeVisible();
});

test("a registered passkey replaces the TOTP step (virtual authenticator)", async ({ page }) => {
    const user = newUser("passkey");
    const api = await signUp(user);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
            protocol: "ctap2",
            transport: "internal",
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
        },
    });

    // Register the passkey through the real settings UI (email step-up first).
    await submitPassword(page, user);
    await page.waitForURL(`${ACCOUNTS}/dashboard`);
    await page.getByRole("button", { name: new RegExp(user.email) }).click();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Security", exact: true }).click();
    const mark = await inbox(user.email);
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await page.getByPlaceholder("000000").fill(await waitForCode(user.email, mark));
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByPlaceholder("Name this passkey (e.g. MacBook Touch ID)").fill("CI virtual authenticator");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("CI virtual authenticator")).toBeVisible();
    const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
    expect(credentials).toHaveLength(1);
    expect(credentials[0].isResidentCredential).toBe(true);

    // With MFA on, sign in again: the passkey step appears instead of the 6-digit code.
    await enableTotp(api, user);
    await page.context().clearCookies();
    await submitPassword(page, user);
    await page.getByRole("button", { name: "Continue with passkey" }).click();
    await page.waitForURL(`${ACCOUNTS}/dashboard`);
    const after = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
    expect(after.credentials[0].signCount).toBeGreaterThan(credentials[0].signCount);
});
