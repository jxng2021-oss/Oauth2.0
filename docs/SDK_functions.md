# `@authcore/sdk` Function Reference

Complete inventory of every function/class exported by `@authcore/sdk` (package location:
`packages/authcore-sdk`), organized by import path. For the step-by-step integration walkthrough
(registering an application, wiring up an Express app end to end, troubleshooting), see
[`SDK.md`](./SDK.md) — this file is a flat reference: what's exported, what it does, how to call
it.

> **Status:** accurate as of the current source in this repository. If you're an agent picking
> this up in a different codebase, treat this file as ground truth for the SDK's surface area —
> you shouldn't need to read the SDK's own source to use it correctly.

---

## Import paths

| Path | What's there | Express required? |
|---|---|---|
| `@authcore/sdk` | `AuthCore` client class, errors, session helper functions, `verifyWebhookSignature`, types | No |
| `@authcore/sdk/middleware` | Express middleware (session/auth, scope/permission/role guards, logout, webhook verification, error handler) | Yes (peer dep) |
| `@authcore/sdk/passport` | `AuthCoreStrategy` (Passport-compatible, duck-typed — no hard `passport` dependency) | No (Passport itself is your dependency, not the SDK's) |

---

## 1. `AuthCore` (root)

The main client. Instantiate once and share the instance across your app.

```ts
import { AuthCore } from "@authcore/sdk";

const authcore = new AuthCore({
    issuer: process.env.AUTHCORE_ISSUER,
    clientId: process.env.AUTHCORE_CLIENT_ID,
    clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
    redirectUri: process.env.AUTHCORE_REDIRECT_URI,
});
```

### Constructor config (`AuthCoreConfig`)

| Option | Required | Env var fallback | Default |
|---|---|---|---|
| `issuer` | yes | `AUTHCORE_ISSUER` | — |
| `clientId` | yes | `AUTHCORE_CLIENT_ID` | — |
| `clientSecret` | no | `AUTHCORE_CLIENT_SECRET` | — |
| `redirectUri` | no | `AUTHCORE_REDIRECT_URI` | — |
| `scope` | no | `AUTHCORE_SCOPE` | `"openid profile email"` |
| `jwksCacheMaxAgeMs` | no | — | `3600000` (1 hour) |
| `sessionSecret` | only if using session helpers | `AUTHCORE_SESSION_SECRET` | — (min 32 chars) |
| `sessionCookieName` | no | — | `"authcore_session"` |
| `sessionRefreshSkewSeconds` | no | — | `30` |
| `sessionMaxAgeSeconds` | no | — | `604800` (7 days) |
| `fetch` | no | — | global `fetch` |

### Methods

| Method | Description |
|---|---|
| `getDiscoveryDocument()` | Fetches (once, cached) `{issuer}/.well-known/openid-configuration`. |
| `getAuthorizationUrl(options?)` | Returns `{ url, state, nonce, codeVerifier }`. Generates PKCE/state/nonce unless you pass your own. |
| `exchangeCodeForTokens({ code, codeVerifier, redirectUri? })` | Exchanges an authorization code for a token set. |
| `refreshTokens(refreshToken)` | Exchanges a refresh token for a new token set. Concurrent calls with the same token are deduplicated (10s grace cache), so parallel requests don't trigger reuse-detection. |
| `verifyAccessToken(token)` | Verifies signature (RS256 via JWKS) and expiry; returns `AccessTokenClaims` (`{ sub, clientId, scope, role, iat, exp }`). |
| `verifyIdToken(token, { nonce? })` | Verifies signature, `exp`, `iss`, `aud` (against `clientId`), and optionally `nonce`. |
| `getUserInfo(accessToken)` | Calls the `/oauth/userinfo` endpoint with the given bearer token. |
| `getEffectiveAccess(accessToken)` | **New.** Resolves the token's subject's roles/permissions per your application's Roles & Permissions / Groups configuration (console → Identity). Returns `EffectiveAccess` (`{ roles: string[], permissions: string[] }`). Calls `GET {issuer}/oauth/effective-access`. Prefer `requirePermission`/`requireRole` middleware over calling this directly in route handlers. |
| `revokeSession(session)` | **New.** Revokes a token set server-side (RFC 7009) — call this on logout, not just `destroySession()`, which only clears the cookie and leaves the refresh token replayable. Prefers revoking the refresh token (kills the whole token family); falls back to the access token if there's no refresh token. Takes `Pick<SessionPayload, "accessToken" \| "refreshToken">`. |
| `createSession(tokens)` | Encrypts a token set into a session cookie value. |
| `readSession(cookieValue)` | Decrypts a session cookie without validating expiry/refreshing. Returns `null` if invalid/tampered. |
| `getValidSession(cookieValue)` | Decrypts, refreshing automatically if expired (within `sessionRefreshSkewSeconds`). Returns `{ payload, refreshed, cookieValue }` or `null`. |
| `getSessionCookieName()` | Returns the configured session cookie name. |

---

## 2. Errors (root, `@authcore/sdk`)

All extend `AuthCoreError` (`{ code: string, message: string }`). Also re-exported from
`@authcore/sdk/middleware` so you don't need a second import just to do `instanceof` checks in
your own error handling.

| Error | `code` | Thrown by |
|---|---|---|
| `ConfigurationError` | `configuration_error` | Invalid/missing SDK config (including a missing/short `sessionSecret`). |
| `DiscoveryError` | `discovery_error` | Discovery document couldn't be fetched or was malformed. |
| `JWKSDownloadError` | `jwks_download_error` | JWKS endpoint unreachable, or no key matches a given `kid`. |
| `InvalidTokenError` | `invalid_token` | Signature, expiry, issuer, audience, or nonce check failed. Also thrown by a failed `getEffectiveAccess()` call. |
| `TokenExchangeError` | `token_exchange_error` | The token or revocation endpoint returned an error. Carries `status` + `responseBody`. |
| `UnauthorizedError` | `unauthorized` | No valid bearer token or session found. |
| `InsufficientScopeError` | `insufficient_scope` | **New.** Authenticated, but missing a required scope/permission/role (`requireScope`, `requirePermission`, `requireRole`). |
| `WebhookVerificationError` | `invalid_webhook_signature` | **New.** A webhook's signature is missing, malformed, or doesn't match (`verifyWebhook`). |

---

## 3. `verifyWebhookSignature` (root)

```ts
import { verifyWebhookSignature } from "@authcore/sdk";

const ok = verifyWebhookSignature(rawBody, req.headers["x-webhook-signature"], secret);
```

**New.** Verifies AuthCore's `X-Webhook-Signature` header — HMAC-SHA256 over the *raw* request
body, hex-encoded, matching how AuthCore itself signs webhook deliveries. `payload` must be the
raw, unparsed body (`string | Buffer`); re-serialized JSON won't match. Use this directly if
you're not on Express; otherwise prefer the `verifyWebhook()` Express middleware below.

---

## 4. Types (root, type-only exports)

`AuthCoreConfig`, `ResolvedConfig`, `DiscoveryDocument`, `PKCEPair`, `AuthorizationUrlOptions`,
`AuthorizationUrlResult`, `TokenSet`, `AccessTokenClaims`, `IdTokenClaims`, `UserInfo`,
`SessionPayload`, `SessionResult`, `CookieOptions`, and (**new**) `EffectiveAccess`:

```ts
export interface EffectiveAccess {
    roles: string[];
    permissions: string[];
}
```

---

## 5. Express middleware (`@authcore/sdk/middleware`)

Attaches to `req`: `req.authcore?: AccessTokenClaims`, `req.authcoreSession?: SessionPayload`,
and (new) `req.authcoreEffectiveAccess?: EffectiveAccess`.

### 5.1 Authentication — `requireAuth` / `optionalAuth`

**There is only one pair of auth-checking middleware.** Earlier revisions of this SDK split
bearer-token checking (`requireAuth`/`optionalAuth`) from session-cookie checking
(`requireSession`/`optionalSession`) as two separate exports — that split has been removed.
`requireAuth`/`optionalAuth` now check *both* mechanisms on every request:

1. `Authorization: Bearer <token>` header, or a plain `authcore_access_token` cookie — verified
   as-is, no refresh.
2. If neither of those is present: the encrypted `authcore_session` cookie set by
   `establishSession()` — decrypted, verified, and transparently refreshed (re-issuing the
   cookie on the response) if the access token inside it is expired or near-expiry.

Whichever matches first wins.

| Export | Description |
|---|---|
| `requireAuth(authcore)` (alias: `auth(authcore)`) | Runs the check above; 401s (`UnauthorizedError`) if nothing matches. Attaches `req.authcore` (claims) always; attaches `req.authcoreSession` (full token set) only when the match came from the session cookie — a raw bearer request leaves it `undefined`. |
| `optionalAuth(authcore)` | Same resolution, but never rejects the request — check `req.authcore` yourself. |
| `establishSession(authcore, res, tokens)` | Encrypts a token set and sets it as the session cookie. Call once, right after `exchangeCodeForTokens()`. |
| `destroySession(authcore, res)` | Clears the session cookie only — does **not** revoke tokens server-side. Prefer `logout()` below. |

```ts
import { requireAuth } from "@authcore/sdk/middleware";

// Works whether the caller sent an Authorization header, a raw access-token cookie, or is a
// browser carrying the authcore_session cookie from a normal login flow — no need to know or
// care which, in the route itself.
app.get("/profile", requireAuth(authcore), (req, res) => {
    res.json(req.authcore);
});
```

**Testing note:** if you're testing a route by typing its URL into a browser, you're exercising
the session-cookie path — you need to have actually logged in first (so the browser is holding
an `authcore_session` cookie) via a real `/login` → AuthCore hosted login → `/callback` →
`establishSession()` round trip. If you're testing with curl/Postman/a script, you're exercising
the bearer path — attach `-H "Authorization: Bearer <token>"` with a token obtained from
`exchangeCodeForTokens()`. `requireAuth` does not have separate "modes" to choose between; both
paths are always live at once, and which one a given request hits depends only on what that
request actually sent.

### 5.2 `requireScope(authcore, ...scopes)` — **new**

Checks `req.authcore.scope` (space-separated OAuth scopes on the access token). Must run
**after** `requireAuth`/`optionalAuth`.

```ts
import { requireAuth, requireScope } from "@authcore/sdk/middleware";

app.post(
    "/admin/settings",
    requireAuth(authcore),
    requireScope(authcore, "admin"),
    (req, res) => {
        // req.authcore.scope is guaranteed to include "admin"
    }
);
```

Throws `InsufficientScopeError` (→ 403 via `authcoreErrorHandler`) listing the missing scope(s)
if `req.authcore` is missing entirely, throws `UnauthorizedError` (→ 401) instead.

### 5.3 `requirePermission(authcore, ...permissions)` / `requireRole(authcore, ...roles)` — **new**

Resolve the signed-in user's Roles/Permissions/Groups as configured in the AuthCore console
(Identity → Roles & Permissions / Groups) and gate the route on them. Must run after
`requireAuth` (it needs a live token — bearer or session-cookie-derived — to call
`getEffectiveAccess()` with).

```ts
import { requireAuth, requirePermission, requireRole } from "@authcore/sdk/middleware";

// requirePermission: needs ALL listed permission keys
app.post(
    "/billing/refund",
    requireAuth(authcore),
    requirePermission(authcore, "billing.refund"),
    handler
);

// requireRole: needs ANY of the listed role names
app.get(
    "/admin",
    requireAuth(authcore),
    requireRole(authcore, "admin", "owner"),
    handler
);
```

Stacking both on the same route (or calling either twice) only calls `getEffectiveAccess()`
once — the result is cached on `req.authcoreEffectiveAccess` for the lifetime of the request.
Throws `InsufficientScopeError` (→ 403) on failure, `UnauthorizedError` (→ 401) if there's no
token to resolve against.

### 5.4 `logout(authcore, res, session)` — **new**

```ts
import { requireAuth, logout } from "@authcore/sdk/middleware";

app.post("/logout", requireAuth(authcore), async (req, res) => {
    await logout(authcore, res, req.authcoreSession);
    res.redirect("/");
});
```

Revokes the session's tokens (RFC 7009, via `authcore.revokeSession()`) and then clears the
session cookie (`destroySession()`). Pass `req.authcoreSession` — if it's `null`/`undefined`
(no active session), this just clears the cookie. A revocation failure (e.g. the token was
already expired/revoked) is logged to `console.error` but doesn't throw — the cookie is always
cleared so the user is locally logged out either way.

### 5.5 `verifyWebhook(secret)` — **new**

```ts
import express from "express";
import { verifyWebhook } from "@authcore/sdk/middleware";

app.post(
    "/webhooks/authcore",
    express.raw({ type: "application/json" }),   // MUST run first — see below
    verifyWebhook(process.env.AUTHCORE_WEBHOOK_SECRET!),
    (req, res) => {
        console.log(req.body); // verified, parsed JSON payload
        res.sendStatus(200);
    }
);
```

Reads the `X-Webhook-Signature` header and verifies it against the raw request body via
`verifyWebhookSignature()`. **Requires a raw body parser mounted before it** — `express.json()`
alone won't work, because signature verification needs the exact bytes AuthCore signed, and a
parsed-then-re-serialized body isn't guaranteed to match byte-for-byte (key order, whitespace).
On success, replaces `req.body` with the parsed JSON object. Throws `WebhookVerificationError`
(→ 400) if the signature header or raw body is missing, the signature doesn't match, or the body
isn't valid JSON after verification.

### 5.6 `authcoreErrorHandler()` — **new**

```ts
import { authcoreErrorHandler } from "@authcore/sdk/middleware";

// Mount once, after all your routes.
app.use(authcoreErrorHandler());
```

Express error-handling middleware (4-arg signature). Catches any error that's an instance of
this SDK's `AuthCoreError` and responds with `{ error: <code>, message: <message> }` at the
appropriate status:

| Error code | Status |
|---|---|
| `unauthorized` | 401 |
| `invalid_token` | 401 |
| `insufficient_scope` | 403 |
| `invalid_webhook_signature` | 400 |
| `configuration_error` | 500 |
| `discovery_error` | 502 |
| `jwks_download_error` | 502 |
| `token_exchange_error` | its own `.status`, or 502 |

Errors that are **not** instances of `AuthCoreError` are passed through untouched via
`next(err)` to your own error-handling middleware.

---

## 6. Passport strategy (`@authcore/sdk/passport`)

Only needed if your app already uses Passport — it's not a dependency of the core SDK (it
implements Passport's duck-typed strategy contract directly, so installing `passport` isn't
required unless you use this).

