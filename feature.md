# AuthCore — Complete Technical Specification

This document is a full reverse-engineered specification of the AuthCore monorepo, covering every backend module, every frontend application, the client SDK, the database schema, and every request flow. It is built from a full source read of every file in `apps/*`, `packages/server/src`, `packages/server/prisma`, and `packages/authcore-sdk/src`.

---

# PART 1 — PROJECT OVERVIEW

## What this application is

**AuthCore** is a self-hosted, multi-tenant **OAuth 2.0 / OpenID Connect (OIDC) identity provider** ("Auth-as-a-Service", architecturally similar to Auth0/Clerk/WorkOS). A single backend (`packages/server`) issues and manages identities, sessions, and OAuth tokens for:

1. **End users** of third-party applications that integrate with AuthCore as their login provider (via the redirect-based Authorization Code + PKCE flow).
2. **Developers** who register and configure those third-party "OAuth Clients" through a self-service console.
3. **Platform staff** who administer the whole system (users, applications, workspaces, security) through an internal admin panel.

The monorepo is a **workspace of 5 Next.js frontends + 1 Express/Prisma backend + 1 published SDK package**, all sharing one Postgres database and one Redis instance.

## Architecture

```
                        ┌─────────────────────────────┐
                        │   packages/server (Express)  │
                        │  Postgres (Prisma) + Redis    │
                        └───────────────┬───────────────┘
        ┌───────────┬───────────┬───────┼───────────┬─────────────────┐
        │           │           │       │           │                 │
   apps/accounts apps/oauth apps/authcore-console apps/admin   3rd-party apps
   (end-user      (hosted    (developer console,  (internal    (via
    portal,        login/    OAuth client mgmt,    staff        packages/
    :3000)         consent   :3001)                admin,       authcore-sdk)
                   UI,                              :3003)
                   :3002)

                apps/project-architecture (:3003, internal dev tool —
                visualizes the architecture map, not part of the product)
```

- **`packages/server`** — Express + TypeScript backend. Owns Postgres (via Prisma) and Redis. Implements the OAuth2/OIDC protocol, first-party auth (login/signup/MFA/passkeys/SSO), developer console APIs (clients, workspaces, webhooks, API keys, audit), and an internal-admin RBAC API.
- **`apps/accounts`** (port 3000) — end-user "my account" portal: security settings, sessions, connected apps, MFA/passkeys. Also hosts the platform-wide login/signup/password-reset UI for regular (non-OAuth-flow) sign-in.
- **`apps/oauth`** (port 3002) — the hosted OAuth authorization-flow UI: login/signup/MFA/account-picker/consent screens shown to end users when a third-party app redirects them through `/oauth/authorize`.
- **`apps/authcore-console`** (port 3001) — developer/customer console: register OAuth clients ("applications"), configure redirect URIs/scopes/sign-in methods/appearance, rotate secrets, manage per-client API keys/webhooks/signing keys/audit logs/usage analytics/end-user consents, and workspace management.
- **`apps/admin`** (port 3003*) — internal platform-operator admin panel: users, applications, OAuth clients, workspaces, sessions, security events, signing keys, API keys, email, background jobs, analytics, system health, and the internal-admin RBAC console itself.
- **`apps/project-architecture`** (port 3003*) — an internal, non-product developer tool that renders an interactive diagram of the whole system's endpoints/consumers/SDK, sourced from a hand-curated `architecture-map.json` at the repo root, not from any live API. *(Note: configured on the same port 3003 as `apps/admin` — the two are not intended to run simultaneously.)*
- **`packages/authcore-sdk`** (`@authcore/sdk`) — a published Node.js SDK for **external third-party applications** to integrate AuthCore as their OAuth provider (Authorization Code + PKCE flow, JWT verification via JWKS, session-cookie management, Express middleware, Passport.js strategy).

## Tech stack

| Layer | Technology |
|---|---|
| Backend framework | Express 4 (TypeScript), Node.js |
| Frontend framework | Next.js 16 (App Router), React 19, all 5 apps |
| Database | PostgreSQL via Prisma ORM (`@prisma/adapter-pg`), migrations in `packages/server/prisma/migrations` |
| Cache / ephemeral state | Redis (`ioredis`) — OAuth sessions, rate limiting, signing-key cache, MFA/signup pending state, token blacklist, federated-login state |
| Authentication | First-party: cookie-based sessions (`UserSession`) + short-lived JWT access tokens + rotating refresh tokens. Third-party: OAuth2/OIDC Authorization Code + PKCE (S256-only), client_credentials-less (not implemented despite enum support) |
| Authorization model | Two independent systems: (1) developer-facing `User.role` (`USER`/`ADMIN`, legacy/simple) + resource-ownership checks; (2) `admin-rbac` — named-permission RBAC (`authcore.<category>.<action>`) via `AdminRole`/`AdminPermission`/`AdminUserRole`, used exclusively by `/internal-admin/*` |
| Session management | `UserSession` (30-day cookie, 7-day DB row — inconsistency, see §13 in server-core notes) for first-party dashboard sessions; `RefreshToken`/`AccessToken` rows for OAuth token lifecycle; `SsoSession` for cross-app "recognized account" silent login |
| Password hashing | bcrypt, 12 rounds (auth), 10 rounds (MFA backup codes) |
| JWT signing | RS256, **per-OAuthClient** RSA-2048 keypairs (not global), lazily provisioned, rotated with a 10-day active / 10-day deprecated / hard-expire lifecycle |
| MFA | TOTP (speakeasy, SHA1, 20-byte secret, ±1 step window) + 10 single-use backup codes (bcrypt-hashed) |
| Passkeys / WebAuthn | `@simplewebauthn/server` (backend) / `@simplewebauthn/browser` (frontend), resident/discoverable keys, usernameless login |
| Federated identity (dashboard) | Google & GitHub OAuth using AuthCore's own registered app credentials, for `console`/`accounts` app login |
| Federated identity (broker) | Google & GitHub OAuth using **each developer's own** app credentials ("bring your own OAuth app"), brokered per-`Application`, single shared callback URL |
| Email | Nodemailer/SMTP (`email.service.ts`) — signup codes, verification links, password resets, security-action OTPs, manual admin emails |
| Encryption at rest | AES-256-GCM (`lib/encryption.service.ts`) for signing-key private keys and developer-supplied OAuth provider secrets |
| Rate limiting | `rate-limiter-flexible` backed by Redis, 3 tiers (`auth`, `api`, `sensitive`) |
| Webhooks | Per-OAuth-client subscriptions, HMAC-SHA256 signed, fire-and-forget delivery with 3 retries |
| Metrics | In-memory Prometheus-style counters (not persisted, single-instance only) |
| SDK | `@authcore/sdk` — `jose` for JWT/JWKS, optional Express/Passport integration |
| Payment / billing | **Not implemented** — `/upgrade` and `billing` settings tabs are static placeholders across all frontends; `authcore.billing.*` permissions exist in the RBAC catalog but no billing logic exists anywhere |

## External services / third-party APIs

- **Google OAuth** (`accounts.google.com`, `oauth2.googleapis.com`, `googleapis.com/oauth2/v3/userinfo`) — both for AuthCore's own dashboard social login and the per-application federated broker.
- **GitHub OAuth** (`github.com/login/oauth/*`, `api.github.com/user[/emails]`) — same dual usage.
- **HaveIBeenPwned** (`pwnedpassword.com`) — password breach check during signup, k-anonymity, fail-open on network error.
- **SMTP** — outbound email (provider-agnostic, configured via env vars).

## Storage

No object/file storage service integrated. `logoUri`/`picture` fields are plain URL strings pointing to externally-hosted images — no upload endpoint exists anywhere in the codebase.

---

# PART 2 — COMPLETE FEATURE INVENTORY

Each feature below documents purpose, frontend, entry point, full request flow, database operations, middleware, security, error/success flow, and side effects, per the spec skeleton. Endpoints/queries are named exactly as found in source.

## 2.1 User Registration (Email/Password Signup)

### Purpose
Two-step, email-verified account creation. No `User` row is created until the emailed 6-digit code is confirmed — prevents throwaway/unverified accounts and email enumeration via account creation. Available to anyone (public), used by `apps/accounts`, `apps/authcore-console`, and `apps/oauth` (the last one funnels back into its own `/login` after success).

### Frontend
- `apps/accounts/src/app/auth/signup/page.tsx`, `apps/authcore-console/src/app/auth/signup/page.tsx`, `apps/oauth/src/app/signup/page.tsx` — all implement the same 2-step UI independently (profile form → 6-digit code entry), each with its own hand-rolled password-strength meter (length ≥10, no repeated/sequential runs, no banned words/personal-info substrings, Shannon-entropy ≥60 bits estimate).
- OTP input: 6 separate single-digit boxes, auto-advance, paste-to-fill, digit-only filter, auto-submit at 6 digits (shared UX pattern across accounts/console/oauth, MFA and signup).

### Entry Point
User fills signup form → `POST /users/signup/start`.

### Complete Request Flow
```mermaid
sequenceDiagram
  participant FE as Frontend
  participant RL as RateLimiter
  participant C as authController
  participant S as userServices
  participant DB as Postgres
  participant R as Redis
  participant E as emailService

  FE->>RL: POST /users/signup/start
  RL->>C: within limit, forward request
  C->>S: startSignup with validated body
  S->>DB: findByEmail and findByUserName
  DB-->>S: not found, unique
  S->>S: passwordValidator.validate
  S->>S: bcrypt.hash password
  S->>R: SET signup:pending:email, TTL 900s
  S->>E: sendSignupVerificationCode
  S-->>C: ok
  C-->>FE: 200 with message and email
```

Verification:
```mermaid
sequenceDiagram
  participant FE as Frontend
  participant C as authController
  participant S as userServices
  participant R as Redis
  participant DB as Postgres

  FE->>C: POST /users/signup/verify
  C->>S: verifySignupCode
  S->>R: GET signup:pending:email
  R-->>S: pending record
  S->>S: compare code hash
  alt mismatch
    S->>R: increment attempts
    S-->>C: 400 invalid_code, or too_many_attempts at 5
  else match
    S->>DB: re-check uniqueness, race guard
    S->>DB: userRepository.create with emailVerified true
    S->>DB: createPersonalWorkspace for new user
    S->>R: DEL signup:pending:email
    S-->>C: 201 with message and sanitized user
  end
```

### Database Operations
- Reads: `User.findByEmail`, `User.findByUserName` (uniqueness, twice — start and verify, race-guarded).
- Writes: `User.create` (writes `emailVerified:true` directly — no separate email-verification step needed post-signup); `Workspace.create` via `createPersonalWorkspace` (slug `personal-<first8charsOfId>`, name "Personal", stage "dev").
- No transaction wraps user-create + workspace-create (two sequential writes).

### Middleware
- `rateLimitByIp("auth")` on `/start` (10/60s, 60s block).
- `rateLimitByIp("sensitive")` on `/verify` and `/resend` (5/900s, 900s block).

### Security
- Password never logged; validated against `PasswordValidator` (pattern/sequence/entropy/breach checks, see §2.6).
- Verification code is 6-digit numeric (`crypto.randomInt`), hashed (SHA-256) at rest in Redis, max 5 wrong attempts before the whole pending signup is discarded.
- No `User` row exists prior to verification — nothing to enumerate via `/start`.

### Error Flow
400 `validation_error` (zod) → 409 `email_taken`/`username_taken` → 400 `weak_password` (with `reason`) → 400 `signup_expired`/`signup_not_found` → 400 `invalid_code` → 400 `too_many_attempts` → 409 `email_taken`/`username_taken` (race at verify time) → 500 on unexpected DB/email failure.

### Success Flow
`/start` → 200 with email echoed → user enters code → `/verify` → 201 with sanitized user → frontend either auto-logs-in (console/accounts flows call `login()` next) or, in the `oauth` app, redirects back to `/login?...&registered=true` to resume the OAuth session.

### Side Effects
Email sent (signup code); `Workspace` row created; **no audit log entry is written for signup** (audit logging starts at login).

---

## 2.2 Login (Password, Social, Passkey) + MFA Step-Up

### Purpose
Establishes a first-party AuthCore session (used by the dashboard apps — accounts/console/admin) or, when initiated with a `sessionId` from the hosted OAuth flow, feeds into the OAuth authorize→consent chain. Every login method converges on the same cookie-issuance logic. Available to anyone with valid credentials; MFA is per-user opt-in but can be **overridden off** per-application (a third-party app can tell AuthCore to skip MFA for its users, never to force it on).

### Frontend
- `apps/accounts/src/app/auth/login/page.tsx`, `apps/authcore-console/src/app/auth/login/page.tsx`, `apps/admin/src/app/auth/login/page.tsx`, `apps/oauth/src/app/login/page.tsx` — four independent implementations of essentially the same email/password + optional MFA-step form; `admin` and the OAuth-flow app additionally branch to passkey-as-MFA if `hasPasskey` is returned.
- State: local `useState` only, no global form library; loading/error inline.

### Entry Point
`POST /users/login {email, password, sessionId?}`.

### Complete Request Flow
```mermaid
sequenceDiagram
  participant FE as Frontend
  participant RL as RateLimiter
  participant C as authController
  participant S as userServices
  participant DB as Postgres
  participant R as Redis
  participant TS as tokenService
  participant SS as sessionService
  participant Aud as auditService

  FE->>RL: POST /users/login
  RL->>C: within limit, forward request
  C->>S: validateCredentials
  S->>DB: findByEmail
  alt not found
    S-->>C: 401 invalid_credentials
  else found
    S->>S: check isActive and lockedUntil
    S->>S: bcrypt.compare password
    alt mismatch
      S->>DB: incrementFailedLogins
      alt attempts at 5 or more
        S->>DB: lockAccount for 30 minutes
        S->>Aud: logAccountLocked
        S-->>C: 423 account_locked
      else
        S->>Aud: logLoginFailed
        S-->>C: 401 invalid_credentials
      end
    else match
      S->>DB: resetFailedLogin
    end
  end
  Note over C: enforceMfa = user.mfaEnabled, overridden false if app disabled MFA
  alt enforceMfa true
    C->>R: SET mfa:pending:userId, TTL 300s
    C->>DB: count user's passkeys
    C-->>FE: mfaRequired true, userId, hasPasskey
  else enforceMfa false
    C->>TS: getGlobalSystemClient
    C->>SS: createSession for userId
    C->>TS: IssueDirectLoginTokenSet
    C->>FE: Set-Cookie session_token, access_token, refresh_token
    C->>Aud: logLogin
    C-->>FE: 200 with sanitized user
  end
```

MFA completion (`POST /users/verify-mfa {userId, totpCode}`): validates the Redis pending flag, `mfaService.verifyTotp`, deletes the pending flag, then runs the identical cookie-issuance flow as above, additionally returning the raw tokens in the JSON body (unlike plain login).

Passkey login (`POST /users/login/passkey/options` → browser WebAuthn ceremony → `POST /users/login/passkey/verify`) bypasses password+TOTP entirely and lands on the same cookie-issuance flow (treated as already 2FA-equivalent).

### Database Operations
- Reads: `User.findByEmail`, `PasskeyCredential.countByUserId`.
- Writes: `User.update` (failed-login counters / lock / unlock), `UserSession.create`, `AccessToken.create`, `RefreshToken.create`.
- No transaction — cookie-issuance is a sequence of independent writes (session, then access token, then refresh token).

### Middleware
`rateLimitByIp("auth")` on `/login` and `/verify-mfa` (10/60s, 60s block).

### Security
- Account lockout after 5 failed attempts, 30-minute lock.
- MFA enforced per-user unless the initiating third-party application explicitly disabled it for its own users.
- Cookies: `httpOnly`, `secure` in production, `sameSite: none` (prod) / `lax` (dev) — cross-site cookie delivery required for the OAuth-flow app's XHR calls with `withCredentials`.
- Password never returned; `sanitize()` strips `passwordHash`/`mfaSecret` from every user object sent to clients.

### Error Flow
401 `invalid_credentials` → 403 `account_locked` ("deactivated") → 423 `account_locked` ("try again in N minutes") → 401 `invalid_totp` → 401 `invalid_state` (MFA session expired) → 401 `invalid_credential`/`verification_failed` (passkey) → 403 `account_inactive` (passkey, deactivated user) → 404 `user_not_found`.

