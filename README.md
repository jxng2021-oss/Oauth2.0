# AuthCore

> A production-grade OAuth 2.0 / OIDC Authorization Server built from scratch.

AuthCore is not a wrapper around Auth0 or Firebase. It **is** the authorization server, the piece in the middle that makes "Sign in with X" possible. Built to deeply understand every component: the security decisions, the attack vectors each feature prevents, and the infrastructure that makes delegated authentication work at scale.

---

## Table of Contents

- [Motivation](#motivation)
- [What AuthCore Does](#what-authcore-does)
- [V1 vs V2 — What Changed](#v1-vs-v2--what-changed)
- [Architecture](#architecture)
  - [Monorepo Structure](#monorepo-structure)
  - [Separation of Concerns](#separation-of-concerns)
  - [Request Flow](#request-flow)
- [Security Architecture](#security-architecture)
  - [RS256 Asymmetric JWT Signing](#rs256-asymmetric-jwt-signing)
  - [PKCE — Proof Key for Code Exchange](#pkce--proof-key-for-code-exchange)
  - [Authorization Code & Token Hashing](#authorization-code--token-hashing)
  - [Refresh Token Rotation with Family Tracking](#refresh-token-rotation-with-family-tracking)
  - [HttpOnly Cookie Token Storage](#httponly-cookie-token-storage)
  - [Silent Token Refresh with Request Queue](#silent-token-refresh-with-request-queue)
  - [RSA Key Management](#rsa-key-management)
  - [Nonce — ID Token Replay Prevention](#nonce--id-token-replay-prevention)
  - [State — CSRF Prevention](#state--csrf-prevention)
  - [Account Lockout](#account-lockout)
  - [Rate Limiting](#rate-limiting)
  - [Bcrypt Password & Secret Hashing](#bcrypt-password--secret-hashing)
  - [Scope System](#scope-system)
  - [Audit Logging](#audit-logging)
- [Database Schema](#database-schema)
- [API Reference](#api-reference)
  - [OAuth 2.0 Endpoints](#oauth-20-endpoints)
  - [User Endpoints](#user-endpoints)
  - [Client Endpoints](#client-endpoints)
  - [Key Management Endpoints](#key-management-endpoints)
  - [Audit Endpoints](#audit-endpoints)
- [OAuth 2.0 Flow — Step by Step](#oauth-20-flow--step-by-step)
- [Token Architecture](#token-architecture)
- [Frontend Applications](#frontend-applications)
  - [Accounts App](#accounts-app)
  - [Console App](#console-app)
- [Tech Stack](#tech-stack)
- [Project Setup](#project-setup)
- [Environment Variables](#environment-variables)
- [Quick Start](#quick-start)
- [Known Limitations & Planned Improvements](#known-limitations--planned-improvements)
- [What I Learned](#what-i-learned)
- [References](#references)

---

## Motivation

Have you ever wondered what actually happens when you click "Sign in with Google" on a website?

Most developers take it for granted — one click and you're authenticated without creating a new account or sharing your password with the third party. Most OAuth implementations just use a library. I built the server itself to understand every line of the specification.

This project started as a CommonJS JavaScript monolith (v1). After completing that, I rebuilt it entirely (v2 = AuthCore) with TypeScript, a monorepo architecture, PostgreSQL, Prisma 7, Next.js 16 for both frontends, and a significantly more secure token storage model. Every weakness in v1 became a design requirement for v2.

---

## What AuthCore Does

AuthCore enables any application to implement "Sign in with AuthCore" the same way applications implement "Sign in with Google". It provides:

- A complete **OAuth 2.0 authorization code flow** with PKCE (RFC 6749, RFC 7636)
- **OpenID Connect (OIDC)** ID tokens for user identity verification
- **RS256 asymmetric JWT signing** with a JWKS endpoint for distributed token verification
- **Multi-factor authentication** with TOTP (RFC 6238) and hashed backup codes
- A **Google Account-style user dashboard** for managing identity, security settings, MFA, and connected apps
- A **developer console** for registering and managing OAuth client applications
- **Redis-backed** token blacklisting, session management, rate limiting, and key caching
- **Comprehensive audit logging** of every security-relevant event with typed enum actions
- **HttpOnly cookie token storage** — tokens are never accessible to JavaScript
- **Silent token refresh** with a queued request interceptor so users never see 401 errors
- **Email verification** with nodemailer — MailHog in development, SMTP in production
- **Password reset flow** with secure SHA-256 hashed tokens and email delivery
- **Framework-agnostic OAuth client SDK** (`authcore-passport.ts`) with PKCE, state, nonce, and ID token validation — supports Next.js, Express, React, Nuxt, SvelteKit, FastAPI
- **Database-backed session management** with multi-device support, device fingerprinting, and individual session revocation
- **Real-time password strength validation** with entropy calculation, breach checking via Have I Been Pwned API, and common pattern detection
- **Three-phase RSA key rotation** (10-day active → 10-day deprecated → expired) with AES-256-GCM encrypted private keys in PostgreSQL
- **Webhook system** with event delivery, exponential backoff retry, and HMAC signature verification
- **Health check and metrics endpoints** with Prometheus-compatible metrics, per-endpoint tracking, and readiness/liveness probes
- **Admin API** for system statistics, user management, and client oversight
- **Production deployment** on Render with Aiven PostgreSQL, Upstash Redis, and Docker Hub image registry

---

## V1 vs V2 — What Changed

| Area | V1 (Original) | V2 (AuthCore) |
|---|---|---|
| Language | JavaScript (CommonJS) | TypeScript (ESM) |
| Database | MySQL | PostgreSQL |
| ORM | Knex.js | Prisma 7 with pg adapter |
| Architecture | Monolith (mixed modules) | Monorepo (3 workspaces) |
| Frontend | Server-rendered HTML | Next.js 16 (App Router) |
| Token storage | `localStorage` | HttpOnly cookies |
| Key storage | In-memory (lost on restart) | Filesystem JSON + Redis cache |
| Token refresh | Manual, no auto-refresh | Silent interceptor with request queue |
| Audit logging | Basic string actions | Typed `AuditAction` enum |
| Type safety | None | End-to-end TypeScript + Zod validation |
| Client IDs | Integer PKs exposed | UUID throughout |
| ID tokens | Issued on dashboard login | OAuth flow only (correct OIDC semantics) |
| Separation | OAuth + identity mixed | Strictly separated modules |
| Email verification | Not implemented | Nodemailer + MailHog + SHA-256 hashed tokens |
| Password reset | Basic (no email) | Full email flow with 1-hour expiry tokens |
| Client SDK | Not implemented | Framework-agnostic SDK with PKCE, state, nonce, JWKS validation |
| Docker | Not implemented | Multi-stage builds, health checks, volume persistence |
| Landing page | Static, no auth state | Dynamic — shows user profile when logged in, silent token refresh |
| Audit log UI | Basic table | Grouped by category, pagination, search, modal views |
| Session management | Redis-based, single device | PostgreSQL-backed, multi-device, device fingerprinting |
| Password validation | Minimum length only | Entropy check, breach API, pattern detection, user info detection |
| Key storage | Filesystem JSON | PostgreSQL with AES-256-GCM encrypted private keys |
| Key rotation | Manual, no phases | Automated 10-10-10 day lifecycle |
| Webhooks | Not implemented | Event delivery with retry and HMAC signature verification |
| Health checks | None | /health, /health/readiness, /health/liveness, /metrics/prometheus |
| Deployment | Local only | Render + Supabase + Upstash + Docker Hub |
| Email verification | Not implemented | Required for account and console access, SHA-256 hashed tokens |

---

## Architecture

### Monorepo Structure

AuthCore uses npm workspaces to organise three independent packages in a single repository. Each has its own dependencies, TypeScript config, and dev server.

```
oauth2-server/                        ← monorepo root
├── package.json                      ← npm workspaces config
├── tsconfig.base.json                ← shared TS config
├── docker-compose.yml                ← postgres + redis (optional)
│
├── apps/
│   ├── accounts/                     ← Next.js 16 · port 3000
│   │   └── src/app/
│   │       ├── (dashboard)/          ← account management pages
│   │       │   ├── page.tsx          ← home / overview
│   │       │   ├── personal-info/
│   │       │   ├── security/
│   │       │   ├── sign-in-and-password/
│   │       │   ├── third-party-apps/
│   │       │   ├── data-and-privacy/
│   │       │   ├── people-and-sharing/
│   │       │   └── wallet/
│   │       ├── oauth/                ← OAuth flow UI (login, signup, consent, MFA)
│   │       └── auth/                 ← regular dashboard login/signup
│   │
│   └── console/                      ← Next.js 16 · port 3001
│       └── src/app/
│           ├── (dashboard)/
│           │   ├── page.tsx          ← overview
│           │   ├── clients/          ← list, create, detail
│           │   ├── keys/             ← JWKS, key rotation
│           │   └── audit-logs/       ← searchable event log
│           └── auth/                 ← console login/signup
│
└── packages/
    └── server/                       ← Express · port 4000
        ├── src/
        │   ├── oauth/                ← authorization code flow
        │   │   ├── controllers/      ← authorize, token, userinfo, revoke
        │   │   ├── services/         ← authorization-code.service, scope.service
        │   │   └── validators/       ← authorize.validator, token.validator
        │   ├── users/                ← identity management
        │   │   ├── controllers/      ← auth.controller, profile.controller
        │   │   ├── services/         ← user.service, mfa.service
        │   │   └── repositories/     ← user.repository
        │   ├── clients/              ← client registry
        │   │   ├── controllers/      ← client.controller
        │   │   ├── services/         ← client.service
        │   │   └── repositories/     ← client.repository
        │   ├── token/                ← JWT lifecycle (service only, no routes)
        │   │   ├── token.service.ts
        │   │   └── blacklist.service.ts
        │   ├── keys/                 ← RSA key management
        │   │   ├── key.service.ts
        │   │   ├── key-store.service.ts
        │   │   └── jwks.controller.ts
        │   ├── audit/                ← security event logging
        │   ├── middleware/           ← auth, rate-limit, error
        │   ├── lib/                  ← prisma, redis, env singletons
        │   └── types/                ← express.d.ts augmentation
        ├── prisma/
        │   ├── schema.prisma
        │   └── seed.ts
        └── keys/
            └── key-store.json        ← gitignored · RSA key pairs
```

### Separation of Concerns

The most important architectural decision in AuthCore v2 was strict separation between three domains that were mixed together in v1:

| Module | Owns | Does NOT touch |
|---|---|---|
| `oauth/` | Authorization code flow, consent, PKCE, token exchange | User management, client CRUD |
| `users/` | Registration, login, MFA, password reset, profile, cookies | OAuth flow, client secrets |
| `clients/` | Client registration, secret rotation, redirect URI validation | User auth, token signing |
| `token/` | JWT signing (RS256), refresh rotation, revocation, blacklist | No routes — pure service |
| `keys/` | RSA key generation, filesystem storage, Redis caching, JWKS | Token logic — key lifecycle only |
| `audit/` | Security event logging, query, filter, export | No business logic |

There are also two separate login flows that must never be confused:

**Dashboard login** (`/users/login`) issues an access token + refresh token as HttpOnly cookies for the accounts/console UI. No ID token — this is not an OIDC flow.

**OAuth login** (`/oauth/token`) issues an access token + **ID token** + refresh token to a third-party client. ID tokens are an OIDC concept and only make sense when a client needs to verify a user's identity.

### Request Flow

#### Dashboard Login Flow

```
User submits credentials
    → POST /users/login
    → validateCredentials() — bcrypt compare, check lockout
    → MFA enabled? → return { mfaRequired: true, userId }
        → Frontend redirects to MFA page
        → POST /users/verify-mfa with TOTP code
        → Verify Redis pending:mfa:{userId} session exists
    → IssueDirectLoginTokenSet() — access token only, no ID token
    → Set HttpOnly cookies: access_token + refresh_token
    → Frontend calls GET /users/me using cookie
    → AuthGuard renders dashboard
```

#### OAuth 2.0 Authorization Code Flow

```
Client app → GET /oauth/authorize?client_id=...&code_challenge=...&state=...&nonce=...
    → authorizeValidator.validate() — checks all params, verifies client, redirect URI
    → Store OAuth params in Redis: oauth:session:{sessionId} (10 min TTL)
    → Redirect to accounts app: /oauth/login?session_id=...&client_name=...

User logs in on AuthCore login page
    → POST /users/login (same as dashboard flow)
    → Frontend POST /oauth/callback { session_id, user_id }
    → Retrieve OAuth session from Redis
    → Check UserConsent — has user approved these scopes before?
        → Yes: skip consent screen
        → No: redirect to /oauth/consent

User reviews and approves scopes on consent screen
    → POST /oauth/consent { session_id, user_id, approved_scopes }
    → Save UserConsent to database
    → authorizationCodeService.generateCode()
        → rawCode = crypto.randomBytes(32).toString('hex')
        → codeHash = sha256(rawCode)  ← only hash stored in DB
        → Store: codeHash, clientId, userId, redirectUri, codeChallenge, nonce
    → DELETE oauth:session:{sessionId} from Redis
    → Redirect to client: redirect_uri?code={rawCode}&state={state}

Client validates state === original state (CSRF check)
    → POST /oauth/token
        { grant_type: 'authorization_code', code, code_verifier, client_id, client_secret, redirect_uri }
    → Validate client credentials (bcrypt compare secret)
    → sha256(rawCode) → find stored codeHash
    → Check: not used, not expired, clientId matches, redirectUri matches
    → Verify PKCE: base64url(sha256(code_verifier)) === stored codeChallenge
    → Mark code as used (single use enforced)
    → issueTokenSet() — access token + ID token + refresh token
    → Return tokens to client

Client → GET /.well-known/jwks.json
    → Fetch public key matching kid in ID token header
    → Verify RS256 signature
    → Verify nonce matches original value
    → User is authenticated ✅
```

---

## Security Architecture

Every security feature in AuthCore was designed by first asking: **what attack does this prevent?**

### RS256 Asymmetric JWT Signing

**Attack prevented:** With HS256 (symmetric), every service that verifies tokens also holds the signing secret — if any service is compromised, all tokens can be forged. With RS256, only AuthCore holds the private key. Any service can verify tokens using only the public key from the JWKS endpoint.

```typescript
// keys/key.service.ts
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// token.service.ts — signing
const accessToken = jwt.sign(payload, activeKey.privateKey, {
  algorithm: 'RS256',
  expiresIn: '15m',
  keyid: activeKey.kid,  // kid header lets clients fetch the right public key
});

// token.service.ts — verification
const decoded = jwt.decode(token, { complete: true });
const key = await keyService.getKeyByKid(decoded.header.kid);
jwt.verify(token, key.publicKey, { algorithms: ['RS256'] });
```

### PKCE — Proof Key for Code Exchange

**Attack prevented:** Authorization code interception. Without PKCE, an attacker who intercepts the authorization code (via malicious redirect, browser history, referrer header) can exchange it for tokens. With PKCE, the code is useless without the `code_verifier` that was never transmitted over the network.

```
Client:
  code_verifier = crypto.randomBytes(32).toString('base64url')  ← secret, never transmitted
  code_challenge = base64url(sha256(code_verifier))             ← sent in /authorize

Server:
  Stores code_challenge with the authorization code

On token exchange:
  Client sends code_verifier
  Server computes base64url(sha256(code_verifier))
  Must equal stored code_challenge — SHA256 is one-way, attacker can't reverse it
```

```typescript
// oauth/services/authorization-code.service.ts
verifyPkce(codeVerifier: string, storedChallenge: string, method: string): void {
  const computed = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');

  if (computed !== storedChallenge) {
    throw new AppError(400, 'invalid_grant', 'PKCE verification failed');
  }
}
```

### Authorization Code & Token Hashing

**Attack prevented:** Database breach enabling code/token theft. If an attacker dumps the database, raw codes or tokens would let them immediately impersonate users. Only SHA-256 hashes are stored — the database dump is useless.

```typescript
// Authorization code — only hash stored, raw code returned to client
const rawCode = crypto.randomBytes(32).toString('hex');
const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
await prisma.authorizationCode.create({ data: { codeHash, ...params } });

// On exchange: hash what arrived, find stored hash
const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
const stored = await prisma.authorizationCode.findUnique({ where: { codeHash } });

// Same pattern for access tokens and refresh tokens
const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
await prisma.accessToken.create({ data: { tokenHash, ...params } });
```

### Refresh Token Rotation with Family Tracking

**Attack prevented:** Refresh token theft going undetected indefinitely. With rotation, each use invalidates the old token and issues a new one. If a stolen token is used after the legitimate user has already used it, the server detects the reuse.

Every refresh token belongs to a `family` (UUID). The family persists across rotations:

```typescript
// users.routes.ts — /users/refresh-token (Prisma transaction for atomicity)
const result = await prisma.$transaction(async (tx) => {
  const storedToken = await tx.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true, client: true }
  });

  // Token reuse detected — revoke entire family immediately
  if (storedToken.revokedAt) {
    await tx.refreshToken.updateMany({
      where: { family: storedToken.family, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    throw new AppError(401, 'invalid_grant', 'Token reuse detected — all sessions revoked');
  }

  // Revoke old, issue new — same family for chain tracking
  await tx.refreshToken.update({ where: { tokenHash }, data: { revokedAt: new Date() } });
  await tx.refreshToken.create({ data: { ...newToken, family: storedToken.family } });
});
```

### Password Strength Validation

AuthCore enforces password quality at registration using a multi-layer validator running on the frontend before the request is ever sent:

| Check | Requirement | Method |
|---|---|---|
| Entropy | 60+ bits required | Shannon entropy calculation on character space × length |
| Breach check | Must not appear in known breaches | Have I Been Pwned API (k-anonymity model — only first 5 chars of SHA-1 hash sent) |
| Pattern detection | No sequences, repeats, keyboard walks | Regex + sliding window analysis |
| User info detection | Cannot contain email or username | Substring match against registration fields |
| Length | Minimum 8 characters | Hard minimum |

The Have I Been Pwned check uses the **k-anonymity model** — the full password hash is never sent to the API. Only the first 5 characters of the SHA-1 hash are transmitted, and the response is a list of matching suffixes. This means the breach check reveals nothing about the actual password to the external service.

### HttpOnly Cookie Token Storage

**Attack prevented:** XSS token theft. In v1, tokens were stored in `localStorage` — any JavaScript on the page (including injected malicious scripts) could read them. HttpOnly cookies cannot be accessed by JavaScript at all.

```typescript
// After successful login — auth.controller.ts
res.cookie('access_token', accessToken, {
  httpOnly: true,                                          // JS cannot read this
  secure: process.env.NODE_ENV === 'production',           // HTTPS only in prod
  sameSite: 'lax',                                         // CSRF protection
  maxAge: 15 * 60 * 1000,                                  // 15 minutes
});

res.cookie('refresh_token', refreshToken, {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/users/refresh-token',                            // scoped to refresh endpoint only
  maxAge: 7 * 24 * 60 * 60 * 1000,                        // 7 days
});

// middleware/auth.middleware.ts — reads from cookie, not Authorization header
const token = req.cookies?.access_token ?? extractBearerToken(req);
```

> **Rule going forward:** Never store tokens in `localStorage` or `sessionStorage`. Always use HttpOnly cookies for authentication tokens.

### Silent Token Refresh with Request Queue

When an access token expires (15 min), the Axios interceptor silently refreshes it and retries the original request. If multiple requests fail simultaneously while a refresh is in-flight, they are queued and replayed after the refresh completes — the user never sees a 401 error.

```typescript
// hooks/use-api.ts — both accounts and console apps
let isRefreshing = false;
let failedQueue: Array<{ resolve: Function; reject: Function }> = [];

apiInstance.interceptors.response.use(
  response => response,
  async error => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        // Queue this request — another refresh is already in-flight
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then(() => apiInstance(originalRequest));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        // Refresh using cookie — no token in JS
        await axios.post('/users/refresh-token', {}, { withCredentials: true });
        processQueue();                        // replay all queued requests
        return apiInstance(originalRequest);   // retry original
      } catch (refreshError) {
        processQueue(refreshError);
        window.location.href = '/auth/login?session_expired=true';
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);
```

### RSA Key Management

**Design decision:** Storing private keys in a database — even encrypted — means the decryption key must live somewhere, reducing security to wherever that key is stored.

**Architecture change from v2.0:** Private keys are no longer stored in a filesystem JSON file. They are now stored as AES-256-GCM encrypted ciphertext in PostgreSQL. Only public keys are cached in Redis.

**Key lifecycle — 10-10-10 day phases:**

```
Day 0:  New key generated → status: ACTIVE
↓ Signs all new JWTs
↓ Public key served via JWKS
Day 10: Next rotation scheduled → old key: DEPRECATED
↓ No longer signs new tokens
↓ Still verifies existing valid tokens
↓ Still in JWKS endpoint
Day 20: Key → EXPIRED
↓ Deleted from database
↓ Removed from JWKS
↓ Any tokens signed by this key are now unverifiable (they should have expired by now)
```

**Why this works:** Access tokens have a 15-minute TTL. Refresh tokens have a 7-day TTL. By the time a key reaches DEPRECATED status at day 10, any access token it signed has long expired. Refresh tokens might still be valid — so DEPRECATED keys remain in the JWKS until day 20, covering the full 7-day refresh token window with buffer.

**Storage architecture:**

```
PostgreSQL: encrypted private key (AES-256-GCM) + public key + status + metadata
↓ (on startup and cache miss)
Redis: public key only (TTL 1 hour) — private key never cached
↓ (on signing request)
Decrypt private key from Postgres → sign JWT → discard plaintext from memory
```

**JWKS endpoint** returns all ACTIVE and DEPRECATED public keys so clients can verify tokens signed by either the current or previous key without re-fetching.

```typescript
// keys/key.service.ts
async rotateKeys(): Promise<KeyWithPrivateKey> {

    // Deactivate all current keys in database
    await keyRepository.deactivateAll();

    // Invalidate Redis cache
    await redis.del(REDIS_ACTIVE_KEY);
        
    // Clear all kid caches
    const activeKeys = await keyRepository.findAllActive();
    for (const key of activeKeys) {
        await redis.del(`${REDIS_KEY_PREFIX}${key.kid}`);
    }

    // Generate new key
    const newKey = await this.generateAndStore();

    // Clean up expired keys
    const deletedCount = await keyRepository.deleteExpiredKeys();

    if (deletedCount > 0) {
        console.log(`🗑️ Deleted ${deletedCount} expired keys`);
    }

    return newKey;
},
```

### Nonce — ID Token Replay Prevention

**Attack prevented:** ID token replay attacks. An attacker who steals an ID token could replay it to authenticate as the victim on other services. The nonce ties the ID token to a specific login attempt.

```
Client generates: nonce = crypto.randomUUID()  ← stored client-side
Client sends nonce in /authorize request
Server embeds nonce in ID token payload
Client verifies: idToken.nonce === original nonce
If they don't match → reject the token (it wasn't issued for this flow)
```

### State — CSRF Prevention

**Attack prevented:** Cross-Site Request Forgery on the OAuth flow. Without state, an attacker could trick a victim into completing an OAuth flow the attacker initiated, associating the victim's account with the attacker's application session.

```
Client generates: state = crypto.randomUUID()  ← stored client-side before redirect
Server returns state unchanged in redirect: redirect_uri?code=...&state=...
Client verifies: returned state === original state
```

### Account Lockout

After 5 consecutive failed login attempts, the account is locked for 30 minutes. The lock timestamp is persisted in the database. On successful login both the counter and lock are cleared.

```typescript
// users/user.service.ts
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 30;

// Check lock before attempting password comparison
if (user.lockedUntil && user.lockedUntil > new Date()) {
  const minutesLeft = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
  throw new AppError(423, 'account_locked', `Account locked. Try again in ${minutesLeft} minutes`);
}

// Increment and lock if threshold reached
const updated = await userRepository.incrementFailedLogins(user.id);
if (updated.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
  const lockUntil = new Date(Date.now() + LOCK_DURATION_MINUTES * 60 * 1000);
  await userRepository.lockAccount(user.id, lockUntil);
}
```

### Rate Limiting

Redis-backed rate limiting using `rate-limiter-flexible`. Three tiers applied by IP (unauthenticated) or user ID (authenticated):

| Limiter | Points | Window | Block duration | Applied to |
|---|---|---|---|---|
| `auth` | 10 | 60s | 60s | Login, MFA verify, token exchange |
| `sensitive` | 5 | 15 min | 15 min | Password reset, MFA disable, key rotation |
| `api` | 60 | 60s | — | General authenticated endpoints |

IP-only limiting is bypassable with VPNs. User-based limiting on authenticated endpoints is not.

### Bcrypt Password & Secret Hashing

All passwords and client secrets use bcrypt with cost factor 12. Bcrypt is intentionally slow (derived from Blowfish cipher). Cost factor 12 produces ~300ms hash time — acceptable for login, catastrophic for brute force at scale. The salt is generated per-hash and embedded in the output string, so no separate salt column is needed.

### Scope System

Clients register with a set of `allowedScopes`. Users approve scopes on the consent screen. Tokens only contain scopes that were both registered by the client AND approved by the user. Approved scopes are stored in `user_consents` and checked on subsequent OAuth flows (returning users skip the consent screen if scopes haven't changed).

| Scope | Claims returned |
|---|---|
| `openid` | `sub` — always required for OIDC |
| `profile` | `name`, `given_name`, `family_name`, `picture` |
| `email` | `email`, `email_verified` |
| `phone` | `phone_number`, `phone_number_verified` |
| `offline_access` | Issues refresh token for long-lived sessions |
| `read` | `name`, `email`, `given_name` (read access) |
| `write` | Write access to user data |

### Audit Logging

Every security-relevant event is logged using a typed `AuditAction` enum — no raw strings that can drift or be mistyped. Logging is fire-and-forget (non-blocking) using `.catch()` to prevent audit failures from affecting the main request flow.

```typescript
// audit.service.ts — fire and forget pattern
async log(data: { action: AuditAction; status: 'success' | 'failure'; ... }) {
  auditRepository.create(data).catch(err => console.error('Audit log failed:', err));
}
```

| Action | Triggered by |
|---|---|
| `LOGIN` / `FAILED_LOGIN` | `users/auth.controller.ts` |
| `TOKEN_ISSUED` / `TOKEN_REFRESHED` / `TOKEN_REVOKED` | `token.service.ts` |
| `AUTH_CODE_GENERATED` / `CONSENT_GRANTED` / `CONSENT_REVOKED` | `oauth/authorize.controller.ts` |
| `MFA_SETUP` / `MFA_ENABLED` / `MFA_DISABLED` / `MFA_VERIFIED` / `MFA_FAILED` | `users/mfa.service.ts` |
| `CLIENT_REGISTERED` / `CLIENT_UPDATED` / `CLIENT_SECRET_ROTATED` | `clients/client.service.ts` |
| `PASSWORD_CHANGED` / `PASSWORD_RESET_REQUESTED` / `PASSWORD_RESET_COMPLETED` | `users/user.service.ts` |
| `KEY_ROTATED` | `keys/jwks.controller.ts` |
| `RATE_LIMIT_EXCEEDED` / `ACCOUNT_LOCKED` / `ACCOUNT_UNLOCKED` | middleware + `user.service.ts` |

---

## Database Schema

PostgreSQL with Prisma 7 (pg adapter). All PKs are UUIDs. All categorical fields use enums.

```prisma
// Key models summary

model User {
  id                  String    @id @default(uuid()) @db.Uuid
  email               String    @unique
  username            String?   @unique
  passwordHash        String
  role                Role      @default(USER)          // USER | ADMIN
  mfaEnabled          Boolean   @default(false)
  mfaSecret           String?                           // TOTP base32 secret
  failedLoginAttempts Int       @default(0)
  lockedUntil         DateTime?
  // relations: clients, authCodes, accessTokens, refreshTokens, consents,
  //            mfaBackupCodes, passwordResets, auditLogs, sessions
}

model Client {
  id               String     @id @default(uuid()) @db.Uuid  // this IS the client_id
  clientSecretHash String?                                    // null for PUBLIC clients
  clientType       ClientType                                 // PUBLIC | CONFIDENTIAL
  allowedScopes    String                                     // space-separated
  ownerId          String     @db.Uuid                        // FK → User
  // relations: redirectUris, authCodes, accessTokens, refreshTokens, consents
}

model AuthorizationCode {
  codeHash            String   @unique  // SHA-256 of raw code — raw never stored
  codeChallenge       String            // PKCE S256 challenge
  codeChallengeMethod String   @default("S256")
  nonce               String?
  used                Boolean  @default(false)  // single use enforced at DB level
  expiresAt           DateTime
}

model RefreshToken {
  tokenHash String    @unique   // SHA-256 of raw token
  family    String?             // UUID — rotation chain tracking
  revokedAt DateTime?           // null = valid, set = revoked (soft delete)
  expiresAt DateTime
}

model TokenBlacklist {
  tokenHash String    @unique
  tokenType TokenType           // ACCESS | REFRESH
  revokedAt DateTime  @default(now())
  expiresAt DateTime?           // for cleanup jobs
}

model UserConsent {
  userId    String    @db.Uuid
  clientId  String    @db.Uuid
  scopes    String              // approved scopes (space-separated)
  isActive  Boolean   @default(true)  // soft revoke
  @@unique([userId, clientId])
}

model SigningKey {
  kid       String    @unique   // key ID used in JWT header
  publicKey String    @db.Text  // PEM — used for JWKS endpoint
  privateKey String   @db.Text  // PEM — NOTE: in practice stored in filesystem JSON
  algorithm String    @default("RS256")
  isActive  Boolean   @default(true)
  rotatedAt DateTime?
}

model AuditLog {
  action    AuditAction         // typed enum — no raw strings
  status    String              // "success" | "failure" | "pending"
  ip        String?
  userAgent String?
  details   Json?               // additional context
}
```

---
### New Models (v2.1+)

**VerificationToken**
Email verification tokens. SHA-256 hashed, 24-hour TTL, single-use. Required before account access is granted.

**UserSession**
Database-backed sessions replacing Redis-only session storage. One row per active device. Tracks `sessionToken` (SHA-256 hashed), `ipAddress`, `userAgent`, `lastActiveAt`, `expiresAt`, and `revokedAt`. 30-day expiry. Enables multi-device listing and individual revocation.

**WebhookSubscription**
Stores registered webhook endpoints per client owner. `events` is a Postgres string array of subscribed event types. `secret` is used for HMAC-SHA256 payload signing. Supports exponential backoff retry on delivery failure.

**SigningKey (updated)**
Private keys now stored as AES-256-GCM encrypted ciphertext in PostgreSQL rather than plaintext in a filesystem JSON file. Public keys cached in Redis. Three status values: `ACTIVE` (signing new tokens), `DEPRECATED` (verifying existing tokens only), `EXPIRED` (deleted). Automated 10-10-10 day lifecycle.

---

## API Reference

**Base URL:** `http://localhost:4000`

All cookie-authenticated endpoints expect the `access_token` HttpOnly cookie set by `/users/login`. Bearer token authentication (`Authorization: Bearer <token>`) is also supported for OAuth resource server use cases.

### OAuth 2.0 Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/oauth/authorize` | None | Initiate flow. Validates all params, stores session in Redis, redirects to accounts login UI |
| `POST` | `/oauth/callback` | Bearer | Called by accounts app after user authenticates. Checks consent, issues auth code or redirects to consent |
| `POST` | `/oauth/consent` | None | Called by accounts app after user approves scopes. Saves consent record, issues authorization code |
| `POST` | `/oauth/token` | Client credentials | Token exchange (`authorization_code` grant) or token rotation (`refresh_token` grant) |
| `GET` | `/oauth/userinfo` | Bearer | Returns user claims based on approved scopes in access token |
| `POST` | `/oauth/revoke` | Bearer | Revoke a token. RFC 7009 — always returns 200 |

#### GET /oauth/authorize — Required Query Parameters

| Parameter | Description |
|---|---|
| `client_id` | UUID of the registered client |
| `redirect_uri` | Must exactly match a registered redirect URI |
| `response_type` | Must be `code` |
| `state` | Random value generated by client — returned unchanged for CSRF verification |
| `code_challenge` | `base64url(sha256(code_verifier))` |
| `code_challenge_method` | Must be `S256` |
| `scope` | Space-separated scopes e.g. `openid profile email` |
| `nonce` | Random value embedded in ID token for replay prevention |

#### POST /oauth/token — Authorization Code Grant

```
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&code=<raw_code>
&code_verifier=<original_verifier>
&client_id=<uuid>
&client_secret=<secret>        (confidential clients only)
&redirect_uri=<uri>
```

Response:
```json
{
  "access_token": "eyJhbGci...",
  "id_token": "eyJhbGci...",
  "refresh_token": "8e1d0dc97...",
  "token_type": "Bearer",
  "expires_in": 900,
  "scope": "openid profile email"
}
```

#### POST /oauth/token — Refresh Token Grant

```
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
&refresh_token=<opaque_token>
&client_id=<uuid>
&client_secret=<secret>        (confidential clients only)
```

### User Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/users/register` | None | Create account. Auto-creates system client for dashboard login |
| `POST` | `/users/login` | None | Authenticate. Sets HttpOnly cookies. Returns `mfaRequired: true` if MFA enabled |
| `POST` | `/users/verify-mfa` | None | Complete MFA. Requires `userId` + `totpCode`. Sets cookies on success |
| `POST` | `/users/logout` | Cookie | Clears cookies, revokes access token |
| `POST` | `/users/refresh-token` | Cookie | Silent token rotation. New cookies set server-side. Detects and handles token reuse |
| `GET` | `/users/me` | Cookie | Current user profile (sanitized — no password hash or MFA secret) |
| `PUT` | `/users/me` | Cookie | Update `givenName`, `familyName`, `picture` |
| `POST` | `/users/me/change-password` | Cookie | Change password. Requires `currentPassword` + `newPassword` |
| `POST` | `/users/forgot-password` | None | Request password reset token. Always returns success (prevents email enumeration) |
| `POST` | `/users/reset-password` | None | Complete reset with token + new password |
| `GET` | `/users/me/consents` | Cookie | List active consents (connected third-party apps) |
| `DELETE` | `/users/me/consents/:clientId` | Cookie | Revoke consent + all tokens for that client |
| `POST` | `/users/me/mfa/setup` | Cookie | Generate TOTP secret + QR code data URL |
| `POST` | `/users/me/mfa/enable` | Cookie | Verify first TOTP code and activate MFA. Returns 10 backup codes |
| `POST` | `/users/me/mfa/disable` | Cookie | Disable MFA. Requires current TOTP code |
| `GET` | `/users/me/mfa/status` | Cookie | `{ mfaEnabled: boolean }` |
| `POST` | `/users/me/mfa/verify-backup` | Cookie | Consume a backup code |
| `GET` | `/users` | Cookie + Admin | Search all users by email/name |
| `GET` | `/users/:id` | Cookie + Admin | Get user by ID |

### Client Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/clients` | Cookie | Register new OAuth client. `clientSecret` returned once only (confidential) |
| `GET` | `/clients/mine` | Cookie | List caller's clients (excludes system clients) |
| `GET` | `/clients/:id` | Cookie | Get client. Owner or admin only |
| `PUT` | `/clients/:id` | Cookie | Update name, description, scopes, redirect URIs. Owner only |
| `POST` | `/clients/:id/rotate-secret` | Cookie | Rotate client secret. New secret returned once only |
| `DELETE` | `/clients/:id` | Cookie | Soft-delete (deactivate) client. Owner or admin |
| `GET` | `/clients` | Cookie + Admin | List all clients |

### Key Management Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/keys/.well-known/jwks.json` | None | Public JWKS — all active public keys in JWK format |
| `GET` | `/keys/health` | None | Active key info: `kid`, `algorithm`, `createdAt` |
| `POST` | `/keys/rotate` | Cookie + Admin | Generate new RSA key pair. Old keys kept for verification |

### Audit Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/audit/mine` | Cookie | Current user's own audit logs (all roles) |
| `GET` | `/audit` | Cookie + Admin | All logs with filters: `userId`, `clientId`, `action`, `status`, `from`, `to`, `limit`, `offset` |
| `GET` | `/audit/today` | Cookie + Admin | Today's logs |
| `GET` | `/audit/stats` | Cookie + Admin | Event counts grouped by action |
| `GET` | `/audit/user/:userId` | Cookie + Admin | Logs for specific user |
| `GET` | `/audit/client/:clientId` | Cookie + Admin | Logs for specific client |

---
## Health Checks & Metrics

### Health endpoints

| Endpoint | Purpose | Checks |
|---|---|---|
| `GET /health` | General health overview | Database, Redis, active signing key |
| `GET /health/readiness` | Ready to serve traffic | All dependencies reachable |
| `GET /health/liveness` | Process is alive | In-memory ping only — no external checks |
| `GET /metrics/prometheus` | Prometheus-compatible metrics | Request count, error rate, response time per endpoint |

The liveness and readiness distinction matters for container orchestration — Kubernetes uses liveness to decide whether to restart a container and readiness to decide whether to send it traffic.

### Metrics collected

- Total request count per endpoint
- Error rate per endpoint
- P50/P95/P99 response times
- Active session count
- Token issuance rate

---
## Session Management

AuthCore v2.1 replaces the Redis-only session approach with a full database-backed session system.

### How it works

On every successful login, a session record is created in the `user_sessions` table:

POST /users/login
→ generate rawSessionToken = crypto.randomBytes(32).toString('hex')
→ store SHA-256 hash in user_sessions
→ parse User-Agent for device fingerprint (browser, OS, device type)
→ set session_token HttpOnly cookie (30-day expiry)
→ on every subsequent request: session middleware validates cookie against DB

---
### Multi-device support

Each login from a new device creates a new session row. Users can view all active sessions from the Security page in the Accounts dashboard, showing device type, browser, OS, IP address, and last active timestamp.

### Session revocation

| Action | Endpoint | Effect |
|---|---|---|
| Revoke one session | `DELETE /users/me/sessions/:sessionId` | Marks single session `revokedAt` |
| Revoke all other devices | `DELETE /users/me/sessions` | Revokes all sessions except current |
| Logout | `POST /users/logout` | Revokes current session, clears cookie |

### Security properties

- Session tokens stored as SHA-256 hashes — database breach cannot be used to hijack sessions
- 30-day expiry with `lastActiveAt` tracking per device
- Session middleware runs on every authenticated request — revoked sessions are rejected immediately
- Console access requires both verified email and MFA enabled

---
## Webhook System

AuthCore can deliver real-time event notifications to registered endpoints when security-relevant actions occur.

### Subscribed events

| Event | Triggered by |
|---|---|
| `user.login` | Successful authentication |
| `token.issued` | New token set issued via OAuth flow |
| `consent.granted` | User approves OAuth scopes |
| `consent.revoked` | User revokes app access |
| `user.mfa_enabled` | MFA activated on account |
| `user.password_changed` | Password updated |

### Delivery & retry

Failed deliveries retry with exponential backoff: 1 min → 5 min → 30 min → 2 hours → 24 hours. After 5 failed attempts the subscription is marked inactive.

### Payload signature verification

Every webhook payload is signed with HMAC-SHA256 using the subscription secret:

```typescript
const signature = crypto
  .createHmac('sha256', subscription.secret)
  .update(JSON.stringify(payload))
  .digest('hex');

// Sent as header: X-AuthCore-Signature: sha256=<hex>
```

Receiving servers should verify this signature before processing the payload to ensure it genuinely came from AuthCore and was not tampered with in transit.

---

## Email Service

AuthCore uses **nodemailer** for transactional emails with **MailHog** as the local development mail server.

### Development Setup

MailHog runs as a Docker service and catches all outgoing emails locally. View all sent emails at `http://localhost:8025`.

```bash
# Start MailHog (included in docker-compose.yml)
docker-compose up mailhog
```

### Email Types

| Email | Trigger | Token TTL |
|---|---|---|
| Email verification | On registration, or manual resend from security settings | 24 hours |
| Password reset | POST /users/forgot-password | 1 hour |

### Verification Flow

User registers
→ server generates rawToken = crypto.randomBytes(32).toString('hex')
→ stores SHA-256 hash in password_resets / email_verifications table
→ emails rawToken as a link to user
→ user clicks link → GET /users/verify-email?token=...
→ server hashes incoming token, finds record, marks emailVerified = true
→ redirects to verification success page

### Security Properties

- Tokens stored as SHA-256 hashes — database breach cannot be used to verify emails on behalf of users
- Always returns success on `/forgot-password` even if email does not exist — prevents email enumeration
- Tokens are single-use and marked as `used: true` after consumption
- 24-hour expiry on verification, 1-hour on password reset

---

## OAuth Client SDK

AuthCore ships a framework-agnostic OAuth 2.0 client (`authcore-passport.ts`) that handles the full authorization code flow with PKCE, state, nonce, and ID token verification.

### What it does

- Generates `code_verifier`, `code_challenge` (S256), `state`, and `nonce` before redirecting
- Builds the `/oauth/authorize` URL with all required parameters
- Handles the callback: validates `state`, exchanges the code at `/oauth/token` with `code_verifier`
- Verifies the ID token signature using AuthCore's JWKS endpoint
- Validates `nonce` in the ID token to prevent replay attacks

### Supported Frameworks

| Framework | Approach |
|---|---|
| Next.js | API route handler for callback |
| Express | Route middleware |
| React SPA | Browser-side PKCE with sessionStorage for verifier |
| Nuxt | Server route handler |
| SvelteKit | `+server.ts` endpoint |
| FastAPI | Python callback endpoint (concept port) |

### Quick Start

```typescript
import { AuthCoreClient } from './authcore-passport';

const client = new AuthCoreClient({
  clientId: 'your-client-uuid',
  clientSecret: 'your-client-secret',
  redirectUri: 'http://localhost:3000/callback',
  scopes: ['openid', 'profile', 'email'],
  authServerUrl: 'http://localhost:4000',
});

// 1. Generate the authorization URL (redirect user here)
const { url, state, codeVerifier, nonce } = await client.getAuthorizationUrl();

// 2. After callback — exchange code for tokens
const tokens = await client.exchangeCode({
  code: req.query.code,
  state: req.query.state,
  savedState: session.state,
  codeVerifier: session.codeVerifier,
  nonce: session.nonce,
});

// 3. tokens.idToken is verified against JWKS automatically
```

Full integration examples for every framework are available in the Console at `/docs`.

---

## OAuth 2.0 Flow — Step by Step

This section shows the complete technical flow with all validation steps visible.

```
Step 1 — CLIENT REGISTRATION (one time)
POST /clients
{
  "name": "My App",
  "clientType": "CONFIDENTIAL",
  "allowedScopes": "openid profile email offline_access",
  "redirectUris": ["https://myapp.com/callback"]
}
→ Returns: { client: { id: "<uuid>" }, clientSecret: "<32-byte-hex>" }
   Store clientSecret securely — shown once only

Step 2 — GENERATE PKCE + STATE + NONCE (per login attempt)
code_verifier = crypto.randomBytes(32).toString('base64url')
code_challenge = base64url(sha256(code_verifier))
state = crypto.randomUUID()
nonce = crypto.randomUUID()

Step 3 — REDIRECT USER TO AUTHCORE
GET http://localhost:4000/oauth/authorize
  ?client_id=<uuid>
  &redirect_uri=https://myapp.com/callback
  &response_type=code
  &state=<state>
  &code_challenge=<code_challenge>
  &code_challenge_method=S256
  &scope=openid profile email
  &nonce=<nonce>

Step 4 — AUTHCORE VALIDATES
  ✓ client_id exists and is active
  ✓ redirect_uri matches exactly one registered URI
  ✓ response_type is 'code'
  ✓ code_challenge_method is 'S256'
  ✓ all scopes are in client's allowedScopes
  ✓ all required params present
  → Store OAuth params in Redis (10 min TTL)
  → Redirect to accounts app login page

Step 5 — USER AUTHENTICATES
  User logs in with email + password on AuthCore login page
  If MFA enabled: enters TOTP code
  Frontend calls POST /oauth/callback { session_id, user_id }

Step 6 — CONSENT CHECK
  Has user previously approved these scopes for this client?
  → Yes: skip to Step 8
  → No: redirect to consent screen

Step 7 — CONSENT SCREEN
  User sees which scopes are requested with human-readable descriptions
  User can deselect optional scopes
  openid scope cannot be deselected (required for OIDC)
  User clicks "Allow" → POST /oauth/consent { session_id, user_id, approved_scopes }
  Consent saved to user_consents table

Step 8 — AUTHORIZATION CODE ISSUED
  rawCode = crypto.randomBytes(32).toString('hex')
  codeHash = sha256(rawCode)              ← only this stored in DB
  Stored: codeHash, clientId, userId, redirectUri, codeChallenge, nonce
  Expiry: 10 minutes
  → Redirect: https://myapp.com/callback?code=<rawCode>&state=<state>

Step 9 — CLIENT VALIDATES STATE
  assert(returnedState === originalState)  // CSRF check

Step 10 — TOKEN EXCHANGE
POST /oauth/token
  grant_type=authorization_code
  code=<rawCode>
  code_verifier=<originalVerifier>
  client_id=<uuid>
  client_secret=<secret>
  redirect_uri=https://myapp.com/callback

Step 11 — SERVER VALIDATES TOKEN REQUEST
  ✓ Client credentials verified (bcrypt compare)
  ✓ sha256(rawCode) matches stored codeHash
  ✓ Code not expired (< 10 minutes old)
  ✓ Code not already used (single use)
  ✓ redirect_uri matches what was in the auth code
  ✓ PKCE: base64url(sha256(code_verifier)) === stored codeChallenge

Step 12 — TOKENS ISSUED
  Access Token  → RS256 signed JWT (15 min), contains: sub, clientId, scope, role
  ID Token      → RS256 signed JWT (15 min), contains: sub, email, name, nonce, aud, iss
  Refresh Token → opaque 64-byte hex (7 days), stored as SHA-256 hash

Step 13 — CLIENT VERIFIES ID TOKEN
  GET /keys/.well-known/jwks.json
  Find public key where key.kid === idToken.header.kid
  jwt.verify(idToken, publicKey, { algorithms: ['RS256'] })
  assert(idToken.nonce === originalNonce)
  assert(idToken.aud === clientId)
  assert(idToken.iss === 'http://localhost:4000')
  → User identity confirmed ✅

Step 14 — ACCESSING PROTECTED RESOURCES
  GET /oauth/userinfo
  Authorization: Bearer <accessToken>
  → Returns claims based on approved scopes
```

---

## Token Architecture

### Access Token (JWT)

```json
// Header
{
  "alg": "RS256",
  "typ": "JWT",
  "kid": "41e8c2ce-9cea-43a3-b836-68a6923b14db"
}

// Payload
{
  "sub": "e7bbf4a2-88a5-4207-b87b-39c2e05f2eea",
  "clientId": "system-test",
  "scope": "openid profile email",
  "role": "USER",
  "iat": 1775383975,
  "exp": 1775384875
}
```

### ID Token (JWT — OAuth flow only)

```json
// Payload
{
  "sub": "e7bbf4a2-88a5-4207-b87b-39c2e05f2eea",
  "email": "user@example.com",
  "name": "Alex Chen",
  "given_name": "Alex",
  "family_name": "Chen",
  "email_verified": true,
  "nonce": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "aud": "demo-client-uuid",
  "iss": "http://localhost:4000",
  "iat": 1775383975,
  "exp": 1775384875
}
```

### Refresh Token (opaque)

```
8e1d0dc97021c49748dc526955d49484304c60befc2c3c31be09bbcbc35904b8...
(64 bytes, hex-encoded — only SHA-256 hash stored in DB)
```

### Token Blacklist (Redis + Postgres)

```
Redis key:  blacklist:{sha256(token)}  →  "1"  (TTL: 24h)
Postgres:   token_blacklist.token_hash  (persistent fallback if Redis flushed)
```

On every authenticated request, `verifyAccessToken()` checks the blacklist before verifying the JWT signature. Redis is checked first (O(1) lookup). On cache miss, Postgres is checked and the result is re-cached in Redis.

---

## Frontend Applications

### Accounts App

**URL:** `http://localhost:3000`

The accounts app has two distinct sections with different layouts:

**OAuth flow pages** (`/oauth/`) — minimal layout, no sidebar. Shown to users of third-party apps that use AuthCore for authentication. Design: trustworthy and clean (white frosted glass card on dark background with indigo atmospheric glow).

- `/oauth/login` — OAuth login with scope preview and "what this app can access" display
- `/oauth/signup` — OAuth signup that immediately continues the flow
- `/oauth/mfa` — 6-digit OTP input with auto-submit and paste support
- `/oauth/consent` — interactive scope approval with individual scope toggling

**Dashboard pages** (`/(dashboard)/`) — sidebar layout. For users managing their own AuthCore identity. Design: dark modern with glassmorphism.

- `/` — Home with connected apps count, MFA status, email verification status, recent activity feed
- `/personal-info` — inline field editing for name and profile picture
- `/security` — MFA setup with QR code, TOTP verification, disable flow, backup codes display
- `/sign-in-and-password` — email/username display + password change form
- `/third-party-apps` — list of apps with granted scopes, one-click revoke
- `/data-and-privacy` — privacy information and account deletion
- `/people-and-sharing` — (stub, coming soon)
- `/wallet` — (stub, coming soon)

### Console App

**URL:** `http://localhost:3001`

Developer console for registering and managing OAuth client applications. Design: dark technical aesthetic with grid texture background, DM Sans + DM Mono fonts.

- `/` — Overview with client count, recent clients list, recent activity feed
- `/clients` — All clients with type badges (Confidential/Public), status, creation date
- `/clients/new` — Multi-step client registration: app details, client type selector, scope checkboxes, redirect URI manager. Shows client secret one-time after creation with copy button.
- `/clients/:id` — Client detail: credentials panel, config panel (scopes, redirect URIs), secret rotation, deactivate with confirmation
- `/keys` — Active signing key info, JWKS endpoint URL, key rotation (admin only)
- `/audit-logs` — Full event log with search, status filter (all/success/failure), tabular display

---

## Tech Stack

| Category | Technology | Why |
|---|---|---|
| Runtime | Node.js | JavaScript everywhere, large ecosystem |
| Framework | Express 5 | Minimal, flexible, async error propagation |
| Language | TypeScript 5 | Type safety, Prisma generated types, Zod |
| Database | PostgreSQL 16 | Relational data, complex joins, UUID native support |
| ORM | Prisma 7 | Type-safe queries, migrations, pg adapter |
| Cache / Session | Redis 7 | Sub-millisecond lookups for blacklist/rate limit/key cache |
| JWT | jsonwebtoken | Industry standard JWT library |
| Password hashing | bcrypt 6 | Purpose-built for passwords, intentionally slow |
| MFA | speakeasy | RFC 6238 TOTP implementation |
| QR Codes | qrcode | MFA setup QR generation |
| Validation | Zod 4 | Schema validation for env vars and request bodies |
| Rate limiting | rate-limiter-flexible | Redis-backed, IP and user-based limiting |
| Cryptography | Node.js crypto | Built-in, no external dependency needed |
| Frontend | Next.js 16 (App Router) | React Server Components, route groups, TypeScript |
| HTTP client | Axios | Interceptors for silent token refresh |
| Styling | Tailwind CSS 4 | Utility-first, no runtime overhead |

---

## Project Setup

### Prerequisites

- Node.js 20+
- PostgreSQL 16 (local install or Docker)
- Redis 7 (local install or Docker)

### 1. Clone and install

```bash
git clone <repo>
cd oauth2-server
npm install   # installs all workspaces
```

### 2. Database setup

```bash
# Create the database
psql -U postgres -c "CREATE DATABASE oauth2db;"

# Run migrations
cd packages/server
npx prisma migrate dev --name init

# Seed with admin user, test user, and demo client
npm run db:seed
```

### 3. Redis

```bash
# Windows (winget)
winget install Redis.Redis
redis-server

# macOS
brew install redis
redis-server

# Linux
sudo apt install redis-server
sudo service redis-server start
```

### 4. Generate initial signing key

The first call to `/keys/.well-known/jwks.json` or `/keys/health` auto-generates a key pair if none exists. Alternatively, trigger it manually:

```bash
curl http://localhost:4000/keys/health
```

This creates `packages/server/keys/key-store.json`. Add `keys/` to `.gitignore` immediately.

### 5. Start all services

```bash
# Terminal 1 — backend
cd packages/server
npm run dev

# Terminal 2 — accounts app
cd apps/accounts
npm run dev

# Terminal 3 — console app
cd apps/console
npm run dev -- --port 3001
```

### Seed credentials

| Account | Email | Password | Role |
|---|---|---|---|
| Admin | admin@oauth2.dev | admin123 | ADMIN |
| Test user | test@test.com | password123 | USER |

Demo OAuth client:
- Client ID: `demo-client`
- Client Secret: `demo-secret-change-in-production`
- Redirect URIs: `http://localhost:3000/callback`, `http://localhost:3001/callback`

---

## Environment Variables

### packages/server/.env

```env
NODE_ENV=development
PORT=4000

# PostgreSQL
DATABASE_URL="postgresql://postgres:yourpassword@localhost:5432/oauth2db"

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=

# JWT expiry
JWT_ACCESS_TOKEN_EXPIRY=15m
JWT_REFRESH_TOKEN_EXPIRY=7d

# Cookie signing
SESSION_SECRET=your-super-secret-session-key-minimum-32-chars

# App URLs (used for CORS + OAuth redirects)
AUTH_SERVER_URL=http://localhost:4000
ACCOUNTS_URL=http://localhost:3000
CONSOLE_URL=http://localhost:3001
```

### apps/accounts/.env.local

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

### apps/console/.env.local

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_ACCOUNTS_URL=http://localhost:3000
```

---

## Quick Start

```bash
# 1. Clone and install
git clone <repo>
cd oauth2-server
npm install

# 2. Start databases (Docker Compose)
docker-compose up -d

# 3. Run migrations and seed
cd packages/server
npx prisma migrate dev --name init
npm run db:seed

# 4. Generate signing key (auto-creates on first request)
curl http://localhost:4000/keys/health

# 5. Start all services (3 terminals)
npm run dev                    # terminal 1: server
cd ../apps/accounts && npm run dev   # terminal 2: accounts (port 3000)
cd ../apps/console && npm run dev -- -p 3001   # terminal 3: console

# 6. Test the full OAuth flow
# Open browser to http://localhost:3000/oauth/login?session_id=test
# Or use the demo client: client_id=demo-client, secret=demo-secret-change-in-production
```

---
## Deployment

AuthCore is deployed to production using the following stack:

| Service | Provider | Purpose |
|---|---|---|
| Backend server | Render | Express API — auto-deploys from Docker Hub |
| Accounts app | Render | Next.js frontend — port 3000 |
| Console app | Render | Next.js frontend — port 3001 |
| PostgreSQL | Supabase (Aiven backup) | Primary database |
| Redis | Upstash | Session cache, rate limiting, key cache |
| Container registry | Docker Hub | Built images pushed via CI |
| Email (dev) | MailHog | Local SMTP catch-all at localhost:8025 |

### Docker setup

Each service has a multi-stage Dockerfile:

```dockerfile
# Stage 1: build
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Stage 2: production image
FROM node:20-alpine AS runner
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
EXPOSE 4000
CMD ["node", "dist/index.js"]
```

### Cross-domain cookie configuration

With accounts, console, and the API on different Render subdomains, cookies are configured with:

```typescript
res.cookie('access_token', token, {
  httpOnly: true,
  secure: true,                    // always HTTPS on Render
  sameSite: 'none',                // required for cross-subdomain
  domain: '.onrender.com',         // shared parent domain
  maxAge: 15 * 60 * 1000,
});
```

`sameSite: 'none'` requires `secure: true` — browsers reject non-secure cross-site cookies entirely.

### Environment-specific settings

```typescript
const isProduction = process.env.NODE_ENV === 'production';

cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? 'none' : 'lax',
  domain: isProduction ? '.onrender.com' : undefined,
};
```

---

## Known Limitations & Planned Improvements

| Area | Current state | Planned |
|---|---|---|
| Token cleanup | No scheduled job — expired tokens accumulate | Scheduled cron to prune expired rows |
| Rate limiting | IP + user ID based | Add device fingerprinting |
| Logout | Revokes access token only | Revoke all user tokens server-side on logout |
| Tests | None written | Unit tests (token.service, PKCE), integration tests (OAuth flow end-to-end) |
| CORS | Basic origin whitelist | Full CORS policy refinement for production |
| Backup codes | Generated and stored | Email delivery on MFA setup |
| Input sanitization | Server validated | Add DOMPurify on frontend inputs |
| People & Sharing | Stub page | Profile visibility controls |
| Wallet | Stub page | Billing and subscription management |
| Webhook UI | Structure in place | Full webhook management UI in Console |
| Metrics | Prometheus endpoint exists | Grafana dashboard integration |
| SDK | authcore-passport.ts exists locally | Published npm package with full TypeScript types |
| Key encryption | AES-256-GCM in Postgres | HSM or AWS KMS for enterprise key protection |
| Email templates | Functional plain HTML | Responsive branded templates |

---

## What I Learned

### Security is about understanding attacks first

Every feature in AuthCore was built by first asking "how would someone break this?" PKCE came from thinking about what happens if the authorization code is intercepted. Token hashing came from thinking about what happens if the database is leaked. Refresh token families came from thinking about how to detect theft after the fact. This mindset changed how I approach building anything.

### The difference between authentication and authorization

Authentication is "who are you?" Authorization is "what are you allowed to do?" OAuth 2.0 is fundamentally an authorization protocol — it delegates access, not identity. OIDC (OpenID Connect) adds identity on top of OAuth. Understanding this distinction clarified why the ID token belongs only in the OAuth flow, not in the dashboard login flow.

### Why localStorage is wrong for tokens

V1 stored tokens in localStorage. This is convenient but fundamentally insecure — any JavaScript on the page (including injected via XSS) can read localStorage. HttpOnly cookies cannot be read by JavaScript at all. The refactor from localStorage to cookies required touching the auth middleware, the auth context, the login endpoint, the refresh endpoint, and every API call — but it was the right call and taught me what "defense in depth" actually means in practice.

### Prisma transactions are critical for token rotation

The first version of refresh token rotation had a race condition — the old token was revoked and the new one was created in two separate database calls. Between those calls, a concurrent request could use the old token (it hadn't been revoked yet) or the new token might not exist (the request came in between the two writes). Wrapping the rotation in a Prisma transaction made it atomic.

### Reading specifications matters

Auth0 docs explained what to build. The RFCs explained why. RFC 6749 (OAuth 2.0), RFC 7636 (PKCE), RFC 7517 (JWK), RFC 6238 (TOTP) — reading the actual standards alongside implementation docs gives a complete picture that tutorials and blog posts never provide.

### Debugging distributed systems requires systematic thinking

The hardest bugs involved things that worked fine in isolation but failed when multiple moving parts interacted: OAuth sessions expiring in Redis before the user finished the flow, PKCE verification failing due to base64url encoding inconsistencies between the test client and the server, cookie SameSite policy blocking redirects during the OAuth flow. Each required tracing the full request lifecycle and understanding how every component interacted, not just looking at the error message.

---

## References

- [RFC 6749 — The OAuth 2.0 Authorization Framework](https://datatracker.ietf.org/doc/html/rfc6749)
- [RFC 7636 — Proof Key for Code Exchange (PKCE)](https://datatracker.ietf.org/doc/html/rfc7636)
- [RFC 7517 — JSON Web Key (JWK)](https://datatracker.ietf.org/doc/html/rfc7517)
- [RFC 7519 — JSON Web Token (JWT)](https://datatracker.ietf.org/doc/html/rfc7519)
- [RFC 6238 — TOTP: Time-Based One-Time Password Algorithm](https://datatracker.ietf.org/doc/html/rfc6238)
- [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html)
- [Auth0 Documentation](https://auth0.com/docs)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)