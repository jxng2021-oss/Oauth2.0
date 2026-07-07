    # AuthCore SDK (`@authcore/sdk`)

    The AuthCore SDK gives third-party applications a simple, developer-friendly way to
    integrate with AuthCore's OAuth 2.0 / OpenID Connect server, without needing to
    understand the underlying protocol details.

    Location in this repo: `packages/authcore-sdk`.

    > **Status:** in active local development. It is not published to npm yet — it is
    > consumed as an npm workspace package (or via `npm link` from outside this repo).

    ---

    ## 1. How it works

    ```
                        ┌─────────────────────┐
                        │   Your application   │
                        │  (uses @authcore/sdk)│
                        └──────────┬───────────┘
                                    │
                    new AuthCore({ issuer, clientId, clientSecret })
                                    │
                                    ▼
            ┌───────────────────────────────────────────────┐
            │ 1. Discovery (lazy, cached)                    │
            │    GET {issuer}/.well-known/openid-configuration│
            │    → authorization_endpoint, token_endpoint,   │
            │      userinfo_endpoint, jwks_uri,               │
            │      revocation_endpoint                       │
            └───────────────────────────────────────────────┘
                                    │
            ┌───────────────────────────────────────────────┐
            │ 2. Authorization Code + PKCE flow              │
            │    getAuthorizationUrl() → redirect user       │
            │    exchangeCodeForTokens() → access/id/refresh │
            └───────────────────────────────────────────────┘
                                    │
            ┌───────────────────────────────────────────────┐
            │ 3. Token verification                          │
            │    verifyAccessToken() / verifyIdToken()       │
            │    → downloads + caches JWKS, verifies RS256   │
            │      signature by matching `kid`, checks        │
            │      exp / iss / aud / nonce                    │
            └───────────────────────────────────────────────┘
                                    │
            ┌───────────────────────────────────────────────┐
            │ 4. getUserInfo() → GET /oauth/userinfo         │
            └───────────────────────────────────────────────┘
    ```

    Key design points:

    - **You only provide `issuer`, `clientId`, `clientSecret`.** The SDK discovers every
    other endpoint automatically via OpenID Connect discovery, and re-uses that result
    for the lifetime of the `AuthCore` instance.
    - **You never manage public keys.** The SDK downloads the AuthCore signing key set
    (JWKS) the first time it needs to verify a token, picks the right key by `kid`, and
    transparently re-fetches the set if it encounters a `kid` it hasn't cached yet
    (e.g. after a key rotation).
    - **PKCE is mandatory and handled for you.** `getAuthorizationUrl()` generates the
    code verifier/challenge, `state`, and `nonce` — you just need to persist them
    (e.g. in the user's session) between the redirect and the callback.
    - **Passport support is optional.** The core SDK has no dependency on `passport`. The
    Passport strategy lives in a separate entry point (`@authcore/sdk/passport`) and is
    only relevant if your app already uses Passport.
    - **The SDK manages your app's session cookie for you.** After the callback, hand the
    token set to `createSession()`/`establishSession()`, which encrypts it into a cookie.
    On every later request, `requireSession()`/`optionalSession()` decrypt that cookie and,
    if the access token has expired, transparently call the refresh-token grant and
    re-issue the cookie — your app never has to poll AuthCore just to check "is this user
    logged in."

    ---

    ## 2. Installing the SDK

    ### From inside this monorepo (e.g. `apps/accounts`, `apps/authcore-console`)

    Because this is an npm workspace, add the dependency and install from the repo root —
    no build or link step required for local workspace consumers:

    ```jsonc
    // apps/your-app/package.json
    {
    "dependencies": {
        "@authcore/sdk": "*"
    }
    }
    ```

    ```bash
    npm install   # run from the repo root
    ```

    ### From a project outside this repo (`npm link`)

    ```bash
    # 1. Build and link the SDK
    cd packages/authcore-sdk
    npm install
    npm run build
    npm link

    # 2. Link it into your project
    cd /path/to/your-project
    npm link @authcore/sdk
    ```

    ```ts
    import { AuthCore } from "@authcore/sdk";
    ```

    No code changes will be needed later when the SDK is published to npm — only the
    installation method changes.

    ### Development workflow

    Whenever you edit SDK source files:

    1. Edit files under `packages/authcore-sdk/src`.
    2. Rebuild: `npm run build` (inside `packages/authcore-sdk`), or run `npm run dev` to
    watch and rebuild on save.
    3. Restart the consuming app if it doesn't hot-reload the linked package.
    4. Test immediately — no publishing, no reinstalling.

    ---

    ## 3. Step-by-step: adding AuthCore login to an Express app

    ### Step 1 — Initialize the client

    ```ts
    import { AuthCore } from "@authcore/sdk";

    const authcore = new AuthCore({
        issuer: process.env.AUTHCORE_ISSUER,             // e.g. http://localhost:4000
        clientId: process.env.AUTHCORE_CLIENT_ID,
        clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
        redirectUri: process.env.AUTHCORE_REDIRECT_URI,   // e.g. http://localhost:3000/auth/callback
    });
    ```

    All four fields also fall back to `AUTHCORE_ISSUER`, `AUTHCORE_CLIENT_ID`,
    `AUTHCORE_CLIENT_SECRET`, `AUTHCORE_REDIRECT_URI` environment variables, so
    `new AuthCore()` with no arguments works too.

    ### Step 2 — Start the login flow

    ```ts
    app.get("/auth/login", async (req, res) => {
        const { url, state, nonce, codeVerifier } = await authcore.getAuthorizationUrl();

        // Persist these in the user's session — you need them again in the callback
        req.session.oauth = { state, nonce, codeVerifier };

        res.redirect(url);
    });
    ```

    ### Step 3 — Handle the callback and start a session

    `establishSession()` exchanges tokens into an encrypted cookie and sets it on the
    response in one call — this cookie is now the source of truth for "is this user
    logged in," so your app never has to call AuthCore again just to check that.

    ```ts
    import { establishSession } from "@authcore/sdk/middleware";

    app.get("/auth/callback", async (req, res) => {
        const { code, state } = req.query;
        const saved = req.session.oauth;

        if (!saved || saved.state !== state) {
            return res.status(403).send("Invalid state");
        }

        const tokens = await authcore.exchangeCodeForTokens({
            code: code as string,
            codeVerifier: saved.codeVerifier,
        });

        await authcore.verifyIdToken(tokens.idToken!, { nonce: saved.nonce });
        await establishSession(authcore, res, tokens); // encrypts tokens into a cookie

        delete req.session.oauth;
        res.redirect("/dashboard");
    });
    ```

    `sessionSecret` (or `AUTHCORE_SESSION_SECRET`, at least 32 characters) must be set on
    the `AuthCore` config for session helpers to work — it's the key used to encrypt the
    cookie (AES-256-GCM), so tokens are never readable or tamperable by the browser even
    though the cookie is also marked `httpOnly`.

    ### Step 4 — Protect routes — sessions refresh themselves automatically

    ```ts
    import { requireSession, optionalSession } from "@authcore/sdk/middleware";

    app.get("/profile", requireSession(authcore), (req, res) => {
        res.json(req.authcore);          // verified access token claims
        // req.authcoreSession also has { accessToken, refreshToken, idToken, expiresAt, claims }
    });

    app.get("/home", optionalSession(authcore), (req, res) => {
        res.json({ loggedIn: Boolean(req.authcore) });
    });

    app.post("/auth/logout", (req, res) => {
        destroySession(authcore, res);
        res.redirect("/");
    });
    ```

    On every request, `requireSession`/`optionalSession` decrypt the session cookie. If the
    access token has expired (or is within `sessionRefreshSkewSeconds`, default 30s, of
    expiring), they transparently call the refresh-token grant on your behalf and re-issue
    the cookie with the new access/refresh tokens — the request just proceeds normally with
    the refreshed claims. If the refresh token is also invalid/expired, the cookie is
    cleared and the request is treated as unauthenticated (`requireSession` responds 401;
    `optionalSession` just leaves `req.authcore` undefined).

    Concurrent requests racing to refresh the same expiring session are deduplicated inside
    the SDK (a single in-flight refresh call is shared) — this matters because AuthCore's
    refresh-token grant revokes the whole token family if the same refresh token is ever
    redeemed twice ("reuse detection"), so naively refreshing once per request would log
    the user out under concurrent load.

    ### Step 5 — Or call the token endpoints directly (no cookie session)

    If you'd rather manage sessions yourself (e.g. a mobile app with no cookies, or your
    own server-side session store), skip the session helpers and call the primitives
    directly:

    ```ts
    const user = await authcore.getUserInfo(tokens.accessToken);
    const refreshed = await authcore.refreshTokens(tokens.refreshToken!);
    ```

    ### Step 6 — Protect routes by bearer token instead of a session cookie

    Use this for APIs where the caller sends its own access token (e.g. a mobile client or
    another service) rather than relying on the SDK's session cookie:

    ```ts
    import { requireAuth, optionalAuth } from "@authcore/sdk/middleware";

    app.get("/profile", requireAuth(authcore), (req, res) => {
        res.json(req.authcore); // verified access token claims: { sub, clientId, scope, role, iat, exp }
    });
    ```

    `requireAuth`/`optionalAuth` look for a bearer token in the `Authorization: Bearer
    <token>` header first, falling back to an `authcore_access_token` cookie if present.
    Unlike `requireSession`, these do **not** auto-refresh — if the token is expired, the
    caller must obtain a new one itself.

    ### Step 7 (optional) — Use the Passport strategy instead

    Only needed if your app already uses Passport (`passport` is **not** a dependency of
    the SDK — this integration works with zero extra install beyond Passport itself):

    ```ts
    import passport from "passport";
    import { AuthCoreStrategy } from "@authcore/sdk/passport";

    passport.use(new AuthCoreStrategy(
        authcore,
        { redirectUri: "http://localhost:3000/auth/callback" },
        (accessToken, refreshToken, idTokenClaims, userInfo, done) => {
            done(null, userInfo);
        }
    ));

    app.get("/auth/login", passport.authenticate("authcore"));
    app.get("/auth/callback", passport.authenticate("authcore", { failureRedirect: "/login" }), (req, res) => {
        res.redirect("/dashboard");
    });
    ```

    This strategy stores `state`/`nonce`/`codeVerifier` in `req.session`, so
    `express-session` (or equivalent) must be configured in your app.

    ---

    ## 4. API reference

    ### `new AuthCore(config)`

    | Option | Required | Env var fallback | Default |
    |---|---|---|---|
    | `issuer` | yes | `AUTHCORE_ISSUER` | — |
    | `clientId` | yes | `AUTHCORE_CLIENT_ID` | — |
    | `clientSecret` | no | `AUTHCORE_CLIENT_SECRET` | — |
    | `redirectUri` | no | `AUTHCORE_REDIRECT_URI` | — |
    | `scope` | no | `AUTHCORE_SCOPE` | `"openid profile email"` |
    | `jwksCacheMaxAgeMs` | no | — | `3600000` (1 hour) |
    | `sessionSecret` | only for session helpers | `AUTHCORE_SESSION_SECRET` | — (min 32 chars) |
    | `sessionCookieName` | no | — | `"authcore_session"` |
    | `sessionRefreshSkewSeconds` | no | — | `30` |
    | `sessionMaxAgeSeconds` | no | — | `604800` (7 days) |
    | `fetch` | no | — | global `fetch` |

    ### Methods

    | Method | Description |
    |---|---|
    | `getDiscoveryDocument()` | Fetches (once, cached) `{issuer}/.well-known/openid-configuration`. |
    | `getAuthorizationUrl(options?)` | Returns `{ url, state, nonce, codeVerifier }`. Generates PKCE, state, and nonce unless you pass your own. |
    | `exchangeCodeForTokens({ code, codeVerifier, redirectUri? })` | Exchanges an authorization code for a token set (`POST` to the token endpoint). |
    | `refreshTokens(refreshToken)` | Exchanges a refresh token for a new token set. Concurrent calls with the same refresh token are deduplicated into a single request. |
    | `verifyAccessToken(token)` | Verifies signature (RS256, via JWKS) and expiry; returns `{ sub, clientId, scope, role, iat, exp }`. |
    | `verifyIdToken(token, { nonce? })` | Verifies signature, `exp`, `iss`, `aud` (against `clientId`), and optionally `nonce`; returns the ID token claims. |
    | `getUserInfo(accessToken)` | Calls the userinfo endpoint with the given bearer token. |
    | `createSession(tokens)` | Encrypts a token set into a session cookie value (AES-256-GCM, keyed by `sessionSecret`). |
    | `readSession(cookieValue)` | Decrypts a session cookie without validating expiry or refreshing. Returns `null` if invalid/tampered. |
    | `getValidSession(cookieValue)` | Decrypts, and if expired, automatically refreshes using the stored refresh token. Returns `{ payload, refreshed, cookieValue }` or `null`. |

    ### Express middleware (`@authcore/sdk/middleware`)

    | Export | Description |
    |---|---|
    | `requireAuth(authcore)` / `optionalAuth(authcore)` | Verify a bearer token (header or `authcore_access_token` cookie) per request. No auto-refresh. |
    | `establishSession(authcore, res, tokens)` | Encrypts a token set and sets it as the session cookie on the response. Call once after the callback. |
    | `requireSession(authcore)` / `optionalSession(authcore)` | Validate the session cookie per request, transparently refreshing (and re-issuing the cookie) if the access token expired. |
    | `destroySession(authcore, res)` | Clears the session cookie. Call on logout. |

    ### Errors (`errors.ts`)

    All SDK errors extend `AuthCoreError` (`{ code, message }`):

    - `ConfigurationError` — invalid or missing SDK configuration (including a missing/too-short `sessionSecret`).
    - `DiscoveryError` — the discovery document couldn't be fetched or was malformed.
    - `JWKSDownloadError` — the JWKS endpoint couldn't be fetched, or no key matches a given `kid`.
    - `InvalidTokenError` — signature, expiry, issuer, audience, or nonce check failed.
    - `TokenExchangeError` — the token endpoint returned an error (includes `status` and `responseBody`).
    - `UnauthorizedError` — no valid bearer token or session was found (thrown by middleware / `getUserInfo`).

    ---

    ## 5. What's implemented in v0.1

    SDK initialization, OpenID Connect discovery, authorization URL generation, PKCE,
    state/nonce generation, authorization code exchange, refresh token requests, access/ID
    token verification, automatic JWKS download + caching, the UserInfo endpoint, Express
    middleware, an encrypted session cookie with automatic silent refresh, and an optional
    Passport strategy.

    **Not yet implemented** (planned for later versions per the SDK roadmap):
    framework-specific SDKs (React, Next.js, NestJS, Vue, Angular), a CLI, RP-initiated
    logout URL generation (no such endpoint exists on the server yet), and cross-app/
    cross-tab session synchronization (the session cookie is per-app; refresh dedup is
    only single-flight within one Node process, not across multiple server instances).

    ## 6. Long-term roadmap

    ```
    Local SDK using npm link
            ↓
    Internal testing with AuthCore apps in this repo
            ↓
    Version 1.0
            ↓
    Publish to npm as @authcore/sdk
            ↓
    Framework-specific SDKs: @authcore/express, @authcore/passport,
    @authcore/react, @authcore/nextjs, @authcore/nestjs
    ```
