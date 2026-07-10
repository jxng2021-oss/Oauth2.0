# AuthCore SDKs

AuthCore is an OAuth 2.0 / OpenID Connect identity provider. This document covers **both**
official SDKs for integrating a third-party application with it:

| Package | Repo location | Runtime | Purpose |
|---|---|---|---|
| **`@authcore/sdk`** | `packages/authcore-sdk` | Node.js (server) | Verify tokens, run the redirect-based OAuth 2.0 / PKCE flow, manage an encrypted session cookie, Express middleware, optional Passport strategy. |
| **`@authcore/react`** | `packages/authcore-react` | Browser (React) | Prebuilt, Clerk-style UI components — `<SignIn/>`, `<SignUp/>`, `<UserProfile/>`, `<UserButton/>`, access-control primitives — that call AuthCore directly from the browser, no page redirect required for password/passkey/magic-link sign-in. |

> **Status:** both packages are in active local development inside this monorepo. Neither is
> published to npm yet — consume them as npm workspace packages, or via `npm link` /
> `npm pack` from outside this repo. Everything below is accurate as of the current source in
> this repository; if you're an agent picking this up in a different codebase, treat this file
> as the single source of truth for how to integrate — you should not need to read AuthCore's
> own server source to wire up a client application.

---

## 0. Which SDK do I need?

- Building a traditional server-rendered app (Express, plain Node, or any backend) where the
  browser gets redirected to a hosted login page and comes back with a `code`? **Use
  `@authcore/sdk`.** This is the classic OAuth Authorization Code + PKCE flow.
- Building a React app (Next.js, Vite, CRA, etc.) where you want the sign-in/sign-up form to
  render **inline**, in your own UI, with no redirect to a separate hosted page? **Use
  `@authcore/react`.** It talks to AuthCore's headless auth API directly from the browser and
  hands you back tokens.