### Success Flow
200/201 with sanitized user (+ tokens for the MFA-verify path) and 3 cookies set (`session_token`, `{app}_access_token`, `{app}_refresh_token`) where `{app}` is resolved from `X-App-Type` header or `Origin` port.

### Side Effects
`AuditLog` rows: `LOGIN`, `FAILED_LOGIN`, `ACCOUNT_LOCKED`/`ACCOUNT_UNLOCKED`, `MFA_VERIFIED`/`MFA_FAILED`. `UserSession`, `AccessToken`, `RefreshToken` rows created. No webhook fired for first-party dashboard login (webhooks are per-OAuth-client and this uses the internal "system" client).

---

## 2.3 OAuth2/OIDC Authorization Code + PKCE Flow (Core Protocol)

### Purpose
The core product: lets a third-party application redirect its end users to AuthCore to authenticate and consent, then receive a short-lived authorization code exchangeable for tokens. Mandatory PKCE (S256 only) end-to-end — enforced both at `/authorize` request time and again at code redemption.

### Frontend
`apps/oauth` — see its dedicated section below (2.9). The flow spans this app's `/login`, `/choose-account`, `/mfa`, `/consent` pages, orchestrated purely by `router.push`-ing whatever `redirect` URL the backend returns.

### Entry Point
Third-party app redirects the browser to:
`GET {AUTH_SERVER_URL}/oauth/authorize?client_id=&redirect_uri=&response_type=code&scope=&state=&code_challenge=&code_challenge_method=S256&nonce=`

### Complete Request Flow
```mermaid
sequenceDiagram
  participant TP as Third-party app
  participant Browser
  participant Auth as Backend /oauth/authorize
  participant OA as apps/oauth
  participant Consent as consentFlowService

  TP->>Browser: 302 to /oauth/authorize
  Browser->>Auth: GET /oauth/authorize
  Auth->>Auth: validate params, scopes, PKCE method, redirect_uri match
  Auth->>Auth: sessionId = uuid()
  Note right of Auth: Redis SET oauth:session:{sessionId} TTL 600s
  Auth->>Auth: ssoService.listAccounts via authcore_sso_session cookie
  alt recognized accounts exist
    Auth->>Browser: 302 OAUTH_URL/choose-account?session_id=...
  else
    Auth->>Browser: 302 OAUTH_URL/login?session_id=...
  end
  Browser->>OA: renders login or choose-account
  OA->>Auth: POST /users/login or /oauth/sso/select
  Auth->>Auth: ssoService.recordLogin sets authcore_sso_session cookie
  Auth->>Consent: continueAuthorization sessionId, oauthSession, userId, ip, ua
  Consent->>Consent: userConsent.findUnique - hasFullConsent check
  alt not fully consented
    Consent-->>Auth: redirect to OAUTH_URL/consent with session params
  else fully consented on repeat login
    Consent->>Consent: generate auth code directly
    Consent->>Consent: delete Redis session
    Consent->>Consent: audit AUTH_CODE_GENERATED
    Consent-->>Auth: redirect to redirectUri with code and state
  end
  Auth-->>OA: 200 JSON with redirect URL
  OA->>Browser: router.push redirect
  alt landed on /consent
    Browser->>OA: renders consent screen
    OA->>Auth: POST /oauth/consent or /oauth/deny
    Auth->>Auth: userConsent.upsert
    Auth->>Auth: generateCode
    Auth->>Auth: delete Redis session
    Auth->>Auth: audit CONSENT_GRANTED and AUTH_CODE_GENERATED
    Auth-->>OA: 200 redirect to redirectUri with code and state
    OA->>Browser: router.push redirect
  end
  Browser->>TP: GET redirect_uri with code and state
  TP->>Auth: POST /oauth/token grant_type authorization_code
  Auth->>Auth: client auth via secret bcrypt-compare or public-client lookup
  Auth->>Auth: authorizationCodeService.consumeCode validates hash, usage, expiry, client, redirect_uri, PKCE S256
  Auth->>Auth: tokenService.IssueTokenSet signs access and id tokens, creates refresh token
  Auth-->>TP: access_token, id_token, refresh_token, token_type Bearer, expires_in, scope
```

### Database Operations
- `AuthorizationCode`: created at consent/repeat-login time (`codeHash`, `oauthClientId`, `userId`, `redirectUri`, `scope`, `codeChallenge`, `codeChallengeMethod`, `nonce`, `correlationId`=sessionId, `ipAddress`, `userAgent`, `expiresAt`+600s); consumed (marked `used:true`) exactly once at `/oauth/token`.
- `UserConsent`: upserted on unique `(userId, oauthClientId)` — this is the sole "has the user approved this app for these scopes" record; consent is scope-additive across sessions (any missing scope triggers a fresh consent screen).
- `AccessToken` + `RefreshToken`: created at token issuance.
- Redis: `oauth:session:{sessionId}` (600s TTL) is the entire in-flight OAuth request state — deleted the moment a code is generated.

### Middleware
`rateLimitByIp("api")` (60/60s) on `/authorize`, `/callback`, `/consent`, `/deny`, SSO endpoints. `rateLimitByIp("auth")` (10/60s, 60s block) on `/token`.

### Security
- PKCE mandatory, S256 only, enforced twice (request validation + code redemption).
- `redirect_uri` must exactly match a pre-registered `RedirectUri` row both at `/authorize` and at token exchange.
- Authorization codes are single-use, 10-minute TTL, bound to the exact client + redirect_uri that requested them.
- Confidential clients must present a `client_secret` (bcrypt-compared); public clients must NOT present one.
- `POST /oauth/revoke` always returns 200 regardless of token validity (RFC 7009 compliance, prevents oracle).

### Error Flow
400 `invalid_request` (missing params) → 400 `unsupported_response_type` → 400 `invalid_request` (non-S256 PKCE method) → 400 `invalid_scope` → 401 `invalid_client` → 400 `invalid_redirect_uri` → 400 `invalid_grant` (bad/expired/reused/mismatched code, or PKCE failure) → 404 `user_not_found` → 500 `system_error`.

### Success Flow
See sequence diagram above — terminates with the third-party app receiving `?code=&state=` at its `redirect_uri`, then exchanging that code server-to-server for a token set.

### Side Effects
Audit: `AUTH_CODE_GENERATED`, `CONSENT_GRANTED`, `TOKEN_ISSUED`. Webhooks (per-client): `consent.granted`, `token.issued`. `SsoSession` upserted on every real login (password/social/passkey), enabling the account-picker on future visits.

---

## 2.4 Federated Login — Google & GitHub (Two Distinct Implementations)

### Purpose
Two functionally separate features that share provider-exchange code but serve different audiences:

1. **AuthCore's own dashboard social login** — "Sign in with Google/GitHub" on `apps/accounts` and `apps/authcore-console`'s own login pages, using AuthCore's own registered Google/GitHub OAuth apps.
2. **Federated identity broker** — lets a developer's third-party application offer "Sign in with Google/GitHub" to *its* end users, using the *developer's own* Google/GitHub OAuth app credentials (encrypted at rest per `Application`). AuthCore acts as a broker/proxy; the provider never sees AuthCore's own app.

### Frontend
- Dashboard variant: plain `<a href={API_URL}/users/auth/google?app=console}>` links on `apps/accounts`/`apps/authcore-console` login/signup pages — no client-side OAuth logic at all, pure server redirect.
- Broker variant: `apps/oauth/src/app/login/page.tsx`'s Google/GitHub buttons do `window.location.href = {API_URL}/oauth/providers/{provider}/start?session_id=...` (full navigation, not XHR).

### Entry Point
Dashboard: `GET /users/auth/google?app=console|accounts`. Broker: `GET /oauth/providers/:provider/start?session_id=`.

### Complete Request Flow (Broker variant — the more complex of the two)
```mermaid
sequenceDiagram
  participant OA as apps/oauth
  participant Auth as Backend
  participant Google as Google/GitHub
  participant R as Redis

  OA->>Auth: GET /oauth/providers/google/start?session_id=X
  Auth->>Auth: buildStartUrl resolves applicationId from OAuth session
  Auth->>Auth: getDecryptedCredentials for applicationId and google
  Auth->>R: SET federated:state:{state} TTL 600s
  Auth-->>OA: 302 to Google's own consent screen using dev's client_id
  OA->>Google: browser navigates
  Google-->>Auth: 302 callback with code and state
  Auth->>R: GET and DEL federated:state:{state}
  Auth->>Google: exchangeCodeWithCredentials using dev's client_id and secret
  Auth->>Auth: findOrCreateUser profile, provisionWorkspace true
  Auth->>Auth: ssoService.recordLogin
  Auth->>Auth: consentFlowService.continueAuthorization
  Auth-->>OA: 302 to /consent or directly to client's redirect_uri with code
```

### Database Operations
- `ApplicationOAuthProvider` (read, decrypt secret) — per-`Application`, unique on `(applicationId, provider)`.
- `User` upsert-like logic: lookup by `googleId`/`githubId` first, then by normalized email (links the provider id to an existing account + sets `emailVerified:true`), else creates new `User` with a random unusable `passwordHash`.
- `Workspace.create` via `createPersonalWorkspace` — **note**: defaults to `true` even in the broker path, which per code comments elsewhere is inconsistent with the intent that third-party end users shouldn't get their own AuthCore workspace.

### Middleware
`rateLimitByIp("api")` on broker start/callback; `rateLimitByIp("auth")` on the dashboard variant.

### Security
- Requires `email_verified` from the provider (else `403 email_not_verified`); GitHub falls back to `/user/emails` and picks the primary+verified one if the profile email is private.
- Broker `state` token is single-use, Redis-backed, 600s TTL, provider-bound (mismatch → `400 invalid_state`).
- Developer's OAuth client secret encrypted at rest (AES-256-GCM, format `iv:authTag:encrypted`).

### Error Flow
400 `invalid_provider` → 400 `invalid_request` (missing session_id) → 400 `oauth_provider_not_configured` → 400 `invalid_state` → 401 (provider error/cancel) → 403 `email_not_verified`.

### Success Flow
Dashboard variant: 302 redirect to `{socialAppUrl(app)}{dashboardPath}` (`/overview` console, `/dashboard` accounts) with cookies set. Broker variant: 302 to `/consent` or straight to the third-party `redirect_uri` with a code.

### Side Effects
`AuditLog: LOGIN`. `SsoSession` upsert (broker path). No webhook on the dashboard path (system client); broker path proceeds into the same consent/token webhooks as §2.3.

---

## 2.5 Multi-Factor Authentication (TOTP + Backup Codes)

### Purpose
Optional per-user 2FA. Setup is gated behind an emailed one-time code (a "security verification" step) so an attacker with just an active session cannot silently enroll their own MFA device on a compromised account without the account owner's email access.

