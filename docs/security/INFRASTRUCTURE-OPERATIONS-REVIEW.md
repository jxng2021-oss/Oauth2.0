# AuthCore Infrastructure, API Security, Abuse Resistance, Logging & Privacy Review — Phase 4

> Companion to `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` and all prior-phase documents. Covers API/web security, webhook/SSRF, abuse resistance & rate limiting, audit-logging coverage, infrastructure/deployment, supply chain, resilience, and privacy. No fixes were applied. Same test-coverage baseline as every prior phase: **zero automated tests exist anywhere in the repository.** Operational controls not verifiable from the repository are explicitly marked **UNVERIFIED** — no provider (Vercel or otherwise) is assumed to automatically satisfy any control.

---

## 1. API and Web Application Security

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Strict request schema validation, consistently applied | **PARTIAL** | zod is used in `applications`, `identity` (role/permission/group), `users/auth`, `passkeys`, `security-verification`, `workspaces`, `internal-admin` (administrators/emails/plans), and `clients`. It is **not** used in `webhooks.controller.ts` (`const { name, url, events } = req.body` with only truthy `if` checks, no format/type validation of `url`), `api-keys.controller.ts` (bare `as` type assertion, no runtime validation), or the OAuth `authorize`/`token` controllers (hand-written manual validators with `if (!x)` checks and `as string` casts instead of zod). |
| 2 | Unknown-property rejection | **DECLARED_NOT_ENFORCED** | No zod schema anywhere uses `.strict()` (repo-wide grep: zero matches) — default zod behavior silently *strips* unrecognized keys rather than rejecting the request. Not a direct mass-assignment vector on its own (stripped, not passed through), but not an explicit rejection either. |
| 3 | Request body size limit | **MISSING (implicit default only)** | `app.use(express.json())` with no `limit` option — falls back to body-parser's ~100KB default rather than an explicit, deliberate configuration. |
| 4 | Query/header/upload size limits | **MISSING** | No explicit configuration found for any of these; `express.urlencoded({ extended: true })` also has no `limit` set. No upload middleware (multer etc.) exists in the codebase. |
| 5 | CORS allowlist | **VERIFIED** | `cors({ origin: [env.ACCOUNTS_URL, env.CONSOLE_URL, env.OAUTH_URL, env.ADMIN_URL], credentials: true })` — a fixed, env-sourced array, never a reflected `req.headers.origin` and never `origin: true`. |
| 6 | Credentialed CORS safety | **VERIFIED** | `credentials: true` paired with the fixed allowlist above, never `'*'` — a valid, safe combination. |
| 7 | CSRF protection | **REMEDIATED — see Finding API-01 (HIGH), Ticket SEC-021** | `express.urlencoded` scoped to only `/oauth/token`/`/oauth/revoke`; a global Origin/Referer verification middleware; and a double-submit-cookie/response-header CSRF token mechanism now wired across all four frontends. |
| 8 | Host-header trust | **VERIFIED safe** | No usage of `req.headers.host`/`req.hostname`/`req.protocol` found anywhere in first-party source; all URL construction (discovery issuer, email links) uses fixed `env.*_URL` values. |
| 9 | Proxy-trust / forwarded-header configuration | **PARTIAL** | `app.set("trust proxy", 1)` — trusts exactly one hop, a deliberate (not blind `true`) choice. Correctness for IP-based rate limiting depends on the actual deployment topology matching "exactly one trusted proxy in front" — **UNVERIFIED** whether this matches production reality. |
| 10 | Safe redirects | **VERIFIED** (per Phase 2's dedicated trace) | See `OAUTH-OIDC-SECURITY-REVIEW.md` §1 item 21 — no open-redirect primitive found in the OAuth error/consent paths. |
| 11 | SSRF protections (general) | **See §2 below** | Webhook delivery is the one confirmed gap; every other outbound-request surface is hardcoded to fixed first-party URLs. |
| 12 | Security response headers (helmet) | **PARTIAL — see Finding API-02 (LOW)** | `app.use(helmet())` with **zero customization** — pure library defaults. CSP present but generic/untailored; `X-Frame-Options`/`frame-ancestors` present (default); `Referrer-Policy: no-referrer` present (default); HSTS present by default (`max-age=15552000; includeSubDomains`, no `preload`); **Permissions-Policy is absent** (helmet does not enable it by default and nothing else sets it). |
| 13 | Cache-Control on security-sensitive responses | **MISSING — extends Phase 2's OAUTH-08 finding** | No `Cache-Control` header set on `/users/me`, `/oauth/userinfo`, or session-listing responses, same gap Phase 2 found on the token endpoint. |
| 14 | Safe rendering of Application branding (XSS) | **VERIFIED** | Application `name`/`logoUri` on the hosted consent page are rendered via plain JSX text interpolation (auto-escaped) or as a non-executing `img src`; zero `dangerouslySetInnerHTML` usage anywhere in `apps/oauth`/`apps/accounts` involving Application-supplied data (the only two `dangerouslySetInnerHTML` sites found repo-wide are static, hardcoded theme-init scripts in `apps/authcore-console`/`apps/admin`, unrelated to any user input). |
| 15 | HTML/email template escaping | **WEAK — see Finding API-03 (LOW)** | Transactional email templates (verification, password reset, security codes) interpolate only server-generated values and are effectively safe by construction. `sendManualAdminEmail` (used by an internal admin to message a user) interpolates an admin-supplied free-text `message` directly into `html: \`<p>${message}</p>\`` with **zero HTML escaping**. |
| 16 | Raw SQL injection resistance | **VERIFIED** | Every `$queryRaw` occurrence in the codebase (`audit.repository.ts`, `health.service.ts`, `internal-admin/system.controller.ts`, `lib/test-connections.ts`) is either a Prisma tagged-template call (parameterized by the tag function) or a hardcoded literal query with no user input; zero `$queryRawUnsafe`/`$executeRawUnsafe` call sites exist in application code. |
| 17 | Command injection | **VERIFIED absent** | No `child_process`/`exec`/`execSync`/`spawn` import anywhere in `packages/server/src` (the only `.exec()` hits are unrelated Redis pipeline calls). |
| 18 | Path traversal | **VERIFIED absent** (targeted check) | No filesystem-serving endpoints exist; no `fs.readFile`/`fs.writeFile` combined with user-controlled paths was found via targeted search (not an exhaustive `path.join` sweep of every file). |
| 19 | Prototype pollution | **VERIFIED absent** | Zero occurrences of `Object.assign(`, `...req.body` spreading, `_.merge(`, or `deepmerge(` anywhere in `packages/server/src`. |
| 20 | ReDoS | **VERIFIED absent** | The only user-input-adjacent regexes found (password composition checks) use simple, non-nested-quantifier patterns; redirect-URI validation uses `new URL()` parsing rather than regex; email validation goes through zod's built-in `.email()`. |
| 21 | Unsafe deserialization | **VERIFIED absent** | No `eval`/`new Function` anywhere in `packages/server/src`; no `JSON.parse` followed by unsafe reconstruction found. |
| 22 | Error response sanitization | **VERIFIED** | Central `error.middleware.ts` correctly hides internal error messages in production (`env.NODE_ENV==="development" ? err.message : "Something went wrong"`); no controller was found bypassing this with its own `res.status(500).json({ error: err.message })`-style pattern — every sampled controller routes failures through `next(err)`. |
| 23 | Source-map exposure | **VERIFIED for the four Next.js apps; UNVERIFIED for packages/server** | None of the four apps' `next.config.ts` files set `productionBrowserSourceMaps` (Next.js default is `false`, so none are generated). `packages/server`'s own TypeScript build source-map setting was not independently checked in this pass. |
| 24 | Debug/health/status endpoint exposure | **PARTIAL — see Finding API-04 (LOW)** | `/health`, `/health/readiness`, `/health/liveness`, and `/metrics/prometheus` are all unauthenticated and leak infrastructure signals (DB/Redis reachability, app version, request-volume counters). `/metrics` (non-Prometheus) and all `/internal-admin/*` routes are correctly gated. No `/debug`/`/_internal` routes exist. |

## 2. Webhook Delivery and Outbound-Request (SSRF) Review

This section extends `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`'s Finding CRYPTO-07 (webhook SSRF, already documented as MEDIUM in Phase 3) with the complete outbound-request inventory and one additional gap found in this pass.

**Complete outbound-fetch inventory** (every `fetch`/`axios`/`http.get`/`https.get` call in `packages/server/src`):

| Call site | Target URL source | SSRF-relevant? |
|---|---|---|
| `webhooks/webhooks.service.ts` (`sendToWebhook`) | `WebhookSubscription.url` — developer-supplied, stored verbatim | **YES — vulnerable, see Finding CRYPTO-07** |
| `users/google-auth.service.ts` (token exchange, userinfo) | Hardcoded string literals (`oauth2.googleapis.com`, `www.googleapis.com`) | No |
| `users/github-auth.service.ts` (token exchange, user, emails) | Hardcoded string literals (`github.com`, `api.github.com`) | No |
| `password/password.service.ts` (`checkPwned`) | Hardcoded string literal (malformed, per `AUTHENTICATION-SESSION-REVIEW.md` Finding AUTH-02) | No — not attacker-controlled, just broken |

**Confirmation: the webhook delivery path is the only SSRF surface in this service.** No logo/avatar image-proxy endpoint, no redirect_uri-validation-via-network-call, and no discovery-URL-following behavior exists anywhere in `packages/server/src` — the BYO social-provider federation feature (Phase 3, Finding not applicable — verified sound) uses only hardcoded Google/GitHub endpoints with no discovery-URL field in its schema.

**New finding this phase:** no request timeout is configured on the webhook-delivery `fetch(url, {...})` call — no `AbortController`/`signal`/`timeout` option anywhere in the options object. Combined with the missing SSRF protection, a webhook pointed at a slow or intentionally-hanging internal endpoint would tie up a connection for an unbounded duration on each of the 3 retry attempts. See Finding SSRF-01 below.

| # | Control | Status |
|---|---|---|
| URL validation (scheme, format) at registration | MISSING (no validation function found anywhere in the webhooks module) |
| HTTPS-only policy | MISSING (no scheme check) |
| Private-IP / localhost / link-local / metadata-address blocking | MISSING (confirmed, zero related code found) |
| DNS-rebinding resistance | MISSING (no IP re-validation at request time) |
| Redirect restrictions | MISSING (Node's `fetch` follows redirects by default, unrestricted) |
| Request timeout | **MISSING — see Finding SSRF-01 (LOW)** |
| Retry limits | VERIFIED (`MAX_RETRIES = 3`, fixed backoff `[1000, 5000, 15000]`ms) |
| Payload limits | UNVERIFIED (not specifically checked) |
| Event idempotency (delivery ID) | VERIFIED (`id: crypto.randomUUID()` per delivery, though this is an idempotency *key* for receivers, not enforced by AuthCore itself) |
| Signature behavior | VERIFIED (Phase 3 §5 — HMAC-SHA256, sign-what-you-send) |
| Sensitive-data minimization | UNVERIFIED (payload content not audited field-by-field) |
| Delivery logging | PARTIAL — delivery attempts/results are recorded (`webhookRepository.recordDelivery`), but delivery *failure* is not separately audit-logged via `auditService` (see §4, Finding LOG-01) |
| Amplification resistance | VERIFIED (bounded retries, parallel-per-subscription not multiplied per-event) |

## 3. Abuse Resistance and Rate Limiting

**Rate-limiter configuration** (`middleware/rate-limit.middleware.ts`, full file):

| Tier | Points | Duration | Block duration |
|---|---|---|---|
| `auth` | 10 | 60s | 60s |
| `api` | 60 | 60s | none configured |
| `sensitive` | 5 | 900s (15min) | 900s |

Key derivation: `rateLimitByIp` → `req.ip` only; `rateLimitByUser` → `req.user?.id ?? req.ip`. Backed by `rate-limiter-flexible`'s `RateLimiterRedis`.

**Fail-open vs. fail-closed on Redis outage:** **VERIFIED fail-closed.** The middleware's `catch` block is bare/untyped and treats *any* thrown error from `limiter.consume()` — both a legitimate rate-limit rejection and a Redis connectivity failure — identically as a 429 block. This means a Redis outage causes the entire application to reject all requests with 429s, an availability risk (see §7) rather than a security bypass.

**Rate-limit-exceeded events are audited:** `auditService.logRateLimitExceeded(req.ip, userAgent, { path, method, userId })` is called directly from the middleware's catch block — confirmed genuinely wired in, not just declared.

**Route coverage gaps found this phase:**

| Route | Rate limit | Concern |
|---|---|---|
| `GET /clients/:id/keys/.well-known/jwks.json` | **`api` tier (60/60s/IP), Finding ABUSE-01 remediated via Ticket SEC-015** | Now carries `rateLimitByIp("api")`; the companion OAUTH-13 negative-caching gap was closed in the same ticket. |
| `POST /clients/:id/api-keys` (create) | **NONE** (auth-only) | Unbounded API-key creation. |
| `POST /clients/:id/webhooks` (create) | **NONE** (auth-only) | Unbounded webhook-subscription creation — relevant given the SSRF gap in §2, since each new subscription is a fresh SSRF attempt vector with no throttle. |
| All `/internal-admin/*` routes (~40 endpoints, including `signing-keys/rotate-all`) | **NONE** — permission-gated only | See Finding ABUSE-03 (MEDIUM). |
| `POST /applications` (register), `POST /:id/oauth-clients` | `api` tier (60/60s/user), no absolute cap | See Finding ABUSE-04 (LOW). |
| `POST /login`, `/signup/start` | `auth` tier, **IP-keyed only** | See analysis below. |

**Distributed/account-specific throttling:** rate limiting is IP-only throughout — no tier combines IP with an account/email identifier. However, the separate account-lockout mechanism (`AUTHENTICATION-SESSION-REVIEW.md` Finding AUTH-05: 5 failed attempts → 30-minute lock, keyed by account) provides an *account-level* backstop independent of source IP, meaning a distributed (multi-IP) credential-stuffing attempt against one specific account is still caught by lockout after 5 attempts, even though it isn't caught by the IP-based rate limiter. The residual risk is password-spraying **across many accounts** from many IPs (low attempts per account, distributed across a large account list), which neither mechanism specifically defends against — flagged as Finding ABUSE-02 (LOW), a lower severity than initially expected given the account-lockout compensating control.

**Expensive password-hashing DoS:** no maximum password length is enforced (`AUTHENTICATION-SESSION-REVIEW.md` §12 item 8) and the `auth` tier (10 req/60s/IP) is the only throttle on `/login`/`/signup/start` before a `bcrypt.hash`/`bcrypt.compare` call. This is a real but bounded-per-IP resource-exhaustion surface; combined with the IP-only keying above, a distributed source can still generate meaningful bcrypt CPU load. Folded into Finding ABUSE-02.

**Signup abuse:** no CAPTCHA, no email-domain restriction, and no signup-specific throttle beyond the general `auth`/`sensitive` tiers already applied to `/signup/start`/`/signup/verify`/`/signup/resend`.

**Client/Application registration abuse:** `api` tier (60/60s/user) applies but there is no absolute maximum Application/OAuthClient count per user/workspace — an authenticated user can create up to 60 Applications per minute indefinitely with no hard ceiling found.

## 4. Logging and Incident-Detection

**Every `auditService` method has at least one real call site** — no "declared but never emitted" event was found in this pass (a positive result).

**Required-event coverage vs. what's actually emitted:**

| Category | Status |
|---|---|
| Login success/failure | VERIFIED |
| Password reset requested/completed, password changed | VERIFIED |
| Email changed | **MISSING** — no `logEmailChanged` method or call site exists; consistent with Phase 3's finding that no self-service email-change endpoint exists at all, so this may currently be moot, but the audit-event gap itself is confirmed. |
| MFA enrollment/removal/reset | VERIFIED (setup/enabled/disabled/verified/failed all logged) |
| Recovery-code use/regeneration | **MISSING** — no dedicated call site found. |
| Passkey registration/use/removal | VERIFIED |
| Social identity link/unlink | **MISSING** — `google-auth.service.ts`/`github-auth.service.ts` have no `auditService` calls tied to account linking at all (only `console.error` on HTTP failure). |
| Consent grant/revoke/suspend/unsuspend/delete | VERIFIED (fuller coverage than the base spec asked for) |
| Authorization-code issuance | VERIFIED. Replay: **MISSING** (confirmed — no `logAuthCodeReplay`-equivalent exists, matching Phase 2's Finding OAUTH-02 evidence). |
| Access-token issuance | VERIFIED |
| Refresh-token rotation/replay | VERIFIED (both) |
| Session creation | **MISSING** — only revocation is logged; no `logSessionCreated` exists. |
| Session revocation | VERIFIED |
| Client creation/update/disable/delete | Update/delete VERIFIED (folded into the generic `logApplicationUpdated`/`logApplicationDeleted`); dedicated client-specific creation/disable actions **MISSING/UNVERIFIED**. |
| Redirect URI changes | **MISSING** — silently folded into the generic `logApplicationUpdated` call with no metadata capturing what specifically changed. |
| Client-secret rotation | VERIFIED (`logOAuthClientSecretRotated`). Secret *reveal* — UNVERIFIED, not checked. |
| API-key creation/revocation | VERIFIED. API-key *use* (authentication events) — **MISSING**, consistent with `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` Finding TENANT-05 (the consuming authentication path itself wasn't even located). |
| Webhook creation/update/deletion | VERIFIED. Secret rotation and delivery *failure* — **MISSING** (only `console.error`, no audit call). |
| Signing-key rotation | VERIFIED. Creation/activation/retirement as distinct events — **MISSING/UNVERIFIED**. |
| Role/permission/group changes | VERIFIED (`logIdentityEvent`). |
| Workspace membership/invitation changes | **UNVERIFIED** (no membership model exists per `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`, so likely moot). |
| Internal admin access/actions | VERIFIED (`adminAuditService.logAdminEvent`, 9 controllers, distinct `AdminAuditLog` table). |
| Rate-limit triggers | VERIFIED. |
| Access-control denials (403s) | **MISSING** — `admin-permission.middleware.ts` throws `AppError(403,...)` on both `requireInternalAdmin` and `requirePermission` failures with no audit call. |
| Encryption/decryption failures | **UNVERIFIED** — no runtime decrypt-failure audit call found; only a startup key-format error is `console.error`'d. |
| Suspicious cross-tenant requests | **MISSING** — no cross-tenant/IDOR-detection audit event exists anywhere (relevant given `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` Finding TENANT-01). |

See Finding LOG-01 below for the consolidated severity/remediation treatment of this coverage gap.

**Field completeness:** every `AuditLog` row structurally supports `category`, `severity`, `action`, `status`, `actorId`, `targetUserId`, `applicationId`/`oauthClientId`/`workspaceId` (workspace auto-derived server-side when not explicit), `resourceType`/`resourceId`, `correlationId`, `ip`, `userAgent`, `metadata`, `createdAt` — but **not every field is populated on every call**: `metadata`/`reason` is only passed by some methods; `correlationId` is populated only within the OAuth authorize/consent/token flow (sourced from the OAuth session ID), never for logins, MFA, password events, webhooks, API keys, or admin actions. There is **no generic per-request correlation-ID middleware** applied uniformly across the application — no dedicated `requestId`/`x-request-id` middleware was found. Authentication method/assurance level (amr) is not a first-class field — only inferable indirectly from which `action` fired.

**Redaction:** **VERIFIED — no raw secret was found reaching any `auditService` call or `console.*` call anywhere in the codebase.** Every audit call passes IDs, IP/UA, and small metadata objects — never a raw password/token/code/key. The only logging-hygiene concerns already identified in prior phases (`authorize.validator.ts`'s `console.log(query)`, Finding OAUTH-14; two informational `console.log`s in `token.service.ts`) were re-confirmed in this pass and no new instance of a logged secret was found among the 34 total `console.*` call sites in the codebase.

**Log integrity:** `AdminAuditLog` is **fully append-only** — zero update/delete call sites found. `AuditLog` is **not strictly append-only**: application/client deletion triggers `updateMany` calls that null out the now-dangling `applicationId`/`oauthClientId` foreign keys on historical audit rows (preserving the log entry itself, not altering `action`/`status`/`metadata` content) — a deliberate FK-cleanup pattern, not tampering, but technically a mutation against the table. See Finding LOG-05 (LOW).

**Retention:** no audit-log-specific retention/purge job exists (the one retention job found, `client-retention.job.ts`, purges stale Applications, unrelated to audit logs) — audit rows persist indefinitely.

**Access control on audit-log reads:** `GET /audit/mine`, `/usage-summary`, and `/mine/client/:clientId` are all correctly scoped to the caller's own workspace/owned-client data (confirmed via direct controller trace, not just middleware); the `requireAdmin`-gated global routes bypass tenant scoping by design (see `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` Finding TENANT-03 for the legacy-flag concern on this specific gate).

**Alerting/anomaly detection:** **MISSING.** No code proactively pushes an alert (email/webhook/external integration) on any security-relevant event — `logRateLimitExceeded`, `logAccountLocked`, and `logTokenReuseDetected` all write to the passive audit log only; `/internal-admin/security-events` provides a pull-based admin feed, not a push notification.

**Clock synchronization:** `AuditLog.createdAt`/`AdminAuditLog.createdAt` are DB-generated via Prisma `@default(now())`, not application-generated `new Date()` — correctly avoiding multi-instance application-clock drift (though still subject to underlying database clock behavior, not addressed either way).

## 5. Infrastructure and Deployment

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Environment separation | **PARTIAL** | No dev/staging/prod-specific env files or namespacing convention exists — a single flat `.env` per app/package, differentiated only by the *values* injected at deploy time (e.g. `NODE_ENV`). |
| 2 | Vercel configuration | **NOT_APPLICABLE** | No `vercel.json` anywhere; deployment is Docker-based (per-app Dockerfiles + `docker-compose.yml`), not Vercel. |
| 3 | Preview deployments | **UNVERIFIED** | No repo evidence of a preview-deployment system; operational question. |
| 4 | Database TLS | **WEAK — see Finding INFRA-01 (MEDIUM)** | `prisma.ts`'s `resolveConnectionString()` explicitly sets `sslmode=no-verify` in production (mapping to `rejectUnauthorized: false`), per its own inline comment because the DB's cert chain is self-signed — TLS is used, but certificate verification is deliberately disabled. No forced SSL in development. |
| 5 | Redis TLS/auth | **WEAK — see Finding INFRA-02 (LOW)** | TLS conditionally enabled only when `NODE_ENV==="production"` (empty `{}` options, no CA pinning shown); `REDIS_PASSWORD` is optional in the env schema — auth is not enforced if unset. |
| 6 | Connection pooling | **UNVERIFIED (no explicit config)** | No `connection_limit` or pooler reference in `schema.prisma`/env config; plain `pg.Pool` with default sizing. |
| 7 | Health/readiness checks | **VERIFIED functionally; leaks version info** | `/health`, `/health/readiness`, `/health/liveness` genuinely ping DB/Redis/signing-key-store; unauthenticated and includes `version: process.env.npm_package_version`. |
| 8 | Migration privilege separation | **UNVERIFIED — no separate migration-only DB user discoverable from repo** | Dockerfile runs `npx prisma migrate deploy && tsx src/index.ts` using the same `DATABASE_URL`/connection for both migration and runtime. |
| 9 | Backup configuration/encryption/restoration | **MISSING/UNVERIFIED from repo** | No backup script, cron, or documentation found anywhere. |
| 10 | Network exposure / DNS inventory | **UNVERIFIED beyond localhost defaults** | Every discoverable hostname in the repo is a `localhost:*` default; real production hostnames are injected at deploy time and not present in-repo. |
| 11 | Service-to-service authentication | **NOT_APPLICABLE** | Single-monolith architecture (confirmed Phase 3) — no internal service boundary to secure. |
| 12 | Abandoned deployments / subdomain takeover risk | **UNVERIFIED** | No repo evidence either way; operational/DNS-registrar question. |
| 13 | TLS termination / certificate configuration | **UNVERIFIED** | No nginx/Caddy config or reverse-proxy definition found anywhere in the repo. |
| 14 | WAF / DDoS assumptions | **UNVERIFIED, and explicitly not assumed** | No repo evidence of any WAF/DDoS-mitigation layer; per instructions, this is not assumed to exist just because a hosting provider might offer one. |
| 15 | Dependency pinning | **PARTIAL** | All dependencies use caret ranges (`^x.y.z`), not exact pins and not wildcard `*` — a middle-ground approach; a single root `package-lock.json` is git-tracked, providing reproducibility despite the caret ranges in `package.json` itself. |
| 16 | Secret scanning / SAST / DAST | **MISSING** | No `.github/workflows` exists at all — confirmed (again) zero CI/CD pipeline of any kind, meaning no automated secret scanning, SAST, DAST, or dependency scanning can be running. See Finding INFRA-06 (MEDIUM). |
| 17 | Protected branches / required reviews / CI token permissions | **UNVERIFIED — no CI config exists to inspect** | Same root cause as item 16. |
| 18 | Artifact provenance / npm publishing security | **PARTIAL for `authcore-sdk`** | `package.json` has a `"files": ["dist"]` allowlist (safe, restricted publish surface) but **no `"private": true` flag** (unlike every other workspace) and no `publishConfig`/provenance settings — publishable as-is with no explicit access-level guard. npm account MFA/provenance is an account-level setting, UNVERIFIED from repo. |
| 19 | Production source maps | **VERIFIED not exposed (4 Next.js apps); UNVERIFIED for `packages/server`** | Covered in §1 item 23. |
| 20 | Rollback procedures | **UNVERIFIED** | No repo evidence of a documented or automated rollback procedure. |

## 6. Supply-Chain Security

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Security-critical dependency versions (`packages/server`) | Documented | `jsonwebtoken@^9.0.3`, `bcrypt@^6.0.0`, `@simplewebauthn/server@^13.3.2`, `speakeasy@^2.0.0`, `ioredis@^5.10.1`, `helmet@^8.1.0`, `zod@^4.3.6`, `@prisma/client@^7.6.0`, `pg@^8.20.0`, `rate-limiter-flexible@^10.0.1`, `cors@^2.8.6`, `nodemailer@^8.0.5`. All current major lines except `speakeasy`. |
| 2 | Deprecated/abandoned dependencies | **`speakeasy` confirmed unmaintained** (Phase 1 finding, re-confirmed) — last published years ago, used for TOTP secret generation/verification, a security-critical path. No other clearly-abandoned dependency identified by version inspection alone. |
| 3 | Duplicate crypto/JWT libraries | `jsonwebtoken` (server) vs. `jose` (authcore-sdk) — two separate JWT trust/verification code paths in the overall system (not a true in-package duplicate, but a cross-package inconsistency already flagged in Phase 1/2). No other duplicate crypto/validation library pairs found — single bcrypt implementation, single validation library (zod, server-side), no `joi`/`yup`. |
| 4 | Lockfile integrity | **VERIFIED** | Single root `package-lock.json`, git-tracked, no conflicting per-workspace lockfiles. |
| 5 | Unsafe install scripts | **VERIFIED absent** | No `postinstall`/`preinstall` script found in any `package.json` across the monorepo. |
| 6 | Broad version ranges / dependency confusion | **VERIFIED not present** | No `*`/empty version ranges found; all internal workspace packages use private, unpublished naming conventions with no evidence of a public-namespace collision risk assessed in this pass. |
| 7 | Code generation | **VERIFIED safe** | Prisma client generates into `src/generated/prisma`, confirmed gitignored (not committed), regenerated via `prisma generate` in both the build script and Dockerfile. |
| 8 | Build scripts | Documented | `packages/server`: `prisma generate && tsc`; `packages/authcore-sdk`: `tsc`; all four Next.js apps: `next build`. |

## 7. Availability and Resilience

| Failure scenario | Classification | Evidence |
|---|---|---|
| Redis outage (rate limiting) | **Fails closed** | Untyped `catch` in `rate-limit.middleware.ts` treats any thrown error (including Redis connectivity failure) as a 429 block — an availability cost, not a security bypass. See Finding RESIL-01 (INFORMATIONAL). |
| Signing-key rotation mid-failure recovery | **UNVERIFIED** (carried forward from Phase 2/3) | No code path found handling a partial-rotation failure (new key generated but DB write failing, etc.). |
| JWKS cache behavior on rollover | **Fails safe** (Phase 2/3 finding) | Old keys remain in the JWKS response for a 10-day grace period; rollover creates no verification blackout. |
| Refresh-token concurrent-request races | **Partially safe** — see `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-04 | Cookie-based path is transactional+locked; JSON/API path is not. |
| Webhook retry storms | **Bounded** | `MAX_RETRIES=3`, fixed backoff — does not amplify, but see Finding SSRF-01 for the unbounded-timeout concern on each individual attempt. |
| Database/Redis pool exhaustion | **UNVERIFIED** | No explicit pool-size configuration to evaluate exhaustion behavior against. |
| Accidental mass revocation / key deletion | **UNVERIFIED** | No specific safeguard (confirmation step, soft-delete grace period) found for bulk admin actions like `signing-keys/rotate-all`; not specifically traced in this pass. |
| Corrupted encrypted state (see `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` Finding CRYPTO-02) | **Fails closed but unrecoverable** | Decryption throws on tampered/mismatched data (fail-closed, correct), but there is no key-rotation-tolerant recovery path — a `KEY_ENCRYPTION_KEY` change bricks all existing encrypted rows rather than degrading gracefully. |
| Regional outage / backup restoration | **UNVERIFIED** | No repo evidence either way. |

## 8. Privacy Review

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Personal-data inventory | Documented | `User` (email, username, name fields, avatar, `googleId`/`githubId`, `mfaSecret`); `PasskeyCredential` (device/authenticator metadata); `UserSession`/`RefreshToken`/`AuthorizationCode` (`ipAddress`, `userAgent`, `deviceInfo`); `AuditLog`/`AdminAuditLog` (`ip`, `userAgent`, free-form `metadata`). `SsoSession.browserToken` and `MfaBackupCode.codeHash` are hashed, reducing exposure for those two specifically. |
| 2 | Collection necessity | **UNVERIFIED — not independently assessed field-by-field in this pass** | No obviously unnecessary field was flagged during tracing, but a dedicated minimization review was not performed. |
| 3 | Self-service data deletion | **MISSING — see Finding PRIV-01 (MEDIUM)** | Only an admin-triggered soft-delete exists (`isActive:false` + email placeholder rewrite, `internal-admin/users.service.ts`); no end-user-facing "delete my account" endpoint exists anywhere in `/users/*`. |
| 4 | Data export | **MISSING — see Finding PRIV-02 (MEDIUM)** | No GDPR-style self-service export endpoint found anywhere in the codebase. |
| 5 | Internal administrator access to personal data | **VERIFIED gated appropriately** | Internal-admin user-read routes require `authcore.users.read`, consistent with the rest of the RBAC system already verified in §1 of `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`. |
| 6 | Tenant access to personal data | **VERIFIED scoped** | Application owners can see their own Application's end-user data (`application-users` routes), correctly scoped per `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` §2. |
| 7 | Audit-log duplication of personal data | **PRESENT by design** | `AuditLog`/`AdminAuditLog` carry `ip`/`userAgent` on nearly every event — a duplication of data also held on `UserSession`/`RefreshToken`, with no shorter retention window applied to the audit copy (see item 8). |
| 8 | IP/user-agent retention | **MISSING — see Finding PRIV-03 (LOW)** | No TTL/cleanup job exists for `ipAddress`/`userAgent` on any of `UserSession`, `AuthorizationCode`, `RefreshToken`, `AuditLog`, or `AdminAuditLog` — these fields persist indefinitely. |
| 9 | Analytics exposure | **UNVERIFIED** | No dedicated analytics-pipeline code was traced in this pass beyond the internal-admin "Analytics" dashboard, which reads directly from the same operational tables — no third-party analytics/tracking integration was found in `packages/server`. |
| 10 | Development-data use / test-data handling | **UNVERIFIED** | No seed-data or test-fixture files containing realistic personal data were found in this pass; not exhaustively checked. |
| 11 | Data-residency assumptions | **UNVERIFIED — no explicit region/residency configuration found anywhere in the repo.** | |

---

## Findings

### Finding API-01
```
Finding ID: API-01
Title: No CSRF protection exists anywhere, and SameSite=None in production removes the only implicit defense
Severity: HIGH
Confidence: High
Affected assets: Every state-changing, cookie-authenticated endpoint (password change, MFA disable, webhook/API-key create-delete, consent approval, session revoke, workspace/application mutation, etc.)
Affected components: packages/server/src/index.ts (no CSRF middleware registered), every cookie-setting call site (auth.middleware.ts, users/auth.controller.ts, passkeys/passkey.controller.ts, sso/sso.service.ts) using sameSite:'none' in production
Attack prerequisites: A victim with an active AuthCore session visiting an attacker-controlled page while logged in (standard CSRF precondition — no XSS or credential theft required).
Attack scenario: No csurf/double-submit/synchronizer-token mechanism exists anywhere in the codebase (repo-wide grep for csrf/CSRF/xsrf returns zero matches). The cookies that authenticate first-party requests are set with sameSite:'none' in production across every cookie-setting call site, meaning the browser will attach them on cross-site requests by design (this SameSite setting exists specifically to support the cross-origin architecture between the four separate frontend apps and the shared API — but it also disables SameSite's incidental CSRF protection entirely). With no compensating CSRF token, an attacker-controlled page can issue a cross-site POST/PUT/DELETE to any state-changing AuthCore endpoint and have the browser attach the victim's valid session cookie automatically.
Technical evidence: index.ts's middleware stack (helmet, cors, express.json, cookie-parser) contains no CSRF middleware; sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax' repeated across auth.middleware.ts:70,77, passkey.controller.ts:185,192,199, sso.service.ts:25, and auth.controller.ts (multiple lines).
Current controls: The CORS allowlist (API-05, VERIFIED) restricts which *origins* can make credentialed fetch() requests and read responses — but CORS does not prevent a cross-site HTML form POST (which doesn't require reading the response, only submitting it) or an image/beacon-style GET, both classic CSRF delivery mechanisms that don't need CORS approval at all.
Why controls are insufficient: CORS and CSRF solve different problems — CORS controls which origins can read a response via JavaScript; CSRF requires blocking the request from being *sent with credentials* in the first place, or requiring a token an attacker page can't obtain. Neither is present here for non-fetch-based (e.g. plain HTML form) cross-site requests.
Validation-pass update (Phase 5): an independent re-trace both confirmed and sharpened this finding with a concrete, precisely-scoped demonstration. index.ts mounts BOTH express.json() and express.urlencoded({ extended: true }) globally, ahead of all routes, with no per-route Content-Type restriction found anywhere — so a plain HTML `<form method="POST">` (which browsers can only submit as application/x-www-form-urlencoded, multipart/form-data, or text/plain, and which never triggers a CORS preflight) is genuinely accepted by the server, not merely a JSON-only-in-theory attack surface. This produces a real severity split across route classes: (a) native HTML forms can only emit GET/POST, so PUT/PATCH/DELETE routes are NOT directly form-reachable and require a JavaScript-driven fetch, which in turn requires the CORS preflight to succeed — genuinely blocked here by the origin allowlist — narrowing that class to a lower-likelihood no-cors-fetch variant; (b) POST routes requiring no secret-of-the-caller in the body (e.g. POST /clients/:id/webhooks, gated only by requireClient's ownership check, accepting name/url/events fields including a repeated events[] array via the qs-parsed urlencoded body) are directly, demonstrably exploitable by a bare HTML form with zero JavaScript — an attacker can silently register a webhook pointed at an attacker-controlled endpoint under a victim developer's OAuth client, a concrete, high-impact instance of this finding, further compounded by Finding CRYPTO-07's SSRF gap on the delivery side; (c) POST /users/me/change-password is form-reachable in principle but requires currentPassword in the body, which a blind CSRF attacker does not know — incidentally safe against a naive attack, not safe by design. The original "password changes" example in this finding's Impact line should be read with that caveat; webhook creation is the cleaner, unconditional proof case.
Impact: An attacker can trigger unwanted actions on behalf of any logged-in victim via plain-HTML-form CSRF against POST routes with no secret-of-the-caller requirement — webhook creation (chaining into Finding CRYPTO-07's SSRF gap) is the clearest confirmed instance — and via a more constrained no-cors-fetch vector against a narrower set of routes for PUT/PATCH/DELETE actions once CORS's origin restriction is accounted for.
Likelihood: High — this is a broad, standard, well-understood attack class; the webhook-creation instance specifically requires no special preconditions beyond getting a logged-in developer to visit a page.
Recommended remediation: Add a CSRF-token mechanism (double-submit cookie or synchronizer token) for all state-changing cookie-authenticated requests, or restrict SameSite to 'lax'/'strict' where the cross-origin architecture allows it, or require a custom header (which plain HTML forms cannot set) as a lightweight defense on top of the existing SameSite=none design. Independently, restricting body parsing to application/json-only on routes that don't need form-encoded input would close the plain-HTML-form vector even before a full CSRF-token mechanism is added, since express.urlencoded being globally mounted is itself a compounding factor, not merely the missing token.
Verification test: From a separate-origin test page, submit a plain HTML form POST to POST /clients/:id/webhooks using a victim developer's real session cookie in the test browser; confirm a rogue webhook subscription is currently created, and confirm it is rejected once remediated.
Related standards: OWASP ASVS 5 V4 (CSRF); OWASP CSRF Prevention Cheat Sheet; instructions.md Part 8 ("CSRF protections").
```

**STATUS: REMEDIATED (Ticket SEC-021, `docs/security/SECURITY-REMEDIATION-BACKLOG.md`).** All three of the ticket's sub-changes are now implemented:
- **21a (complete):** `express.urlencoded` is no longer mounted globally in `packages/server/src/index.ts`. It is now scoped to exactly the two routes confirmed to legitimately need it — `POST /oauth/token` and `POST /oauth/revoke` (both consumed by `packages/authcore-sdk` per RFC 6749/RFC 7009, and neither cookie-authenticated) — via route-level middleware in `oauth.routes.ts`. Every other route is now JSON-only; the confirmed bare-HTML-form vector against `POST /clients/:id/webhooks` is closed by this alone (no parser exists anymore that can populate `req.body` from a form-urlencoded submission on that route).
- **21b, server-side Origin verification layer:** `packages/server/src/middleware/csrf-origin.middleware.ts` (`verifyOrigin`) is mounted globally, ahead of routing. It rejects any non-safe-method, non-Bearer-authenticated request whose `Origin` (or, absent that, `Referer`) header is present but doesn't match AuthCore's own first-party frontend origins — the OWASP "Verifying Origin With Standard Headers" pattern. This independently blocks the demonstrated webhook-creation PoC (a genuine cross-site form submission always carries an `Origin` header a malicious page cannot forge).
- **21b, token-based mechanism (2026-07-20, completing "complete coverage"):** A new `packages/server/src/middleware/csrf-token.middleware.ts` (`verifyCsrfToken`, mounted immediately after `verifyOrigin`) adds a double-submit-cookie CSRF token. Because the four frontends run on separate origins from the API, the token can't be read via `document.cookie` cross-origin (cookies and JS's access to them are scoped to the setting domain regardless of `httpOnly`) — instead, the token is carried on an `x-csrf-token` *response* header (CORS `exposedHeaders`), which a cross-site attacker's page is never permitted to read (no CORS match for a foreign origin), achieving the same "attacker can't learn the token" property double-submit-cookie normally gets from same-origin-only readability. All four frontends now capture this header (response interceptor) and echo it back (request interceptor) on mutating requests: `apps/accounts`, `apps/authcore-console`, and `apps/admin` via their shared `use-api.ts` axios instance; `apps/oauth` (which has no shared instance — every page calls bare `axios` directly) via a new `lib/csrf.ts` registered globally against axios's singleton from the root layout, plus a bootstrap `GET /health` call on load since this app, unlike the other three, has no auth-context that naturally fires a priming GET before a user's first mutating action (e.g. login).

  **Regression found during manual browser testing and fixed (2026-07-20):** `apps/accounts`,
  `apps/authcore-console`, and `apps/admin` each learned the CSRF token only as a side effect of
  their `AuthProvider`'s own `GET /users/me` (or `/internal-admin/auth/me`) call on mount — which
  all three deliberately *skip* while the visitor is on `/auth/login`, to avoid a pointless auth
  check on a page whose whole point is that they aren't authenticated yet. That left a real gap:
  a browser session whose very first request is the login form's own `POST` (e.g. a fresh tab or
  incognito window landing directly on `/auth/login`, with no prior navigation in that
  tab/profile) had no token to attach, and the legitimate login itself was rejected with
  `403 csrf_token_mismatch` — discovered when manually verifying SEC-001 in a fresh incognito
  window logged in as a second test account. Fixed the same way `apps/oauth` already handled its
  own lack of an auth-context: each of the three apps' `use-api.ts` now fires an unconditional,
  side-effect-free `GET /health` bootstrap call at module load time, independent of route or auth
  state, specifically to prime the token before any form can possibly be submitted. `tsc --noEmit`
  clean on all three apps afterward. This is a correctness fix to the already-implemented
  mechanism, not a change to its security properties — the CSRF check itself was never the bug,
  only the frontend's token-acquisition timing.

This finding can now be considered fully remediated. Verified by three test suites:
`packages/server/src/middleware/__tests__/csrf-origin.test.ts` (8 tests),
`packages/server/src/webhooks/__tests__/webhook-csrf.test.ts` (4 tests, including the exact
documented PoC reproduction), and `packages/server/src/middleware/__tests__/csrf-token.test.ts`
(7 tests, including the legitimate double-submit round-trip and a simulated cross-site forgery
attempt) — 19/19 passing. `tsc --noEmit` clean across `packages/server` and all four frontend
apps. Standard "not yet deployed" caveat applies (this sandboxed engagement cannot perform a
production deploy or verify the bootstrap-GET race condition against real network latency), but
there is no remaining implementation gap.
```

### Finding API-02
```
Finding ID: API-02
Title: helmet() is used with zero customization — generic CSP, no HSTS preload, no Permissions-Policy
Severity: LOW
Confidence: High
Affected assets: All browser-facing responses from packages/server
Affected components: packages/server/src/index.ts
Attack prerequisites: N/A — hardening gap, not a directly exploitable primitive on its own, though it reduces defense-in-depth against XSS/clickjacking/feature-abuse if such a vulnerability is ever introduced elsewhere.
Attack scenario: app.use(helmet()) is called with no options object — every security header comes from the library's generic defaults rather than being tailored to this application's actual script/asset origins, cookie architecture, or desired browser-feature restrictions. Notably, helmet does not enable Permissions-Policy by default, and none was added separately, so browser features (camera, geolocation, etc.) are not explicitly restricted; and default HSTS omits preload.
Technical evidence: index.ts: app.use(helmet()); — no configuration object passed.
Current controls: Helmet's defaults are a reasonable baseline (CSP default-src 'self', frame-ancestors 'self', Referrer-Policy: no-referrer, HSTS present) — this finding is about tailoring, not absence.
Why controls are insufficient: A generic CSP is meaningfully weaker than one tuned to the app's actual script/style/connect sources, and the missing Permissions-Policy is a gap on its own.
Impact: Low on its own; reduces the strength of a defense-in-depth layer that would matter more if an XSS or clickjacking primitive were ever found elsewhere.
Likelihood: N/A (hardening gap).
Recommended remediation: Configure helmet explicitly with a CSP tuned to the app's actual origins, add explicit HSTS preload (after confirming domain eligibility), and add an explicit Permissions-Policy restricting unused browser features.
Verification test: N/A — header-presence check post-remediation.
Related standards: OWASP Secure Headers Project; instructions.md Part 8 (CSP, HSTS, Permissions-Policy explicitly listed).
```

### Finding API-03
```
Finding ID: API-03
Title: Admin-to-user email sending has no HTML escaping on the message body
Severity: LOW
Confidence: High
Affected assets: Any user receiving an admin-sent email
Affected components: packages/server/src/email/email.service.ts (sendManualAdminEmail), src/internal-admin/emails.controller.ts
Attack prerequisites: A valid internal-admin account with the authcore.email.send permission (already a privileged precondition) — or a compromised admin account.
Attack scenario: sendManualAdminEmail interpolates the admin-supplied message field directly into html: `<p>${message}</p>` with zero escaping; the only validation is z.string().min(1) (no length cap, no sanitization). An admin (or an attacker who has compromised an admin account) can inject arbitrary HTML/script-bearing markup directly into an email delivered to a real user's inbox — most email clients disable script execution, but HTML injection can still enable phishing-style visual spoofing, malicious links disguised as legitimate AuthCore communication, or tracking-pixel injection.
Technical evidence: email.service.ts sendManualAdminEmail(): html: `<p>${message}</p>`, text: message — no escaping function applied to either.
Current controls: The actor must already be a permissioned internal admin — this substantially narrows the practical threat model to "malicious or compromised admin," not an arbitrary attacker.
Why controls are insufficient: Defense-in-depth would still escape/sanitize admin-supplied content before HTML interpolation, since "trusted internal actor" is not the same guarantee as "input is safe to render as HTML," and it limits the blast radius if an admin account is ever compromised.
Impact: Low-Medium, gated entirely on the admin-compromise precondition; if that precondition is met, impact extends to every recipient of an admin-sent email.
Likelihood: Low (requires admin-level compromise or malicious insider).
Recommended remediation: HTML-escape message before interpolation, or render it through a proper templating engine with auto-escaping.
Verification test: Send an admin email with message containing an HTML tag; confirm it renders as literal text (not markup) in the recipient's client once remediated.
Related standards: OWASP XSS Prevention Cheat Sheet (applies to any HTML-rendering sink, including email).
```

### Finding API-04
```
Finding ID: API-04
Title: Health and Prometheus-metrics endpoints are unauthenticated and leak infrastructure signals
Severity: LOW
Confidence: High
Affected assets: Application version, database/Redis/signing-key-store connectivity status, aggregate request-volume counters
Affected components: packages/server/src/health/*, src/metrics/metrics.routes.ts (GET /prometheus specifically)
Attack prerequisites: None — publicly reachable by design intent (health checks) but with more information exposure than typically necessary.
Attack scenario: /health returns { status, database: bool, redis: bool, keys: bool, uptime, timestamp, version } to any unauthenticated caller — an attacker can fingerprint the exact deployed version (useful for targeting known vulnerabilities in that version) and confirm live backend dependency status (useful for timing attacks against a known-fragile window, e.g. right after a Redis restart). /metrics/prometheus additionally exposes aggregate http_requests_total/http_errors_total/duration counters with no auth at all — useful for an attacker profiling the application's traffic patterns or confirming whether a specific attack (e.g. a flood against a specific route) is having measurable effect.
Technical evidence: health.routes.ts (no auth middleware on the router mount); metrics.routes.ts: metricsRoute.get("/prometheus", metricsController.getPrometheusMetrics) — no authenticate call, contrasted with the sibling GET / route on the same router which does require authenticate + requireAdmin.
Current controls: No connection strings, hostnames, or stack traces are exposed — the leak is limited to version + boolean connectivity + aggregate counters, not credentials or internal topology detail.
Why controls are insufficient: Version-fingerprinting and traffic-pattern exposure are both standard reconnaissance inputs that don't need to be public; typical practice is to restrict /metrics-style endpoints to an internal network or require authentication, reserving only a minimal liveness check (no version/detail) for the public internet.
Impact: Low — primarily a reconnaissance/information-disclosure aid rather than a direct compromise path.
Likelihood: N/A (always-on exposure, not probabilistic).
Recommended remediation: Restrict /metrics/prometheus to an internal network or add authentication consistent with the sibling GET /metrics route; consider trimming the /health response body to the minimum needed for a load-balancer liveness check (status only) and moving the detailed version/connectivity breakdown behind authentication.
Verification test: N/A — direct observation of response content pre/post remediation.
Related standards: instructions.md Part 8 ("health endpoint information leakage").
```

### Finding SSRF-01
```
Finding ID: SSRF-01
Title: Webhook delivery has no request timeout, compounding the existing SSRF gap into a resource-exhaustion vector
Severity: LOW
Confidence: High
Affected assets: Server connection/resource capacity
Affected components: packages/server/src/webhooks/webhooks.service.ts (sendToWebhook)
Attack prerequisites: Same as CRYPTO-07 — ability to register a webhook subscription URL (an ordinary developer-level capability).
Attack scenario: The fetch(url, {...}) call in sendToWebhook has no AbortController/signal/timeout configured. Combined with the missing SSRF protection (CRYPTO-07), a webhook pointed at a deliberately slow or hanging internal/external endpoint would hold a connection open for an unbounded duration, repeated on each of the 3 retry attempts (with 1s/5s/15s spacing between them) — a developer (malicious or with a misbehaving receiver) can tie up server resources per triggering event with no time-based ceiling.
Technical evidence: webhooks.service.ts sendToWebhook(): const response = await fetch(url, { method: "POST", headers: {...}, body: payload }); — no timeout-related option anywhere in the call.
Current controls: MAX_RETRIES=3 bounds the number of attempts, but not the duration of any single attempt.
Why controls are insufficient: A retry-count bound doesn't help if each individual attempt can hang indefinitely.
Impact: Low-Medium — a resource-exhaustion contributor rather than a standalone severe vulnerability; more consequential in combination with a high volume of triggering events or many subscriptions pointed at slow endpoints simultaneously.
Likelihood: Medium (requires only ordinary webhook-registration access, the same precondition as CRYPTO-07).
Recommended remediation: Add an explicit timeout (AbortController with a reasonable duration, e.g. 5-10s) to the outbound fetch call, alongside CRYPTO-07's SSRF remediation.
Verification test: Register a webhook pointed at a deliberately slow-responding test endpoint; confirm the delivery attempt is aborted at the configured timeout once remediated (currently hangs until the OS/runtime's own default socket behavior intervenes, if ever).
Related standards: instructions.md Part 11 ("timeout limits" listed alongside webhook review items).
```

### Finding ABUSE-01
```
Finding ID: ABUSE-01
Title: JWKS endpoint has no rate limiting at all
Severity: MEDIUM
Confidence: High
Affected assets: Database availability (via the underlying kid lookup, per Phase 2's Finding OAUTH-13)
Affected components: packages/server/src/keys/keys.routes.ts (GET /.well-known/jwks.json)
Attack prerequisites: None — this route is intentionally public by design (JWKS must be publicly fetchable per OIDC spec), but that legitimate requirement doesn't preclude rate limiting.
Attack scenario: This route carries zero rate-limit middleware, confirmed by direct inspection of keys.routes.ts. Combined with Phase 2's Finding OAUTH-13 (unknown-kid lookups fall through to a real Postgres query with no negative caching), an attacker can flood this endpoint — or, more precisely, flood any bearer-token-verification path that triggers a kid lookup with random kid values — with no per-IP or global throttle specifically protecting this route.
Technical evidence: keys.routes.ts: keyRoutes.get("/.well-known/jwks.json", jwksController.getJwks) — no rateLimitByIp/rateLimitByUser wrapper, confirmed by direct route-file read in this phase (contrast with POST /rotate on the same router, which does carry rateLimitByIp("sensitive")).
Current controls: The underlying lookup itself is an indexed unique-key query (low cost per query), and general infrastructure-level protections (if any) are outside repository scope.
Why controls are insufficient: "Cheap per query" does not mean "cheap in aggregate" under sustained flooding; a dedicated rate limit on this specific route (even a generous one, given its legitimate public-fetch use case) would meaningfully raise the flooding bar.
Impact: Contributes to database load under a sustained flood; severity capped at MEDIUM given the underlying query cost is genuinely low per Phase 2's evidence.
Likelihood: Medium — no special access required, straightforward to attempt.
Recommended remediation: Add a generous api-tier rate limit to this route (high enough not to interfere with legitimate JWKS-fetching clients, which typically cache aggressively) and/or address the underlying negative-caching gap from Finding OAUTH-13.
Verification test: Flood the JWKS endpoint with requests; confirm throttling activates once remediated.
Related standards: instructions.md Part 9 ("JWKS abuse through random kid values").
```

STATUS: REMEDIATED (Ticket SEC-015, docs/security/SECURITY-REMEDIATION-BACKLOG.md) — implemented together with the companion Finding OAUTH-13 negative-caching fix (`OAUTH-OIDC-SECURITY-REVIEW.md`), per the ticket's own "keep them as one ticket since they're both small and target the same root cause" framing.

What changed: `keys.routes.ts`'s `GET /.well-known/jwks.json` now carries `rateLimitByIp("api")` (60 requests/60s per IP) — the most generous existing tier in this codebase, chosen deliberately per this finding's own recommended remediation ("high enough not to interfere with legitimate JWKS-fetching clients, which typically cache aggressively"). No new rate-limit tier was introduced; reusing the proven `api` tier avoided adding new rate-limiting machinery for a single route.

Tests added: `packages/server/src/keys/__tests__/jwks-rate-limit.test.ts` (2 tests) — a request within the limit reaches the real controller; a request the limiter rejects (mocked) never reaches it, asserting 429. A genuine flood-based load test against a live rate limiter (the finding's own suggested verification) was not possible in this sandboxed environment — same constraint noted throughout this engagement for anything requiring live infrastructure. Full suite: 112/112 passing.

No data migration, no schema change. This finding can be closed in full — see Finding OAUTH-13's own status note for the companion negative-caching change and its added observability metrics.
```

### Finding ABUSE-02
```
Finding ID: ABUSE-02
Title: Rate limiting is IP-only throughout, with no account-specific tier — partially, but not fully, compensated by account lockout
Severity: LOW
Confidence: High
Affected assets: User accounts subject to password-spraying across a large account list
Affected components: packages/server/src/middleware/rate-limit.middleware.ts
Attack prerequisites: Ability to distribute login attempts across many source IPs (a modest botnet or proxy pool) and target many different accounts with few attempts each.
Attack scenario: Every rate-limit tier keys on req.ip or req.user?.id — never an email/account identifier extracted from the request body for unauthenticated routes. A single-account credential-stuffing/brute-force attempt distributed across many IPs is still caught by the separate account-lockout mechanism (5 failed attempts → 30-minute lock, per AUTHENTICATION-SESSION-REVIEW.md Finding AUTH-05) since that's account-keyed, not IP-keyed — this significantly narrows the practical exposure compared to a naive "IP-only limiting" read. The residual gap is password-spraying across many different accounts (few attempts per account, many accounts, many IPs), which neither the IP-based rate limiter nor the account-lockout mechanism specifically defends against, since each individual account never crosses its own 5-attempt threshold.
Technical evidence: rate-limit.middleware.ts keyFn definitions for rateLimitByIp/rateLimitByUser — no account/email-based key anywhere; cross-referenced against user.service.ts's account-lockout logic (Phase 3 evidence) which is the actual account-level backstop.
Current controls: Account lockout (per-account) and IP-based rate limiting (per-IP) together cover most single-target scenarios; the gap is specifically the many-accounts/few-attempts-each pattern.
Why controls are insufficient: Password spraying is a well-known technique specifically designed to stay under per-account lockout thresholds by targeting breadth over depth — no distinct control exists for this pattern.
Impact: Low-Medium, standard password-spraying risk; the compensating account-lockout control meaningfully reduces the severity compared to a system with no account-level backstop at all.
Likelihood: Low-Medium, requires a distributed-source attacker and a list of target accounts (emails), both realistic but non-trivial preconditions.
Recommended remediation: Consider a global (not per-account, not per-IP) anomaly-detection signal — e.g. total failed-login rate across the whole platform within a window — to catch breadth-oriented spraying that neither existing mechanism addresses individually.
Verification test: Simulate a low-attempts-per-account, many-accounts, distributed-IP login-failure pattern; confirm no throttle currently activates (expected), then re-test once a global signal is added.
Related standards: instructions.md Part 9 ("password spraying", "distributed rate-limit bypass").
```

### Finding ABUSE-03
```
Finding ID: ABUSE-03
Title: No rate limiting on any internal-admin route, including bulk signing-key rotation
Severity: MEDIUM
Confidence: High
Affected assets: Platform-wide signing keys, all internal-admin-manageable resources
Affected components: packages/server/src/internal-admin/internal-admin.routes.ts (all ~40 routes)
Attack prerequisites: A compromised or malicious internal-admin account (already a severe precondition, named explicitly in THREAT-MODEL.md's attacker model).
Attack scenario: Every route under /internal-admin/* relies solely on authenticate + requireInternalAdmin/requirePermission — zero rateLimitByIp/rateLimitByUser calls exist anywhere in this router file. This includes POST /signing-keys/rotate-all, which per CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md's signing-key-lifecycle review can trigger platform-wide key rotation — a compromised admin session (or a buggy/malicious admin-facing automation) could invoke this repeatedly with no throttle, or similarly hammer any other bulk admin action (mass user suspension, mass session revocation) with no rate governance.
Technical evidence: internal-admin.routes.ts — full-file review confirms no rate-limit middleware anywhere in this router, contrasted with the deliberate rateLimitByIp("sensitive") applied to the self-service (non-admin) signing-key rotation route in keys.routes.ts.
Current controls: The permission-check layer (requireInternalAdmin + specific authcore.* permission) is the only gate — appropriate for authorization, but not a substitute for abuse/rate governance once that authorization is held (whether legitimately or via compromise).
Why controls are insufficient: Authorization and rate governance are separate concerns — an authorized-but-compromised or malfunctioning caller can still cause damage at unthrottled speed.
Impact: Medium — the blast radius of an already-privileged (admin) actor is inherently large; a rate limit wouldn't prevent damage but would slow/bound it and create a clearer audit signal (rate-limit-exceeded events are already logged elsewhere in the codebase).
Likelihood: Low (requires admin compromise), but the impact ceiling given no rate governance at all is high enough to warrant MEDIUM.
Recommended remediation: Add rate limiting (even a generous "sensitive" or dedicated "admin-bulk" tier) to internal-admin routes, particularly bulk/irreversible actions like signing-key rotation and mass suspension/revocation.
Verification test: Attempt rapid repeated calls to POST /internal-admin/signing-keys/rotate-all as a valid admin; confirm throttling activates once remediated.
Related standards: instructions.md Part 9 ("signing-key rotation abuse").
```

### Finding ABUSE-04
```
Finding ID: ABUSE-04
Title: No absolute cap on Application/OAuthClient creation per user or workspace
Severity: LOW
Confidence: High
Affected assets: Platform resource capacity, Application/OAuthClient tables
Affected components: packages/server/src/applications/applications.routes.ts (POST /, POST /:id/oauth-clients)
Attack prerequisites: A valid authenticated account (any tier).
Attack scenario: Application/OAuth-client creation is rate-limited at the api tier (60 requests/60s per user) but has no hard maximum count enforced anywhere in the traced code — an authenticated user can create up to 60 Applications (and, per Finding TENANT-01, potentially OAuth clients under other tenants' Applications too) per minute, indefinitely, with no plan-based or absolute ceiling found.
Technical evidence: applications.routes.ts POST / and POST /:id/oauth-clients — both gated only by rateLimitByUser("api"), no count-check against existing Application/OAuthClient totals for that user/workspace found in application.controller.ts or application.service.ts.
Current controls: The api rate-limit tier bounds the *pace* of creation, not the total count.
Why controls are insufficient: A sustained attacker (or a buggy automation) can still accumulate an unbounded number of resources over time at the rate-limited pace.
Impact: Low-Medium — primarily a resource/database-growth and potential-abuse-surface concern (e.g. spinning up many low-quality OAuth clients for phishing purposes) rather than a direct security bypass.
Likelihood: Low-Medium.
Recommended remediation: Add a per-user or per-workspace maximum Application/OAuthClient count, potentially tied to the existing plan/billing model already present in the schema.
Verification test: Attempt to create Applications past a proposed cap; confirm rejection once remediated.
Related standards: instructions.md Part 9 ("client-registration abuse").
```

### Finding LOG-01
```
Finding ID: LOG-01
Title: Multiple required security events are never emitted, creating meaningful incident-detection blind spots
Severity: MEDIUM
Confidence: High
Affected assets: Incident-response and forensic capability across several sensitive event categories
Affected components: packages/server/src/audit/audit.service.ts (missing methods/call sites), and the corresponding feature modules (users/google-auth.service.ts, github-auth.service.ts, webhooks, keys, session, middleware/admin-permission.middleware.ts, lib/encryption.service.ts)
Attack prerequisites: N/A — this is a detection-capability gap, not an attacker-triggered condition, but it directly affects how quickly several of this audit's other findings would be noticed in production.
Attack scenario: The following required event categories have no confirmed emission path anywhere in the codebase: email changed; recovery-code use/regeneration; social identity link/unlink (directly relevant to Finding SOCIAL-01 from Phase 3 — a successful exploitation of that finding would leave no audit trail); authorization-code replay (relevant to Finding OAUTH-02 from Phase 2); session creation (only revocation is logged); redirect-URI changes (silently folded into a generic "application updated" event with no metadata); API-key use; webhook secret rotation and delivery failure; signing-key creation/activation/retirement (only rotation is logged); access-control denials (403s from the admin-permission middleware); encryption/decryption failures; and suspicious cross-tenant requests (directly relevant to Finding TENANT-01 — exploitation of that finding would also leave no distinguishing audit trail).
Technical evidence: Exhaustive grep of every auditService export and every call site across packages/server/src, cross-checked against the instructions.md required-event list; see this document's §4 table for the full per-category breakdown.
Current controls: A substantial number of other event categories (login, password, MFA, passkeys, consent, tokens, sessions-revoked, rate-limits, admin actions) are correctly and consistently logged — this is a partial, not total, gap.
Why controls are insufficient: Several of the missing categories are exactly the events that would provide the earliest detection signal for this audit's own highest-severity findings (OAUTH-01, TENANT-01, SOCIAL-01) — without them, successful exploitation of those findings would be substantially harder to detect after the fact.
Impact: Reduces incident-response capability specifically around the areas this audit has identified as highest-risk; does not itself grant any unauthorized access.
Likelihood: N/A (a standing gap, not a probabilistic event).
Recommended remediation: Add audit-event emission for each missing category listed above, prioritizing social-identity-linking, cross-tenant-access-denial, and authorization-code-replay given their direct relevance to this audit's critical/high findings.
Verification test: For each remediated category, trigger the corresponding action and confirm a corresponding AuditLog row is created.
Related standards: instructions.md Part 10 (full required-event list).
```

### Finding LOG-02
```
Finding ID: LOG-02
Title: No alerting or anomaly detection — audit logging is entirely passive/pull-based
Severity: LOW
Confidence: High
Affected assets: Incident-detection latency across the whole platform
Affected components: No proactive alerting code exists anywhere in packages/server/src
Attack prerequisites: N/A.
Attack scenario: N/A — even for the security-relevant events that ARE correctly logged (rate-limit exceeded, account locked, token reuse detected), nothing pushes a notification (email, webhook, external SIEM/alerting integration) when they occur. The only consumption path is an admin manually viewing the /internal-admin/security-events feed.
Technical evidence: Repo-wide grep for alert/anomaly/impossible-travel-style logic returns zero matches.
Current controls: The underlying events are captured (a prerequisite for any future alerting), just not acted upon proactively.
Why controls are insufficient: Passive logging without alerting means detection depends entirely on an admin proactively checking a dashboard, rather than being notified of a genuine incident signal like repeated token-reuse-detected events (a strong indicator of active credential theft).
Impact: Increases the time-to-detection for active attacks already producing a logged signal.
Likelihood: N/A.
Recommended remediation: Add proactive alerting (even a simple email/webhook trigger) for the highest-signal event types already being logged: TOKEN_REUSE_DETECTED, repeated ACCOUNT_LOCKED for the same account, and RATE_LIMIT_EXCEEDED spikes.
Verification test: N/A until implemented.
Related standards: instructions.md Part 10 ("alerting", "anomaly detection").
```

### Finding LOG-05
```
Finding ID: LOG-05
Title: AuditLog rows are mutated (foreign-key nulling) on Application/OAuthClient deletion rather than being fully immutable
Severity: LOW
Confidence: High
Affected assets: Historical audit-log integrity for deleted Applications/OAuth Clients
Affected components: packages/server/src/applications/application.repository.ts, src/clients/client.repository.ts
Attack prerequisites: N/A — occurs automatically on legitimate Application/Client deletion, not attacker-triggered.
Attack scenario: When an Application or OAuth Client is deleted, application.repository.ts and client.repository.ts run prisma.auditLog.updateMany({ where: { applicationId/oauthClientId: id }, data: { applicationId/oauthClientId: null } }) — a deliberate foreign-key-nulling pattern to avoid a cascade-delete of historical audit rows (preserving action/status/metadata content). This is a reasonable design intent (keep the log entry, just detach the now-invalid FK), but it does mean AuditLog is not a strictly append-only/immutable table at the application-code level — a future bug or malicious code change could extend this update path to alter more than just the FK.
Technical evidence: application.repository.ts and client.repository.ts updateMany calls against auditLog, confirmed as the only UPDATE operations against this table anywhere in application code (no DELETE operations found against AuditLog anywhere).
Current controls: The mutation is narrowly scoped (only the FK fields) and only triggered by the legitimate deletion flow, not by arbitrary code paths.
Why controls are insufficient: "Narrowly scoped today" doesn't guarantee the code path stays narrow; a genuinely append-only design (e.g. a separate table for FK cleanup markers, or accepting orphaned/dangling FK references rather than nulling them) would remove this class of risk entirely.
Impact: Low — the current implementation doesn't alter evidentiary content, only a reference field, but it establishes that AuditLog is technically mutable, which weakens any future claim of strict tamper-evidence for this table.
Likelihood: N/A (this describes existing, intentional behavior, not an attack).
Recommended remediation: Consider whether nulling the FK is necessary at all (a dangling/orphaned FK to a deleted row, with the ID preserved as an opaque string, may be acceptable and would keep the table strictly append-only), or move to a genuinely immutable audit-log storage pattern if strict tamper-evidence becomes a requirement (e.g. for compliance).
Verification test: N/A — design consideration, not a bug fix.
Related standards: instructions.md Part 10 ("append-only or tamper-evident storage").
```

### Finding INFRA-01
```
Finding ID: INFRA-01
Title: Production database connections explicitly disable TLS certificate verification
Severity: MEDIUM
Confidence: High
Affected assets: All data in transit between packages/server and its Postgres database
Affected components: packages/server/src/lib/prisma.ts (resolveConnectionString)
Attack prerequisites: Network position between the application server and the database (e.g. a compromised network segment, a misconfigured cloud VPC, or an attacker on a shared/adjacent network path).
Attack scenario: resolveConnectionString() explicitly sets sslmode=no-verify on the database connection string in production, which maps to { rejectUnauthorized: false } in the underlying pg driver — TLS encryption is used, but the certificate presented by the database server is never validated against a trusted CA. A network-positioned attacker could present a self-signed or otherwise invalid certificate and perform a man-in-the-middle attack against the database connection, intercepting or tampering with every query and result, including plaintext-in-transit password hashes, session tokens, and (per CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md) partially-decrypted-in-application-memory data before it's ever written back.
Technical evidence: prisma.ts's inline comment documents this as a deliberate choice made because "the DB's cert chain is self-signed" — i.e., a workaround for an operational certificate-management gap rather than an oversight.
Current controls: TLS is at least used (not a fully plaintext connection), which does provide protection against passive eavesdropping by a non-network-positioned attacker, just not against active MITM by a network-positioned one.
Why controls are insufficient: Disabling certificate verification specifically to work around a self-signed certificate defeats the primary security property TLS certificate validation is meant to provide — the correct fix is to properly provision and trust the database's certificate (e.g. via a CA bundle configured in the connection string), not to disable verification.
Impact: A network-positioned attacker between the application and database could intercept/tamper with all database traffic — a severe outcome if such positioning is achievable in the actual production network topology (which is UNVERIFIED from the repository alone, per Phase 1's infrastructure-topology gap).
Likelihood: Depends entirely on the actual production network topology (UNVERIFIED) — if the database is only reachable over a private, already-trusted network path (e.g. a VPC with no external routing), practical exploitability is low; if the connection ever traverses a less-trusted path, it is significant.
Recommended remediation: Provision a proper CA-signed certificate for the database (or configure the application to trust the specific self-signed CA via an explicit CA bundle) and use sslmode=verify-full instead of no-verify.
Verification test: Attempt a MITM against the database connection in a test environment with a certificate not signed by the expected CA; confirm the connection is rejected once remediated (currently it would succeed).
Related standards: instructions.md Part 12 ("database TLS"); OWASP ASVS 5 V9 (Communications).
```

### Finding INFRA-02
```
Finding ID: INFRA-02
Title: Redis authentication is optional and TLS is conditionally enabled only by NODE_ENV
Severity: LOW
Confidence: High
Affected assets: Rate-limit state, OAuth transaction state, token blacklist, passkey/security-step challenges — everything stored in Redis
Affected components: packages/server/src/lib/redis.ts
Attack prerequisites: Network access to the Redis instance, and (for the auth gap specifically) a deployment where REDIS_PASSWORD was never set.
Attack scenario: REDIS_PASSWORD is z.string().optional() in the env schema — if unset, the ioredis client connects with no password at all. TLS is gated purely on process.env.NODE_ENV === "production" (an empty {} options object, no CA-pinning shown) rather than a dedicated, independently-verified flag — a misconfigured NODE_ENV (e.g. accidentally left as "development" in a production-like environment) would silently disable both the TLS expectation's activation condition and leave the Redis connection potentially open to unauthenticated access if the password also wasn't set.
Technical evidence: redis.ts client construction: password: env.REDIS_PASSWORD || undefined, tls: process.env.NODE_ENV === "production" ? {} : undefined.
Current controls: The password IS supported and presumably set in real production deployments (UNVERIFIED, operational) — this finding is about the code-level absence of a hard requirement, not a confirmed live misconfiguration.
Why controls are insufficient: Making authentication optional at the schema level means a misconfiguration (missing env var) fails silently into an insecure state rather than failing loudly (refusing to start).
Impact: If REDIS_PASSWORD is ever unset in a reachable-network deployment, this grants direct read/write access to rate-limit counters, OAuth transaction state, and the token blacklist — bypassing rate limits and potentially manipulating in-flight OAuth transactions (per THREAT-MODEL.md's "Redis compromise" attacker entry).
Likelihood: Low if operational discipline ensures REDIS_PASSWORD is always set (UNVERIFIED either way from the repo).
Recommended remediation: Make REDIS_PASSWORD required (not optional) in the env schema for any non-development environment, and gate TLS on an explicit dedicated flag rather than solely NODE_ENV.
Verification test: Attempt to start the application in a production-like configuration with REDIS_PASSWORD unset; confirm it now fails to start once remediated (currently it would start successfully with an unauthenticated Redis connection).
Related standards: instructions.md Part 12 ("Redis TLS and authentication").
```

### Finding INFRA-06
```
Finding ID: INFRA-06
Title: No CI/CD pipeline exists at all, meaning no automated testing, SAST, dependency scanning, or secret scanning can be running
Severity: MEDIUM
Confidence: High
Affected assets: Every finding in this entire audit — the absence of CI is the root cause of "zero automated tests exist" repeated in every prior-phase document
Affected components: Repository-wide — no .github/workflows directory exists, confirmed repeatedly across all four phases of this audit.
Attack prerequisites: N/A — this is a process/tooling gap, not a directly exploitable vulnerability, but it's the structural reason none of this audit's ~78 findings to date have any automated regression coverage and why several (e.g. the recurring TOCTOU pattern across three different modules) went unnoticed despite being a repeated implementation mistake.
Attack scenario: N/A. With no CI pipeline, there is no automated place for unit/integration tests to run (moot anyway, since none exist), no SAST tooling scanning every commit for the exact patterns this audit found manually (missing ownership checks, non-atomic consumption, plaintext secret storage), no dependency-vulnerability scanning that would have flagged speakeasy's unmaintained status automatically, no secret-scanning that would catch a future accidental commit of a real .env file, and no branch-protection/required-review enforcement that can be verified from the repository (no workflow config exists to require it, though branch protection can also be configured purely at the GitHub-repository-settings level, invisible to repo content — that specific possibility is UNVERIFIED, not ruled out).
Technical evidence: find . -path '*/node_modules/*' -prune -o -iname "jest.config*" -print -o -iname "vitest.config*" -print returns nothing (repeated across all four phases); no .github/workflows directory exists anywhere in the repository tree.
Current controls: None discoverable from the repository.
Why controls are insufficient: N/A — the control is entirely absent.
Impact: This is the structural precondition that makes every other finding in this audit harder to have caught earlier and harder to prevent from regressing once fixed.
Likelihood: N/A (a standing gap, not a probabilistic event).
Recommended remediation: Stand up a CI pipeline (GitHub Actions or equivalent) running, at minimum: the eventual test suite once one exists, a SAST tool, dependency-vulnerability scanning (e.g. npm audit / Dependabot / Snyk), and secret scanning (e.g. gitleaks or GitHub's native secret scanning) on every push/PR, plus branch-protection rules requiring these checks and at least one review before merge to main.
Verification test: N/A until implemented — presence of a passing required CI check on a subsequent PR would be the verification.
Related standards: instructions.md Part 12/13 (CI permissions, protected branches, required reviews, SAST/DAST/dependency scanning all explicitly listed as review items).
```

### Finding PRIV-01
```
Finding ID: PRIV-01
Title: No self-service account-deletion path exists for end users
Severity: MEDIUM
Confidence: High
Affected assets: Every end user's right to delete their own data
Affected components: packages/server/src/users/users.routes.ts (absence), contrasted with internal-admin/users.service.ts's admin-only soft-delete
Attack prerequisites: N/A — this is a privacy-rights gap, not a security vulnerability with an attacker.
Attack scenario: N/A. A full read of every route under /users/* confirms the only self-service mutations available under /me are profile update, password change, MFA setup/enable/disable, and per-client consent revocation (which only revokes one OAuth consent grant, not the account itself). The only account-deletion capability found anywhere in the codebase is internal-admin/users.service.ts's soft-delete (isActive:false + email rewritten to a deleted_... placeholder), which requires AuthCore staff to perform on the user's behalf — there is no path for a user to delete their own account without contacting support.
Technical evidence: Full route enumeration of users.routes.ts (already produced for MULTI-TENANCY-AUTHORIZATION-REVIEW.md §2) contains no DELETE /me or equivalent; internal-admin/users.service.ts's delete() method is the only deletion code path in the codebase and is admin-gated.
Current controls: None for self-service; the admin path exists and does work, just requires human intervention.
Why controls are insufficient: Regulatory frameworks (GDPR Article 17 "right to erasure," CCPA, and similar) generally expect a reasonably accessible self-service or lightweight-request mechanism, not a mandatory support-ticket-only process, particularly for a platform whose core product is identity/account management.
Impact: Medium — not itself a security exploit, but a real compliance/product gap for any deployment subject to data-protection regulation.
Likelihood: N/A (a standing gap).
Recommended remediation: Add a self-service account-deletion endpoint (with appropriate re-authentication/confirmation step-up, consistent with this audit's other "sensitive action requires recent auth" findings), even if it internally reuses the existing soft-delete implementation.
Verification test: N/A until implemented.
Related standards: GDPR Article 17; CCPA; instructions.md Part 15 (privacy — "deletion").
```

### Finding PRIV-02
```
Finding ID: PRIV-02
Title: No self-service data-export path exists for end users
Severity: MEDIUM
Confidence: High
Affected assets: Every end user's right to access/port their own data
Affected components: Repository-wide — no export endpoint found anywhere
Attack prerequisites: N/A.
Attack scenario: N/A. A repo-wide search for export-related functionality found no GDPR-style "export my data" endpoint anywhere in packages/server/src.
Technical evidence: Exhaustive grep for export/gdpr/"export my data"-style terms across packages/server/src returns no matches.
Current controls: None found.
Why controls are insufficient: N/A — the control is entirely absent.
Impact: Medium — same regulatory-compliance category as PRIV-01 (GDPR Article 20 "right to data portability" and equivalent access rights).
Likelihood: N/A.
Recommended remediation: Add a self-service data-export endpoint returning the user's own profile, session list (metadata only), consent history, and linked-identity information in a structured, portable format.
Verification test: N/A until implemented.
Related standards: GDPR Article 15/20; instructions.md Part 15 (privacy — "export").
```

### Finding PRIV-03
```
Finding ID: PRIV-03
Title: IP addresses and user-agent strings persist indefinitely with no retention/expiry mechanism
Severity: LOW
Confidence: High
Affected assets: ipAddress/userAgent fields on UserSession, AuthorizationCode, RefreshToken, AuditLog, AdminAuditLog
Affected components: No retention/cleanup job exists anywhere in packages/server/src for these fields
Attack prerequisites: N/A — a data-minimization gap, most relevant in combination with a future database-read compromise (per THREAT-MODEL.md's attacker model), where a longer retention window directly increases the volume of exposed personal data.
Attack scenario: N/A. The only scheduled cleanup job in the codebase (client-retention.job.ts) purges deactivated Applications, unrelated to this data category. Rows carrying ipAddress/userAgent are only ever marked revokedAt/expiresAt for their own validity purposes (session/token expiry) — the PII fields themselves are never separately purged even after the parent record becomes functionally inert, and AuditLog rows are never expired at all.
Technical evidence: Confirmed absence of any TTL/cron/retention job touching these fields, cross-referenced against the one retention job that does exist (a different table entirely).
Current controls: None specific to this data category.
Why controls are insufficient: Indefinite retention of location/device-fingerprinting-adjacent data beyond its operational necessity window is a data-minimization gap under most privacy frameworks, independent of whether any breach ever occurs.
Impact: Low standalone; increases the severity ceiling of any future database-read compromise by extending how much historical IP/device data would be exposed.
Likelihood: N/A (a standing retention-policy gap, not a probabilistic event).
Recommended remediation: Define and implement a retention window for ipAddress/userAgent (and/or full-row) data on expired/revoked sessions and tokens, and a reasonable retention period for AuditLog rows consistent with whatever compliance/operational requirements apply.
Verification test: N/A until implemented — confirm old rows/fields are purged past the defined window.
Related standards: GDPR Article 5(1)(e) (storage limitation); instructions.md Part 15 ("retention").
```

### Finding RESIL-01
```
Finding ID: RESIL-01
Title: Rate limiter fails closed (blocks all requests) on Redis connectivity failure
Severity: INFORMATIONAL
Confidence: High
Affected assets: Application availability during a Redis outage
Affected components: packages/server/src/middleware/rate-limit.middleware.ts
Attack prerequisites: N/A — this is a resilience/availability characteristic, documented per instructions.md Part 14's requirement to classify failure-mode behavior, not a vulnerability.
Attack scenario: N/A. The middleware's bare catch block treats any error from limiter.consume() — including a Redis connectivity failure, not just a legitimate rate-limit rejection — as a 429 block. During a Redis outage, every request to every rate-limited route (which is most of the application's write-path routes) would be rejected.
Technical evidence: rate-limit.middleware.ts's catch block, confirmed untyped/bare, catching both rejection types identically.
Current controls: This is arguably the safer default from a pure-security standpoint (fail-closed rather than fail-open, which would silently disable all rate limiting during an outage) — the tradeoff is availability, not security.
Why controls are insufficient: N/A — flagged as a documented characteristic per the instructions' explicit requirement to classify this, not as a defect to fix. Whether fail-closed or fail-open is preferable here is a genuine product/ops tradeoff decision, not a clear-cut bug.
Impact: A Redis outage would cause a full application outage (via rate-limiting rejecting everything) rather than a partial degradation (rate limiting silently disabled but the app otherwise functional) — worth an explicit operational decision rather than an implicit default.
Likelihood: Tied to Redis's own availability, which this audit cannot assess from the repository.
Recommended remediation: Make this an explicit, documented product decision — if fail-open is preferred for availability (accepting the rate-limiting gap during an outage), the catch block should distinguish rate-limit rejections from infrastructure errors and handle them differently.
Verification test: Simulate a Redis outage in a test environment; confirm the current fail-closed behavior, and re-test after any deliberate change.
Related standards: instructions.md Part 14 ("Redis outage behavior... fail closed; fail open").
```
