# AuthCore

> A production-grade OAuth 2.0 / OIDC Authorization Server, developer console, and client SDK — built from scratch.

[![Build Status](https://img.shields.io/badge/build-not_configured-lightgrey)]()
[![License](https://img.shields.io/badge/license-unspecified-lightgrey)]()
[![Version](https://img.shields.io/badge/version-1.0.0-blue)]()
[![Node](https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white)]()
[![TypeScript](https://img.shields.io/badge/typescript-5%2F6-3178C6?logo=typescript&logoColor=white)]()

AuthCore is not a wrapper around Auth0 or Firebase. It **is** the authorization server — the piece in the middle that makes "Sign in with X" possible. It is a full monorepo: an Express/Prisma authorization server, three first-party Next.js applications (end-user account dashboard, developer console, hosted OAuth UI), a framework-agnostic relying-party SDK (`@authcore/sdk`), and an internal architecture-visualization tool.

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Architecture](#architecture)
  - [Monorepo Structure](#monorepo-structure)
  - [Separation of Concerns](#separation-of-concerns)
  - [Request Flow](#request-flow)
- [Directory Structure](#directory-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [API Reference](#api-reference)
- [SDK Reference — `@authcore/sdk`](#sdk-reference--authcoresdk)
- [Database Schema](#database-schema)
- [Security Architecture](#security-architecture)
- [Data Flow / Core Logic — OAuth 2.0 Authorization Code Flow](#data-flow--core-logic--oauth-20-authorization-code-flow)
- [Frontend Applications](#frontend-applications)
- [Internal Tooling — `apps/project-architecture`](#internal-tooling--appsproject-architecture)
- [Feature Docs (`docs/`)](#feature-docs-docs)
- [Testing](#testing)
- [Build & Deployment](#build--deployment)
- [Troubleshooting / FAQ](#troubleshooting--faq)
- [Known Limitations & Gaps](#known-limitations--gaps)
- [Contributing](#contributing)
- [License](#license)
- [Changelog / Version History](#changelog--version-history)
- [Acknowledgments / Credits](#acknowledgments--credits)

---

## Overview

AuthCore enables any application to implement "Sign in with AuthCore" the same way applications implement "Sign in with Google." It is built and maintained by a single developer as a from-scratch, learning-through-building implementation of the OAuth 2.0 / OpenID Connect specifications — every security decision documents the attack it prevents, not just the feature it adds.

**Who it's for:** developers who want to run their own OAuth/OIDC identity provider, or who want to study a complete, real (not toy) implementation of PKCE, RS256 JWT signing, refresh-token rotation, JWKS key rotation, and relying-party SDK design.

**Why it exists:** the project started as a CommonJS monolith (v1). After completing that, it was rebuilt entirely (v2 = **AuthCore**) with TypeScript, a monorepo architecture, PostgreSQL + Prisma 7, Next.js 16, and a much stronger token-storage model. Every weakness in v1 became a design requirement for v2. See [V1 vs V2 — What Changed](#v1-vs-v2--what-changed) below.

### V1 vs V2 — What Changed

| Area | V1 (Original) | V2 (AuthCore) |
|---|---|---|
| Language | JavaScript (CommonJS) | TypeScript (ESM) |
| Database | MySQL | PostgreSQL |
| ORM | Knex.js | Prisma 7 with `pg` adapter |
| Architecture | Monolith (mixed modules) | Monorepo (npm workspaces, 4 apps + 2 packages) |
| Frontend | Server-rendered HTML | Next.js 16 (App Router) × 3 apps |
| Token storage | `localStorage` | HttpOnly cookies |
| Key storage | In-memory (lost on restart) | Per-application RSA keys, AES-256-GCM encrypted in Postgres |
| Token refresh | Manual, no auto-refresh | Silent Axios interceptor with request queue |
| Audit logging | Basic string actions | Typed `AuditAction` enum, categorized, correlation IDs |
| Type safety | None | End-to-end TypeScript + Zod validation |
| Client IDs | Integer PKs exposed | UUID throughout |
| Multi-tenancy | None | Workspaces — every Client/ApiKey/Webhook/AuditLog is workspace-scoped |
| Client SDK | Not implemented | `@authcore/sdk` — discovery, PKCE, JWKS verification, sessions, Express middleware, Passport strategy |
| Social login | Not implemented | Google + GitHub, both as first-party login and as "bring your own" credentials per OAuth client |
| API Keys | Not implemented | Per-client API keys (v1 — issuance/display/revocation; not yet used to authenticate requests) |
| Webhooks | Not implemented | Event delivery with HMAC signatures and retry/backoff |
| Docker | Not implemented | Multi-stage builds per app/service |

---

## Key Features

- Complete **OAuth 2.0 authorization code flow with PKCE** (RFC 6749, RFC 7636)
- **OpenID Connect (OIDC)** ID tokens, discovery document (`/.well-known/openid-configuration`), and JWKS
- **RS256 asymmetric JWT signing**, generated **per OAuth client/application** and cached in Redis
- **Multi-factor authentication** (TOTP, RFC 6238) with hashed backup codes
- **Silent-SSO "choose account" picker** — recognizes a browser across multiple logins via `SsoSession`
- **Social login** with Google and GitHub — both as first-party sign-in and as bring-your-own credentials per client (`ClientOAuthProvider`)
- **Multi-tenant Workspaces** — every developer resource (clients, API keys, webhooks, audit logs) is scoped to a workspace via `X-Workspace-Id`
- **Per-application API Keys** (v1) — issuance, masked display, expiry, revocation
- **Webhook delivery system** — HMAC-SHA256 signed payloads, retry with backoff, 8 wired event types
- **Usage & Analytics dashboard** — derived entirely from the audit log (token issuance trends, active clients, consents)
- **Database-backed multi-device sessions** with device fingerprinting and individual/bulk revocation
- **Comprehensive typed audit logging** across account, console, and organisation categories
- **HttpOnly cookie token storage** with a silent-refresh Axios interceptor and request queue (no user-visible 401s)
- **Email verification and password reset** via nodemailer, SHA-256 hashed single-use tokens
- **Framework-agnostic relying-party SDK** (`@authcore/sdk`) with Express middleware and an optional Passport strategy
- **Health checks and Prometheus-compatible metrics** for container orchestration
- **Admin API** for platform-wide stats, user/client management, and forced key rotation
- **Internal architecture-visualization app** (`apps/project-architecture`) rendering `architecture-map.json` as interactive dependency graphs

---

## Architecture

### Monorepo Structure

npm workspaces (`apps/*`, `packages/*`) organize four Next.js/Express applications and two shared packages.

```
Oauth2.0/                              ← monorepo root
├── package.json                       ← npm workspaces config
├── tsconfig.base.json                 ← shared TS config (ES2022, ESM, strict)
├── docker-compose.yml                 ← postgres + redis + server + 3 frontends
├── architecture-map.json              ← generated endpoint/consumer/gap audit (source for apps/project-architecture)
├── DESIGN.md                          ← an unrelated Cal.com design-system reference doc (not part of AuthCore's own design)
├── design_images/                     ← reference screenshots
├── docs/                              ← feature-specific design docs (API keys, audit logging, SDK, usage analytics, webhooks)
├── scripts/                           ← standalone dev utilities (directory-tree printers)
│
├── apps/
│   ├── accounts/                      ← Next.js 16 · port 3000 · end-user account dashboard
│   ├── authcore-console/              ← Next.js 16 · port 3001 · developer console
│   ├── oauth/                         ← Next.js 16 · port 3002 · hosted OAuth/OIDC UI
│   └── project-architecture/          ← Next.js 16 · port 3003 · internal architecture visualizer
│
└── packages/
    ├── server/                        ← Express 5 · port 4000 · the authorization server
    └── authcore-sdk/                  ← @authcore/sdk · relying-party OAuth/OIDC client
```

### Separation of Concerns

| Module (`packages/server/src/`) | Owns | Does NOT touch |
|---|---|---|
| `oauth/` | Authorization code flow, consent, PKCE, token exchange, revocation | User management, client CRUD |
| `sso/` | Silent-SSO browser recognition (`choose-account`) | Token issuance itself |
| `users/` | Registration, login, MFA, password reset, Google/GitHub first-party login, profile | OAuth flow, client secrets |
| `clients/` | Client ("Application") registration, secret rotation, redirect URIs, bring-your-own OAuth provider credentials, retention/soft-delete | User auth, token signing |
| `token/` | JWT signing (RS256), refresh rotation, revocation, blacklist | No routes — pure service |
| `keys/` | Per-application RSA key generation, encrypted storage, Redis caching, JWKS | Token logic — key lifecycle only |
| `api-keys/` | Per-client API key issuance/listing/revocation | Request authentication (not wired yet — see [Known Limitations](#known-limitations--gaps)) |
| `webhooks/` | Subscription CRUD, HMAC signing, retry/backoff delivery | Audit querying |
| `audit/` | Security event logging, query, filters, usage-analytics aggregation | Business logic |
| `workspaces/` | Workspace CRUD, `X-Workspace-Id` scoping | Auth itself |
| `admin/` | Platform-wide stats, user/client management, forced key rotation | Regular user-facing flows |
| `session/` | Database-backed multi-device dashboard sessions (`UserSession`) | OAuth session state |
| `email/` | Nodemailer sending, verification token issuance/consumption | — |
| `discovery/` | `/.well-known/openid-configuration` | — |
| `health/`, `metrics/` | Liveness/readiness probes, Prometheus exposition | — |
| `middleware/` | `authenticate`, `requireAdmin`, `requireWorkspace`, rate limiting, error handling | Route-specific logic |
| `lib/` | Prisma client, Redis client, env validation (Zod), encryption helpers, singletons | — |

There are two login flows that must never be confused:

- **Dashboard login** (`/users/login`) issues an access token + refresh token as HttpOnly cookies for the accounts/console UI. No ID token — this is not an OIDC flow.
- **OAuth login** (`/oauth/token`) issues an access token + **ID token** + refresh token to a third-party client. ID tokens are an OIDC concept and only make sense when a client needs to verify a user's identity.

### Request Flow

#### Dashboard Login Flow

```
User submits credentials
    → POST /users/login
    → validateCredentials() — bcrypt compare, check lockout
    → MFA enabled? → return { mfaRequired: true, userId }
        → Frontend redirects to MFA page
        → POST /users/verify-mfa with TOTP code
    → issue access token + refresh token as HttpOnly cookies
    → create UserSession row (device fingerprint, IP, user agent)
    → Frontend calls GET /users/me using cookie
    → AuthGuard renders dashboard
```

#### OAuth 2.0 Authorization Code Flow (high level — full step-by-step below)

```
Third-party client → GET /oauth/authorize?client_id=...&code_challenge=...&state=...&nonce=...
    → authorizeValidator validates params, verifies client + redirect URI
    → stores OAuth session in Redis (10 min TTL)
    → checks SsoSession — recognized browser? → /choose-account, else → /login (apps/oauth)

User authenticates (password + optional MFA, or picks a recognized account)
    → POST /oauth/callback { session_id, user_id }
    → checks UserConsent — previously approved these scopes? → skip consent, else → /consent

User approves scopes → POST /oauth/consent
    → authorizationCodeService.generateCode() — raw code returned, only SHA-256 hash stored
    → redirect to client: redirect_uri?code={rawCode}&state={state}

Client → POST /oauth/token (code + code_verifier + client credentials)
    → validates client, code hash, expiry, single-use, redirect URI match, PKCE
    → issues access token + ID token + refresh token

Client → GET /clients/{id}/keys/.well-known/jwks.json → verifies ID token (RS256, nonce, aud, iss)
```

---

## Directory Structure

```
Oauth2.0/
├── apps/
│   ├── accounts/                                  End-user account dashboard (port 3000)
│   │   └── src/
│   │       ├── app/
│   │       │   ├── (marketing)/                   Public landing page + its layout
│   │       │   ├── auth/{login,signup,forgot-password,reset-password}/  Auth pages
│   │       │   ├── verify-email/                  Email-verification landing page (from emailed link)
│   │       │   ├── api/debug/cookies/route.ts      Dev-only route to inspect current cookies
│   │       │   └── dashboard/
│   │       │       ├── page.tsx                    Home — connected apps, MFA/verification status, activity feed
│   │       │       ├── activity/                   Full activity/audit feed for the current user
│   │       │       ├── sessions/                   Multi-device session list + revoke
│   │       │       ├── third-party-apps/           Connected OAuth apps — view scopes, revoke consent
│   │       │       └── wallet/                     Stub — billing/subscription (not implemented)
│   │       ├── components/
│   │       │   ├── dashboard/                      Sidebar, user menu, settings modal + per-tab settings (account, appearance, security, data-privacy, language-region, general)
│   │       │   └── ui/                              Shared primitives: avatar, badge, button, card, input, skeleton
│   │       ├── context/auth-context.tsx             Global auth state — login/logout/session restore
│   │       ├── hooks/{use-api,use-auth,use-local-preference}.ts  Axios instance w/ silent-refresh interceptor, auth hook, localStorage-backed preference hook
│   │       └── lib/{activity-log,cn}.ts             Activity-feed formatting helpers, className merge utility
│   │
│   ├── authcore-console/                          Developer console (port 3001)
│   │   └── src/
│   │       ├── app/
│   │       │   ├── (marketing)/                   Public landing page
│   │       │   ├── auth/{login,signup}/            Console auth pages
│   │       │   ├── onboarding/                     Post-signup multi-step wizard (sign-in options, appearance, workspace)
│   │       │   ├── upgrade/                        Pricing/plans page (frontend-only; no billing backend wired)
│   │       │   ├── docs/                           In-app integration docs (framework examples for the SDK)
│   │       │   ├── clients/new/                    Legacy/top-level "new client" redirect target
│   │       │   └── (dashboard)/
│   │       │       ├── overview/                   Client count, recent clients, recent activity
│   │       │       ├── organisations/              Stub page — no backend yet, gated by a local-storage feature flag
│   │       │       └── clients/
│   │       │           ├── page.tsx                All clients list (type badges, status)
│   │       │           └── [id]/                   Per-client detail, scoped sub-resources:
│   │       │               ├── page.tsx             Credentials, scopes, redirect URIs, secret rotation, deactivate/purge
│   │       │               ├── api-keys/{page,new}  Per-client API key management
│   │       │               ├── webhooks/{page,new}  Per-client webhook subscriptions
│   │       │               ├── audit-logs/          Per-client audit trail
│   │       │               └── usage/               Per-client usage & analytics
│   │       ├── components/                         Sidebar, user menu, settings modal, workspace switcher + create/edit modals, provider icons
│   │       ├── context/{auth-context,workspace-context}.tsx  Auth state + active-workspace state (persisted to localStorage)
│   │       ├── hooks/{use-api,use-auth}.ts
│   │       └── lib/{cn,signin-options}.tsx          className helper; shared sign-in-method/appearance option definitions (used by both onboarding and client creation)
│   │
│   ├── oauth/                                      Hosted OAuth/OIDC UI (port 3002) — shown to end users of THIRD-PARTY clients
│   │   └── src/
│   │       ├── app/{login,signup,mfa,consent,choose-account}/  Full mid-flow UI: credentials, MFA OTP, scope consent, recognized-account picker
│   │       ├── components/                         Logo, GitHub/Google icons, skeleton
│   │       └── lib/{appearance,cn}.ts               Per-client theme resolution (light/dark/blue/green/grey) driven by Client.appearance
│   │
│   └── project-architecture/                       Internal architecture visualizer (port 3003) — see dedicated section below
│       └── src/{app,components,lib}/                Graph pages per component + shared graph-building/layout logic
│
├── packages/
│   ├── server/                                     Express 5 API (port 4000)
│   │   ├── prisma/{schema.prisma,seed.ts,migrations/}  Full schema + 25 chronological migrations + dev seed
│   │   └── src/
│   │       ├── oauth/{controllers,services,validators}/  authorize, token, userinfo, revoke
│   │       ├── sso/                                 Silent-SSO controller/service
│   │       ├── users/                               auth.controller (incl. Google/GitHub), mfa.service, profile.controller, user.repository/service
│   │       ├── clients/                             client.controller/service/repository, client-oauth-provider.service, client-retention.job, client-users
│   │       ├── token/                               token.service, blacklist.service (no routes — pure services)
│   │       ├── keys/                                key.service, key-store.service, key.repository, jwks.controller
│   │       ├── api-keys/                             api-keys.controller/repository
│   │       ├── webhooks/                             webhooks.controller/service/repository
│   │       ├── audit/                                audit.controller/service/repository
│   │       ├── workspaces/                           workspace.controller/service/repository
│   │       ├── admin/                                admin.controller/service
│   │       ├── session/                              session.controller/service/repository/middleware
│   │       ├── email/                                email.service, verification.controller
│   │       ├── discovery/                            discovery.controller (OIDC discovery document)
│   │       ├── health/, metrics/                     Health probes, Prometheus + JSON metrics
│   │       ├── middleware/                           auth, oauth-auth, client, workspace, rate-limit, error
│   │       ├── lib/                                  prisma, redis, env (Zod-validated), encryption.service, test-connections
│   │       ├── types/express.d.ts                    Express `Request` augmentation
│   │       └── generated/prisma/                     Prisma 7 generated client (gitignored in principle; present in working tree)
│   │
│   └── authcore-sdk/                                @authcore/sdk — relying-party OAuth/OIDC client
│       └── src/{client,config,oauth,verify,jwks,middleware,passport,userinfo,session,errors,types,utils,index}.ts
│
├── docker-compose.yml                              postgres:16-alpine, redis:7-alpine, server, accounts, authcore-console, oauth
├── instructions.md                                 Original SDK development/local-linking plan (npm link workflow, v0.1 scope)
└── scripts/{list-file.js,list-fles2.js}             Dev utilities that print the CWD's file tree (two near-duplicate implementations)
```

---

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Node.js | 20+ | All apps/packages target ES2022 |
| PostgreSQL | 16 | Local install or Docker (`docker-compose.yml`) |
| Redis | 7 | Session/rate-limit/JWKS cache — local install or Docker |
| npm | workspaces-capable (npm 7+) | Monorepo uses `npm workspaces`, not Yarn/pnpm |

---

## Installation

```bash
# 1. Clone and install every workspace
git clone <repo>
cd Oauth2.0
npm install

# 2. Start Postgres + Redis (Docker) — or point at local installs
docker-compose up -d postgres redis

# 3. Configure environment files (see Configuration below)
#    packages/server/.env, apps/accounts/.env, apps/authcore-console/.env, apps/oauth/.env

# 4. Run migrations and seed data
cd packages/server
npx prisma migrate deploy   # or: npx prisma migrate dev
npm run db:seed

# 5. Build the SDK (consumed via the workspace, not yet published to npm)
cd ../authcore-sdk
npm run build
```

### Per-package scripts

| Package | Scripts |
|---|---|
| `packages/server` | `dev` (tsx watch), `build` (prisma generate + tsc), `start` (node dist), `migrate`, `generate`, `db:migrate`, `db:seed`, `db:studio` |
| `apps/accounts` | `dev`, `build`, `start`, `lint` |
| `apps/authcore-console` | `dev`/`start` on `-p 3001`, `build`, `lint` |
| `apps/oauth` | `dev`/`start` on `-p 3002`, `build`, `lint` |
| `apps/project-architecture` | `dev`/`start` on `-p 3003`, `build`, `lint` |
| `packages/authcore-sdk` | `build` (`tsc`), `dev` (`tsc --watch`) |

---

## Configuration

### `packages/server/.env`

| Variable | Required | Default / Example | Description |
|---|---|---|---|
| `NODE_ENV` | Optional | `development` | Enables `secure`/`sameSite: none` cookie mode + Redis TLS when `production` |
| `PORT` | Optional | `4000` | API listen port |
| `DATABASE_URL` | **Required** | `postgresql://postgres:postgres@localhost:5432/oauth2db` | Prisma/pg connection string |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | **Required** (host/port) | `localhost` / `6379` / — | Redis connection |
| `JWT_ACCESS_TOKEN_EXPIRY` | Optional | `15m` | Access token TTL |
| `JWT_REFRESH_TOKEN_EXPIRY` | Optional | `7d` | Refresh token TTL |
| `SESSION_SECRET` | **Required** | 32+ char random string | Cookie-signing / general secret |
| `AUTH_SERVER_URL` | **Required** | `http://localhost:4000` | Self URL — used as OIDC `iss` and in redirects |
| `ACCOUNTS_URL` | **Required** | `http://localhost:3000` | CORS + redirect target |
| `CONSOLE_URL` | **Required** | `http://localhost:3001` | CORS + redirect target |
| `OAUTH_URL` | **Required** | `http://localhost:3002` | CORS + redirect target |
| `KEY_ENCRYPTION_KEY` | **Required** | 64 hex chars | AES-256-GCM key used to encrypt per-application RSA private keys at rest |
| `METRICS_TOKEN` | Optional | 32+ char random string | Bearer token a Prometheus scraper sends to `/metrics/prometheus`; unset disables that endpoint (404) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | Optional (dev falls back to MailHog) | — | Nodemailer transactional email |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | Optional | — | First-party "Continue with Google" |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_REDIRECT_URI` | Optional | — | First-party "Continue with GitHub" |
| `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` | Optional (required if using bring-your-own OAuth providers) | — | Encrypts each `ClientOAuthProvider.providerClientSecretEnc` |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `STRIPE_PRO_PRICE_ID` / `STRIPE_BUSINESS_PRICE_ID` | Not specified in source — please verify | — | Present in `.env` but no billing/Stripe integration code was found wired up; the `/upgrade` console page is presently a static pricing display with no checkout call. Treat as reserved/future. |

### `apps/accounts/.env`

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | **Required** | Base URL of `packages/server` |
| `NEXT_PUBLIC_AUTHCORE_CONSOLE` | Optional | Link target for cross-app navigation to the console |

### `apps/authcore-console/.env` and `apps/oauth/.env`

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | **Required** | Base URL of `packages/server` |
| `NEXT_PUBLIC_ACCOUNTS_URL` | **Required** | Base URL of `apps/accounts` (used for cross-app links and account-switcher flows) |

---

## Usage

### Start everything locally

```bash
# Terminal 1 — backend
cd packages/server && npm run dev

# Terminal 2 — accounts dashboard (http://localhost:3000)
cd apps/accounts && npm run dev

# Terminal 3 — developer console (http://localhost:3001)
cd apps/authcore-console && npm run dev

# Terminal 4 — hosted OAuth UI (http://localhost:3002)
cd apps/oauth && npm run dev

# Terminal 5 (optional) — architecture visualizer (http://localhost:3003)
cd apps/project-architecture && npm run dev
```

### Seed credentials

| Account | Email | Password | Role |
|---|---|---|---|
| Admin | admin@oauth2.dev | admin123 | ADMIN |
| Test user | test@test.com | password123 | USER |

### Drive a full OAuth 2.0 flow against a demo client

```bash
# 1. Register a client from the console (or use prisma/seed.ts's demo client if present)
curl -X POST http://localhost:4000/clients \
  -H "Content-Type: application/json" -H "Cookie: access_token=<dashboard-cookie>" \
  -H "X-Workspace-Id: <workspace-uuid>" \
  -d '{"name":"My App","clientType":"CONFIDENTIAL","allowedScopes":"openid profile email","redirectUris":["https://myapp.com/callback"]}'

# 2. Redirect a browser to start the flow
open "http://localhost:4000/oauth/authorize?client_id=<uuid>&redirect_uri=https://myapp.com/callback&response_type=code&state=abc&code_challenge=<challenge>&code_challenge_method=S256&scope=openid%20profile%20email&nonce=xyz"

# 3. Exchange the returned code
curl -X POST http://localhost:4000/oauth/token \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=authorization_code&code=<rawCode>&code_verifier=<verifier>&client_id=<uuid>&client_secret=<secret>&redirect_uri=https://myapp.com/callback"
```

### Use the SDK instead of calling the API by hand

```typescript
import { AuthCore } from "@authcore/sdk";

const authcore = new AuthCore({
  issuer: "http://localhost:4000",
  clientId: "<uuid>",
  clientSecret: "<secret>",
  redirectUri: "https://myapp.com/callback",
});

const { url, state, nonce, codeVerifier } = await authcore.getAuthorizationUrl();
// redirect user to `url`, stash state/nonce/codeVerifier server-side

const tokens = await authcore.exchangeCodeForTokens({ code, codeVerifier });
const idClaims = await authcore.verifyIdToken(tokens.idToken, { nonce });
```

See the full [SDK Reference](#sdk-reference--authcoresdk) below.

---

## API Reference

**Base URL:** `http://localhost:4000`. Cookie-authenticated endpoints expect the `access_token` HttpOnly cookie set by `/users/login`; OAuth resource-server calls use `Authorization: Bearer <token>`. Endpoints marked **Admin** additionally require `role: ADMIN`. Endpoints marked **Workspace** require an `X-Workspace-Id` header.

### Discovery & Keys

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/.well-known/openid-configuration` | Public | OIDC discovery document |
| GET | `/keys/.well-known/jwks.json` | Public | Legacy/global JWKS |
| GET | `/keys/health` | Public | Active signing key info |
| POST | `/keys/rotate` | Admin, rate-limited | Manual key rotation |
| GET | `/keys/:kid/status` | Admin | Key status lookup |
| GET | `/clients/:id/keys/.well-known/jwks.json` | Public | **Per-application** JWKS — active + recently-rotated public keys for one client |
| GET | `/clients/:id/keys/health` | Owner/Admin | That application's active key info |
| POST | `/clients/:id/keys/rotate` | Owner/Admin | Rotate that application's RSA key pair |

### OAuth 2.0 / OIDC

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/oauth/authorize` | Rate-limited | Entry point; validates params, stores Redis session, redirects to `/choose-account` or `/login` |
| POST | `/oauth/callback` | Rate-limited | First-party login callback into the pending `/oauth/authorize` session |
| POST | `/oauth/consent` | Rate-limited | Scope approval → issues authorization code |
| POST | `/oauth/deny` | Rate-limited | Scope denial / flow cancellation |
| POST | `/oauth/token` | Rate-limited | Token issuance (`authorization_code`) or rotation (`refresh_token`) |
| GET / POST | `/oauth/userinfo` | Bearer | OIDC claims per approved scope (both methods, as OIDC Core 5.3.1 requires) |
| POST | `/oauth/revoke` | Bearer | RFC 7009 token revocation (always 200) |
| GET | `/oauth/sso/accounts` | Rate-limited | List recognized SSO accounts for this browser |
| POST | `/oauth/sso/select` | Rate-limited | Continue the flow as a recognized account |

### Users & Auth

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/users/signup/start` | Rate-limited | Validates the form, emails a 6-digit code — no account created yet |
| POST | `/users/signup/verify` | Rate-limited | Confirms the code; only now creates the account (already email-verified) |
| POST | `/users/signup/resend` | Rate-limited | Resends the code for an in-progress signup |
| POST | `/users/login` | Rate-limited | Email/password login; may return `{ mfaRequired: true }` |
| POST | `/users/verify-mfa` | Rate-limited | Complete TOTP MFA, sets cookies |
| GET | `/users/auth/google`, `/users/auth/google/callback` | Rate-limited | First-party Google sign-in (redirect legs) |
| GET | `/users/auth/github`, `/users/auth/github/callback` | Rate-limited | First-party GitHub sign-in (redirect legs) |
| POST | `/users/logout` | Cookie | Clears cookies, revokes tokens |
| POST | `/users/forgot-password` | Rate-limited | Always returns success (prevents enumeration) |
| POST | `/users/reset-password` | Rate-limited | Completes reset with hashed token |
| GET | `/users/me` | Cookie | Current sanitized profile |
| PUT | `/users/me` | Cookie | Update name/picture |
| POST | `/users/me/change-password` | Cookie | Change password |
| POST | `/users/me/send-verification` | Cookie | Resend email verification |
| GET | `/users/verify-email` | Public | Confirm email via emailed token |
| GET | `/users/me/mfa/status` | Cookie | `{ mfaEnabled }` — *no frontend consumer currently* |
| POST | `/users/me/mfa/setup` | Cookie | Start TOTP enrollment (QR + secret) |
| POST | `/users/me/mfa/enable` | Cookie | Confirm TOTP, returns backup codes |
| POST | `/users/me/mfa/disable` | Cookie | Disable MFA |
| POST | `/users/me/mfa/verify-backup` | Cookie | Consume a backup code — *no frontend consumer currently* |
| GET / DELETE | `/users/me/consents`, `/users/me/consents/:clientId` | Cookie | List / revoke connected third-party apps |
| GET | `/users`, `/users/:id` | Admin | User search / lookup |

### Sessions (dashboard, `UserSession`)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/sessions` | List this user's active devices |
| DELETE | `/sessions/:sessionToken` | Revoke one session |
| DELETE | `/sessions/others` | Revoke all but the current session |
| DELETE | `/sessions/revoke-all-sessions` | Revoke every session, including current |

### Clients ("Applications")

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/clients` | Cookie, Workspace | Register a new OAuth client |
| GET | `/clients/mine` | Cookie, Workspace | List own clients (excludes system clients) |
| GET / PUT | `/clients/:id` | Cookie | Detail fetch / update |
| POST | `/clients/:id/rotate-secret` | Cookie | Rotate client secret (shown once) |
| DELETE | `/clients/:id` | Cookie | Soft-delete (30-day retention) |
| POST | `/clients/:id/activate` | Cookie | Reactivate within retention window |
| DELETE | `/clients/:id/purge` | Cookie | Skip retention, delete immediately |
| GET / PUT / DELETE | `/clients/:id/oauth-providers[/:provider]` | Cookie | Bring-your-own Google/GitHub credentials per client |
| GET | `/clients` | Admin | Platform-wide client listing |

### API Keys, Webhooks, Audit, Usage

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST / GET | `/api-keys` | Cookie, Workspace | Create / list per-workspace API keys (raw key shown once) |
| DELETE | `/api-keys/:id` | Cookie | Revoke a key |
| POST / GET | `/webhooks` | Cookie, Workspace | Create / list webhook subscriptions (secret shown once) |
| PUT | `/webhooks/:id` | Cookie | Update — *no console UI wired yet* |
| DELETE | `/webhooks/:id` | Cookie | Delete subscription |
| GET | `/audit/mine` | Cookie, Workspace | Own audit log, filterable |
| GET | `/audit/usage-summary` | Cookie, Workspace | Usage & Analytics dashboard data |
| GET | `/audit/mine/client/:clientId` | Cookie | Per-client event drill-down |
| GET | `/audit/`, `/audit/today`, `/audit/stats`, `/audit/user/:userId`, `/audit/client/:clientId`, `/audit/correlation/:correlationId` | Admin | Platform-wide audit queries |

### Workspaces

| Method | Endpoint | Description |
|---|---|---|
| POST | `/workspaces` | Create a workspace |
| GET | `/workspaces/mine` | List own workspaces (populates the switcher) |
| GET / PUT | `/workspaces/:id` | Get / update — *no settings UI consumes these yet* |

### Admin, Health, Metrics

| Method | Endpoint | Description |
|---|---|---|
| GET | `/admin/stats` | System-wide stats |
| GET | `/admin/users`, `/admin/users/:id` | User listing / detail |
| POST | `/admin/users/:id/disable`, DELETE `/admin/users/:id` | Disable / delete a user |
| GET | `/admin/clients` | Platform-wide client listing |
| POST | `/admin/keys/rotate` | Force-rotate all signing keys |
| GET | `/health/`, `/health/readiness`, `/health/liveness` | Container-orchestration probes |
| GET | `/metrics/` | Admin-only JSON metrics |
| GET | `/metrics/prometheus` | Prometheus exposition format for scrapers: needs `Authorization: Bearer <METRICS_TOKEN>`, and returns 404 when `METRICS_TOKEN` is unset |

> A full endpoint-to-consumer-to-SDK-method cross-reference (including every known gap) is generated in [`architecture-map.json`](./architecture-map.json) at the repo root and rendered interactively by [`apps/project-architecture`](#internal-tooling--appsproject-architecture).

---

## SDK Reference — `@authcore/sdk`

`packages/authcore-sdk` is a framework-agnostic relying-party client for third-party applications integrating "Sign in with AuthCore." It only wraps the **protocol-level** surface (discovery, PKCE, token exchange, JWKS verification, sessions) — it does not wrap AuthCore's own first-party product APIs (those are for AuthCore's own frontends). Not yet published to npm; consumed via the workspace or `npm link`. Package: `@authcore/sdk`, ESM, single runtime dependency `jose` (^5.9.6), optional peer dependency `express >=4`.

**Entry points:** `.` (main), `./middleware` (Express — requires `express`), `./passport` (optional Passport strategy — does **not** require the `passport` package to be installed).

### `AuthCore` class (`client.ts`)

| Method | Description |
|---|---|
| `constructor(config?: AuthCoreConfig)` | Resolves config from explicit options + `AUTHCORE_ISSUER`/`AUTHCORE_CLIENT_ID`/`AUTHCORE_CLIENT_SECRET`/`AUTHCORE_REDIRECT_URI`/`AUTHCORE_SCOPE`/`AUTHCORE_SESSION_SECRET` env vars |
| `getDiscoveryDocument()` | Lazy, cached fetch of `/.well-known/openid-configuration` |
| `getAuthorizationUrl(options?)` | Generates PKCE + state + nonce, returns `{ url, state, nonce, codeVerifier }` |
| `exchangeCodeForTokens({ code, codeVerifier, redirectUri? })` | `authorization_code` grant → `TokenSet` |
| `refreshTokens(refreshToken)` | `refresh_token` grant. **Deduplicates concurrent refreshes** for the same token (in-flight map + 10s post-completion cache) so two near-simultaneous requests reading the same soon-to-expire cookie don't both trigger AuthCore's refresh-token-reuse detection, which would revoke the whole token family |
| `verifyAccessToken(token)` / `verifyIdToken(token, { nonce? })` | JWKS-based RS256 verification |
| `getUserInfo(accessToken)` | Calls `/oauth/userinfo` |
| `createSession(tokens)` | Verifies the access token, builds a `SessionPayload`, AES-256-GCM encrypts it into an opaque cookie string |
| `readSession(cookieValue)` | Decrypt only — no validation or refresh |
| `getValidSession(cookieValue)` | Decrypt + re-verify against JWKS (never trusts cached claims); auto-refreshes via the stored refresh token if the access token is within `sessionRefreshSkewSeconds` of expiry; returns `null` on any unrecoverable failure |
| `getSessionCookieName()` | Returns the configured cookie name |

### Supporting modules

| File | Exports | Purpose |
|---|---|---|
| `config.ts` | `resolveConfig`, `discoverEndpoints` | Env-var fallback + validation; OIDC discovery fetch |
| `oauth.ts` | `generatePkce`, `generateState`, `generateNonce`, `buildAuthorizationUrl`, `exchangeAuthorizationCode`, `refreshAccessToken` | Low-level protocol primitives |
| `verify.ts` | `verifyAccessToken`, `verifyIdToken` | `jose`-based RS256 verification incl. `iss`/`aud`/`nonce` checks |
| `jwks.ts` | `JwksClient` | Per-`kid` key cache; rate-limited refresh (max once/5s) with single-flight dedup |
| `userinfo.ts` | `getUserInfo` | Bearer-authenticated `userinfo_endpoint` call |
| `session.ts` | `extractBearerToken`, `isExpired`, `buildSessionCookieOptions`, `encryptSession`, `decryptSession`, `requireSessionSecret` | AES-256-GCM session-cookie encryption (`iv.authTag.ciphertext`, key = SHA-256 of the configured secret) |
| `errors.ts` | `AuthCoreError` + `ConfigurationError`, `DiscoveryError`, `JWKSDownloadError`, `InvalidTokenError`, `TokenExchangeError`, `UnauthorizedError`, `InsufficientScopeError`, `WebhookVerificationError` | Typed error hierarchy |
| `types.ts` | All public TS types (`AuthCoreConfig`, `TokenSet`, `AccessTokenClaims`, `IdTokenClaims`, `UserInfo`, `EffectiveAccess`, `SessionPayload`, …) | No runtime code |
| `utils.ts` | `stripTrailingSlash`, `base64UrlEncode`, `parseJsonResponse` | Small internal helpers |
| `webhooks.ts` | `verifyWebhookSignature` | HMAC-SHA256 webhook signature verification (no Express dependency) |

### `./middleware` (Express)

Augments `Request` with `authcore?: AccessTokenClaims`, `authcoreSession?: SessionPayload`, and
`authcoreEffectiveAccess?: EffectiveAccess`. `requireAuth`/`optionalAuth` are the only
auth-checking pair — each checks, in order, an `Authorization: Bearer` header, a plain
`authcore_access_token` cookie, then (only if neither is present) the encrypted
`authcore_session` cookie, transparently refreshing it if near-expiry.

| Function | Behavior |
|---|---|
| `optionalAuth(authcore)` | Resolves bearer header/cookie or session cookie, whichever is present; never rejects |
| `requireAuth(authcore)` / `auth(authcore)` | Same, 401s if nothing matches |
| `establishSession(authcore, res, tokens)` | `createSession` + set cookie |
| `destroySession(authcore, res)` | Clear cookie only (no revocation) |
| `logout(authcore, res, session)` | Revokes tokens server-side (RFC 7009) via `authcore.revokeSession()`, then clears the cookie |
| `requireScope(authcore, ...scopes)` | 403s unless `req.authcore.scope` includes every scope listed |
| `requirePermission(authcore, ...permissions)` / `requireRole(authcore, ...roles)` | 403s based on the identity/RBAC system's resolved access (`authcore.getEffectiveAccess()`, cached on `req.authcoreEffectiveAccess`) |
| `verifyWebhook(secret)` | Verifies `X-Webhook-Signature` against the raw body, parses `req.body` |
| `authcoreErrorHandler()` | Maps this SDK's error classes to HTTP status codes |

### `./passport` (optional)

`AuthCoreStrategy` implements Passport's duck-typed `{ name, authenticate(req, options) }` contract directly, so the `passport` package is never a hard dependency. Handles the full redirect → callback → state check → code exchange → ID token verify → userinfo → app `verify()` callback chain.

> Full narrative walkthroughs and an Express integration tutorial live in [`docs/SDK.md`](./docs/SDK.md).

---

## Database Schema

PostgreSQL via Prisma 7 (`pg` adapter). All PKs are UUIDs (except `TokenBlacklist.id`, autoincrement int). All categorical fields use enums.

### Enums

`Role` (USER, ADMIN) · `ClientType` (PUBLIC, CONFIDENTIAL) · `TokenType` (ACCESS, REFRESH) · `AuditCategory` (ACCOUNT, CONSOLE, ORGANISATION) · `AuditSeverity` (INFO, WARNING, CRITICAL) · `AuditStatus` (SUCCESS, FAILURE, PENDING) · `AuditResourceType` (CLIENT, WEBHOOK, API_KEY, SIGNING_KEY, ORGANISATION, SESSION) · `AuditAction` — 30 values covering auth, tokens, MFA, clients, webhooks, API keys, passwords, keys, rate limiting, and lockouts (only ~8 are currently wired to real code paths — see [Known Limitations](#known-limitations--gaps)).

### Core models

| Model | Purpose | Key fields |
|---|---|---|
| `User` | Identity | email, username?, passwordHash, googleId?, githubId?, role, mfaEnabled/mfaSecret?, failedLoginAttempts, lockedUntil?, onboardingCompletedAt? |
| `Client` | OAuth "Application" | clientSecretHash?, clientType, allowedScopes, signInMethods, appearance, ownerId, **workspaceId**, isActive/deactivatedAt? |
| `ClientOAuthProvider` | Bring-your-own Google/GitHub per client | provider, providerClientId, providerClientSecretEnc |
| `ClientRedirectUri` | Registered redirect URIs | unique per (clientId, redirectUri) |
| `AuthorizationCode` | PKCE auth codes | codeHash (unique), codeChallenge, nonce?, used, expiresAt |
| `AccessToken` / `RefreshToken` | Issued tokens | tokenHash (unique), family? (refresh rotation chain), revokedAt? |
| `TokenBlacklist` | Explicit revocations | tokenHash, tokenType, expiresAt? |
| `UserConsent` | Approved scopes per (user, client) | scopes, isActive, expiresAt? |
| `SigningKey` | **Per-application** RSA keys | kid (unique), clientId, publicKey, privateKey (AES-256-GCM encrypted), isActive, activeUntil?, expiresAt? |
| `MfaBackupCode` | TOTP backup codes | codeHash, used |
| `PasswordReset` / `VerificationToken` | Hashed single-use tokens | tokenHash/token (unique), used, expiresAt |
| `UserSession` | Dashboard multi-device sessions | sessionToken (unique), deviceInfo (Json), lastActiveAt, revokedAt? |
| `SsoSession` | Browser-level silent-SSO recognition | browserToken (hashed), rolling 30-day expiry |
| `Workspace` | Multi-tenant container | name, slug (unique), stage (dev/staging/prod — display-only), ownerId |
| `ApiKey` | Per-client API keys | keyPrefix (shown), keyHash (unique, hidden), expiresAt? (null = never), revokedAt? |
| `WebhookSubscription` | Event delivery targets | url, events (String[]), secret (plaintext — needed for HMAC), lastDeliveryAt?, lastResponseStatus? |
| `AuditLog` | Every security-relevant event | category, severity, action, status, actorId?/targetUserId? (two named relations), clientId?, workspaceId?, resourceType?, correlationId? |

---

## Security Architecture

Every security feature was designed by first asking: **what attack does this prevent?**

### RS256 Asymmetric JWT Signing (per application)

With HS256, every verifying service holds the signing secret — a single compromise forges all tokens. With RS256, each **OAuth client/application** has its own key pair; AuthCore holds the private key, any relying party verifies with the public key from that client's own JWKS endpoint (`GET /clients/:id/keys/.well-known/jwks.json`).

```typescript
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, ... });
const accessToken = jwt.sign(payload, activeKey.privateKey, { algorithm: 'RS256', expiresIn: '15m', keyid: activeKey.kid });
```

### PKCE — Proof Key for Code Exchange

Prevents authorization-code interception: the code is useless without a `code_verifier` that was never transmitted over the network.

```
code_verifier  = crypto.randomBytes(32).toString('base64url')   ← never sent until token exchange
code_challenge = base64url(sha256(code_verifier))                ← sent in /authorize
On exchange: base64url(sha256(code_verifier)) must equal the stored code_challenge
```

### Authorization Code & Token Hashing

Only SHA-256 hashes are stored (`AuthorizationCode.codeHash`, `AccessToken.tokenHash`, `RefreshToken.tokenHash`) — a database dump alone can't be used to impersonate users.

### Refresh Token Rotation with Family Tracking

Each refresh token belongs to a `family` (UUID) that persists across rotations. If a token that's already been rotated (`revokedAt` set) is presented again, the entire family is revoked immediately — theft detection, not just prevention. Wrapped in a Prisma `$transaction` to avoid a rotate/reuse race.

### Silent-SSO Browser Recognition (`SsoSession`)

A hashed `browserToken` (rolling 30-day expiry) lets `/oauth/authorize` present a "choose account" screen for browsers that have logged in before, without re-prompting for credentials — separate from the dashboard's `UserSession`.

### HttpOnly Cookie Token Storage + Silent Refresh

Tokens are never readable by JavaScript. An Axios response interceptor (`hooks/use-api.ts` in both `accounts` and `authcore-console`) queues concurrent 401s behind a single in-flight refresh call and retries transparently — users never see a session-expired error mid-action.

### Per-Application RSA Key Lifecycle (10-10-10 days)

```
Day 0:  new key ACTIVE   → signs new JWTs, served via that client's JWKS
Day 10: → DEPRECATED     → stops signing, still verifies + still in JWKS
Day 20: → EXPIRED        → deleted, removed from JWKS
```
Private keys are AES-256-GCM encrypted in Postgres (`KEY_ENCRYPTION_KEY`); only public keys are cached in Redis (TTL 1h) — the private key is decrypted just-in-time to sign, then discarded from memory.

### Nonce (ID token replay) & State (CSRF)

Both are attacker-unguessable values generated client-side before redirect and echoed back for verification — nonce inside the signed ID token, state in the redirect query string.

### Account Lockout & Rate Limiting

5 failed logins → 30-minute lock. Redis-backed `rate-limiter-flexible` tiers: `auth` (10/60s), `sensitive` (5/15min), `api` (60/60s), applied by IP (unauthenticated) or user ID (authenticated).

### Password Hashing & Strength Validation

bcrypt, cost factor 12. Frontend-side entropy calculation, Have I Been Pwned k-anonymity breach check (only first 5 SHA-1 hash chars ever leave the browser), pattern/user-info detection.

### Bring-Your-Own OAuth Provider Credentials

`ClientOAuthProvider.providerClientSecretEnc` is symmetrically encrypted (reversible, unlike bcrypt) using `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` — needed because AuthCore must present the raw secret to Google/GitHub on the client's behalf.

### Webhook Payload Signing

`X-Webhook-Signature: sha256=HMAC-SHA256(payload, subscription.secret)` — receivers must verify before trusting a payload. Delivery is fire-and-forget with up to 3 retries (1s/5s/15s backoff).

### Audit Logging

Every logged event uses a typed `AuditAction` enum (no raw strings), categorized (`ACCOUNT`/`CONSOLE`/`ORGANISATION`), with optional `correlationId` to trace a whole flow. Logging is fire-and-forget (`.catch()`) so a logging failure never breaks the main request.

---

## Data Flow / Core Logic — OAuth 2.0 Authorization Code Flow

Full step-by-step, from client registration to verified identity:

```
1. CLIENT REGISTRATION (one time)
   POST /clients (X-Workspace-Id required)
   → { client: { id }, clientSecret } — store the secret; shown once

2. PER-LOGIN-ATTEMPT PKCE + STATE + NONCE (client-side)
   code_verifier, code_challenge = base64url(sha256(code_verifier)), state, nonce

3. REDIRECT TO AUTHCORE
   GET /oauth/authorize?client_id=...&redirect_uri=...&response_type=code
       &state=...&code_challenge=...&code_challenge_method=S256&scope=...&nonce=...

4. AUTHCORE VALIDATES
   client active, redirect_uri exact match, response_type=code, method=S256,
   scopes ⊆ allowedScopes, all required params present
   → stores OAuth params in Redis (10 min TTL)
   → checks SsoSession: recognized browser → /choose-account, else → /login

5. USER AUTHENTICATES (password + optional MFA, or account picker)
   → POST /oauth/callback { session_id, user_id }

6. CONSENT CHECK
   Previously approved these exact scopes? → skip to step 8. Else → /consent.

7. CONSENT SCREEN
   User reviews scopes (openid cannot be deselected) → POST /oauth/consent
   → UserConsent saved

8. AUTHORIZATION CODE ISSUED
   rawCode = crypto.randomBytes(32).hex(); codeHash = sha256(rawCode) — only hash stored
   → redirect: redirect_uri?code={rawCode}&state={state}

9. CLIENT VALIDATES STATE  (assert returnedState === originalState)

10. TOKEN EXCHANGE
    POST /oauth/token { grant_type: authorization_code, code, code_verifier,
                         client_id, client_secret?, redirect_uri }

11. SERVER VALIDATES
    client credentials (bcrypt), sha256(code) matches, not expired, not used,
    redirect_uri matches, PKCE verifier matches challenge → marks code used

12. TOKENS ISSUED
    Access Token (RS256, 15m) · ID Token (RS256, 15m, includes nonce) ·
    Refresh Token (opaque 64-byte hex, 7d, hash stored)

13. CLIENT VERIFIES ID TOKEN
    GET /clients/{id}/keys/.well-known/jwks.json → match kid → verify RS256 →
    assert nonce/aud/iss → identity confirmed

14. ACCESS PROTECTED RESOURCES
    GET /oauth/userinfo  (Authorization: Bearer <accessToken>)
```

---

## Frontend Applications

### Accounts (`apps/accounts`, port 3000)

End-user account dashboard. Pages: dashboard home (connected-apps count, MFA/verification status, recent activity), `activity` (full feed), `sessions` (multi-device list + revoke), `third-party-apps` (connected OAuth apps, revoke consent), `wallet` (stub). Settings are a modal with tabs: account, general, appearance, security (MFA setup/disable, password change, active sessions), data & privacy, language & region.

### AuthCore Console (`apps/authcore-console`, port 3001)

Developer console for registering and managing OAuth clients. Marketing landing page, `onboarding` (post-signup wizard mirroring client creation: sign-in options, appearance, workspace), `overview` (client count, recent activity), `organisations` (stub — local-flag-gated, no backend), `upgrade` (static pricing page, no billing wired), `docs` (in-app SDK integration examples). Per-client detail page nests **API keys**, **webhooks**, **audit logs**, and **usage & analytics** — all scoped to that one client (`clients/[id]/{api-keys,webhooks,audit-logs,usage}`). A **workspace switcher** persists the active workspace to `localStorage` and attaches `X-Workspace-Id` to every workspace-scoped request.

### OAuth (`apps/oauth`, port 3002)

The hosted, dedicated OAuth/OIDC UI shown to end users of *third-party* applications during `/oauth/authorize` — deliberately separate from `accounts` so its minimal login/signup/MFA/consent/choose-account pages can be white-labeled per client via `Client.appearance` (light/dark/blue/green/grey) and `Client.signInMethods`.

---

## Internal Tooling — `apps/project-architecture`

A Next.js app (port 3003) that is **not** a product surface — it's an internal documentation tool. At request time it reads the root [`architecture-map.json`](./architecture-map.json) (`fs.readFileSync` — no local copy, so re-generating that JSON and reloading picks up changes automatically) and renders it as interactive dependency graphs using `reactflow` + `dagre` for layout.

**Routes:** `/` (overview cards for Accounts/Console/OAuth/Server/SDK), `/accounts`, `/console`, `/oauth`, `/server`, `/sdk` (per-component graphs), `/pages` and `/pages/view` (endpoints indexed by consuming page rather than by backend folder).

`architecture-map.json` itself is a hand-maintained audit recording, for every backend endpoint: its controller/handler, its corresponding SDK method (if any), every known frontend consumer file, and explicitly called-out **gaps** — e.g. `POST /oauth/revoke` has no SDK wrapper, `PUT /webhooks/:id` has no console UI, admin endpoints have no admin app yet, and `Workspace.stage` is currently a UI-only label. See the [Known Limitations](#known-limitations--gaps) section for the full list.

---

## Feature Docs (`docs/`)

Design docs for features layered on top of the core OAuth server:

| Doc | Covers |
|---|---|
| [`docs/API_KEYS.md`](./docs/API_KEYS.md) | Per-client API keys (v1): issuance, masked prefix display, expiry, revocation. **Not yet used to authenticate any request** — no bearer-key middleware exists yet. |
| [`docs/AUDIT_LOGGING.md`](./docs/AUDIT_LOGGING.md) | The single unified `AuditLog` model, which of the 30 `AuditAction` enum values are actually wired (~8), and the fire-and-forget logging pattern. |
| [`docs/SDK.md`](./docs/SDK.md) | Full narrative + API reference for `@authcore/sdk`, including a 7-step Express integration walkthrough and the long-term roadmap (`@authcore/express`, `@authcore/react`, `@authcore/nextjs`, `@authcore/nestjs`). |
| [`docs/USAGE_ANALYTICS.md`](./docs/USAGE_ANALYTICS.md) | The console's Usage & Analytics dashboard — entirely derived from the audit log, no new tracking; token-issuance trend, active clients, per-client event table. |
| [`docs/WEBHOOKS.md`](./docs/WEBHOOKS.md) | Webhook subscriptions, HMAC signing, retry/backoff, the 8 wired event types, and a fixed cross-tenant delivery bug (`findByEvent` → `findByEventForOwner`). |

`instructions.md` (repo root) is the original SDK development plan — local `npm link` workflow and the "do not implement yet" list (React/Next.js/NestJS/Vue/Angular/Mobile SDKs, CLI). `DESIGN.md` is an unrelated Cal.com design-system reference document and is not part of AuthCore's own UI spec.

---

## Testing

**Not specified in source — please verify.** The root `package.json` test script is a placeholder (`"test": "echo \"Error: no test specified\" && exit 1"`), and no test files (`*.test.ts`, `*.spec.ts`, or a `__tests__/` directory) were found in any app or package. There is no CI configuration in the repository (no `.github/workflows/`). See [Known Limitations](#known-limitations--gaps) — unit tests for `token.service`/PKCE and integration tests for the full OAuth flow are called out as planned but not yet written.

---

## Build & Deployment

### Docker

Every service under `apps/*` and `packages/server` has its own `Dockerfile` (multi-stage: build → slim runtime), and the root `docker-compose.yml` wires up `postgres:16-alpine`, `redis:7-alpine`, `server`, `accounts`, `authcore-console`, and `oauth` on a shared `oauth-network` bridge with named volumes for Postgres/Redis data.

```bash
docker-compose up -d
```

### Production deployment (as described in prior project documentation)

| Service | Provider | Purpose |
|---|---|---|
| Backend + all Next.js apps | Render | Auto-deploy from Docker Hub images |
| PostgreSQL | Supabase (Aiven backup) | Primary database |
| Redis | Upstash | Session cache, rate limiting, key cache |
| Container registry | Docker Hub | Built images pushed via CI |
| Email (dev) | MailHog | Local SMTP catch-all at `localhost:8025` |

Cross-subdomain cookies require `secure: true` + `sameSite: 'none'` + a shared parent `domain`, toggled by `NODE_ENV === 'production'`.

---

## Troubleshooting / FAQ

- **"Cannot connect to database" on startup** — `DATABASE_URL` in `packages/server/.env` must point at a running Postgres 16 instance; run `docker-compose up -d postgres` first, then `npx prisma migrate deploy`.
- **Redis connection errors** — check `REDIS_HOST`/`REDIS_PORT`; in production, Redis TLS mode is enabled automatically when `NODE_ENV=production` (per the project's commit history) — a local dev Redis without TLS will fail if `NODE_ENV` is accidentally set to `production`.
- **PKCE / `invalid_grant` errors on token exchange** — almost always a `code_verifier` that wasn't base64url-encoded identically to how it was generated, or a `redirect_uri` that doesn't exactly match what was registered (trailing slash mismatches are the most common cause).
- **JWKS verification fails for a client's tokens** — signing keys are **per application** now; make sure you're calling `/clients/:id/keys/.well-known/jwks.json` for the correct client, not the legacy global `/keys/.well-known/jwks.json`.
- **`X-Workspace-Id` required errors** — client/API-key/webhook/audit-log endpoints are workspace-scoped; the header must be a workspace the authenticated user owns (from `GET /workspaces/mine`).
- **API keys don't authenticate my requests** — expected in the current version; API Keys v1 only supports issuance/display/revocation, there is no bearer-key auth middleware yet (see [`docs/API_KEYS.md`](./docs/API_KEYS.md)).
- **Missing env vars** — `packages/server` validates required env vars with Zod at startup (`src/lib/env.ts`) and will fail fast with a clear message naming the missing variable.

---

## Known Limitations & Gaps

From the codebase's own `architecture-map.json` audit and prior project documentation:

| Area | Current state |
|---|---|
| API Keys | Issuance/display/revocation only — not wired to authenticate any request |
| Audit coverage | Only ~8 of 30 `AuditAction` enum values are actually logged (MFA events, password change/reset, client CRUD, key rotation, rate-limit-exceeded are defined but unused) |
| Webhook update | `PUT /webhooks/:id` exists on the backend with no console UI |
| MFA status/backup endpoints | `GET /users/me/mfa/status` and `POST /users/me/mfa/verify-backup` have no known frontend consumer |
| Workspace settings | `GET/PUT /workspaces/:id` exist with no settings UI; `stage` (dev/staging/prod) is a display-only label, doesn't isolate data like a real dev/prod split |
| Admin UI | No admin dashboard app exists — all `/admin/*` and most `/audit/*` endpoints are backend-only today |
| Webhook workspace scoping | Delivery is scoped by owner, not by the workspace the triggering action occurred in — cross-workspace notification is possible for the same user |
| Organisations page | Frontend stub gated by a `localStorage` flag; no backend model or API |
| Wallet / Upgrade | Stub pages; `STRIPE_*` env vars exist but no billing integration code was found |
| Token cleanup | No scheduled job prunes expired tokens/codes |
| Tests | None written; no CI configured |
| SDK revocation | No `@authcore/sdk` method wraps `POST /oauth/revoke` |
| Email templates | Functional plain HTML, not responsive/branded |
| Key protection | AES-256-GCM in Postgres; no HSM/KMS integration |

---

## Contributing

No `CONTRIBUTING.md` or PR template was found in this repository. Observed conventions from the codebase to follow if contributing:

- TypeScript strict mode everywhere (`tsconfig.base.json`: `strict: true`, ES2022, ESM, bundler module resolution).
- Backend modules are organized by domain (`controller` / `service` / `repository` / `routes` per feature folder under `packages/server/src/`), not by technical layer.
- Zod is used for request/env validation; Prisma is the only DB access layer (no raw SQL except where Prisma can't express a query, e.g. the `date_trunc` bucketing in usage analytics).
- Audit every security-relevant action via the existing fire-and-forget `audit.service.ts` pattern rather than ad hoc logging.
- Frontend apps share a component style (`components/ui/` primitives: avatar, badge, button, card, input, skeleton) — replicate rather than introduce a new UI kit.
- Commit messages in this repo's history are descriptive, multi-clause sentences describing what changed and why (see `git log`) — follow that style rather than Conventional Commits.

---

## License

**Not specified in source — please verify.** No `LICENSE` file exists at the repository root. `packages/server/package.json` and `packages/authcore-sdk/package.json` both declare `"license": "ISC"` internally, and the root `package.json` declares `"license": "ISC"`, but there is no LICENSE file backing that declaration up. Treat this project as "all rights reserved" until a LICENSE file is added, or confirm intent with the repository owner.

---

## Changelog / Version History

No `CHANGELOG.md` or git tags were found. The most reliable version history is the Prisma migration timeline (`packages/server/prisma/migrations/`), which doubles as a feature changelog:

| Migration | Feature added |
|---|---|
| `20260404123033_init` | Initial schema |
| `20260405063909_add_username_field` | Usernames |
| `20260405122324` / `20260405124956` | Client UUID relation fixes |
| `20260407134928_add_token_reuse_detected_audit` | Refresh-token reuse detection audit event |
| `20260407144959_add_revoke_at_to_access_token` | Access token revocation timestamp |
| `20260412122802_add_encryption_fields` | AES-256-GCM key encryption |
| `20260414104658_add_verification_tokens` | Email verification |
| `20260415141110_added_webhook_table` | Webhooks (initial) |
| `20260416120907` / `20260416122640` / `20260416143827` | Device info, user sessions, key active-until |
| `20260702000000_redesign_audit_log` | Unified categorized/severity `AuditLog` |
| `20260702010000_add_session_revoked_audit` | Session revocation auditing |
| `20260702020000_add_api_keys` | API Keys v1 |
| `20260702030000_add_webhook_fields` | Webhook delivery status fields |
| `20260703022619_add_client_deactivated_at` | Client soft-delete/retention |
| `20260703130903_add_sso_sessions` | Silent-SSO browser recognition |
| `20260704120000_add_google_id` / `20260705120000_add_github_id` | Social login |
| `20260706120000_add_client_signin_methods` | Per-client sign-in method configuration |
| `20260707120000_add_client_oauth_providers` | Bring-your-own OAuth provider credentials |
| `20260708120000_add_client_appearance` / `add_client_theme` | Per-client hosted-UI theming |
| `20260709120000_add_workspaces` | Multi-tenant workspaces |
| `20260710120000_backfill_audit_log_workspace_id` | Workspace-scoped audit backfill |
| `20260711000000_per_application_scoping` | Per-application signing keys, API keys, webhooks scoping |
| `20260712000000_add_onboarding_completed_at` | Console onboarding flow tracking |

The prior root README (superseded by this one) additionally recorded a v1 → v2 rewrite (CommonJS/MySQL/Knex monolith → TypeScript/PostgreSQL/Prisma monorepo) — summarized in [V1 vs V2 — What Changed](#v1-vs-v2--what-changed) above.

---

## Acknowledgments / Credits

- [RFC 6749 — The OAuth 2.0 Authorization Framework](https://datatracker.ietf.org/doc/html/rfc6749)
- [RFC 7636 — Proof Key for Code Exchange (PKCE)](https://datatracker.ietf.org/doc/html/rfc7636)
- [RFC 7517 — JSON Web Key (JWK)](https://datatracker.ietf.org/doc/html/rfc7517)
- [RFC 7519 — JSON Web Token (JWT)](https://datatracker.ietf.org/doc/html/rfc7519)
- [RFC 7009 — OAuth 2.0 Token Revocation](https://datatracker.ietf.org/doc/html/rfc7009)
- [RFC 6238 — TOTP: Time-Based One-Time Password Algorithm](https://datatracker.ietf.org/doc/html/rfc6238)
- [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- Built with Express 5, Prisma 7, Next.js 16, React 19, Tailwind CSS 4, `jose`, `bcrypt`, `speakeasy`, `ioredis`, and `rate-limiter-flexible`.
