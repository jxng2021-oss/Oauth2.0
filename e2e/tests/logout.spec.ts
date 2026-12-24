// Logout must end the session on the server, not just clear cookies in the browser: a copy of the
// session cookies taken before logout (as an attacker who stole them would hold) stops working.
import { expect, test } from "@playwright/test";
import { ACCOUNTS, API, newUser, resetRateLimits, signUp } from "../support/api";

test.beforeEach(resetRateLimits);

test("logout revokes the session server-side", async ({ page, context }) => {
    const user = newUser("logout");
    await signUp(user);
    await page.goto(`${ACCOUNTS}/auth/login`);
    await page.getByPlaceholder("you@example.com").fill(user.email);
    await page.getByPlaceholder("••••••••").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(`${ACCOUNTS}/dashboard`);

    const stolen = (await context.cookies(API)).map((c) => `${c.name}=${c.value}`).join("; ");
    const me = () => fetch(`${API}/users/me`, { headers: { cookie: stolen } });
    expect((await me()).status).toBe(200);

    await page.getByRole("button", { name: new RegExp(user.email) }).click();
    await page.getByRole("button", { name: "Log out" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/dashboard"));

    expect((await me()).status).toBe(401);
    await page.goto(`${ACCOUNTS}/dashboard`);
    await page.waitForURL((url) => !url.pathname.startsWith("/dashboard"));
});