- Building a full-stack React app (e.g. Next.js) that needs **both** client-side UI and
  server-side token verification (e.g. protecting API routes / server components)? **Use both**
  — see [§6 Using both SDKs together](#6-using-both-sdks-together).

Both SDKs authenticate against the same AuthCore server and the same registered application —
they are not mutually exclusive.

---

## 1. One-time setup: registering your application in AuthCore

Before writing any code, an application must be registered in the AuthCore developer console
(`authcore-console`, typically running at `http://localhost:3001` in this repo's dev setup, or
whatever `CONSOLE_URL` your AuthCore deployment uses):

1. Sign in to the console → **Applications** → **Create application**.
2. Fill in name, description, logo, and pick a **client type**:
   - `PUBLIC` — no client secret is issued. This is the right choice if you're only using
     `@authcore/react` (the headless API never uses a client secret — see the security note in
     [§4.9](#49-security-notes)).
   - `CONFIDENTIAL` — a client secret is issued. Required if you're using `@authcore/sdk`'s
     server-side Authorization Code flow (`exchangeCodeForTokens` sends the secret).
   - You can use `CONFIDENTIAL` even if you only use `@authcore/react` — the headless API
     simply never asks for the secret. But if you plan to *also* run a server-side OAuth flow
     for the same application, choose `CONFIDENTIAL`.
3. Add **redirect URI(s)** — every URL your app will redirect to/from must be listed here
   *exactly* (scheme + host + port + path). This one field powers three separate things:
   - The classic OAuth `redirect_uri` parameter (`@authcore/sdk`).
   - The dynamic CORS allowlist for the headless auth API (`@authcore/react`) — only requests
     whose `Origin` header matches the **origin** (scheme+host+port) of at least one registered
     redirect URI are allowed to call `/oauth/headless/*` from a browser.
   - Where the browser is sent back to after a social-login or magic-link redirect
     (`@authcore/react`'s `<SignIn/>`).
4. Copy the **Client ID** shown on the application's detail page (labeled "Client ID" — this is
   the public `client_id`, safe to embed in frontend code). If you chose `CONFIDENTIAL`, also
   copy the **Client Secret** (shown once at creation/rotation — store it server-side only,
   never ship it to a browser).
5. (Optional, `@authcore/react` only) On the application's **MFA & Passkeys** page, note that
   MFA is a per-user toggle (users enable it themselves) — there is nothing to configure per
   application for basic sign-in to work.

You now have everything needed to configure either SDK: an **issuer URL** (your AuthCore
server's base URL), a **client ID**, and (if confidential) a **client secret**.

---

## 2. `@authcore/sdk` — server-side / redirect-based OAuth

### 2.1 How it works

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
        │      userinfo_endpoint, jwks_uri,              │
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
        │      signature by matching `kid`, checks       │
        │      exp / iss / aud / nonce                   │
        └───────────────────────────────────────────────┘
                                │
        ┌───────────────────────────────────────────────┐
        │ 4. getUserInfo() → GET /oauth/userinfo         │
        └───────────────────────────────────────────────┘
```

Key design points:

- **You only provide `issuer`, `clientId`, `clientSecret`.** The SDK discovers every other
  endpoint automatically via OpenID Connect discovery, and reuses that result for the lifetime
  of the `AuthCore` instance.
- **You never manage public keys.** The SDK downloads AuthCore's signing key set (JWKS) the
  first time it needs to verify a token, picks the right key by `kid`, and transparently
  re-fetches the set if it encounters an unfamiliar `kid` (e.g. after key rotation).
- **PKCE is mandatory and handled for you.** `getAuthorizationUrl()` generates the code
  verifier/challenge, `state`, and `nonce` — persist them (e.g. in the user's session) between
  the redirect and the callback.
- **Passport support is optional.** The core SDK has no dependency on `passport`. The strategy
  lives in a separate entry point (`@authcore/sdk/passport`).
- **The SDK can manage your app's session cookie for you.** After the callback, hand the token
  set to `establishSession()`, which encrypts it into a cookie. On later requests,
  `requireSession()`/`optionalSession()` decrypt that cookie and, if the access token has
  expired, transparently call the refresh-token grant and re-issue the cookie.

### 2.2 Installing

```bash
npm install @authcore/sdk
# or, from inside this monorepo, add "@authcore/sdk": "*" as a workspace dependency
```

```ts
import { AuthCore } from "@authcore/sdk";
```

### 2.3 Step-by-step: adding AuthCore login to an Express app

**Step 1 — Initialize the client**

```ts
import { AuthCore } from "@authcore/sdk";

const authcore = new AuthCore({
    issuer: process.env.AUTHCORE_ISSUER,             // e.g. http://localhost:4000
    clientId: process.env.AUTHCORE_CLIENT_ID,
    clientSecret: process.env.AUTHCORE_CLIENT_SECRET, // only if your app is CONFIDENTIAL
    redirectUri: process.env.AUTHCORE_REDIRECT_URI,   // e.g. http://localhost:3000/auth/callback
});
```

All four fields also fall back to `AUTHCORE_ISSUER`, `AUTHCORE_CLIENT_ID`,
`AUTHCORE_CLIENT_SECRET`, `AUTHCORE_REDIRECT_URI` environment variables, so `new AuthCore()`
with no arguments works too. The `redirectUri` must be one of the redirect URIs you registered
in §1.

**Step 2 — Start the login flow**

```ts
app.get("/auth/login", async (req, res) => {
    const { url, state, nonce, codeVerifier } = await authcore.getAuthorizationUrl();

    // Persist these in the user's session — you need them again in the callback
    req.session.oauth = { state, nonce, codeVerifier };

    res.redirect(url);
});
```

**Step 3 — Handle the callback and start a session**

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

`sessionSecret` (or `AUTHCORE_SESSION_SECRET`, at least 32 characters) must be set on the
`AuthCore` config for session helpers to work — it's the AES-256-GCM key used to encrypt the
cookie, so tokens are never readable or tamperable by the browser even though the cookie is
also marked `httpOnly`.

**Step 4 — Protect routes (sessions refresh themselves automatically)**

```ts
import { requireSession, optionalSession, destroySession } from "@authcore/sdk/middleware";

app.get("/profile", requireSession(authcore), (req, res) => {
    res.json(req.authcore); // verified access token claims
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

On every request, `requireSession`/`optionalSession` decrypt the session cookie. If the access
token has expired (or is within `sessionRefreshSkewSeconds`, default 30s, of expiring), they
transparently call the refresh-token grant and re-issue the cookie — the request proceeds with
the refreshed claims. If the refresh token is also invalid/expired, the cookie is cleared and
the request is treated as unauthenticated (`requireSession` responds 401; `optionalSession`
leaves `req.authcore` undefined). Concurrent requests racing to refresh the same session are
deduplicated (a single in-flight refresh is shared) — this matters because AuthCore's
refresh-token grant revokes the whole token family if the same refresh token is redeemed twice
("reuse detection").

**Step 5 — Or call the token endpoints directly (no cookie session)**

```ts
const user = await authcore.getUserInfo(tokens.accessToken);
const refreshed = await authcore.refreshTokens(tokens.refreshToken!);
```

**Step 6 — Protect routes by bearer token instead of a session cookie**

Use this for APIs where the caller sends its own access token (e.g. a mobile client, another
service, or a frontend using `@authcore/react` — see §6):

```ts
import { requireAuth, optionalAuth } from "@authcore/sdk/middleware";

app.get("/api/profile", requireAuth(authcore), (req, res) => {
    res.json(req.authcore); // { sub, clientId, scope, role, iat, exp }
});
```

`requireAuth`/`optionalAuth` look for a bearer token in `Authorization: Bearer <token>` first,
falling back to an `authcore_access_token` cookie. Unlike `requireSession`, these do **not**
auto-refresh.

**Step 7 (optional) — Passport strategy**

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

This strategy stores `state`/`nonce`/`codeVerifier` in `req.session`, so `express-session` (or
equivalent) must be configured.

### 2.4 API reference

**`new AuthCore(config)`**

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

**Methods**

| Method | Description |
|---|---|
| `getDiscoveryDocument()` | Fetches (once, cached) `{issuer}/.well-known/openid-configuration`. |
| `getAuthorizationUrl(options?)` | Returns `{ url, state, nonce, codeVerifier }`. Generates PKCE/state/nonce unless you pass your own. |
| `exchangeCodeForTokens({ code, codeVerifier, redirectUri? })` | Exchanges an authorization code for a token set. |
| `refreshTokens(refreshToken)` | Exchanges a refresh token for a new token set. Concurrent calls with the same token are deduplicated. |
| `verifyAccessToken(token)` | Verifies signature (RS256 via JWKS) and expiry; returns `{ sub, clientId, scope, role, iat, exp }`. |
| `verifyIdToken(token, { nonce? })` | Verifies signature, `exp`, `iss`, `aud` (against `clientId`), and optionally `nonce`. |
| `getUserInfo(accessToken)` | Calls the userinfo endpoint with the given bearer token. |
| `createSession(tokens)` | Encrypts a token set into a session cookie value. |
| `readSession(cookieValue)` | Decrypts a session cookie without validating expiry/refreshing. Returns `null` if invalid/tampered. |
| `getValidSession(cookieValue)` | Decrypts, refreshing automatically if expired. Returns `{ payload, refreshed, cookieValue }` or `null`. |

**Express middleware (`@authcore/sdk/middleware`)**

| Export | Description |
|---|---|
| `requireAuth(authcore)` / `optionalAuth(authcore)` | Verify a bearer token (header or `authcore_access_token` cookie). No auto-refresh. |
| `establishSession(authcore, res, tokens)` | Encrypts a token set and sets it as the session cookie. Call once after the callback. |
| `requireSession(authcore)` / `optionalSession(authcore)` | Validate the session cookie, transparently refreshing if expired. |
| `destroySession(authcore, res)` | Clears the session cookie. Call on logout. |

**Errors (`@authcore/sdk`, from `errors.ts`)** — all extend `AuthCoreError` (`{ code, message }`):

- `ConfigurationError` — invalid/missing SDK config (including a missing/short `sessionSecret`).
- `DiscoveryError` — discovery document couldn't be fetched or was malformed.
- `JWKSDownloadError` — JWKS endpoint unreachable, or no key matches a given `kid`.
- `InvalidTokenError` — signature, expiry, issuer, audience, or nonce check failed.
- `TokenExchangeError` — the token endpoint returned an error (`status` + `responseBody`).
- `UnauthorizedError` — no valid bearer token or session found.

### 2.5 What's implemented / not implemented

Implemented: SDK init, discovery, authorization URL generation, PKCE, state/nonce, code
exchange, refresh, access/ID token verification, JWKS download+cache, UserInfo, Express
middleware, encrypted session cookie with silent refresh, optional Passport strategy.

Not implemented: framework-specific server SDKs beyond Express/Passport, a CLI, RP-initiated
logout URL generation (no such endpoint on the server), cross-instance session sync (refresh
dedup is single-flight per Node process only).

---

## 3. `@authcore/react` — inline UI components (headless auth)

### 3.1 How it's different from `@authcore/sdk`

`@authcore/react` does **not** redirect the browser to a hosted AuthCore login page for
password/passkey/magic-link sign-in. Instead its components call a dedicated **headless auth
API** on the AuthCore server (`/oauth/headless/*`) directly from the browser via `fetch`,
scoped to your application's `client_id`, and receive back an OAuth token set (access/id/refresh)
that the SDK manages for you. Social login (Google/GitHub) is the one exception — that's still
a full-page redirect (to Google/GitHub themselves, then back to your app), since a third-party
identity provider's own login page can't be embedded inline.

```
Your React app
  │
  │ <AuthCoreProvider config={{ issuer, clientId }}>
  ▼
On mount: tries to resume a session from a refresh token cached in localStorage
  │
  ├─ <SignIn/>            → POST /oauth/headless/login (email/password)
  │                           → mfaRequired? → passkey-or-TOTP step
  │                        → passkey (WebAuthn ceremony) → /oauth/headless/passkey/login/*
  │                        → magic link → /oauth/headless/magic-link/request + /verify
  │                        → social → full-page redirect to /oauth/headless/social/:provider/start
  │
  ├─ <SignUp/>             → /oauth/headless/signup/start (+ custom fields) → email code → /verify
  │
  ├─ <UserProfile/>        → Bearer-token calls to /oauth/headless/me/* (profile, password,
  │                           MFA, passkeys, sessions)
  │
  └─ <UserButton/>, <SignedIn/>, <SignedOut/>, <Protect/>, <UserAvatar/>, <SignOutButton/>,
     <AuthCoreLoading/>, <SignInButton/>, <SignUpButton/>
```

Because there's no page redirect for the core flows, **your AuthCore server must allow
cross-origin requests from your app's origin** — this is handled automatically as long as your
app's URL (or at least its origin) is registered as a redirect URI on the application (§1.3);
the server dynamically allows any origin that matches a registered redirect URI.

### 3.2 Installing

```bash
npm install @authcore/react
```

Peer dependencies: `react >=18`, `react-dom >=18`. (It also depends on `@simplewebauthn/browser`
internally for the passkey components — no extra install needed for that.)

### 3.3 Setup — wrap your app in `AuthCoreProvider`

```tsx
import { AuthCoreProvider } from "@authcore/react";

export default function App({ children }) {
    return (
        <AuthCoreProvider config={{ issuer: "https://auth.example.com", clientId: "YOUR_CLIENT_ID" }}>
            {children}
        </AuthCoreProvider>
    );
}
```

`config` is `{ issuer: string; clientId: string }` — **no client secret**. `clientId` is the
public Client ID from §1.4. This is safe to embed in client-side bundles; the headless API
never asks for (or accepts) a client secret, regardless of whether the application is
registered as `PUBLIC` or `CONFIDENTIAL` in the console (see the security note in §3.9).

On mount, the provider tries to resume a session from a refresh token cached in
`localStorage` under `authcore:<clientId>:refresh_token`. Until that resolves, `status` is
`"loading"` — wrap slow-rendering UI in `<AuthCoreLoading/>` if you want an explicit spinner
during this window.

### 3.4 Hooks

```tsx
import { useAuth, useUser, useAuthCore } from "@authcore/react";

const { status, isLoaded, isSignedIn, signOut } = useAuth();
// status: "loading" | "signed-in" | "signed-out"

const { isLoaded, user, refreshUser } = useUser();
// user: { id, email, username, givenName, familyName, picture, emailVerified, role } | null
// role is "USER" | "ADMIN" — the only real role concept AuthCore has today (no
// permissions/organization-role system yet).

const authCore = useAuthCore();
// Escape hatch exposing the full context: { status, user, config, signOut, refreshUser,
// _setTokens, _authFetch }. _authFetch(path, init) makes an authenticated request to the
// AuthCore server (Bearer token attached, auto-refreshes once on a 401) — use this to build
// custom components against endpoints not wrapped by <UserProfile/>.
```

### 3.5 `<SignIn/>`

A complete, multi-step sign-in form: password, passkey, social providers, and magic links.

```tsx
import { SignIn } from "@authcore/react";

<SignIn
    onSignInComplete={() => router.push("/dashboard")}
    redirectUri="https://yourapp.com/sign-in"   // defaults to the current URL (minus query string)
    socialProviders={["google", "github"]}       // default: both
    showPasskey={true}
    showMagicLink={true}
/>
```

| Prop | Type | Default | Description |
|---|---|---|---|
| `onSignInComplete` | `() => void` | — | Called once tokens are installed and the user is signed in. |
| `redirectUri` | `string` | current URL | Where social login / magic links send the browser back to. **Must be a registered redirect URI** (§1.3). `<SignIn/>` should be mounted on this page so it can pick up the `social_code`/`magic_link_token` query param on return. |
| `socialProviders` | `("google" \| "github")[]` | `["google", "github"]` | Which social buttons to show. Requires `GOOGLE_CLIENT_ID`/`GITHUB_CLIENT_ID` (etc.) configured on the AuthCore server — if unset, that provider's button will error when clicked. |
| `showPasskey` | `boolean` | `true` | Show the standalone "Sign in with a passkey" button (usernameless). |
| `showMagicLink` | `boolean` | `true` | Show "Email me a sign-in link". |

Internal step flow: `credentials` → (if the account has MFA enabled) `mfa-passkey` (if a
passkey is registered — **passkey overrides the TOTP step entirely**) or `mfa-totp` (6-digit
code, with a manual "use a code instead" fallback always available even when a passkey exists)
→ complete. `magic-link-sent` and a `resolving-redirect` step (for the initial mount, checking
the URL for a pending social/magic-link callback) round out the state machine.

### 3.6 `<SignUp/>`

```tsx
import { SignUp } from "@authcore/react";

<SignUp
    onSignUpComplete={() => router.push("/onboarding")}
    customFields={[
        { name: "companyName", label: "Company name", required: true },
        { name: "role", label: "Your role", type: "text" },
    ]}
/>
```

| Prop | Type | Default |
|---|---|---|
| `onSignUpComplete` | `() => void` | — |
| `customFields` | `{ name: string; label: string; type?: "text"\|"email"\|"tel"\|"number"; required?: boolean }[]` | `[]` |

Custom field values are stored as JSON in the new user's `metadata` column (not returned by
`/oauth/userinfo` today — read them via `_authFetch("/oauth/headless/me")`, which returns the
full sanitized user row including `metadata`, if you extend the response — see §3.9 for the
one caveat here). Flow: form → 6-digit email verification code → account created, tokens
issued.

### 3.7 `<UserProfile/>`

```tsx
import { UserProfile } from "@authcore/react";

<UserProfile />
```

A full multi-tab account settings page, backed entirely by Bearer-token calls to
`/oauth/headless/me/*` (see §4 for the full endpoint list):

- **Profile** — first/last name (editable), email/verification status, username, and a
  read-only "linked accounts" summary (Google/GitHub connected or not).
- **Password** — change password (current + new).
- **Security** — enable/disable TOTP MFA (QR code + backup codes), and add/remove passkeys.
- **Sessions** — lists this application's active refresh tokens (one per signed-in
  device/browser) with a revoke action per row. Note: this is **not** the same as AuthCore
  dashboard sessions (`UserSession` model) — those only exist for AuthCore's own
  accounts/console apps. A third-party app's "sessions" are its own issued refresh tokens.

No props beyond `className` today — it's self-contained. Usually rendered inside a route/modal
you control, or via `<UserButton/>`'s built-in "Manage account" modal (§3.8).

### 3.8 `<UserButton/>`

```tsx
import { UserButton } from "@authcore/react";

<UserButton size={32} onSignOut={() => router.push("/")} />
```

A small avatar trigger (not a full profile — that's `<UserProfile/>`) that opens a compact
dropdown ("Manage account" / "Sign out"). By default, "Manage account" opens `<UserProfile/>`
in a built-in modal; pass `onManageAccount` to navigate to your own page instead.

| Prop | Type | Default |
|---|---|---|
| `onManageAccount` | `() => void` | opens `<UserProfile/>` in a modal |
| `onSignOut` | `() => void` | — |
| `size` | `number` (px) | `32` |

### 3.9 Everything else

```tsx
import {
    AuthCoreLoading, SignedIn, SignedOut, Protect, UserAvatar, SignOutButton,
    SignInButton, SignUpButton, Modal,
} from "@authcore/react";

<AuthCoreLoading><Spinner /></AuthCoreLoading>
// Renders children only while the initial session check is in flight.

<SignedIn><Dashboard /></SignedIn>
<SignedOut><MarketingHomepage /></SignedOut>
// Render children only in that auth state (nothing while loading).

<Protect role="ADMIN" fallback={<p>Admins only</p>}>
    <AdminPanel />
</Protect>
// role?: "USER" | "ADMIN" — the only real role AuthCore has today. condition?: (user) => boolean
// is an escape hatch for ad-hoc checks (e.g. `(u) => u.emailVerified`). No permissions/org-role
// support yet — extending this is additive once that backend feature exists, not a rewrite.

<UserAvatar size={40} />
// Renders the signed-in user's picture, or initials if none.

<SignOutButton onSignOut={() => router.push("/")}>Log out</SignOutButton>

<SignInButton mode="modal" signInProps={{ showMagicLink: false }}>Sign in</SignInButton>
<SignInButton mode="redirect" redirectTo="/sign-in">Sign in</SignInButton>
<SignUpButton mode="modal">Create account</SignUpButton>
// mode="modal" (default) opens a built-in <Modal> containing <SignIn/>/<SignUp/>.
// mode="redirect" navigates to redirectTo instead (your own dedicated page, which should
// itself render <SignIn/>/<SignUp/>).

<Modal onClose={() => setOpen(false)}><YourOwnContent /></Modal>
// The same minimal, dependency-free overlay UserButton/SignInButton/SignUpButton use
// internally — exported in case you want to build custom flows with the same look.
```

None of these components ship any CSS/theming system — they render plain HTML elements with
no default styling beyond what's structurally necessary (e.g. `<UserAvatar/>`'s circle). Style
them with your own CSS (global styles targeting the elements, or wrap/replace with your own
markup using the hooks directly).

**Security notes:**

- Refresh tokens are persisted in `localStorage` (access tokens stay in memory only). This is
  the simplest working approach for a first integration, but it means a successful XSS attack
  against your app can steal the refresh token. For production-hardened apps, consider a
  backend-for-frontend proxy that keeps the refresh token server-side in an `httpOnly` cookie
  instead — `@authcore/react` doesn't do this for you today.
- The headless API's client resolution (`X-AuthCore-Client-Id` header) never checks or requires
  a client secret, regardless of the application's configured `clientType`. Isolation between
  applications is enforced by (a) CORS — only origins matching one of *that* application's own
  registered redirect URIs are accepted, checked twice (once in a general allowlist across all
  applications, once again per-resolved-client) — and (b) every issued token is scoped to that
  one application's `client_id`/`scope`, so a token from app A is meaningless against app B's
  resources. There is no bearer-token-stealing protection beyond standard JWT/HTTPS hygiene.

---

## 4. Headless auth API reference (`/oauth/headless/*`)

Useful if you're debugging `@authcore/react`, writing an integration in a language/framework
it doesn't cover, or building your own UI against the same API. All requests/responses are
JSON. All routes are mounted under `{issuer}/oauth/headless`.

**Client identification header** — every route except the ones marked "client-agnostic" below
requires:
```
X-AuthCore-Client-Id: <your public client_id>
```
This is a plain fetch header, not a bearer token — anyone can read it, and that's fine; it only
identifies *which application* is calling, it doesn't authenticate anything by itself. Actual
authentication is per-endpoint (password, passkey assertion, TOTP code, etc).

| Method & Path | Client ID needed? | Auth | Body / Query | Response |
|---|---|---|---|---|
| `POST /login` | header | — | `{ email, password }` | `{ accessToken, idToken, refreshToken, expiresIn }` **or** `{ mfaRequired: true, userId, hasPasskey }` |
| `POST /mfa/verify` | no (encoded server-side) | — | `{ userId, totpCode }` | token set |
| `POST /passkey/login/options` | no | — | — | `{ options, stateId }` (pass `options` to `@simplewebauthn/browser`'s `startAuthentication`) |
| `POST /passkey/login/verify` | header | — | `{ stateId, response }` (the WebAuthn assertion) | token set |
| `POST /signup/start` | no | — | `{ email, password, username, givenName?, familyName?, metadata? }` | `{ message }` (emails a 6-digit code) |
| `POST /signup/verify` | header | — | `{ email, code }` | token set (201) |
| `POST /magic-link/request` | header | — | `{ email, redirectUri }` (must be a registered redirect URI) | `{ message }` (always 200, no email enumeration) |
| `POST /magic-link/verify` | no | — | `{ token }` (from the emailed link's `magic_link_token` query param) | token set |
| `POST /refresh` | no (derived from token) | — | `{ refreshToken }` | token set |
| `GET /social/:provider/start` | **query param** `client_id` (+ `redirect_uri`) | — | — | 302 redirect to Google/GitHub |
| `POST /social/exchange` | no | — | `{ code }` (the `social_code` query param on your redirect page) | token set |
| `GET /me` | — | Bearer | — | sanitized user object |
| `PUT /me` | — | Bearer | `{ givenName?, familyName?, picture? }` | updated user object |
| `POST /me/change-password` | — | Bearer | `{ currentPassword, newPassword }` | `{ message }` |
| `GET /me/mfa/status` | — | Bearer | — | `{ mfaEnabled, ... }` |
| `POST /me/mfa/setup` | — | Bearer | — | `{ qrCode, secret }` |
| `POST /me/mfa/enable` | — | Bearer | `{ totpCode }` | `{ backupCodes: string[] }` |
| `POST /me/mfa/disable` | — | Bearer | `{ totpCode }` | `{ message }` |
| `POST /me/mfa/verify-backup` | — | Bearer | `{ code }` | — |
| `GET /me/passkeys` | — | Bearer | — | `{ id, name, deviceType, backedUp, createdAt, lastUsedAt }[]` |
| `POST /me/passkeys/register/options` | — | Bearer | — | WebAuthn registration options |
| `POST /me/passkeys/register/verify` | — | Bearer | `{ response, name? }` | created passkey summary |
| `DELETE /me/passkeys/:id` | — | Bearer | — | `{ message }` |
| `GET /me/sessions` | — | Bearer | — | `{ id, createdAt, expiresAt }[]` (this app's active refresh tokens) |
| `DELETE /me/sessions/:id` | — | Bearer | — | `{ message }` |

"Bearer" auth = `Authorization: Bearer <accessToken>` header, where `accessToken` came from any
of the token-issuing endpoints above. Token sets always look like:

```json
{ "accessToken": "...", "idToken": "...", "refreshToken": "...", "expiresIn": 900 }
```

CORS: dynamically allowed per-request based on registered redirect URIs (see §1.3 and the
security note in §3.9) — there's no static allowlist to configure.

---

## 5. Environment variables the AuthCore *server* needs (context for debugging)

You don't set these — they belong to the AuthCore deployment you're integrating with — but
knowing they exist helps diagnose integration failures that aren't your app's fault:

| Var | Affects |
|---|---|
| `AUTH_SERVER_URL` | Your `issuer` value must match this. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | Required for the `google` social provider in `<SignIn/>` and for `@authcore/sdk` apps using AuthCore's own Google button. If unset on the server, Google sign-in fails with `google_oauth_not_configured` regardless of your app's own config. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_REDIRECT_URI` | Same, for GitHub. |
| `PASSKEY_RP_ID` / `PASSKEY_RP_NAME` | WebAuthn relying party config. `PASSKEY_RP_ID` must be a domain your app's origin can satisfy (an exact match, or your origin's parent domain) — if your app's origin doesn't match, passkey registration/login will fail in the browser with a WebAuthn `SecurityError`, not a clean AuthCore error. Defaults to the auth server's own hostname (works for local dev where everything is `localhost`). |
| `SMTP_*` | Must be configured for signup verification codes and magic-link emails to actually send — in local dev this typically points at a MailHog-style catcher, not a real inbox. |

---

## 6. Using both SDKs together

A common shape for a full-stack React app (e.g. Next.js) that needs both an inline sign-in UI
and server-side route protection:

1. Register **one** application in AuthCore (§1) — use the same `client_id` for both SDKs.
2. Client components: wrap your app in `<AuthCoreProvider config={{ issuer, clientId }}>` from
   `@authcore/react`, and use `<SignIn/>`, `<UserButton/>`, etc.
3. Server (API routes / server components / middleware): use `@authcore/sdk`'s `AuthCore`
   instance with `requireAuth(authcore)` (bearer-token variant, **not** `requireSession` — you
   have no session cookie in this setup, since `@authcore/react` manages its own tokens
   client-side) to verify the access token the client sends. The client should attach
   `Authorization: Bearer <accessToken>` (available via `useAuthCore()._authFetch`, or read the
   token directly if you need it for a non-AuthCore API call — there's no public getter for the
   raw token today; use `_authFetch` for calls back to AuthCore itself, and store the access
   token yourself in memory if your own backend needs it too).
4. If your application is `CONFIDENTIAL`, keep the client secret server-side only (used by
   `@authcore/sdk` if you also run a server-side redirect flow for e.g. server-to-server calls);
   never reference it from `@authcore/react`/client code.

---

## 7. Troubleshooting

| Symptom | Likely cause |
|---|---|
| `<SignIn/>`'s social button does nothing / errors | The provider's `*_CLIENT_ID`/`*_CLIENT_SECRET`/`*_REDIRECT_URI` isn't configured on the AuthCore **server** (§5) — this isn't something your app config can fix. |
| Passkey register/login throws a `SecurityError` in the browser console | Your app's origin doesn't satisfy the server's `PASSKEY_RP_ID` (§5). Also confirm you're on `https://` or `localhost` — WebAuthn requires a secure context. |
| `fetch` to `/oauth/headless/*` fails with a CORS error | Your app's exact origin (scheme+host+port) isn't covered by any registered redirect URI on the application (§1.3). Registering `https://app.com/sign-in` covers the *origin* `https://app.com`, not a different port/subdomain. |
| `origin_not_allowed` (403) from the server | Same as above, but caught server-side after resolving your `client_id` — you passed a valid `client_id` for a *different* application than the one whose redirect URIs match your origin. |
| Magic link / social redirect comes back but `<SignIn/>` does nothing | `<SignIn/>` must be mounted on the exact `redirectUri` you passed in — it reads `social_code`/`magic_link_token` from `window.location.search` on mount. |
| MFA step shows the 6-digit code screen instead of "use your passkey" | The account has TOTP MFA enabled but no passkey registered yet — passkey only overrides the TOTP step once at least one passkey exists on that account. |
| `<UserProfile/>`'s Sessions tab is empty even though the user is signed in on multiple devices | Expected if those other sign-ins used a *different* application's `client_id` — sessions are scoped per application, not per AuthCore account. |
