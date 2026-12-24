// The product's core journey, end to end through a real browser and the published SDK:
// authorization code + PKCE (S256) + nonce, hosted login, consent, token exchange, ID token
// verification against the JWKS, userinfo, refresh rotation, code replay, and revocation.
import { expect, test, type Page } from "@playwright/test";
import { AuthCore } from "@authcore/sdk";
import { API, HOSTED_UI, newUser, registerApp, resetRateLimits, signUp, type TestUser } from "../support/api";

const REDIRECT_URI = "http://localhost:3999/callback"; // the "relying party"; intercepted, never served

test.beforeEach(resetRateLimits);

async function setup(clientType: "PUBLIC" | "CONFIDENTIAL" = "PUBLIC") {
    const developer = newUser("dev");
    const app = await registerApp(await signUp(developer), REDIRECT_URI, clientType);
    const endUser = newUser("enduser");
    await signUp(endUser);
    const sdk = new AuthCore({
        issuer: API,
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        redirectUri: REDIRECT_URI,
        scope: "openid profile email offline_access",
    });
    return { app, endUser, sdk };
}

/** Follows the authorize URL through hosted login (and returns the page at the consent screen). */
async function signInAtHostedUi(page: Page, authorizeUrl: string, user: TestUser) {
    await page.goto(authorizeUrl);
    await page.waitForURL(`${HOSTED_UI}/login?**`);
    await page.getByPlaceholder("you@example.com").fill(user.email);
    await page.getByPlaceholder("••••••••").fill(user.password);
    await page.getByRole("button", { name: "Continue" }).click();
}

/** Resolves with the URL the browser is redirected to at the relying party's callback. */
function captureCallback(page: Page): Promise<URL> {
    return new Promise((resolve) => {
        void page.route(`${REDIRECT_URI}**`, async (route) => {
            resolve(new URL(route.request().url()));
            await route.fulfill({ status: 200, contentType: "text/plain", body: "relying party callback" });
        });
    });
}

test("confidential client: code + PKCE with consent, verified tokens, refresh, replay and revocation", async ({
    page,
}) => {
    const { app, endUser, sdk } = await setup("CONFIDENTIAL");
    expect(app.clientSecret).toBeTruthy();
    const { url, state, nonce, codeVerifier } = await sdk.getAuthorizationUrl();
    const authorize = new URL(url);
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");

    const callback = captureCallback(page);
    await signInAtHostedUi(page, url, endUser);

    // First sign-in to this app: the user must consent, and sees what is being requested.
    await page.waitForURL(`${HOSTED_UI}/consent?**`);
    await expect(page.getByText("Email address", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: `Allow ${app.name}` }).click();

    const cb = await callback;
    expect(cb.searchParams.get("state")).toBe(state); // CSRF protection for the RP
    const code = cb.searchParams.get("code");
    expect(code).toBeTruthy();

    // Token exchange with the PKCE verifier; the ID token is verified (signature via JWKS, aud, iss, nonce).
    const tokens = await sdk.exchangeCodeForTokens({ code: code!, codeVerifier });
    expect(tokens.refreshToken).toBeTruthy();
    const id = await sdk.verifyIdToken(tokens.idToken!, { nonce });
    expect(id.email).toBe(endUser.email);
    const access = await sdk.verifyAccessToken(tokens.accessToken);
    expect(access.sub).toBe(id.sub);
    expect((await sdk.getUserInfo(tokens.accessToken)).email).toBe(endUser.email);

    // The code is single-use.
    await expect(sdk.exchangeCodeForTokens({ code: code!, codeVerifier })).rejects.toThrow();

    // Refresh rotates: a new refresh token is issued.
    const rotated = await sdk.refreshTokens(tokens.refreshToken!);
    expect(rotated.refreshToken).toBeTruthy();
    expect(rotated.refreshToken).not.toBe(tokens.refreshToken);

    // Revocation (what an RP does on logout): the token set stops working.
    await sdk.revokeSession({ accessToken: rotated.accessToken, refreshToken: rotated.refreshToken });
    const fresh = new AuthCore({ issuer: API, clientId: app.clientId, clientSecret: app.clientSecret });
    await expect(fresh.refreshTokens(rotated.refreshToken!)).rejects.toThrow();
});

test("public client: PKCE is enforced, and no refresh token is ever issued", async ({ page }) => {
    const { app, endUser, sdk } = await setup();
    const { url, codeVerifier } = await sdk.getAuthorizationUrl();
    const callback = captureCallback(page);
    await signInAtHostedUi(page, url, endUser);
    await page.getByRole("button", { name: `Allow ${app.name}` }).click();
    const code = (await callback).searchParams.get("code")!;

    await expect(sdk.exchangeCodeForTokens({ code, codeVerifier: "x".repeat(64) })).rejects.toThrow();
    // The failed attempt did not burn the code; the real verifier still works...
    const tokens = await sdk.exchangeCodeForTokens({ code, codeVerifier });
    expect(tokens.accessToken).toBeTruthy();
    // ...but a public client (no way to keep a secret) never receives a refresh token (RTOK-14).
    expect(tokens.refreshToken).toBeUndefined();
});

test("denying consent returns access_denied to the app and issues no code", async ({ page }) => {
    const { endUser, sdk } = await setup();
    const { url, state } = await sdk.getAuthorizationUrl();
    const callback = captureCallback(page);
    await signInAtHostedUi(page, url, endUser);
    await page.getByRole("button", { name: "Deny access" }).click();

    const cb = await callback;
    expect(cb.searchParams.get("error")).toBe("access_denied");
    expect(cb.searchParams.get("code")).toBeNull();
    expect(cb.searchParams.get("state")).toBe(state);
});
