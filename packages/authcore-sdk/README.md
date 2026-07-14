# @authcore/sdk

Official SDK for integrating applications with AuthCore (OAuth 2.0 / OpenID Connect).

> **Development status:** this package is developed locally inside this monorepo and is
> not yet published to npm. Consume it via npm workspaces / `npm link` as described below.

## Install (local development)

Because this SDK lives in `packages/authcore-sdk` inside the `oauth-server-v2` npm
workspace, any other workspace package (e.g. `apps/accounts`) can already depend on it
by adding `"@authcore/sdk": "*"` to its `package.json` and running `npm install` from
the repo root — no `npm link` needed for in-repo consumers.

To use it from a project **outside** this repo during development:

```bash
cd packages/authcore-sdk
npm install
npm run build
npm link

cd /path/to/other-project
npm link @authcore/sdk
```

## Usage

```ts
import { AuthCore } from "@authcore/sdk";

const authcore = new AuthCore({
    issuer: process.env.AUTHCORE_ISSUER,
    clientId: process.env.AUTHCORE_CLIENT_ID,
    clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
    redirectUri: process.env.AUTHCORE_REDIRECT_URI,
});

// 1. Send the user to AuthCore
const { url, state, nonce, codeVerifier } = await authcore.getAuthorizationUrl();
// persist state/nonce/codeVerifier in the user's session, then redirect to `url`

// 2. Exchange the returned code for tokens
const tokens = await authcore.exchangeCodeForTokens({ code, codeVerifier });

// 3. Verify tokens / fetch the user
const idClaims = await authcore.verifyIdToken(tokens.idToken!, { nonce });
const user = await authcore.getUserInfo(tokens.accessToken);

// 4. Refresh when the access token expires
const refreshed = await authcore.refreshTokens(tokens.refreshToken!);
```

`issuer` / `clientId` / `clientSecret` / `redirectUri` also fall back to the
`AUTHCORE_ISSUER`, `AUTHCORE_CLIENT_ID`, `AUTHCORE_CLIENT_SECRET`, and
`AUTHCORE_REDIRECT_URI` environment variables if omitted.

Endpoints (`authorize`, `token`, `userinfo`, `jwks`, `revoke`) are resolved automatically
via OpenID Connect discovery (`{issuer}/.well-known/openid-configuration`) the first time
they're needed — you never need to configure them by hand. Signing keys are downloaded
from the discovered `jwks_uri`, cached, and refreshed automatically when an unrecognized
`kid` is seen.

## Express middleware

`requireAuth`/`optionalAuth` are the **only** auth-checking middleware — there's no separate
bearer-vs-session split to think about. Each request is checked, in order: (1) an
`Authorization: Bearer <token>` header, (2) a plain `authcore_access_token` cookie, then
(3) the encrypted `authcore_session` cookie set by `establishSession()` — decrypted and
transparently refreshed (re-issuing the cookie) if the access token inside it is expired.
Whichever one matches first wins; the other paths are only tried if it's absent.

```ts
import express from "express";
import { requireAuth, optionalAuth } from "@authcore/sdk/middleware";

app.get("/profile", requireAuth(authcore), (req, res) => {
    res.json(req.authcore); // verified access token claims, however they were found
});
```

`req.authcoreSession` (full token set) is only populated when the match came from the
session cookie — a raw bearer request leaves it `undefined`.

### Scopes

```ts
import { requireScope } from "@authcore/sdk/middleware";

// Runs after requireAuth — reads req.authcore.scope, doesn't verify the token.
app.post("/admin/settings", requireAuth(authcore), requireScope(authcore, "admin"), handler);
```

### Roles & permissions (identity/RBAC)

Resolves the roles/permissions you've configured for this application in the AuthCore
console (Roles & Permissions, Groups) against the signed-in user.

```ts
import { requireAuth, requirePermission, requireRole } from "@authcore/sdk/middleware";

app.post(
    "/billing/refund",
    requireAuth(authcore),
    requirePermission(authcore, "billing.refund"),
    handler
);

app.get("/admin", requireAuth(authcore), requireRole(authcore, "admin"), handler);
```

Stack both on the same route and the resolved access is only fetched once — cached on
`req.authcoreEffectiveAccess` for the life of the request.

### Logout

```ts
import { requireAuth, logout } from "@authcore/sdk/middleware";

app.post("/logout", requireAuth(authcore), async (req, res) => {
    await logout(authcore, res, req.authcoreSession);
    res.redirect("/");
});
```

Unlike clearing the cookie yourself, this also revokes the refresh token server-side
(RFC 7009), so it can't be replayed after logout.

### Webhooks

```ts
import express from "express";
import { verifyWebhook } from "@authcore/sdk/middleware";

// Raw body parser must run first — signature verification needs the exact bytes AuthCore
// signed, not a re-serialized req.body.
app.post(
    "/webhooks/authcore",
    express.raw({ type: "application/json" }),
    verifyWebhook(process.env.AUTHCORE_WEBHOOK_SECRET!),
    (req, res) => {
        console.log(req.body); // verified, parsed JSON payload
        res.sendStatus(200);
    }
);
```

`verifyWebhookSignature(payload, signature, secret)` (from the root `@authcore/sdk`
import) is also exported directly if you're not using Express or want to verify manually.

### Error handling

Every middleware above calls `next(err)` with one of this SDK's error classes on
failure. Mount the error handler once, after your routes:

```ts
import { authcoreErrorHandler } from "@authcore/sdk/middleware";

app.use(authcoreErrorHandler()); // maps UnauthorizedError -> 401, InsufficientScopeError -> 403, etc.
```

It only handles errors that are instances of this SDK's `AuthCoreError`; anything else is
passed through to your own error-handling middleware via `next(err)`.

## Passport strategy (optional)

Only needed if your app already uses Passport — it is not a dependency of the core SDK.

```ts
import passport from "passport";
import { AuthCoreStrategy } from "@authcore/sdk/passport";

passport.use(new AuthCoreStrategy(
    authcore,
    { redirectUri: "https://myapp.com/auth/callback" },
    (accessToken, refreshToken, idTokenClaims, userInfo, done) => {
        done(null, userInfo);
    }
));
```

This strategy stores PKCE `state`/`nonce`/`codeVerifier` in `req.session`, so
`express-session` (or equivalent) must be configured in the consuming app.

## What's implemented in v0.1

SDK initialization, OpenID Connect discovery, authorization URL generation, PKCE,
state/nonce generation, authorization code exchange, refresh token requests, access/ID
token verification, automatic JWKS download + caching, the UserInfo endpoint, Express
middleware, and an optional Passport strategy.

Framework-specific SDKs (React, Next.js, NestJS, Vue, Angular), a CLI, and automatic
session synchronization are intentionally left for future versions.