```ts
import passport from "passport";
import { AuthCoreStrategy } from "@authcore/sdk/passport";

passport.use(new AuthCoreStrategy(
    authcore,
    { redirectUri: "https://myapp.com/auth/callback", scope: "openid profile email" },
    (accessToken, refreshToken, idTokenClaims, userInfo, done) => {
        done(null, userInfo);
    }
));
```

Stores PKCE `state`/`nonce`/`codeVerifier` in `req.session`, so `express-session` (or
equivalent) must be configured in the consuming app.

---

## 7. Server endpoint this SDK depends on

`getEffectiveAccess()` / `requirePermission()` / `requireRole()` call a resource-server endpoint
that didn't exist before this SDK surface was added:

```
GET {issuer}/oauth/effective-access
Authorization: Bearer <access_token>

200 OK
{ "roles": ["editor"], "permissions": ["billing.refund", "reports.view"] }
```

Authenticated the same way as `/oauth/userinfo` (bearer access token, via
`oauth-auth.middleware.ts`). Resolves the application from the token's `clientId` claim, then
returns that application's Identity-resolved effective access for the token's `sub`. Backed by
`packages/server/src/identity/identity-resolution.service.ts` — the same function the console's
per-user "Effective Access" view uses.

---

## 8. What's implemented / not implemented

**Implemented:** SDK init, discovery, authorization URL generation, PKCE, state/nonce, code
exchange, refresh (with reuse-detection-safe dedup), access/ID token verification, JWKS
download+cache, UserInfo, effective-access (roles/permissions) resolution, token revocation,
encrypted session cookie with silent refresh, Express middleware (auth, session, scope,
permission, role, logout, webhook verification, error handling), optional Passport strategy.

**Not implemented:** framework-specific server SDKs beyond Express/Passport, a CLI, RP-initiated
logout URL generation (no such endpoint on the server), cross-instance session/refresh-dedup
sync (single-flight per Node process only), a `requireApiKey` middleware for the API Keys
feature, and a helper for stashing PKCE `state`/`nonce`/`codeVerifier` outside the Passport
strategy (raw middleware consumers currently manage that storage themselves).
