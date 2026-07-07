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

```ts
import express from "express";
import { requireAuth, optionalAuth } from "@authcore/sdk/middleware";

app.get("/profile", requireAuth(authcore), (req, res) => {
    res.json(req.authcore); // verified access token claims
});
```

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