### Frontend
`security-tab.tsx` (accounts) / Security tab of `console-settings-modal.tsx` (console) / no direct MFA-setup UI in `admin` (admin users authenticate via the same shared `/users/*` endpoints but the admin app doesn't expose self-service MFA setup UI — only login-time verification). Both implementations: request-OTP → confirm-OTP → QR/secret display → 6-digit confirm → backup-codes-shown-once.

### Entry Point
`POST /users/me/security-verification/request {action:"mfa_enable"}`.

### Complete Request Flow
```mermaid
sequenceDiagram
  participant FE
  participant Auth as Backend
  participant R as Redis
  participant E as emailService

  FE->>Auth: POST security-verification/request action mfa_enable
  Auth->>R: SET security-otp:mfa_enable:{userId} TTL 600s
  Auth->>E: sendSecurityActionCode
  FE->>Auth: POST security-verification/confirm action and code
  Auth->>R: compare hash against pending code
  Auth->>R: on match DEL pending, SET verified flag TTL 300s
  FE->>Auth: POST /users/me/mfa/setup
  Auth->>Auth: consumeVerification single-use check
  Auth->>Auth: speakeasy.generateSecret
  Auth->>Auth: User.update mfaSecret, mfaEnabled still false
  Auth-->>FE: qrCodeDataUrl and secret
  FE->>Auth: POST /users/me/mfa/enable with totpCode
  Auth->>Auth: speakeasy.totp.verify secret totpCode window 1
  Auth->>Auth: User.update mfaEnabled true
  Auth->>Auth: generateBackupCodes deletes old codes, creates 10 new bcrypt-hashed
  Auth-->>FE: backupCodes array, shown once
```

### Database Operations
- `User.mfaSecret`/`mfaEnabled` update. `MfaBackupCode` — delete-all-then-create-10 on enable, delete-all on disable, individual `used:true` mark on backup-code redemption.

### Middleware
`authenticate`, `rateLimitByUser("sensitive")` on request/confirm/disable.

### Security
- Setup gated behind emailed OTP (max 5 attempts, 10-min TTL) — prevents silent MFA takeover.
- TOTP secret only ever set server-side; QR/secret returned once at setup.
- Backup codes bcrypt-hashed, single-use, all invalidated on disable.

### Error Flow
403 `verification_required` → 400 `mfa_not_setup` → 400 `invalid_totp` → 400 `mfa_not_enabled` → 401 `invalid_backup_code` → 400 `invalid_code`/`too_many_attempts` (OTP step).

### Success Flow
Setup → enable → 10 backup codes displayed once → `mfaEnabled:true` persisted; next login requires TOTP (or a registered passkey as an alternative) unless the third-party app opted its users out.

### Side Effects
Audit: `MFA_SETUP`, `MFA_ENABLED`, `MFA_DISABLED`, `MFA_VERIFIED`, `MFA_FAILED`. Email sent (security-action code).

---

## 2.6 Passkeys / WebAuthn

### Purpose
Passwordless, phishing-resistant, usernameless login via platform/roaming authenticators. Registration gated behind the same security-verification OTP as MFA. A registered passkey is treated as MFA-equivalent — it bypasses password+TOTP entirely at login.

### Frontend
`lib/passkey.ts` (present independently in `apps/accounts` and `apps/authcore-console`) wraps `@simplewebauthn/browser`'s `startRegistration`/`startAuthentication`. Security tab UI shows existing passkeys with remove buttons, and (in `apps/accounts`) a warning dialog if enabling a first passkey will change the login MFA step from TOTP to passkey.

### Entry Point
Registration: `POST /users/me/passkeys/register/options` (after security-verification). Login: `POST /users/login/passkey/options` (public, no auth).

### Complete Request Flow
```mermaid
sequenceDiagram
  participant FE
  participant Auth as Backend
  participant R as Redis
  participant DB

  Note over FE,Auth: Registration requires prior security-verification passkey_register
  FE->>Auth: POST /users/me/passkeys/register/options
  Auth->>Auth: generateRegistrationOptions residentKey required
  Auth->>R: SET passkey:reg-challenge:{userId} TTL 300s
  Auth-->>FE: options
  FE->>FE: navigator.credentials.create via startRegistration
  FE->>Auth: POST /users/me/passkeys/register/verify
  Auth->>R: GET and DEL challenge
  Auth->>Auth: verifyRegistrationResponse checks origin and RP ID
  Auth->>DB: PasskeyCredential.create
  Auth-->>FE: 200 saved

  Note over FE,Auth: Login is public, no auth required, usernameless
  FE->>Auth: POST /users/login/passkey/options
  Auth->>Auth: generateAuthenticationOptions with no allowCredentials
  Auth->>R: SET passkey:auth-challenge:{stateId} TTL 300s
  Auth-->>FE: stateId and options
  FE->>FE: navigator.credentials.get
  FE->>Auth: POST /users/login/passkey/verify
  Auth->>DB: PasskeyCredential.findByCredentialId
  Auth->>Auth: verifyAuthenticationResponse
  Auth->>Auth: updateCounter
  Auth->>Auth: same cookie-issuance as password login, bypasses MFA
  Auth-->>FE: 200 sanitized user
```

### Database Operations
`PasskeyCredential` — `credentialId` (unique), `publicKey`, `counter` (BigInt, anti-clone), `deviceType`, `backedUp`, `transports`, `name`; created on register, `counter` updated on every login, deleted on removal.

### Middleware
`authenticate, rateLimitByUser("sensitive")` on register/remove; `rateLimitByIp("auth")` on login (public).

### Security
- Resident/discoverable credentials required (`residentKey:"required"`) — enables true usernameless login.
- Registration requires a fresh security-verification OTP confirmation (can't be added by anyone with just a stolen session).
- Origin/RP-ID strictly checked (`EXPECTED_ORIGINS = [ACCOUNTS_URL, CONSOLE_URL]`).

### Error Flow
403 `verification_required` → 400 `invalid_state` (challenge missing/expired) → 400 `verification_failed` → 401 `invalid_credential` → 401 `verification_failed` → 404 `user_not_found` → 403 `account_inactive`.

### Success Flow
Registration: `PasskeyCredential` row created, visible in the security tab. Login: same cookie-issuance as any other successful login; no MFA prompt.

### Side Effects
Audit: `PASSKEY_REGISTERED`, `PASSKEY_REMOVED`, `LOGIN`.

---

## 2.7 Password Reset / Forgot Password / Email Verification

### Purpose
Self-service password recovery and account email verification. Deliberately enumeration-resistant (always responds the same way regardless of whether the email exists).

### Frontend
`apps/accounts/src/app/auth/forgot-password/page.tsx`, `.../reset-password/page.tsx?token=`, `.../verify-email/page.tsx?token=` — plain forms, minimal client validation (password match + min length on reset).

### Entry Point
`POST /users/forgot-password {email}`.

### Complete Request Flow
```mermaid
sequenceDiagram
  participant FE as Frontend
  participant Auth as Backend
  participant DB as Postgres
  participant E as emailService

  FE->>Auth: POST /users/forgot-password
  Auth->>DB: User.findByEmail
  Auth->>Auth: audit PASSWORD_RESET_REQUESTED, always logged
  alt user not found
    Auth-->>FE: 200 generic ok message
  else user exists, email not verified
    Auth->>DB: create VerificationToken, 24h expiry
    Auth->>E: SendVerificationEmail
    Auth-->>FE: 200 unverified_process_triggered
  else user exists, verified
    Auth->>DB: create PasswordReset token, 1h expiry
    Auth->>E: sendPasswordResetEmail
    Auth-->>FE: 200 ok, plus devToken in dev mode only
  end

  FE->>Auth: POST /users/reset-password
  Auth->>DB: find PasswordReset by token hash
  alt missing, used, or expired
    Auth-->>FE: 400 invalid_token
  else valid
    Auth->>DB: update User passwordHash
    Auth->>DB: mark PasswordReset used
    Auth->>Auth: audit PASSWORD_RESET_COMPLETED
    Auth-->>FE: 200 success
  end
```

### Database Operations
`PasswordReset` (create, mark used), `VerificationToken` (create for unverified-user branch, and separately for `/users/me/send-verification` / `/users/verify-email`), `User.passwordHash`/`emailVerified` updates.

### Middleware
`rateLimitByIp("sensitive")` (forgot/reset), `authenticate` (send-verification, self-service resend).

### Security
- Response is identical whether or not the email exists (enumeration-resistant), except the dev-mode `devToken` echo (must not ship in production).
- Reset token: 32-byte random, SHA-256 hashed at rest, 1-hour expiry, single-use.
- Verification token: SHA-256 hashed, 24-hour expiry, single-use, old unused tokens purged before issuing a new one.

### Error Flow
400 `invalid_token` (reset) → 400 `invalid_request` (missing token, verify-email) → 400 `token_used` → 400 `token_expired` → 400 `already_verified`.

### Success Flow
`verifyEmail` marks `User.emailVerified:true` and `VerificationToken.used:true` atomically in a `$transaction` — **no redirect**, returns `{success:true}` JSON (explicit code comment: this used to redirect, no longer does).

### Side Effects
Emails sent (reset link / verification link). Audit: `PASSWORD_RESET_REQUESTED`, `PASSWORD_RESET_COMPLETED`.

---

## 2.8 Session Management (First-Party "Devices & Sessions")

### Purpose
Lets a logged-in user view and revoke their own active browser sessions (`UserSession` rows) across devices — distinct from OAuth token/consent management (§2.11).

### Frontend
`apps/accounts/src/app/dashboard/sessions/page.tsx` (+ `SessionDetailModal`), `console-settings-modal.tsx`'s Security tab (list + "sign out other devices" only, no per-session revoke UI in console).

### Entry Point
`GET /sessions` (list).

### Complete Request Flow
`GET /sessions` → `authenticate` → `sessionController.getSessions` → `sessionService.getUserSessions(userId, currentSessionToken)` → `sessionRepository.findAllByUser` (`distinct:["userAgent","ipAddress"]`, active + non-expired) → UA-parsed + `isCurrent` flag attached → 200 JSON.

`DELETE /sessions/:sessionToken` (actually the session's `id`, not the raw token — see inconsistency note) → ownership check (`userId` match or `role===ADMIN`) → `sessionRepository.revoke` → `auditService.logSessionRevoked(scope:"single")`.

`DELETE /sessions/others` → revokes all except the current cookie's session → `logSessionRevoked(scope:"others")`.

`DELETE /sessions/revoke-all-sessions` → revokes everything (including current) → frontend follows up with `logout()`.

### Database Operations
`UserSession` reads/updates (`revokedAt` set, never hard-deleted except by the unused `cleanupExpired` helper).

### Middleware
`authenticate` on all four routes.

### Security
Ownership enforced per-session (`userId` match, or global admin override via legacy `role`). No cross-user session listing.

### Error Flow
404 (session not found), 403 `forbidden` (not owner, not admin).

### Success Flow
200 with updated session list / revocation confirmation.

### Side Effects
Audit: `SESSION_REVOKED` (`scope` metadata: `single`/`others`/`all`/`logout`).

---

## 2.9 Hosted OAuth Authorization UI (`apps/oauth`)

### Purpose
The browser-facing counterpart to `GET /oauth/authorize` — every screen an end user sees during a third-party app's login redirect: login, MFA, account picker (SSO), consent, and signup. Purely a stateless UI shell; all OAuth session state lives server-side in Redis keyed by an opaque `session_id`.

### Frontend
- `login/page.tsx` — email/password + social buttons + passkey N/A (MFA/passkey step happens after this). Query params: `session_id`, `client_name`, `scope`, `sign_in_methods`, `appearance`, `logo_uri`.
- `choose-account/page.tsx` — `GET /oauth/sso/accounts` on mount, renders account list (always shown even for a single account, for explicit identity confirmation), "use another account" → `/login`.
- `mfa/page.tsx` — 6-digit TOTP grid, auto-submits.
- `consent/page.tsx` — renders requested scopes as toggleable checkboxes (`openid` locked ON), Approve/Deny.
- `signup/page.tsx` — 2-step signup that funnels back to `/login?registered=true` (never touches `/oauth/*` directly).
- `lib/appearance.ts` — applies per-client `appearance` theme (`light/dark/blue/green/grey`) via `data-theme` attribute, driven by the `Application.appearance` field set in the console.

### Entry Point / Request Flow / DB / Security
See §2.3 (the flow is identical; this section documents the frontend side only). Every mutating call from this app is either JSON+`router.push(redirect)` (password login, MFA, SSO select, consent, deny) or a full browser navigation (federated-provider start, and the terminal redirect to the third-party `redirect_uri`).

### Side Effects
None beyond what's already described in §2.3/§2.4 — this app has no state of its own.

---

## 2.10 Developer OAuth Client ("Application") Management

### Purpose
Lets a developer (console user) register and fully configure a third-party integration: identity/branding, sign-in methods, allowed scopes, redirect URIs, client type (public/confidential), federated-provider credentials, appearance, MFA policy for its end users, secret rotation, and deactivation/deletion lifecycle. This is the core of `apps/authcore-console`.

### Frontend
`apps/authcore-console/src/app/clients/new/page.tsx` (3-step wizard) and `(dashboard)/clients/[id]/page.tsx` (management page with independently-editable sections). See the console app's detailed writeup below for full field-by-field behavior.

### Entry Point
`POST /clients` (create) from the 3-step wizard.

### Complete Request Flow (creation)
```mermaid
sequenceDiagram
  participant FE as authcore-console
  participant Auth as Backend
  participant DB as Postgres
  participant WH as webhookService
  participant Aud as auditService

  FE->>Auth: POST /clients with name, type, scopes, redirectUris
  Note right of Auth: authenticate, requireWorkspace, rate-limited
  Auth->>Auth: validate registerClientSchema
  Auth->>Auth: validate signInMethods against oauthProviders
  Auth->>DB: create Application
  Auth->>DB: create OAuthClient and RedirectUri rows
  alt client type is CONFIDENTIAL
    Auth->>Auth: generate raw secret, bcrypt hash, store hash only
  end
  opt oauthProviders provided
    Auth->>DB: create ApplicationOAuthProvider, secret encrypted
  end
  Auth->>Aud: logApplicationCreated
  Auth->>WH: deliverEventForClient application.created, fire and forget
  Auth-->>FE: 201 with sanitized client, secret shown once
```

Update / rotate / deactivate / activate / purge / OAuth-provider CRUD are all documented in full in §"Console App" below (per-endpoint table) — omitted here to avoid duplication.

### Database Operations
`Application` + `OAuthClient` + `RedirectUri` (create/update, cascade on delete via `onDelete:Cascade` from `Application`→`OAuthClient`→`RedirectUri`); `ApplicationOAuthProvider` (upsert/delete, unique on `(applicationId, provider)`); full cascade purge (`purgeOne`) is a 13-statement Prisma `$transaction` that deletes all dependent rows and nulls out (rather than deletes) `AuditLog` FK references, preserving audit history through client deletion.

### Middleware
`authenticate`, `requireWorkspace` (create/list — `X-Workspace-Id` header + ownership check), `rateLimitByUser("api"|"sensitive")` depending on endpoint.

### Security
- Client secret bcrypt-hashed, shown exactly once (creation and rotation), never re-fetchable.
- Ownership checks throughout; **note**: `update`, `upsertOAuthProvider`, `removeOAuthProvider` are owner-only with **no admin bypass**, while `getOne`/`deactivate`/`activate`/`permanentlyDelete` allow owner-**or**-admin.
- Redirect URI and scope validation server-side (`new URL()` format check, fixed scope allowlist).

### Error Flow
400 `validation_error` → 400 `missing_oauth_credentials`/`unused_oauth_credentials` → 400 `invalid_scope`/`invalid_redirect_uri`/`invalid_sign_in_methods` → 403 `forbidden` (not owner) → 400 `already_deactivated`/`already_active` → 410 `retention_expired` (past 30-day reactivation window) → 400 `not_deactivated` (purge without prior deactivation) → 400 `invalid_operation` (rotate secret on PUBLIC client).

### Success Flow
201 on create (secret shown once) → subsequent 200s on every section save → deactivate sets a 30-day countdown → reactivate or hard-purge within that window.

### Side Effects
Audit: `APPLICATION_CREATED/UPDATED/DELETED`, `OAUTH_CLIENT_SECRET_ROTATED`. Webhooks: `application.created/updated/deleted`. Token revocation: `tokenService.revokeAllTokensForClient` on deactivation. Background job (§2.16) purges any client still deactivated after 30 days.

---

## 2.11 End-User Consent Management ("Third-Party Apps" / "Connected Apps")

### Purpose
Lets end users (via `apps/accounts`) see which third-party applications they've granted access to and revoke that access — the inverse view of §2.10 from the consumer side. Lets developers (via `apps/authcore-console`) see and moderate (suspend/unsuspend/delete) which end users are consented to *their* app.

### Frontend
- End-user side: `apps/accounts/src/app/dashboard/third-party-apps/page.tsx` — list + revoke.
- Developer side: `apps/authcore-console/.../clients/[id]/users/page.tsx` — table with search/filters (status, MFA, provider, date ranges) + suspend/unsuspend/delete row actions.

### Entry Point
End-user: `GET /users/me/consents`. Developer: `GET /clients/:id/users`.

### Complete Request Flow (end-user revoke)
`DELETE /users/me/consents/:clientId` → `authenticate` → `profileController.revokeConsent` → `tokenService.revokeAllUserTokensForClient(userId, oauthClientId)` + `UserConsent` deactivation → audit `CONSENT_REVOKED`.

### Complete Request Flow (developer moderation)
`POST /clients/:id/users/:userId/suspend` → `authenticate, requireClient` → finds `UserConsent` (404 if none/already inactive) → `UserConsent.update({isActive:false})` → `tokenService.revokeAllUserTokensForClient` → audit `CONSENT_SUSPENDED` → webhook `consent.suspended`. Unsuspend mirrors this but does **not** restore revoked tokens (user must re-authenticate). Delete hard-deletes the `UserConsent` row (vs. suspend's soft `isActive:false`).

### Database Operations
`UserConsent` (unique on `(userId, oauthClientId)`) — read/update/delete; `AccessToken`/`RefreshToken` bulk revocation on suspend/revoke.

### Middleware
`authenticate` (end-user side); `authenticate, requireClient` (developer side — ownership-checked via the client, not the consent row directly).

### Security
Developer can only see/moderate consents for OAuth clients they own (`requireClient` middleware). End users can only revoke their own consents (`req.user.id` implicit).

### Error Flow
404 `not_found` (no consent, or already in target state).

### Success Flow
200 with updated consent/user list.

### Side Effects
Audit: `CONSENT_GRANTED/REVOKED/SUSPENDED/UNSUSPENDED/DELETED`. Webhooks: `consent.suspended/unsuspended/deleted`. Token revocation on suspend/revoke/delete (not on unsuspend).

---

## 2.12 API Keys (Developer-Facing, Per-OAuth-Client)

### Purpose
Machine-to-machine credentials scoped to a single OAuth client, for a developer's backend to call AuthCore's management API without a user session. Separate from the platform-wide, cross-client API-key view in the internal admin panel (§2.19).

### Frontend
`apps/authcore-console/.../clients/[id]/api-keys/page.tsx` (list, revoke) + `.../api-keys/new/page.tsx` (create, one-time reveal).

### Entry Point
`POST /clients/:id/api-keys {name, description?, expiresIn?}`.

### Complete Request Flow
`authenticate, requireClient` → validates `name`; `expiresIn` enum (`30d/90d/180d/365d/never`) → `rawKey = "ak_live_" + randomBytes(24).hex`, `keyPrefix` = first 12 chars, `keyHash = sha256(rawKey)` → `ApiKey.create` → audit `API_KEY_CREATED` → 201 with raw key shown once.

### Database Operations
`ApiKey` — `keyPrefix`/`keyHash`/`ownerId`/`oauthClientId`/`expiresAt`. Status (`ACTIVE`/`REVOKED`/`EXPIRED`) is **derived**, not a stored column.

### Middleware
`authenticate, requireClient` on all routes.

### Security
Key shown only once at creation, never re-fetchable; SHA-256 hash stored, not the raw key.

### Error Flow
404 `not_found` (revoke, wrong owner/client).

### Success Flow
201 with raw key → subsequent list shows only `keyPrefix`.

### Side Effects
Audit: `API_KEY_CREATED`, `API_KEY_REVOKED`.

---

## 2.13 Webhooks (Developer-Facing, Per-OAuth-Client)

### Purpose
Lets a developer subscribe their own backend to AuthCore lifecycle events (application/token/consent/user events) for their OAuth client, with HMAC-signed delivery.

### Frontend
`apps/authcore-console/.../clients/[id]/webhooks/page.tsx` (list, delete) + `.../webhooks/new/page.tsx` (create, one-time signing-secret reveal).

### Entry Point
`POST /clients/:id/webhooks {name, url, events[]}`.

### Complete Request Flow
Create → validates `events` subset of `VALID_EVENTS` (controller allowlist — **missing `session.revoked`** despite it being a real event type actually fired elsewhere in the code, so a subscription for it cannot be created via the API) → `secret = randomBytes(32).hex` → `WebhookSubscription.create` → audit `WEBHOOK_CREATED` → secret shown once.

Delivery (fire-and-forget, triggered by many other features): `webhookService.deliverEventForClient(event, oauthClientId, data)` → looks up active subscriptions matching the event → HMAC-SHA256 signs the JSON payload (`X-Webhook-Signature` header) → up to 3 delivery attempts with `[1s, 5s, 15s]` backoff → records `lastDeliveryAt`/`lastResponseStatus` after every attempt.

### Database Operations
`WebhookSubscription` — create/update/soft-delete (`isActive:false`, row retained).

### Middleware
`authenticate, requireClient`.

### Security
HMAC-SHA256 signature lets the receiving endpoint verify authenticity (`verifySignature` helper, `crypto.timingSafeEqual`). Secret shown once.

### Error Flow
400 (invalid event, invalid URL), 404 `not_found` (update/delete on non-owned webhook).

### Success Flow
201 with secret shown once; deliveries never block the triggering request (always async/fire-and-forget).

### Side Effects
Audit: `WEBHOOK_CREATED/UPDATED/DELETED`. Outbound HTTP calls to the developer's endpoint.

---

## 2.14 Signing Keys / JWKS

### Purpose
Per-OAuthClient RSA-2048 RS256 key management, exposed as a standard JWKS document for relying parties to verify tokens, with a lazy-provision + timed rotation lifecycle (10 days active, 10 more days "deprecated but still verifiable", then hard expiry/purge).

### Frontend
`apps/authcore-console/.../clients/[id]/signing-keys/page.tsx` (read-only list). `apps/admin/.../signing-keys/page.tsx` (platform-wide list + "Rotate All Keys" + per-row rotate, permission `authcore.signing_keys.rotate`).

### Entry Point
Public: `GET /clients/:id/keys/.well-known/jwks.json`. Authenticated rotation: `POST /clients/:id/keys/rotate`.

### Complete Request Flow (rotation)
`authenticate, requireClient` (owner or admin) → `keyRepository.deactivateAll` (marks current active keys `isActive:false, rotatedAt:now` — **does not** reset `activeUntil`, so the rotated-out key immediately reads as "deprecated") → clears Redis kid caches → `generateAndStore` (fresh RSA-2048 keypair, `kid=uuid()`, private key AES-256-GCM encrypted at rest) → system-wide `deleteExpiredKeys()` sweep (hard-deletes any expired `SigningKey` **across all clients**, not just this one) → audit `SIGNING_KEY_ROTATED`.

Lazy provisioning: `getActiveKey(oauthClientId)` is called by every token-issuance path; if no active key exists, one is generated on the spot — there is no pre-warmed global JWKS.

### Database Operations
`SigningKey` — `kid` (unique), `publicKey`/`privateKey` (encrypted), `algorithm`, `isActive`, `activeUntil` (+10d), `expiresAt` (+20d), `rotatedAt`. 4-state derived status: `active` / `deprecated` / `expired` / `inactive`.

### Middleware
`requireClient` (owner-or-admin, rejects the "system" client entirely with 404). `rateLimitByIp("sensitive")` on rotate.

### Security
Private key encrypted at rest (AES-256-GCM). JWKS endpoint deliberately includes deprecated (not-yet-expired) keys so tokens signed moments before a rotation remain verifiable. Cross-client `kid` probing blocked (`getKeyStatus` verifies `key.oauthClientId === clientId` from the route).

### Error Flow
404 (client not found / "system" client / cross-client kid).

### Success Flow
200 JWKS document with all valid (active + deprecated) public keys; 200 on rotation with the new key's `kid`.

### Side Effects
Audit: `SIGNING_KEY_ROTATED`. Old tokens signed by a deprecated key remain valid until that key's hard expiry.

---

## 2.15 Workspaces

### Purpose
A lightweight grouping/ownership boundary above `Application` — every user gets a personal workspace at signup, and can create more. Used to scope the console's client list and to attach a `stage` label (dev/staging/prod) for organizational display.

### Frontend
`apps/authcore-console`'s `workspace-context.tsx` + `workspace-switcher.tsx`/`create-workspace-modal.tsx`/`edit-workspace-modal.tsx`. `apps/admin/.../workspaces/page.tsx` (platform-wide list + delete, permission-gated).

### Entry Point
`POST /workspaces {name, slug?, logoUri?, stage?}`.

### Complete Request Flow
`authenticate, rateLimitByUser("api")` → zod validation → `slugify(slug||name)` (lowercase, non-alnum→`-`, max 50 chars; 400 `invalid_slug` if empty result) → if slug taken, **suffixes** with a random hex string rather than rejecting → `Workspace.create`.

### Database Operations
`Workspace` — `slug` unique; `Application.workspaceId` FK has **no `onDelete` cascade** defined, so admin-side workspace deletion (`internal-admin/workspaces.service.ts`) would fail at the DB level if applications still reference it (no pre-check/cascade implemented — a likely operational gap).

### Middleware
`authenticate`; `requireWorkspace` (elsewhere, reads `X-Workspace-Id` header + `workspaceService.requireOwned`) gates workspace-scoped endpoints like client creation/listing and audit-log queries.

### Security
Ownership-only access (`requireOwned` throws 403 `invalid_workspace` for non-owners). No audit logging anywhere in this module (workspace CRUD is not written to `AuditLog`).

### Error Flow
400 `invalid_slug`, 403 `invalid_workspace`, 404 `workspace_not_found` (admin detail view).

### Success Flow
201/200 with the workspace object; `console`'s `switchWorkspace` does a **full page reload** (not SPA nav) to guarantee the `X-Workspace-Id` header is honored everywhere on the next page.

### Side Effects
None beyond the DB write (no audit, no webhook — workspaces are outside the webhook event model entirely).

---

## 2.16 Client Retention Background Job

### Purpose
Automatically hard-deletes ("purges") OAuth clients/applications that have been deactivated for more than 30 days, permanently removing their credentials, tokens, keys, webhooks, and API keys (while preserving audit history by nulling FK references rather than deleting log rows).

### Entry Point
Not HTTP-triggered. `index.ts` → `start()` → after `app.listen()` succeeds → `initializeServer()` → `startClientRetentionJob()`.

### Complete Request Flow
```mermaid
sequenceDiagram
  participant Srv as Server startup
  participant Job as ClientRetentionJob
  participant DB as Postgres

  Srv->>Job: startClientRetentionJob on successful listen
  Job->>Job: run purgeExpiredClients immediately
  Job->>Job: setInterval purgeExpiredClients every 24h
  loop every 24 hours
    Job->>DB: purgeDeactivatedBefore, cutoff 30 days
    DB->>DB: purgeOne per matching client, 13-statement transaction
    Job->>Job: log count purged, errors caught and logged
  end
```

### Database Operations
Per §2.10's `purgeOne` — hard-deletes `AuthorizationCode`, `AccessToken`, `RefreshToken`, `UserConsent`, `RedirectUri`, `SigningKey`, `WebhookSubscription`, `ApiKey`; nulls `AuditLog.oauthClientId`/`applicationId`; deletes `ApplicationOAuthProvider`; finally deletes `OAuthClient` then `Application`.

### Security / Reliability Notes
Plain in-process `setInterval` — **no cron library, no distributed lock, no persisted last-run state**. Multi-instance deployments would each run an independent copy. Server restart resets the 24h timer.

### Error Flow
Wrapped in try/catch — a failed purge cycle logs and continues; does not crash the process or block the next scheduled run.

### Success Flow
Silent — no user-facing effect except that a deactivated client stops existing after the retention window.

### Side Effects
Irreversible data deletion (by design, per the 30-day grace period already given via `/clients/:id/activate`/`/purge`).

---

## 2.17 Audit Logging

### Purpose
Immutable(ish) activity trail for both developer-facing events (`AuditLog`) and internal-staff actions (`AdminAuditLog`) — two entirely separate tables/systems.

### Frontend
- Developer-facing: `apps/authcore-console/.../clients/[id]/audit-logs/page.tsx` (per-client, filterable, detail modal) and `apps/accounts/.../dashboard/activity/page.tsx` (personal activity feed, filtered to user-facing event types only via `filterUserFacingActivity`).
- Admin-facing: `apps/admin/.../audit-logs/page.tsx` (tabs: "Platform Activity" = `AuditLog`, "Admin Activity" = `AdminAuditLog`) and `.../security-events/page.tsx` (a filtered *view* over `AuditLog` for security-relevant action types, not a separate table).

### Entry Point
Every mutating feature in the system calls `auditService.log(...)` (or one of ~25 convenience wrappers) as a side effect — there is no dedicated "create audit log" user-facing endpoint.

### Database Operations
`AuditLog` — `category` (ACCOUNT/CONSOLE/ORGANISATION), `severity` (INFO/WARNING/CRITICAL), `action` (36-value enum), `status`, `actorId`, `targetUserId`, `applicationId`, `oauthClientId`, `workspaceId` (auto-derived from application/client if not passed), `resourceType`/`resourceId`, `correlationId` (links a flow of related events, e.g. an entire OAuth session), `ip`, `userAgent`, `metadata` (JSON). Writes are **fire-and-forget** — `auditService.log()`'s inner promise is not chained/awaited by most callers, so a logging failure never blocks or fails the triggering request, but also silently loses the log entry (`.catch(console.error)`).

`AdminAuditLog` — separate table, `event` (19-value `AdminAuditEvent` enum), `outcome`, written by `admin-audit.service.ts`, called from nearly every `/internal-admin/*` mutating controller.

### Security
Read access to developer-facing logs is workspace/ownership-scoped (`audit.repository.ts`'s `findMany` matches actor, target, or owned client/app). Admin logs require `authcore.audit_logs.read` permission.

### Known Issue
`GET /audit/client/:clientId` (legacy admin-only route) passes `clientId` into the `actorId` parameter slot of the shared `findMany` helper rather than a dedicated client filter — effectively returns nothing meaningful for a typical `clientId` value (likely bug, flagged for engineering follow-up).

### Side Effects
None beyond the write itself — audit logging is a side effect of other features, not a feature with its own side effects.

---

## 2.18 Admin RBAC (Permission Catalog, Roles, Assignment)

### Purpose
A completely independent authorization system from the developer-facing `User.role`, used exclusively to gate `/internal-admin/*`. A staff member's effective permissions are the union of every `AdminRole` they hold.

### Frontend
`apps/admin/.../administrators/page.tsx` — table of admins + roles (with inline remove), a reference list of each role's permissions, and (if `authcore.admins.manage`) an assign-role form.

### Entry Point
`GET /internal-admin/administrators` (list) / `POST /internal-admin/administrators/roles/assign {userId, roleId}`.

### Complete Request Flow
Every `/internal-admin/*` request: `authenticate` → `requireInternalAdmin` (any admin role at all, else 403) → per-route `requirePermission("authcore.x.y")` (else 403 "Missing required permission"). `GET /internal-admin/me` additionally logs `ADMIN_LOGIN` on **every single call** (i.e., every admin-app page load).

Assign: validates both `userId` and `roleId` exist (404 otherwise) → `AdminUserRole.upsert` on composite unique `(userId, roleId)` → audit `ROLE_ASSIGNED`. Remove: `AdminUserRole.delete` → audit `ROLE_REMOVED`.

### Database Operations
`AdminRole`, `AdminPermission`, `AdminRolePermission` (join, composite PK, cascade on role/permission delete), `AdminUserRole` (join, composite PK, cascade on user/role delete, nullable `assignedBy` for seed-created grants).

### Security
Five seeded system roles (`SUPER_ADMIN`, `SECURITY_ADMIN`, `SUPPORT_ADMIN`, `PLATFORM_ADMIN`, `READ_ONLY_ADMIN`), all `isSystem:true` (non-deletable via UI, though no explicit delete-protection code was found beyond the UI not offering it). Permission catalog itself is static code (`permissions.catalog.ts`), not stored/editable data beyond the seeded rows.

### Error Flow
404 `user_not_found`/`role_not_found`.

### Success Flow
200/201 with updated role/permission set; `GET /internal-admin/me` is the bootstrap call every admin page relies on to build its client-side permission gates.

### Side Effects
Audit (`AdminAuditLog`): `ADMIN_LOGIN`, `ROLE_ASSIGNED`, `ROLE_REMOVED`.

---

## 2.19 Internal Admin Panel Operations (User/App/Workspace/Session Moderation)

### Purpose
Platform-staff moderation tools: suspend/unsuspend/delete users, force password resets, require re-verification, revoke sessions, enable/disable/delete applications and OAuth clients, delete workspaces, revoke API keys/sessions platform-wide, send manual emails, rotate signing keys in bulk, view dashboard analytics/system health.

### Frontend
`apps/admin` — 20 pages, one per resource area, all documented in the Frontend Map (Part 6) below with their exact endpoint, permission gate, and audit event.

### Entry Point
Each admin action is a discrete authenticated call gated by a specific `authcore.*` permission — see the full endpoint table in §2.18's sibling module and Part 3 (API Reference).

### Complete Request Flow (representative example: suspend user)
`POST /internal-admin/users/:id/suspend` → `authenticate` → `requireInternalAdmin` → `requirePermission("authcore.users.suspend")` → `User.update({isActive:false})` → `adminAuditService.logAdminEvent({event:"USER_SUSPENDED", actorId, targetUserId, ip, userAgent})` → 200.

### Database Operations
Wide surface across `User`, `Application`, `OAuthClient`, `Workspace`, `UserSession`, `SigningKey`, `ApiKey` — each individually documented per-endpoint in the scratch research (see Part 3 for the consolidated table). Notably: user "delete" is a **soft delete** (`isActive:false`, email rewritten to `deleted_<ts>_<id>`), not a hard delete.

### Middleware
`authenticate, requireInternalAdmin, requirePermission("authcore.<specific>")` on every route.

### Security
Fine-grained permission-per-action (not just role-per-page) — e.g. viewing users vs. suspending them vs. deleting them are three separate permissions, allowing least-privilege staff roles (as seeded: `SUPPORT_ADMIN` can suspend but not delete).

### Error Flow
401 (unauthenticated), 403 (no internal-admin role at all, or missing the specific permission), 404 (resource not found).

### Success Flow
200 with the mutated resource / confirmation; admin-app UI refetches the relevant list.

### Side Effects
`AdminAuditLog` entry on essentially every mutating action (two documented exceptions with no audit call: OAuth-client enable/disable, and the platform-wide API-key revoke endpoint — asymmetric vs. their developer-facing counterparts).

---

## 2.20 Health, Metrics, Discovery (Infrastructure Endpoints)

### Purpose
Unauthenticated infrastructure surface: OIDC discovery document, health/readiness/liveness probes, and metrics (one authenticated JSON view, one **unauthenticated** Prometheus-text view).

### Entry Point
`GET /.well-known/openid-configuration`, `GET /health[/readiness|/liveness]`, `GET /metrics[/prometheus]`.

### Complete Request Flow
Discovery: resolves `issuer`, endpoints, and (only if `?client_id=` resolves to a real client) a per-client `jwks_uri` — there is no single global JWKS since keys are per-client. Health: `checkDatabase` (`SELECT 1`), `checkRedis` (`PING`), `checkKeys` (table reachability, not a specific key) — `/health` returns 503 if any fails; `/liveness` never checks dependencies (pure process check). Metrics: in-memory counters (`totalRequests`, `totalErrors`, `averageResponseTime` over last 1000 requests, `tokensIssued`, etc.), reset on process restart, no cross-instance aggregation.

### Security
`GET /metrics` (JSON) requires `authenticate, requireAdmin`; `GET /metrics/prometheus` (text) has **no auth at all** — an intentional asymmetry matching typical Prometheus scrape conventions, but worth flagging as an access-control inconsistency between the two views of the same data.

### Error Flow
503 (health/readiness failure).

### Side Effects
None (all read-only).

---

## 2.21 Console/Admin Account Settings (Profile, Theme, Preferences)

### Purpose
Self-service account settings shared in spirit (not code) across `apps/accounts`, `apps/authcore-console`, and `apps/admin` — profile fields, password change, theme, and (accounts-only) a raft of purely-cosmetic, **not backend-persisted** preference tabs.

### Frontend
`SettingsModal`/`console-settings-modal.tsx`/theme toggles in each app.

### Database-Backed vs. Local-Only (important distinction for spec accuracy)
- **Persisted server-side** (`PUT /users/me`): `givenName`, `familyName`, `picture`.
- **Persisted server-side** (dedicated endpoints): password, MFA, passkeys, sessions (all covered above).
- **`localStorage`-only, never sent to backend**: `apps/accounts`'s General tab "About" fields (bio/company/website/location), Appearance tab (theme choice IS applied via `data-theme`, but "accent color"/"compact mode" are inert placeholders), Language & Region tab (timezone/date/time format — all cosmetic, unused elsewhere). Console's own UI theme (`authcore-theme` key) is likewise local-only, separate from the per-*client* `appearance` field that theme's the *hosted* OAuth pages.
- **Non-functional UI stubs** (buttons present, no handler or backend route): "Download your data", "Delete your account" (Data & Privacy tab), Billing tab (all apps), Notifications tab.

This distinction matters because a superficial reading of the UI would suggest a much larger backend surface than actually exists — most of the "Settings" surface area in `apps/accounts` is cosmetic.

---

# PART 3 — API REFERENCE (Consolidated)

The full endpoint-by-endpoint reference (method, path, middleware chain, controller, service, DB tables, request/response shape, status codes) is documented per-module in Part 2 above and in the Route Map (Part 4). Below is the consolidated list of every distinct route registered in `packages/server/src/index.ts`, grouped by router mount point.

| Mount | Router file | Auth model |
|---|---|---|
| `/` (root) | `discovery/discovery.routes.ts` | public |
| `/oauth` | `oauth/oauth.routes.ts` | mixed (public authorize/callback/consent/deny/sso, Bearer/cookie userinfo/revoke) |
| `/users` | `users/users.routes.ts` + `passkeys/passkey.routes.ts` (also `/users`) | mixed (public signup/login/passkey-login/forgot-password, `authenticate` for `/me/*`) |
| `/clients` | `clients/clients.routes.ts` (+ sub-routers `keys`, `webhooks`, `api-keys`, `users`, `sessions` all `mergeParams` under `/clients/:id/...`) | `authenticate` + ownership (`requireClient`/`requireWorkspace`) |
| `/audit` | `audit/audit.routes.ts` | `authenticate` (+ `requireAdmin` for the legacy all-logs views) |
| `/health` | `health/health.routes.ts` | public |
| `/metrics` | `metrics/metrics.routes.ts` | mixed (JSON=admin, Prometheus text=public) |
| `/sessions` | `session/session.routes.ts` | `authenticate` |
| `/internal-admin` | `internal-admin/internal-admin.routes.ts` | `authenticate` + `requireInternalAdmin` + per-route `requirePermission` |
| `/workspaces` | `workspaces/workspaces.routes.ts` | `authenticate` |

Every distinct path (100+ endpoints total) is enumerated with full detail in the per-feature sections of Part 2. Endpoints of particular note:

- **Client-secret / API-key / webhook-secret "shown once" pattern** is uniform across `POST /clients`, `POST /clients/:id/rotate-secret`, `POST /clients/:id/api-keys`, `POST /clients/:id/webhooks` — the raw secret exists only in the mutation response, never retrievable again.
- **`POST /oauth/revoke` always returns 200** regardless of token validity (RFC 7009).
- **`GET /metrics/prometheus` has no auth**, unlike `GET /metrics` (JSON).

---

# PART 4 — ROUTE MAP

```
/                                                        [public] OIDC discovery
  GET  /.well-known/openid-configuration

/oauth
  GET  /authorize                        [rate:api]      begin authorization_code+PKCE flow
  POST /callback                         [rate:api]      complete login step -> consent or code
  POST /consent                          [rate:api]      approve scopes -> code
  POST /deny                             [rate:api]      deny -> error redirect
  POST /token                            [rate:auth]     exchange code or refresh_token
  GET  /userinfo                         [Bearer/cookie] OIDC userinfo
  POST /revoke                           [Bearer/cookie] RFC 7009 token revocation
  GET  /sso/accounts                     [rate:api]      list recognized accounts (SSO)
  POST /sso/select                       [rate:api]      choose recognized account
  GET  /providers/:provider/start        [rate:api]      federated broker start (google|github)
  GET  /providers/:provider/callback     [rate:api]      federated broker callback

/users
  POST /signup/start                     [rate:auth]
  POST /signup/verify                    [rate:sensitive]
  POST /signup/resend                    [rate:sensitive]
  POST /login                            [rate:auth]
  POST /verify-mfa                       [rate:auth]
  POST /forgot-password                  [rate:sensitive]
  POST /reset-password                   [rate:sensitive]
  GET  /auth/google[/callback]           [rate:auth]     dashboard social login
  GET  /auth/github[/callback]           [rate:auth]
  POST /logout                           [authenticate]
  GET  /me                               [authenticate]
  PUT  /me                               [authenticate, rate:api]
  POST /me/change-password               [authenticate, rate:sensitive]
  POST /me/send-verification             [authenticate]
  GET  /verify-email                     [public]
  POST /me/onboarding-complete           [authenticate]
  POST /me/security-verification/request [authenticate, rate:sensitive]
  POST /me/security-verification/confirm [authenticate, rate:sensitive]
  GET  /me/mfa/status                    [authenticate]
  POST /me/mfa/setup                     [authenticate]
  POST /me/mfa/enable                    [authenticate]
  POST /me/mfa/disable                   [authenticate, rate:sensitive]
  POST /me/mfa/verify-backup             [authenticate]
  GET  /me/consents                      [authenticate]
  DELETE /me/consents/:clientId          [authenticate]
  GET  /me/passkeys                      [authenticate]
  POST /me/passkeys/register/options     [authenticate, rate:sensitive]
  POST /me/passkeys/register/verify      [authenticate, rate:sensitive]
  DELETE /me/passkeys/:id                [authenticate, rate:sensitive]
  POST /login/passkey/options            [rate:auth]
  POST /login/passkey/verify             [rate:auth]

/clients
  POST /                                 [authenticate, requireWorkspace, rate:api]
  GET  /mine                             [authenticate, requireWorkspace]
  GET  /:id                              [authenticate]
  PUT  /:id                              [authenticate, rate:api]
  POST /:id/rotate-secret                [authenticate, rate:sensitive]
  DELETE /:id                            [authenticate]
  DELETE /:id/purge                      [authenticate]
  POST /:id/activate                     [authenticate]
  GET  /:id/oauth-providers              [authenticate]
  PUT  /:id/oauth-providers/:provider    [authenticate, rate:api]
  DELETE /:id/oauth-providers/:provider  [authenticate]
  GET  /                                 [authenticate, requireAdmin]  (legacy list-all)
  /:id/keys
    GET  /.well-known/jwks.json          [public]
    GET  /                               [authenticate, requireClient]
    GET  /health                         [authenticate, requireClient]
    POST /rotate                         [rate:sensitive, authenticate, requireClient]
    GET  /:kid/status                    [authenticate, requireClient]
  /:id/webhooks
    POST / , GET / , PUT /:webhookId , DELETE /:webhookId   [authenticate, requireClient]
  /:id/api-keys
    POST / , GET / , DELETE /:apiKeyId                       [authenticate, requireClient]
  /:id/users
    GET / , POST /:userId/suspend , /unsuspend , DELETE /:userId  [authenticate, requireClient]
  /:id/sessions
    GET / , POST /:sessionId/revoke                           [authenticate, requireClient]

/audit
  GET  /mine                             [authenticate, requireWorkspace]
  GET  /usage-summary                    [authenticate, requireWorkspace]
  GET  /mine/client/:clientId            [authenticate]
  GET  / , /today , /stats , /user/:userId , /client/:clientId , /correlation/:id   [authenticate, requireAdmin]

/health
  GET / , /readiness , /liveness         [public]

/metrics
  GET /                                  [authenticate, requireAdmin]
  GET /prometheus                        [public]

/sessions
  GET / , DELETE /others , DELETE /revoke-all-sessions , DELETE /:sessionToken  [authenticate]

/internal-admin        [authenticate, requireInternalAdmin, requirePermission(...) per-route]
  GET  /me
  GET  /stats , /stats/trends , /analytics , /jobs , /system-health , /settings
  GET  /users , /users/:id
  POST /users/:id/suspend , /unsuspend , /force-password-reset , /require-email-verification , /revoke-sessions
  DELETE /users/:id
  GET  /applications , /applications/:id
  POST /applications/:id/enable , /disable
  DELETE /applications/:id
  GET  /oauth-clients , /oauth-clients/:id
  POST /oauth-clients/:id/enable , /disable
  DELETE /oauth-clients/:id
  GET  /audit-logs , /admin-audit-logs , /security-events
  GET  /sessions
  DELETE /sessions/:id
  GET  /signing-keys
  POST /signing-keys/rotate-all , /signing-keys/:oauthClientId/rotate
  GET  /api-keys
  POST /api-keys/:id/revoke
  GET  /emails
  POST /emails/send
  GET  /workspaces , /workspaces/:id
  DELETE /workspaces/:id
  GET  /administrators , /administrators/roles , /administrators/permissions
  POST /administrators/roles/assign
  DELETE /administrators/:userId/roles/:roleId

/workspaces
  POST / , GET /mine , GET /:id , PUT /:id   [authenticate]
```

---

# PART 5 — DATABASE MAP

Full Prisma schema documented model-by-model with every field, relation, index, and constraint in the research (condensed here to table purpose + relationships; see the seed/migration history in `packages/server/prisma` for the complete column list).

| Table | Purpose | Key relations | Notable constraints |
|---|---|---|---|
| `users` | Every human account (end users, developers, staff — one table for all) | 1:N to almost everything | unique `email`, `username`, `googleId`, `githubId` |
| `passkey_credentials` | WebAuthn credentials | → `users` | unique `credentialId` |
| `applications` | Developer's "project" (branding, sign-in config) | → `owner(User)`, `workspace`; 1:N `oauth_clients` | — |
| `oauth_clients` | Protocol credentials (1:1 with `applications`) | → `application` (Cascade delete) | unique wire-protocol `clientId`; **id is `cuid()`, not `uuid()`** (only table that differs) |
| `application_oauth_providers` | Dev's own Google/GitHub app creds, per application | → `application` | unique `(applicationId, provider)` |
| `sso_sessions` | "Recognized account" browser cookie mapping | → `user` | unique `(browserToken, userId)` |
| `redirect_uris` | Registered callback URLs | → `oauth_client` (Cascade) | unique `(oauthClientId, redirectUri)` |
| `authorization_codes` | Single-use OAuth codes | → `oauth_client`, `user` | unique `codeHash` |
| `access_tokens` | Issued access token hashes | → `oauth_client`, `user` | unique `tokenHash` |
| `refresh_tokens` | Issued refresh token hashes, rotation family tracking | → `oauth_client`, `user` | unique `tokenHash`; `family` groups a rotation chain |
| `token_blacklist` | Explicitly revoked token hashes (defense-in-depth vs. DB-only revocation) | — | unique `tokenHash` |
| `user_consents` | Per-user-per-client scope grants | → `user`, `oauth_client` | unique `(userId, oauthClientId)` |
| `mfa_backup_codes` | Single-use TOTP backup codes | → `user` | unique `(userId, codeHash)` |
| `password_resets` | Reset tokens | → `user` | unique `tokenHash` |
| `user_sessions` | First-party browser sessions | → `user` | unique `sessionToken` |
| `signing_keys` | Per-client RSA keypairs (encrypted private key) | → `oauth_client` | unique `kid` |
| `verification_tokens` | Email verification tokens | → `user` | unique `token` |
| `audit_logs` | Developer/end-user-facing activity trail | → `actor/targetUser(User)`, `application`, `oauth_client`, `workspace` (all optional) | — |
| `admin_roles` | Staff RBAC roles (5 seeded system roles) | 1:N `admin_role_permissions`, `admin_user_roles` | unique `name` |
| `admin_permissions` | Static permission catalog | 1:N `admin_role_permissions` | unique `name` |
| `admin_role_permissions` | Join table | composite PK `(roleId, permissionId)`, Cascade both sides |
| `admin_user_roles` | Staff→role grants | composite PK `(userId, roleId)`, Cascade both sides; nullable `assignedBy` |
| `admin_audit_logs` | Staff action trail (separate from `audit_logs`) | → `actor/targetUser(User)` | — |
| `workspaces` | Ownership/grouping boundary above `applications` | → `owner(User)`; 1:N `applications` | unique `slug`; **no cascade** from `applications.workspaceId` |
| `webhook_subscriptions` | Per-client event subscriptions | → `owner(User)`, `oauth_client` | — |
| `api_keys` | Per-client machine credentials | → `owner(User)`, `oauth_client` | unique `keyHash` |

**Cross-cutting note**: `AuditLog` and `AdminAuditLog` are the two audit systems — never merged, never cross-referenced. `purgeOne` (client hard-delete) nulls `AuditLog.oauthClientId`/`applicationId` rather than deleting the log rows, preserving history through client deletion — but `admin-rbac`'s equivalent path (`DELETE /internal-admin/oauth-clients/:id`) does a **plain hard delete**, not the full cascading purge, and relies on FK constraints alone.

---

# PART 6 — FRONTEND MAP

## apps/accounts (port 3000) — end-user portal

| Route | Protection | Purpose |
|---|---|---|
| `/` | public | Marketing landing page |
| `/auth/login`, `/auth/signup`, `/auth/forgot-password`, `/auth/reset-password`, `/verify-email` | public | Platform-wide auth flows |
| `/dashboard` | `AuthGuard` | Home: stats, MFA nudge, recent activity |
| `/dashboard/activity` | `AuthGuard` | Full paginated activity log |
| `/dashboard/sessions` | `AuthGuard` | Devices/sessions, revoke |
| `/dashboard/third-party-apps` | `AuthGuard` | Connected app consents, revoke |
| `/dashboard/wallet` | `AuthGuard` | "Coming soon" placeholder |
| `/api/debug/cookies` | N/A | Local Next.js route handler, echoes cookie presence — debug-only |

No `middleware.ts`; protection entirely client-side (`AuthGuard` + axios 401 interceptor). Dependency of note: `iron-session` is installed but **unused** (dead dependency, no import found anywhere in `src`).

## apps/oauth (port 3002) — hosted authorization UI

`/login`, `/choose-account`, `/consent`, `/mfa`, `/signup` — see §2.9. No auth context, no middleware, no persistent state; purely query-param-driven.

## apps/authcore-console (port 3001) — developer console

24 routes across marketing, auth, onboarding, workspace-level (overview/clients/organisations/docs/upgrade), and per-application (config/users/sessions/security[stub]/api-keys/webhooks/signing-keys/audit-logs/usage/groups[stub]/roles-permissions[stub]). Full detail in §2.10–§2.15. `AuthGuard` additionally enforces a **forced onboarding redirect** if `!user.onboardingCompletedAt`.

## apps/admin (port 3003) — internal staff panel

20 routes under `(dashboard)/`, one per moderation/observability area (§2.19), each individually permission-gated via `hasPermission()` reading the RBAC set from `GET /internal-admin/me`. `AuthGuard` here has a third state beyond loading/redirect — `isAuthenticatedNonAdmin` (valid AuthCore login, zero internal-admin roles) renders an "Access denied" card rather than redirecting, since the user genuinely is logged in, just not authorized for this app.

## apps/project-architecture (port 3003*) — internal dev tool, not part of the product

7 routes (`/`, `/accounts`, `/console`, `/oauth`, `/server`, `/sdk`, `/pages[/view]`) rendering an interactive reactflow diagram sourced entirely from a static, hand-curated `architecture-map.json` at the repo root — **zero live API calls**. One component (`OverviewGraphPage` + `build-graph.ts`) is fully implemented but unreferenced by any route (orphaned/dead code, superseded by the simpler package-diagram home page). *Shares port 3003 with `apps/admin` in its dev script — the two are not intended to run concurrently.*

## Shared frontend patterns across all 5 apps
- No global state library (Redux/Zustand/etc.) anywhere — plain React Context + `useState`/`useEffect`.
- No React Query/SWR — all data fetching is manual `axios` calls in `useEffect`.
- Every app implements its **own independent** `AuthGuard`, `auth-context.tsx`, `use-api.ts`, password-strength validator, and OTP-input component — no shared UI/logic package exists between the frontends despite ~80% code similarity in these pieces.
- Cookie-based auth throughout; `x-app-type` header (`accounts`/`console`/`admin`) lets one backend distinguish which frontend is calling and issue app-scoped cookie names (`{app}_access_token`/`{app}_refresh_token`), enabling one browser to hold independent sessions for all three apps simultaneously.

---

# PART 7 — MIDDLEWARE MAP

| Middleware | File | Used by | Injects | Failure |
|---|---|---|---|---|
| `authenticate` (session-aware) | `middleware/auth.middleware.ts` | `/users/*`, `/sessions/*`, most of `/clients/*` | `req.user = {id, clientId, scope, role}` — via `UserSession` cookie, with silent access-token refresh on expiry (calls `rotateCookieRefreshToken`) | 401 `missing_session` |
| `authenticate` (resource-server) | `middleware/oauth-auth.middleware.ts` | `/oauth/userinfo`, `/oauth/revoke` | same `req.user` shape, via Bearer header or app cookie, **no refresh logic** | 401 `invalid_token`/`token_expired` (hard fail, no silent refresh) |
| `requireAdmin` | both auth middleware files (duplicated, not shared) | legacy admin-only routes (`/clients` list-all, `/audit` admin views, `/metrics`) | — | 403 |
| `requireScope(...)` | both auth middleware files | not observed wired to any route in this audit | — | 403 `insufficient_scope` |
| `requireClient` | `middleware/client.middleware.ts` | all `/clients/:id/*` sub-resources | `req.client = {id, ownerId, workspaceId}` | 404 (not found / is "system" client), 403 `forbidden` (not owner/admin) |
| `requireWorkspace` | `middleware/workspace.middleware.ts` | `/clients` create/list, `/audit/mine*` | `req.workspaceId` | 403 `invalid_workspace` |
| `requireInternalAdmin` | `middleware/admin-permission.middleware.ts` | every `/internal-admin/*` route | — | 401 (no `req.user`), 403 (zero admin roles) |
| `requirePermission(name)` | `middleware/admin-permission.middleware.ts` | every `/internal-admin/*` route, per-endpoint | — | 403 "Missing required permission" |
| `rateLimitByIp(tier)` / `rateLimitByUser(tier)` | `middleware/rate-limit.middleware.ts` | see tier table in §2.1–§2.6 | — | 429 `rate_limit_exceeded` (+ audit `RATE_LIMIT_EXCEEDED`) |
| `metricsMiddleware` | `metrics/metrics.middleware.ts` | global, mounted before all routers | — (records to in-memory `MetricsService`) | never fails the request |
| `errorMiddleware` | `middleware/error.middleware.ts` | global, mounted last | converts `AppError`→`{error,message}`+status; other errors→500 | terminal handler |
| `session.middleware.ts` | **dead code** — imported but never `app.use()`'d | — | — | N/A |
| `helmet()`, `cors()`, `express.json()`, `cookieParser()`, `express.urlencoded()` | global stack, `index.ts` | all routes | standard | standard |

Global execution order (`index.ts`): `helmet` → `cors` (4 whitelisted first-party origins, credentialed) → `express.json` → `cookieParser` → `express.urlencoded` → `metricsMiddleware` → routers (discovery, oauth, users, passkeys, clients, audit, health, metrics, sessions, internal-admin, workspaces) → `errorMiddleware`.

---

# PART 8 — AUTHENTICATION & AUTHORIZATION FLOW

## Login (password)
See §2.2 sequence diagram.

## Register
See §2.1 sequence diagram.

## OAuth2/OIDC Authorization Code + PKCE
See §2.3 sequence diagram — the canonical flow, mandatory S256 PKCE.

## Refresh Token Rotation — Two Divergent Implementations

```mermaid
flowchart TD
  A[Access token expired] --> B{Which client type}
  B -->|Third-party server-to-server, POST oauth token refresh grant| C[rotateRefreshToken]
  B -->|First-party dashboard app, silent cookie refresh| D[rotateCookieRefreshToken]
  C --> C1[New family id generated on every rotation]
  C1 --> C2[Reuse detection only catches the immediately preceding token]
  D --> D1[Family preserved across rotations, race-safe via Redis lock and grace cache]
  D1 --> D2[Reuse detection catches replay of any token in the whole chain]
  D --> D3[On reuse - revokes entire family and all of the user's access tokens]
```

This asymmetry (documented in the server-core research) is a genuine inconsistency worth flagging: the server-to-server refresh grant used by third-party integrations has weaker reuse-detection than the cookie-based refresh used internally.

## Token Revocation
`POST /oauth/revoke` (RFC 7009) — always 200. Bulk revocation helpers: `revokeAllUserTokens`, `revokeFamilyTokens`, `revokeSessionById` (scoped to one client), `revokeAllUserTokensForClient`, `revokeAllTokensForClient` (client deactivation/purge).

## Session Validation
`authenticate` (session-aware): `session_token` cookie → `UserSession` lookup → baseline `req.user` from the session's own user record → then overwritten by the resolved JWT payload from the access-token cookie (verify, or silently refresh-and-reset-cookies on `token_expired`).

## Cookie Handling
Three cookies per first-party login: `session_token` (30d, httpOnly, cross-app), `{app}_access_token` (15m), `{app}_refresh_token` (7d) — `{app}` resolved from `X-App-Type` header or `Origin` port, giving one browser independent sessions per first-party app.

## Bearer Tokens
Used by third-party resource-server calls (`Authorization: Bearer <access_token>`) against `/oauth/userinfo` and `/oauth/revoke`, verified via `middleware/oauth-auth.middleware.ts` with no refresh fallback (correct for a stateless resource server).

## JWT Verification
`tokenService.verifyAccessToken`: blacklist check → `kid` extraction → per-client key lookup → `jwt.verify(RS256)` → defense-in-depth `key.clientId === payload.clientId` check → distinguishes `token_expired` (401, triggers silent refresh upstream) from `invalid_token` (401, hard fail).

## OAuth Flow (Broker federated identity)
See §2.4.

## Role / Permission / Ownership Verification
- **Role** (legacy, coarse): `User.role === "ADMIN"` — used by `requireAdmin` in a handful of legacy routes (`/clients` list-all, `/audit` admin views, `/metrics`).
- **Permission** (RBAC, fine-grained): `authcore.<category>.<action>` via `AdminUserRole`→`AdminRole`→`AdminRolePermission`, used exclusively by `/internal-admin/*`.
- **Ownership**: `Application.ownerId === req.user.id` (or admin override, inconsistently applied — some client-mutation endpoints allow admin bypass, others are owner-only with no exception, as detailed in §2.10).

---

# PART 9 — FILE REFERENCES

## Backend (`packages/server/src`)
- **Bootstrap**: `index.ts`
- **OAuth protocol**: `oauth/oauth.routes.ts`, `oauth/controllers/{authorize,token,userinfo,revoke,federated-auth}.controller.ts`, `oauth/services/{authorization-code,consent-flow,federated-identity,scope}.service.ts`, `oauth/validators/{authorize,token}.validator.ts`
- **Tokens**: `token/token.service.ts`, `token/blacklist.service.ts`
- **Users/auth**: `users/{auth,profile}.controller.ts`, `users/user.service.ts`, `users/user.repository.ts`, `users/{google-auth,github-auth}.service.ts`, `users/mfa.service.ts`, `users/users.routes.ts`
- **Password**: `password/password.service.ts`
- **Passkeys**: `passkeys/{passkey.controller,passkey.service,passkey.repository,passkey.routes}.ts`
- **Security verification**: `security/{security-verification.controller,security-verification.service}.ts`
- **Sessions**: `session/{session.controller,session.service,session.repository,session.routes,session.middleware(dead)}.ts`
- **SSO**: `sso/{sso.controller,sso.service}.ts`
- **Clients**: `clients/{client.controller,client.service,client.repository,client-oauth-provider.service,client-retention.job,client-sessions.controller,client-sessions.routes,client-users.controller,client-users.routes,system-client.service,client.constants,clients.routes}.ts`
- **Keys**: `keys/{jwks.controller,key.service,key.repository,keys.routes}.ts` (`key-store.service.ts` is dead/empty)
- **Workspaces**: `workspaces/{workspace.controller,workspace.service,workspace.repository,workspaces.routes}.ts`
- **API Keys**: `api-keys/{api-keys.controller,api-keys.repository,api-keys.routes}.ts`
- **Webhooks**: `webhooks/{webhooks.controller,webhooks.service,webhooks.repository,webhooks.routes,webhooks.types}.ts`
- **Audit**: `audit/{audit.controller,audit.service,audit.repository,audit.routes}.ts`
- **Admin RBAC**: `admin-rbac/{permission.service,admin-audit.service,permissions.catalog}.ts`
- **Internal admin**: `internal-admin/{administrators,applications,audit,emails,sessions,signing-keys,system,users,workspaces}.controller.ts` + matching `.service.ts` files, `internal-admin.routes.ts`
- **Discovery/Health/Metrics/Email**: `discovery/*`, `health/*`, `metrics/*`, `email/{email.service,verification.controller}.ts`
- **Middleware**: `middleware/{auth,oauth-auth,client,workspace,admin-permission,rate-limit,error}.middleware.ts`
- **Lib**: `lib/{env,prisma,redis,email,app-type,encryption.service,test-connections}.ts`
- **Types**: `types/express.d.ts`
- **Database**: `prisma/schema.prisma`, `prisma/seed.ts`, `prisma/migrations/*`

## SDK (`packages/authcore-sdk/src`)
`client.ts` (`AuthCore` class), `config.ts`, `oauth.ts`, `jwks.ts`, `verify.ts`, `userinfo.ts`, `session.ts`, `middleware.ts`, `passport.ts`, `types.ts`, `errors.ts`, `utils.ts`, `index.ts`

## Frontends
- **apps/accounts**: `src/app/**`, `src/components/dashboard/**`, `src/context/auth-context.tsx`, `src/hooks/{use-api,use-auth,use-local-preference}.ts`, `src/lib/{passkey,activity-log,cn}.ts`
- **apps/oauth**: `src/app/{login,choose-account,consent,mfa,signup}/page.tsx`, `src/components/**`, `src/lib/appearance.ts`
- **apps/authcore-console**: `src/app/**`, `src/context/{auth-context,workspace-context}.tsx`, `src/components/{console-sidebar,console-settings-modal,workspace-switcher,global-search}.tsx`, `src/lib/{passkey,search-index,signin-options,cn}.ts`
- **apps/admin**: `src/app/**`, `src/context/auth-context.tsx`, `src/components/{admin-sidebar,auth-guard,pagination,sparkline}.tsx`, `src/hooks/{use-api,use-auth}.ts`
- **apps/project-architecture**: `src/app/{page,accounts,console,oauth,server,sdk,pages}/page.tsx`, `src/components/{graph-view,package-diagram,*-page}.tsx`, `src/lib/build-*.ts`

---

# PART 10 — FEATURE DEPENDENCY GRAPH

```
Registration (email/pass or federated)
    ↓
Personal Workspace (auto-created)
    ↓
Login (password / social / passkey) ──→ MFA step-up (if enabled & not app-overridden)
    ↓
First-party Session (UserSession + cookies)
    ↓
    ├─→ Accounts Dashboard ──→ Security Settings (MFA, Passkeys, Password)
    │                      └─→ Sessions & Devices
    │                      └─→ Third-Party App Consents ──→ (revoke) → Token Revocation
    │
    └─→ Console Dashboard (per Workspace)
             ↓
        OAuth Client ("Application") Registration
             ↓
             ├─→ Redirect URIs / Scopes / Sign-in Methods / Appearance config
             ├─→ Federated Provider Credentials (bring-your-own Google/GitHub)
             ├─→ Signing Keys (lazy-provisioned on first token issuance)
             ├─→ API Keys (developer machine access)
             ├─→ Webhooks (event subscriptions)
             ├─→ End-User Consent Moderation (suspend/unsuspend/delete)
             └─→ Audit Logs / Usage Analytics (read views over AuditLog)
                      ↓
             Client Deactivation ──(30-day retention)──→ Client Retention Job (hard purge)

Third-party App
    ↓
GET /oauth/authorize (requires a registered OAuth Client above)
    ↓
apps/oauth UI (login/choose-account/mfa/consent) ──uses──→ Login + MFA + SSO (all above)
    ↓
Authorization Code ──(PKCE S256)──→ POST /oauth/token
    ↓
Access/ID/Refresh Token Set ──(signed by)──→ Signing Keys (above)
    ↓
    ├─→ GET /oauth/userinfo (resource server call)
    ├─→ Refresh rotation (silent, on expiry)
    └─→ POST /oauth/revoke (logout / disconnect)

Internal Admin Panel (apps/admin)
    ↓
Admin RBAC (independent of everything above except sharing the User table)
    ↓
Moderates: Users, Applications/OAuth Clients, Workspaces, Sessions, Signing Keys,
           API Keys, Email, Audit Logs — i.e. every feature above, from the outside,
           via /internal-admin/* only.

packages/authcore-sdk
    ↓
Consumed by EXTERNAL third-party applications only (not by any first-party app in
this repo) to implement the "Third-party App" role in the OAuth flow above.

apps/project-architecture
    ↓
Standalone documentation/visualization tool with no runtime dependency on, or
data flow from, any of the above — reads a static architecture-map.json file only.
```

---

# PART 11 — AUTHCORE SDK (`@authcore/sdk`) DEEP DIVE

This part documents `packages/authcore-sdk` end-to-end: what it is for, every exported piece, exactly how each one works internally, how they call each other, and how an external developer wires it into their own application. Read this part on its own — it does not assume you've read the backend sections, though it cross-references the backend endpoints the SDK talks to (all documented in Parts 2–4).

## 11.1 What this package is and who uses it

`@authcore/sdk` is a **server-side Node.js library** published for **external third-party applications** — i.e., the customers of the AuthCore platform who registered an OAuth Client via `apps/authcore-console` (Part 2, §2.10) and now need to actually implement "Sign in with AuthCore" in their own backend. It is **not used by any first-party app in this repo** (`apps/accounts`, `apps/oauth`, `apps/authcore-console`, `apps/admin` all talk to the backend directly with raw `axios` calls and hand-rolled cookie logic — see Part 6). The SDK exists purely to save *other people's* backends from having to reimplement the OAuth Authorization Code + PKCE dance, JWT/JWKS verification, and session-cookie management by hand.

Its single runtime dependency is `jose` (JWT/JWK operations). `express` and `passport` are **optional peer dependencies** — you only need them if you use the corresponding SDK sub-modules.

### Package entry points
The package publishes three separate importable paths, each compiled to its own bundle so that pulling in the core client never drags in Express or Passport:

| Import path | File | Requires |
|---|---|---|
| `@authcore/sdk` | `dist/index.js` (from `src/index.ts`) | nothing extra — pure `jose` |
| `@authcore/sdk/middleware` | `dist/middleware.js` (from `src/middleware.ts`) | `express` (peer dep) |
| `@authcore/sdk/passport` | `dist/passport.js` (from `src/passport.ts`) | nothing extra — implements Passport's strategy contract by duck-typing, no `passport` import at all |

### The five things the SDK does, end to end
1. **Discover** AuthCore's OIDC endpoints for a given issuer (one HTTP call, cached).
2. **Drive the Authorization Code + PKCE redirect flow** (build the login URL, then exchange the returned `code` for tokens).
3. **Verify tokens locally** — access tokens and ID tokens are verified entirely offline via RS256 signature check against AuthCore's JWKS. There is **no token-introspection network call anywhere in the SDK** — trust is established purely through signature verification against cached public keys.
4. **Call `/oauth/userinfo`** to fetch the authenticated user's profile claims.
5. **Optionally manage a first-party session** for the consuming app — an AES-256-GCM-encrypted, httpOnly cookie holding the token set, with silent refresh-token rotation baked in.

Everything below is one of these five things, or plumbing that supports them.

---

## 11.2 Configuration & Discovery — `src/config.ts`

### `resolveConfig(config: AuthCoreConfig = {}): ResolvedConfig`
The very first thing that runs, inside the `AuthCore` constructor. Merges whatever you pass in code with these environment variables (env wins only where you didn't pass an explicit value):

| Env var | Maps to |
|---|---|
| `AUTHCORE_ISSUER` | `issuer` |
| `AUTHCORE_CLIENT_ID` | `clientId` |
| `AUTHCORE_CLIENT_SECRET` | `clientSecret` |
| `AUTHCORE_REDIRECT_URI` | `redirectUri` |
| `AUTHCORE_SCOPE` | `scope` |
| `AUTHCORE_SESSION_SECRET` | `sessionSecret` |

Validation performed here (all synchronous, all throw `ConfigurationError` immediately — nothing about this is deferred to first use):
- `issuer` and `clientId` are required — missing either throws immediately.
- `issuer` must parse as a valid `http(s)://` URL.
- If `sessionSecret` is supplied (only needed if you'll use session-cookie features), it must be **at least 32 characters** — this becomes the AES-256-GCM key material later.
- Trailing slash is stripped from `issuer` so URL-joining later never produces `//`.

Defaults applied if not overridden: `scope = "openid profile email"`, `jwksCacheMaxAgeMs = 3600000` (1 hour), `sessionCookieName = "authcore_session"`, `sessionRefreshSkewSeconds = 30`, `sessionMaxAgeSeconds = 604800` (7 days).

### `discoverEndpoints(issuer, fetchImpl, clientId): Promise<DiscoveryDocument>`
Called lazily (see `AuthCore.getDiscoveryDocument()` below), not at construction time — so a misconfigured/unreachable issuer doesn't crash your app at boot, only at first actual use.

```mermaid
sequenceDiagram
  participant App as Consuming app
  participant SDK as AuthCore SDK
  participant AC as AuthCore backend

  App->>SDK: any method that needs endpoints, e.g. getAuthorizationUrl
  SDK->>SDK: getDiscoveryDocument, check cached promise
  alt not cached yet
    SDK->>AC: GET {issuer}/.well-known/openid-configuration?client_id=...
    AC-->>SDK: discovery document JSON
    SDK->>SDK: validate all required fields are present
    SDK->>SDK: cache the resolved promise for reuse
  end
  SDK-->>App: DiscoveryDocument
```

Validation: throws `DiscoveryError` on network failure, non-2xx status, or if any of `issuer`, `authorization_endpoint`, `token_endpoint`, `userinfo_endpoint`, `jwks_uri`, `revocation_endpoint` is missing from the response. This directly matches what the backend's own `GET /.well-known/openid-configuration` returns (Part 2, §2.20) — the SDK is simply a typed client over that document.

---

## 11.3 The `AuthCore` Class — `src/client.ts`

This is the one object you instantiate and keep alive for the lifetime of your app (a singleton, not one-per-request). Everything else in the SDK is either called by it or called on it.

```ts
const authcore = new AuthCore({
  issuer: "https://auth.yourcompany.com",
  clientId: "your-client-id",
  clientSecret: "your-client-secret",   // only for CONFIDENTIAL clients
  redirectUri: "https://yourapp.com/auth/callback",
  sessionSecret: process.env.SESSION_SECRET, // only needed for cookie-session features, 32+ chars
});
```

The constructor runs `resolveConfig` synchronously (throws immediately on bad config) and lazily creates two cached internal resources on first use:
- `discoveryPromise` — memoized result of `discoverEndpoints`.
- `jwksClient` — a `JwksClient` instance, created once the discovery document's `jwks_uri` is known.

### Method-by-method

**`getDiscoveryDocument(): Promise<DiscoveryDocument>`**
Memoizes `discoverEndpoints`. Importantly, if the underlying fetch *fails*, the cached promise is cleared (not left as a permanently-rejected promise) so the *next* call gets a fresh retry instead of being stuck failing forever until process restart.

**`getAuthorizationUrl(options?): Promise<AuthorizationUrlResult>`** — step 1 of login
This is what you call to build the URL you redirect the user's browser to.

```mermaid
sequenceDiagram
  participant App as Your login route
  participant SDK as AuthCore SDK
  participant AC as AuthCore backend

  App->>SDK: getAuthorizationUrl, optional redirectUri and scope override
  SDK->>SDK: resolve redirectUri, throw ConfigurationError if none available
  SDK->>AC: getDiscoveryDocument, cached after first call
  SDK->>SDK: generatePkce - random verifier and S256 challenge
  SDK->>SDK: generateState and generateNonce, unless caller supplied their own
  SDK->>SDK: buildAuthorizationUrl against authorization_endpoint
  SDK-->>App: url, state, nonce, codeVerifier
  App->>App: persist state, nonce, codeVerifier in your own session store
  App->>App: redirect browser to url
```

Returns `{ url, state, nonce, codeVerifier }`. **You are responsible for persisting `state`, `nonce`, and `codeVerifier`** somewhere tied to the user's browser (your own session/cookie mechanism — the SDK does not do this for you at this layer; the Passport strategy in §11.7 does it automatically via `req.session`). You'll need all three again when the callback comes in.

**`exchangeCodeForTokens({ code, codeVerifier, redirectUri? }): Promise<TokenSet>`** — step 2 of login
Called from your callback route once AuthCore redirects back with `?code=&state=`.

```mermaid
sequenceDiagram
  participant App as Your callback route
  participant SDK as AuthCore SDK
  participant AC as AuthCore backend

  App->>App: verify state query param matches what you persisted
  App->>SDK: exchangeCodeForTokens with code and codeVerifier
  SDK->>SDK: resolve redirectUri, throw ConfigurationError if none available
  SDK->>AC: POST token_endpoint, grant_type authorization_code
  Note right of AC: sends code, redirect_uri, client_id, client_secret, code_verifier
  AC-->>SDK: access_token, id_token, refresh_token, expires_in, scope
  SDK->>SDK: toTokenSet - normalize response, throw TokenExchangeError if access_token missing
  SDK-->>App: TokenSet
```

Throws `TokenExchangeError` (carrying `status` and `responseBody` for debugging) on any non-2xx response from the token endpoint, or if the response is missing `access_token` entirely.

**`refreshTokens(refreshToken: string): Promise<TokenSet>`**
POSTs `grant_type=refresh_token` to the same token endpoint. The interesting part is not the HTTP call itself but the **concurrency safety net** wrapped around it:
- `refreshInFlight` — a map of in-flight promises keyed by the refresh token being used. If two requests race in with the *same* (soon-to-be-stale) refresh token simultaneously, the second one **joins the first one's promise** instead of firing a second refresh call.
- `recentRefreshResults` — after a refresh succeeds, its result is cached for **10 seconds** (`REFRESH_GRACE_MS`), keyed by the *old* refresh token. A third request arriving moments later with the already-consumed old token gets the cached result instead of a hard failure.
- This exists specifically because AuthCore's third-party refresh grant has **no server-side grace period** and revokes the entire token family on reuse (see Part 2, §2.3 and the refresh-rotation flowchart in Part 8) — without this client-side protection, two tabs/requests refreshing at once would trigger AuthCore's reuse-detection and log the user out of everything.
- `pruneRecentRefreshResults()` lazily garbage-collects expired cache entries on every call — there's no background timer.

**`verifyAccessToken(token: string): Promise<AccessTokenClaims>`**
Lazily builds the `JwksClient` (from the discovery document's `jwks_uri`) on first call, then delegates to `verify.ts` (§11.5). This is what you'd call if you're accepting AuthCore-issued bearer tokens directly (e.g. a mobile client sending `Authorization: Bearer`), independent of the cookie-session feature.

**`verifyIdToken(token, options?: { nonce? }): Promise<IdTokenClaims>`**
Same JWKS machinery, additionally enforces `issuer` (must equal the discovery document's `issuer`) and `audience` (must equal your `clientId`). Pass the `nonce` you generated at `getAuthorizationUrl` time to get replay protection on the ID token specifically.

**`getUserInfo(accessToken: string): Promise<UserInfo>`**
GETs `userinfo_endpoint` with `Authorization: Bearer <accessToken>`. Throws `UnauthorizedError` on any non-2xx response. This is a live network call every time — it is **not** cached by the SDK (unlike JWKS), so call it sparingly (e.g. once at login, not on every request — use `verifyAccessToken`/session claims for per-request identity instead).

**Session methods** — see §11.6 for the full picture; briefly:
- `createSession(tokens): Promise<string>` — encrypts a token set into a cookie value.
- `readSession(cookieValue): SessionPayload | null` — decrypts without validating expiry.
- `getValidSession(cookieValue): Promise<SessionResult | null>` — the one that actually matters day-to-day: decrypts, re-verifies the embedded access token against JWKS, and silently refreshes if it's within `sessionRefreshSkewSeconds` of expiring.
- `getSessionCookieName(): string` — returns whatever `sessionCookieName` resolved to.

---

## 11.4 PKCE, State, Nonce & Token-Endpoint Calls — `src/oauth.ts`

The low-level building blocks `client.ts` composes. You would not normally call these directly — they're documented here so you understand exactly what security properties `getAuthorizationUrl`/`exchangeCodeForTokens` give you.

- **`generatePkce(): PKCEPair`** — `codeVerifier` is base64url of 32 cryptographically random bytes. `codeChallenge` is base64url of `SHA-256(codeVerifier)`. `method` is always `"S256"` — this matches the backend's hard requirement that PKCE be S256-only (Part 2, §2.3); there is no `plain` method support anywhere in this SDK, by design.
- **`generateState()` / `generateNonce()`** — each base64url of 16 random bytes. `state` protects against CSRF on the redirect; `nonce` protects the ID token specifically against replay.
- **`buildAuthorizationUrl(params)`** — pure URL construction against `authorization_endpoint`: `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `nonce`, `code_challenge`, `code_challenge_method=S256`.
- **`postForm(url, body)`** (internal helper) — POSTs `application/x-www-form-urlencoded`, throws `TokenExchangeError` on non-2xx.
- **`exchangeAuthorizationCode(params)`** / **`refreshAccessToken(params)`** — both call `postForm` against `token_endpoint` with the appropriate `grant_type`.
- **`toTokenSet(response)`** — normalizes the raw JSON response into the SDK's `TokenSet` shape (`accessToken`, `idToken?`, `refreshToken?`, `tokenType`, `expiresIn`, `scope`), throwing `TokenExchangeError` if `access_token` is absent.

---

## 11.5 Token Verification — `src/jwks.ts` + `src/verify.ts`

This is the part that lets the SDK verify tokens **without ever calling AuthCore's backend** on the hot path (only the JWKS document itself is fetched, and only occasionally).

### `JwksClient` (`jwks.ts`)
One instance per `AuthCore` client, created lazily via `AuthCore.getJwksClient()` the first time any verification happens.

```mermaid
flowchart TD
  A[getKey called with a kid] --> B{Is kid in cache and fresh?}
  B -->|Yes, within jwksCacheMaxAgeMs| C[Return cached key]
  B -->|No| D{Was there a real network refresh in the last 5 seconds?}
  D -->|Yes, too soon| E[Skip network call, re-check cache]
  D -->|No| F[Fetch jwks_uri, parse keys array, import each JWK via jose]
  F --> G[Replace the entire cache map keyed by kid]
  G --> H{Is the requested kid now present?}
  E --> H
  H -->|Yes| C
  H -->|No| I[Throw JWKSDownloadError - kid genuinely unknown]
```

- **`getKey(kid): Promise<KeyLike | Uint8Array>`** — cache-first lookup; on miss, triggers a refresh, but that refresh is rate-limited to once per 5 seconds minimum, specifically to stop a flood of requests bearing unknown/garbage `kid` values from hammering AuthCore's JWKS endpoint.
- **`refresh(): Promise<void>`** — concurrent calls are deduplicated via an in-flight promise (`inFlightFetch`), same pattern as the token-refresh grace logic in `client.ts`.
- **`doRefresh()`** (private) — GETs `jwksUri`, throws `JWKSDownloadError` on network failure, non-2xx, or a response body missing a `keys` array; imports each JWK via `jose`'s `importJWK`.

This cache design directly mirrors the backend's own per-client key rotation lifecycle (Part 2, §2.14: active → deprecated → expired) — deprecated-but-not-yet-expired keys remain in AuthCore's JWKS response specifically so that SDK instances like this one, with a cache that might be up to an hour stale, don't reject tokens signed moments before a rotation.

### `verify.ts` — the actual signature/claims checks
- **`verifyAccessToken(token, jwks)`** — reads the `kid` out of the token's protected header (`decodeProtectedHeader`; throws `InvalidTokenError` if the token isn't a well-formed JWT or has no `kid`), resolves the matching public key via `JwksClient`, then `jose`'s `jwtVerify` restricted to `algorithms: ["RS256"]` (this also validates standard `exp`/`nbf` claims for you — you don't need to check expiry yourself). Any failure at any of these steps is wrapped in `InvalidTokenError`.
- **`verifyIdToken(token, jwks, { issuer, audience, nonce? })`** — same `kid`/key resolution and `jwtVerify`, additionally passing `issuer` and `audience` constraints into `jose` so a mismatched issuer or audience fails verification directly. The `nonce` check is done **separately, after** successful cryptographic verification — `payload.nonce === options.nonce`, throwing `InvalidTokenError` on mismatch. (This means a valid-signature token with the wrong nonce still gets fully parsed before being rejected — not a security issue since the reject still happens before you'd ever trust the claims, just worth knowing for debugging.)

**There is no introspection endpoint call anywhere in this SDK.** Every "is this token real and unexpired" check is answered locally from cryptographic signature verification plus the cached JWKS — this is what makes `verifyAccessToken`/`verifyIdToken` cheap enough to call on every incoming request without hammering AuthCore's backend.

---

## 11.6 Session Management — `src/session.ts` + `client.ts`'s session methods

This is the SDK's opinionated answer to "now that I have tokens, how do I actually keep a user logged in across requests without making them re-authenticate on every page load." It's entirely optional — you can ignore it and manage your own session storage, only using the SDK for the token-exchange/verification pieces above.

### The building blocks (`session.ts`)
- **`extractBearerToken(headers, cookies?, cookieName)`** — checks `Authorization: Bearer <token>` first, falls back to a named cookie (default `authcore_access_token`). Used by the *bearer-token* family of Express middleware (§11.7), not the session-cookie family.
- **`isExpired(claims, skewSeconds = 0)`** — `Date.now()/1000 >= exp - skewSeconds`. This is what drives the "refresh a bit before actual expiry" behavior.
- **`buildSessionCookieOptions(overrides?)`** — `{ httpOnly: true, secure: NODE_ENV==="production", sameSite: "lax", path: "/" }`, mergeable with your own overrides.
- **`encryptSession(secret, payload)` / `decryptSession(secret, cookieValue)`** — AES-256-GCM, key derived as `SHA-256(secret)`, a fresh random 12-byte IV per encryption. The cookie's actual on-the-wire value is `base64url(iv).base64url(authTag).base64url(ciphertext)`. `decryptSession` returns `null` (never throws) on any malformed, tampered, or wrong-secret input — so a corrupted cookie just looks like "no session" to calling code, not a crash.
- **`requireSessionSecret(secret)`** — throws `ConfigurationError` if you never configured `sessionSecret` but try to use any session method — a clear, early failure rather than a confusing runtime error deep in encryption code.

### The session lifecycle, end to end

```mermaid
sequenceDiagram
  participant App as Your callback route
  participant SDK as AuthCore SDK
  participant Res as HTTP response

  App->>SDK: exchangeCodeForTokens (see 11.3)
  SDK-->>App: TokenSet
  App->>SDK: createSession(tokens)
  SDK->>SDK: requireSessionSecret - throws if not configured
  SDK->>SDK: verifyAccessToken on the freshly issued token, to capture claims
  SDK->>SDK: build SessionPayload - accessToken, refreshToken, idToken, expiresAt, claims
  SDK->>SDK: encryptSession with AES-256-GCM
  SDK-->>App: opaque cookie string
  App->>Res: set-cookie sessionCookieName, httpOnly, with maxAge sessionMaxAgeSeconds
```

Then, on **every subsequent request**, this is what `getValidSession` does (this is the method that actually matters — `readSession` alone is rarely what you want, since it never checks expiry or refreshes):

```mermaid
flowchart TD
  A[Incoming request with session cookie] --> B[decryptSession]
  B --> C{Decrypted successfully?}
  C -->|No, tampered or wrong secret| Z[Return null - treat as logged out]
  C -->|Yes| D[Re-verify embedded access token against JWKS]
  D --> E{Valid and not within refresh skew of expiring?}
  E -->|Yes| F[Return payload unchanged, refreshed false]
  E -->|No, expired or close to expiring| G{Is there a refresh token in the payload?}
  G -->|No| Z
  G -->|Yes| H[Call refreshTokens - see 11.3 concurrency-safe refresh]
  H --> I{Refresh succeeded?}
  I -->|No| Z
  I -->|Yes| J[Re-run createSession and readSession with the new tokens]
  J --> K[Return new payload, refreshed true, new cookie value]
```

Critically: **the embedded `claims` in a decrypted session are never trusted as-is.** Every call to `getValidSession` re-verifies the access token's signature against the live JWKS before returning anything to your app. This means even if your `sessionSecret` were somehow leaked, an attacker forging a cookie still can't smuggle arbitrary claims past you — the claims always come from a token that just passed RS256 verification, not from unchecked decrypted JSON.

If `refreshed: true` comes back, **you must re-set the cookie** with the new `cookieValue` in your response — the SDK doesn't do this for you at the `client.ts` layer (the Express middleware in §11.7 does do this automatically, which is the main reason to prefer it over calling `getValidSession` by hand).

---

## 11.7 Express Middleware — `src/middleware.ts` (`@authcore/sdk/middleware`)

Requires `express` as a peer dependency. Augments Express's `Request` type with two optional properties: `req.authcore?: AccessTokenClaims` and `req.authcoreSession?: SessionPayload`.

There are **two independent families** of middleware here — pick the one that matches your architecture, don't mix them on the same route:

### Family 1 — Bearer tokens (no auto-refresh, stateless)
For APIs where the caller (mobile app, SPA, another service) sends `Authorization: Bearer <access_token>` itself and is responsible for its own refresh logic.

```ts
import { requireAuth, optionalAuth } from "@authcore/sdk/middleware";

app.get("/api/protected", requireAuth(authcore), (req, res) => {
  res.json({ userId: req.authcore.sub, scope: req.authcore.scope });
});

app.get("/api/public-ish", optionalAuth(authcore), (req, res) => {
  res.json({ loggedIn: !!req.authcore });
});
```

- **`optionalAuth(authcore)`** — extracts and verifies a bearer token if present, sets `req.authcore` on success, but **never rejects** — swallows any verification error and simply leaves `req.authcore` undefined. Use this for routes that behave differently for logged-in vs anonymous users without requiring login.
- **`requireAuth(authcore)`** — same extraction/verification, but calls `next(new UnauthorizedError(...))` if there's no valid token.
- **`auth(authcore)`** — plain alias for `requireAuth`, provided for readability at call sites.
- Internally both go through a private `resolveClaims(authcore, req)` which calls `extractBearerToken` (header first, then `authcore_access_token` cookie fallback) then `authcore.verifyAccessToken`.

### Family 2 — Session cookies (auto-refreshing, stateful)
For traditional server-rendered apps where you want AuthCore's SDK to manage a login session for you end to end.

```ts
import { establishSession, destroySession, requireSession, optionalSession } from "@authcore/sdk/middleware";

app.get("/auth/callback", async (req, res) => {
  const { url } = /* ... your state/nonce/codeVerifier check ... */;
  const tokens = await authcore.exchangeCodeForTokens({ code: req.query.code, codeVerifier });
  await establishSession(authcore, res, tokens);   // sets the encrypted cookie for you
  res.redirect("/dashboard");
});

app.get("/dashboard", requireSession(authcore), (req, res) => {
  res.render("dashboard", { user: req.authcore });   // silently refreshed if needed, cookie re-set automatically
});

app.post("/auth/logout", (req, res) => {
  destroySession(authcore, res);
  res.redirect("/");
});
```

- **`establishSession(authcore, res, tokens): Promise<void>`** — calls `authcore.createSession(tokens)` then `res.cookie(name, value, { ...buildSessionCookieOptions(), maxAge: sessionMaxAgeSeconds * 1000 })`. Call this exactly once, right after `exchangeCodeForTokens`.
- **`destroySession(authcore, res): void`** — `res.clearCookie(name, buildSessionCookieOptions())`. Call on logout. Note this only clears the *local* cookie — it does not call AuthCore's `POST /oauth/revoke` for you; if you want the refresh token actually invalidated server-side too, you need to call that yourself.
- **`resolveSession(authcore, req, res)`** (private) — the shared logic behind both public session middlewares: reads the cookie, calls `authcore.getValidSession`; if `null`, **clears the cookie** (cleans up a dead/invalid session automatically) and returns `null`; if `refreshed: true`, **re-sets the cookie** with the new value before returning — this is the automatic-cookie-rewrite behavior that makes this family more convenient than calling `getValidSession` yourself.
- **`optionalSession(authcore)`** — sets `req.authcoreSession`/`req.authcore` if a valid (or freshly-refreshed) session exists, never rejects. Any *unexpected* internal error (as opposed to the normal "no session" case) is logged via `console.error` rather than silently swallowed — so genuine bugs in your JWKS connectivity etc. are still visible in your logs even on this "never fails the request" path.
- **`requireSession(authcore)`** — same, but calls `next(new UnauthorizedError("No valid session found"))` if `resolveSession` returns `null`.

---

## 11.8 Passport.js Strategy — `src/passport.ts` (`@authcore/sdk/passport`)

`AuthCoreStrategy` implements Passport's strategy contract **directly by duck-typing** (`name = "authcore"`, an `authenticate(req, options)` method) rather than importing the `passport` package — so using this sub-module doesn't force a `passport` dependency on you if you don't already have one; it just needs to be handed to `passport.use(...)` by your own code, which already has `passport` installed.

```ts
import passport from "passport";
import { AuthCoreStrategy } from "@authcore/sdk/passport";

passport.use(new AuthCoreStrategy(
  authcore,
  { redirectUri: "https://yourapp.com/auth/callback" },
  (accessToken, refreshToken, idTokenClaims, userInfo, done) => {
    // look up or create your own local user record here
    done(null, { id: userInfo.sub, email: userInfo.email });
  }
));

app.get("/auth/login", passport.authenticate("authcore"));
app.get("/auth/callback", passport.authenticate("authcore"), (req, res) => res.redirect("/dashboard"));
```

**Important**: this strategy requires `req.session` to already exist (e.g. via `express-session` configured on your app) — it stashes the PKCE `state`/`nonce`/`codeVerifier` there itself under `req.session.authcore`, so unlike the raw `AuthCore.getAuthorizationUrl()` call (§11.3) where *you* are responsible for persisting those three values, here the strategy does it for you automatically, at the cost of requiring a session middleware to exist.

```mermaid
sequenceDiagram
  participant Browser
  participant App as Your Express app
  participant Strat as AuthCoreStrategy
  participant AC as AuthCore backend

  Browser->>App: GET /auth/login
  App->>Strat: passport.authenticate("authcore")
  Strat->>Strat: no code in query, this is the initial hit
  Strat->>AC: authcore.getAuthorizationUrl
  Strat->>Strat: stash state, nonce, codeVerifier in req.session.authcore
  Strat-->>Browser: redirect to AuthCore's authorization_endpoint

  Browser->>AC: user logs in and consents on AuthCore
  AC-->>Browser: redirect to /auth/callback with code and state

  Browser->>App: GET /auth/callback with code and state
  App->>Strat: passport.authenticate("authcore")
  Strat->>Strat: code present, this is handleCallback
  Strat->>Strat: read back req.session.authcore, fail 400 if missing
  Strat->>Strat: compare state, fail 403 on mismatch
  Strat->>AC: exchangeCodeForTokens
  opt id token was issued
    Strat->>AC: verifyIdToken with the stashed nonce
  end
  Strat->>AC: getUserInfo with the access token
  Strat->>Strat: delete req.session.authcore
  Strat->>App: call your verify callback with tokens, claims, userInfo, done
  App->>App: your code maps this to a local user object
  App-->>Browser: passport sets req.user, continues to your route handler
```

Error handling specifics:
- If AuthCore redirects back with `?error=...` (e.g. the user denied consent), the strategy calls `this.fail(...)` with a 400.
- Missing `req.session.authcore` on callback (e.g. cookie was lost, or user hit the callback URL directly without going through login first) → `fail` with 400.
- `state` mismatch between what was stashed and what came back → `fail` with 403.
- Any other failure inside the exchange/verify/userinfo chain propagates as Passport's `error` outcome, which your Express error-handling middleware would ultimately catch.

---

## 11.9 Shared Types & Error Hierarchy

### `src/types.ts` (types only, no runtime code)
`AuthCoreConfig` / `ResolvedConfig` (the input vs. fully-defaulted config shape), `DiscoveryDocument`, `PKCEPair`, `AuthorizationUrlOptions` / `AuthorizationUrlResult`, `TokenSet`, `AccessTokenClaims` (`sub, clientId, scope, role, iat, exp`), `IdTokenClaims`, `UserInfo`, `SessionPayload`, `SessionResult`.

### `src/errors.ts`
Every SDK-thrown error extends a common base so you can catch-and-branch on `.code` without instanceof-chaining through six classes:

```ts
class AuthCoreError extends Error { code: string }
```

| Class | `.code` | Thrown when |
|---|---|---|
| `ConfigurationError` | `configuration_error` | Bad/missing config at construction, or a session method called without `sessionSecret` set |
| `DiscoveryError` | `discovery_error` | Discovery document fetch failed or is missing required fields |
| `JWKSDownloadError` | `jwks_download_error` | JWKS fetch failed, or a requested `kid` genuinely doesn't exist after a refresh |
| `InvalidTokenError` | `invalid_token` | Signature verification failed, malformed JWT, wrong issuer/audience, or nonce mismatch |
| `TokenExchangeError` | `token_exchange_error` | Non-2xx from the token endpoint, or a response missing `access_token` (also carries `.status` and `.responseBody` for debugging) |
| `UnauthorizedError` | `unauthorized` | `/oauth/userinfo` call rejected, or middleware determined the request isn't authenticated |

### `src/utils.ts`
Small internal helpers shared across the modules above: `stripTrailingSlash`, `base64UrlEncode(buffer)`, `parseJsonResponse(response)` (best-effort JSON parse that falls back to `{ raw: text }` rather than throwing on a non-JSON error body, so error-handling code always gets *something* structured to inspect).

### `src/index.ts` — what the root import actually re-exports
`AuthCore`, every error class, `extractBearerToken` / `isExpired` / `buildSessionCookieOptions` (the standalone session helpers, in case you want to build your own cookie logic instead of using `establishSession`/`requireSession`), and all the type interfaces plus a `CookieOptions` type.

**Deliberately not re-exported from the root**: `establishSession`, `destroySession`, `requireSession`, `optionalSession`, `requireAuth`, `optionalAuth`, `auth` (all live only under `@authcore/sdk/middleware`), and `AuthCoreStrategy` (lives only under `@authcore/sdk/passport`). This is what keeps the core `@authcore/sdk` import free of any Express or Passport type dependency — you can use just the token-verification pieces in a non-Express context (a Lambda, a CLI tool, a different web framework) without pulling in Express types at all.

---

## 11.10 Putting it all together — full integration checklist

1. **Register your app** in `apps/authcore-console` (Part 2, §2.10) as `CONFIDENTIAL` (the SDK's `exchangeCodeForTokens` always sends a client secret — there's no public-client/no-secret code path in this SDK) with your exact callback URL whitelisted as a `RedirectUri`. Note the `clientId`/`clientSecret` shown once at creation.
2. **Instantiate `AuthCore` once**, at app startup, not per-request.
3. **Login route**: call `getAuthorizationUrl()`, persist `state`/`nonce`/`codeVerifier` yourself (unless using the Passport strategy, which does this for you), redirect.
4. **Callback route**: verify `state`, call `exchangeCodeForTokens()`, optionally `verifyIdToken()` with the stashed nonce, then either:
   - Use `establishSession()` from `@authcore/sdk/middleware` for a cookie-based session (simplest, most apps want this), or
   - Store the tokens yourself and use `requireAuth`/`optionalAuth` if you're building a bearer-token API instead.
5. **Protect routes** with `requireSession`/`optionalSession` (cookie-based) or `requireAuth`/`optionalAuth` (bearer-token based) — never mix the two families on the same route, they populate `req.authcore` differently (one auto-refreshes and rewrites the cookie, the other doesn't).
6. **Logout**: `destroySession()` clears your cookie; call the backend's `POST /oauth/revoke` yourself if you also want AuthCore to invalidate the refresh token server-side (Part 2, §2.3) — the SDK does not do this automatically on `destroySession`.
7. Everything else — `getUserInfo()`, `refreshTokens()`, `verifyAccessToken()` — is available as a direct call if your architecture needs manual control rather than the middleware conveniences.

---

# APPENDIX — Known Inconsistencies & Dead Code (flagged during analysis)

1. `session.middleware.ts` is imported in `index.ts` but never `app.use()`'d — fully dead code.
2. `keys/key-store.service.ts` is an empty file — dead module; all key logic lives in `key.service.ts`.
3. `session_token` cookie maxAge (30 days) vs. the underlying `UserSession.expiresAt` (7 days) — the cookie outlives the DB row's validity.
4. Refresh-token rotation-family continuity differs between the server-to-server (`/oauth/token`) and first-party cookie-based refresh paths — see Part 8.
5. `session.repository.ts`'s `findByToken`/`revoke` treat their argument as the row's primary key (`id`), while `revokeByToken`/`updateLastActive` treat it as the `sessionToken` column — only self-consistent because of how the controller calls them.
6. Federated identity broker's `findOrCreateUser` defaults `provisionWorkspace=true` even though code comments elsewhere say third-party end users shouldn't get a workspace.
7. Two independent, not-shared `authenticate`/`requireAdmin`/`requireScope` implementations exist (`auth.middleware.ts` vs. `oauth-auth.middleware.ts`).
8. `audit.controller.ts`'s legacy `GET /audit/client/:clientId` passes `clientId` into the `actorId` parameter of a shared query helper — likely returns nothing meaningful (probable bug).
9. `webhooks/webhooks.controller.ts`'s `VALID_EVENTS` allowlist omits `session.revoked`, even though it's a real `WebhookEvent` type actually fired by `client-sessions.controller.ts` — a subscription for that event type cannot be created via the API.
10. `GET /metrics/prometheus` has no authentication while `GET /metrics` (JSON, same underlying data) requires admin auth.
11. Internal-admin's `DELETE /oauth-clients/:id` does a plain hard delete, not the full cascading `purgeOne` used by the developer-facing purge endpoint — could violate FK constraints or leave orphaned dependent rows depending on DB cascade configuration.
12. `Application.workspaceId` has no `onDelete` cascade defined — admin workspace deletion has no pre-check/cascade and could fail at the DB level.
13. `apps/authcore-console`'s `/clients/[id]/security` page (MFA/Passkey toggles) is a purely cosmetic `localStorage` stub, entirely disconnected from the real, backend-persisted `mfaEnabled` toggle on the main client-config page — a likely source of user confusion.
14. `apps/accounts` has `iron-session` as a dependency but never imports/uses it (dead dependency).
15. `apps/admin` and `apps/project-architecture` are both configured to run on port 3003 — not intended to run concurrently, but this is not enforced anywhere.
16. `apps/project-architecture`'s `OverviewGraphPage`/`build-graph.ts` are fully implemented but unreferenced by any route (orphaned, superseded by a simpler design).
17. No payment/billing implementation exists anywhere despite `authcore.billing.*` permissions being defined in the RBAC catalog and "Billing" tabs/pages existing as static UI stubs across `apps/accounts`, `apps/authcore-console`, and the `/upgrade` page.
18. No file/object storage integration exists — all `logoUri`/`picture` fields are plain externally-hosted URL strings with no upload endpoint.
