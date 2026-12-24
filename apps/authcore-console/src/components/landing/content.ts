// Copy for the console landing page. Every claim here is backed by the current source
// (packages/server, packages/authcore-sdk, docs/SDK.md, feature.md). Edit here, not in markup.
//
// Verified against source when this was written:
// - PKCE: authorize.validator.ts rejects any code_challenge_method other than S256.
// - Signing keys: key.repository.ts, ACTIVE_PHASE_DAYS = 10, TOTAL_LIFESPAN_DAYS = 20 (10-day overlap).
// - AES-256-GCM: lib/encryption.service.ts (signing keys, provider secrets, MFA secrets).
// - SDK: client.ts exposes getAuthorizationUrl, exchangeCodeForTokens, verifyIdToken, verifyAccessToken;
//   verify.ts pins RS256 and checks issuer + audience.

export const STANDARDS = [
    "OAuth 2.0",
    "OpenID Connect",
    "PKCE · S256 only",
    "RS256 JWT",
    "JWKS",
    "WebAuthn",
    "TOTP",
    "HMAC webhooks",
];

export const WHY = [
    {
        k: "01",
        title: "You never store a password.",
        body: "Users sign in on AuthCore’s hosted pages. Your app only ever receives a signed token, so there is no password table to leak.",
    },
    {
        k: "02",
        title: "Every app gets its own signing keys.",
        body: "Each application signs with its own RSA key pair, rotated on a schedule. A key from one app can never open another.",
    },
    {
        k: "03",
        title: "Set the rules once, per app.",
        body: "Redirect URIs, sign-in methods, scopes and branding live in the console, not scattered through your codebase.",
    },
];

export const FEATURES = [
    {
        t: "Hosted login & consent",
        d: "Sign-in, sign-up, account picker and consent screens, branded per application.",
    },
    { t: "Passkeys", d: "WebAuthn with discoverable keys, so users can sign in without typing an email." },
    { t: "Authenticator codes", d: "TOTP two-step verification with ten single-use backup codes." },
    {
        t: "Google & GitHub sign-in",
        d: "Bring your own OAuth apps. Credentials are encrypted at rest with AES-256-GCM.",
    },
    { t: "Breached-password check", d: "Passwords are checked against known breaches at sign-up, using k-anonymity." },
    { t: "Refresh token rotation", d: "Every refresh issues a new token. A replayed one revokes the whole chain." },
    { t: "Signed webhooks", d: "Subscribe to sign-in events per app, signed with HMAC-SHA256 and retried on failure." },
    { t: "Audit log & usage", d: "See every sign-in, consent and key rotation for each application." },
    { t: "Workspaces", d: "Group applications by team or client and manage them from one console." },
];

export const CODE: { label: string; file: string; code: string }[] = [
    {
        label: "Initialize",
        file: "auth.ts",
        code: `import { AuthCore } from "@authcore/sdk";

export const authcore = new AuthCore({
    issuer: process.env.AUTHCORE_ISSUER,
    clientId: process.env.AUTHCORE_CLIENT_ID,
    clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
    redirectUri: process.env.AUTHCORE_REDIRECT_URI,
});`,
    },
    {
        label: "Log in",
        file: "routes/login.ts",
        code: `app.get("/auth/login", async (req, res) => {
    const { url, state, nonce, codeVerifier } =
        await authcore.getAuthorizationUrl();

    req.session.oauth = { state, nonce, codeVerifier };
    res.redirect(url); // off to AuthCore
});`,
    },
    {
        label: "Callback",
        file: "routes/callback.ts",
        code: `app.get("/auth/callback", async (req, res) => {
    const saved = req.session.oauth;
    if (saved?.state !== req.query.state) return res.sendStatus(403);

    const tokens = await authcore.exchangeCodeForTokens({
        code: String(req.query.code),
        codeVerifier: saved.codeVerifier,
    });
    await authcore.verifyIdToken(tokens.idToken!, { nonce: saved.nonce });
    await establishSession(authcore, res, tokens);
    res.redirect("/dashboard");
});`,
    },
    {
        label: "Protect",
        file: "routes/profile.ts",
        code: `import { requireAuth } from "@authcore/sdk/middleware";

app.get("/profile", requireAuth(authcore), (req, res) => {
    res.json(req.authcore); // verified claims: sub, scope, ...
});`,
    },
];

export const SECURITY = [
    { n: "S256", l: "PKCE is required, and plain challenges are refused." },
    { n: "RS256", l: "Tokens are signed per application and verified against your JWKS." },
    { n: "10 days", l: "Signing keys rotate every 10 days, with a 10-day overlap so nothing breaks." },
    { n: "AES-256", l: "Private keys and provider secrets are encrypted at rest." },
];

// Illustrative sample rows for the console preview. Not live data.
export const APPS = [
    {
        name: "Northwind",
        type: "Confidential",
        methods: "Password · Passkey · Google",
        users: "12,408",
        shade: "#171717",
    },
    { name: "Acme Billing", type: "Confidential", methods: "Passkey · GitHub", users: "3,112", shade: "#5f5f5f" },
    { name: "Field app", type: "Public", methods: "Password · Code", users: "961", shade: "#bdbdbd" },
];

export const TERMINAL = [
    { cmd: "docker compose up -d", out: "✓ postgres  ✓ redis  ✓ mailpit" },
    { cmd: "npm run db:setup", out: "✓ migrations applied · seed complete" },
    { cmd: "npm run dev", out: "api :4000 · accounts :3000 · console :3001 · oauth :3002" },
];
