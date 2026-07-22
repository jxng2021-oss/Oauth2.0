# AuthCore OAuth 2.0 / OIDC Security Review — Phase 2

> Companion to `SECURITY-AUDIT.md` (Phase 1) and `THREAT-MODEL.md`. This document covers the authorization endpoint, authorization codes, token endpoint, access/ID/refresh tokens, revocation, discovery, and JWKS. Session/SSO/logout/cookie material lives in `AUTHENTICATION-SESSION-REVIEW.md`. Every control below was traced to source; where the full path could not be confirmed it is marked **UNVERIFIED**. No fixes were applied — this is a review-only pass.
>
> **Baseline fact affecting every "Test evidence" column in this document and the control matrix: the repository contains zero test files and no test runner configuration in any workspace** (`find . -iname "*.test.ts" -o -iname "*.spec.ts"` returns nothing repo-wide; no `jest.config.*`/`vitest.config.*`; no workspace `package.json` defines a real `test` script). Every claim below was verified by static code trace only, never by running a test.

---

## 1. Authorization Endpoint

Primary files: `src/oauth/oauth.routes.ts`, `src/oauth/controllers/authorize.controller.ts`, `src/oauth/validators/authorize.validator.ts`, `src/clients/client.service.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Exact redirect_uri matching | **VERIFIED** | `client.service.ts` `validateRedirectUri()`: `registered.includes(redirectUri)` — literal array-membership string equality against `RedirectUri` rows, no normalization/prefix/wildcard logic. |
| 2 | Resistance to encoding/Unicode/userinfo/fragment bypass | **VERIFIED** | Because matching is literal string equality (not parse-then-compare), encoded/Unicode/userinfo-syntax variants simply fail to match a registered string rather than being "resolved" into a false positive. |
| 3 | Redirect URI registration-time scheme/host restriction | **MISSING** | `client.service.ts` `validateRedirectUris()` only checks `new URL(uri)` doesn't throw — no scheme allowlist, no restriction on what a client owner can register. Not an authorize-time bypass, but means registration itself is unrestricted. |
| 4 | Native-app loopback / custom-scheme special handling (RFC 8252) | **MISSING** | No special-casing of `127.0.0.1`/`localhost`/custom schemes anywhere in `client.service.ts` or `authorize.validator.ts`; loopback URIs are ordinary exact-match registered strings. |
| 5 | Client + Application enabled/active check before code issuance | **VERIFIED** | `authorize.validator.ts`: `if (!client || !client.enabled || !client.application.isActive) throw 401 invalid_client`. Repeated at token endpoint for public clients. |
| 6 | `response_type` restricted to `code` | **VERIFIED** | `authorize.validator.ts`: `if (response_type !== "code") throw unsupported_response_type`. |
| 7 | Per-client allowed response types (`OAuthClient.responseTypes`) enforced | **DECLARED_NOT_ENFORCED** | Schema column exists (`schema.prisma`, `OAuthClient.responseTypes`) but is never read in `authorize.validator.ts`. Harmless today only because `code` is the sole implemented value. |
| 8 | PKCE required | **VERIFIED**, unconditional for all client types | `authorize.validator.ts` requires `code_challenge`/`code_challenge_method` for every request regardless of client type — stricter than "public clients only," which is a safe direction. |
| 9 | `plain` PKCE rejected, only `S256` accepted | **VERIFIED**, enforced twice | `authorize.validator.ts`: `if (code_challenge_method !== "S256") throw`. Re-checked again at redemption in `authorization-code.service.ts` `verifyPkce()`. |
| 10 | `OAuthClient.pkceRequired` field | **DECLARED_NOT_ENFORCED (dead field)** | Written at client creation, never read in the authorize/token path. Harmless given #8, but a schema/code mismatch worth cleaning up. |
| 11 | `state` handling | **WEAK** | Stored inside the Redis `oauth:session:{sessionId}` blob and echoed back verbatim; integrity relies entirely on `sessionId` (a `crypto.randomUUID()`) being unguessable and single-use, not on any independent signature over `state` itself. |
| 12 | `nonce` required/validated for OIDC | **VERIFIED — but over-strict**, required for every request | `authorize.validator.ts` requires `nonce` unconditionally, not gated on `openid` scope. Stored on the `AuthorizationCode` row and threaded through to ID-token issuance. |
| 13 | Duplicate/array-valued query parameters (`client_id`, `redirect_uri` twice) | **WEAK / UNVERIFIED runtime behavior** | No `Array.isArray` guard before casting `client_id as string`; Express's default `qs` parser turns a duplicated param into an array, which would most likely throw downstream at the Prisma layer (500), not silently coerce — not confirmed by execution. |
| 14 | Scope allowlisting | **VERIFIED**, global allowlist only | `authorize.validator.ts`: `SUPPORTED_SCOPES` filter rejects unknown scopes with `invalid_scope`. |
| 15 | Per-client allowed-scopes (`OAuthClient.allowedScopes`) enforced at `/authorize` | **DECLARED_NOT_ENFORCED** | Field exists on the model but is never read in `authorize.validator.ts` — any client may request any globally-supported scope, not just its own registered subset, at the authorize step. (It is read later at token-refresh time per `token.service.ts`, see §4.) |
| 16 | Consent binding to the specific transaction | **PARTIAL** | `UserConsent` is keyed `userId_applicationId` and is a durable, app-wide grant with no `redirectUri`/`codeChallenge`/session identifier attached — a stale consent from one client under an Application silently covers a new transaction to a *different* client under the same Application. Code issuance itself still re-derives `redirectUri`/`codeChallenge`/`clientId` from the live Redis session, so this does not directly leak a mismatched redirect — but it means per-client consent granularity does not exist; consent is Application-wide. |
| 17 | Authorization-session TTL | **VERIFIED** | `SESSION_TTL = 600s` (10 min) Redis TTL on `oauth:session:{sessionId}`. |
| 18 | Session single-use | **VERIFIED** | Session deleted immediately after code issuance or denial; a replayed `session_id` on `/consent`/`/deny` after either path returns `invalid_request` (session not found). |
| 19 | Denial path cannot issue a code | **VERIFIED** | `deny()` handler builds an `access_denied` redirect and deletes the session; no call into `generateCode` exists in that function. |
| 20 | Login/consent/deny CSRF protection | **REMEDIATED — Ticket SEC-006 / Finding OAUTH-01, see below** | `/oauth/callback`, `/oauth/consent`, `/oauth/deny` now require `authenticate`; the acting user is derived from `req.user!.id`, never from the request body. |
| 21 | Clickjacking protection on hosted login/consent | **UNVERIFIED** — not traced in this pass (helmet is present as a dependency per Phase 1; specific `frame-ancestors`/`X-Frame-Options` configuration on these routes not confirmed here) — recommend closing in Part 8 (API/web security) follow-up. |
| 22 | Safe error redirects (no open redirect via error path) | **VERIFIED** | Pre-validation errors (bad `client_id`/`redirect_uri`/scope) render an error page, never redirect to an unvalidated `redirect_uri`. Post-consent errors redirect only to a `redirectUri` that was already whitelist-validated at `/authorize` time. |
| 23 | Sensitive-value referrer leakage | **UNVERIFIED** — no `Referrer-Policy` header configuration was traced in this pass. |

### Notable non-checklist observation
~~`authorize.validator.ts` contains an unconditional `console.log(query)` that writes every authorize request's full query string (`client_id`, `redirect_uri`, `code_challenge`, `state`, `nonce`) to server logs on every request.~~ **REMEDIATED via Ticket SEC-016** — the line was removed outright. See Finding OAUTH-14's status note.

## 2. Authorization Codes

Primary file: `src/oauth/services/authorization-code.service.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 24 | CSPRNG generation, sufficient entropy | **VERIFIED** | `crypto.randomBytes(32).toString("hex")` — 256 bits. |
| 25 | Hashed storage | **VERIFIED** | `codeHash = sha256(rawCode)`; only the hash is persisted to Postgres. Raw code is never written to the DB; it does appear transiently in the JSON response to the first-party accounts app and in the final redirect URL — both are inherent/expected in the authorization-code grant, not a storage defect. |
| 26 | Expiry | **VERIFIED** | `CODE_TTL = 600s`, stored as `expiresAt`, checked with a plain date comparison at redemption. |
| 27 | Single-use, atomic consumption | **VERIFIED — Finding OAUTH-02 remediated via Ticket SEC-007** | `consumeCode()` now uses a conditional `updateMany({ where: { codeHash, used: false } })`; `count === 0` is the sole "already used" signal, closing the prior TOCTOU window. 5 unit tests passing; migration to add the new `AUTH_CODE_REPLAY` audit-event enum value not yet applied to a live database. |
| 28 | Binding at creation | **VERIFIED** | `oauthClientId`, `userId`, `redirectUri`, `scope`, `codeChallenge`, `codeChallengeMethod`, `nonce`, `correlationId` (session id), `ipAddress`, `userAgent`, `expiresAt` are all set at creation. |
| 29 | Binding re-verified at redemption | **VERIFIED for client/redirect/PKCE; NOT re-validated for scope/nonce (expected — those are outputs, not inputs)** | `consumeCode()` re-checks `oauthClientId`, `redirectUri`, and PKCE. |
| 30 | Replay-attempt security logging | **MISSING** | A used/expired code throws a generic `invalid_grant` error; no distinct `auditService` call (e.g. `logAuthCodeReplay`) exists, unlike the deliberate `logAuthCodeGenerated` call on success. A replayed code — a strong signal of a leaked/intercepted code — is indistinguishable in the audit trail from an ordinary malformed request. |
| 31 | Postgres/Redis consistency | **VERIFIED — single source of truth, no cross-store desync** | The pending pre-consent session lives only in Redis (deleted on code issuance); the code itself lives only in Postgres. There is no duplicated "used" state across both stores — the only consistency risk is the intra-Postgres TOCTOU in #27. |

## 3. Token Endpoint

Primary files: `src/oauth/controllers/token.controller.ts`, `src/oauth/validators/token.validator.ts`, `src/clients/client.service.ts`, `src/token/token.service.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 32 | Client authentication method enforced per `tokenEndpointAuthMethod` | **VERIFIED — Finding OAUTH-05 remediated via Ticket SEC-008** | Shared `authenticateClient()` helper in `token.controller.ts` reads and enforces `tokenEndpointAuthMethod` before any secret is considered; also closed a real gap where a `PUBLIC` client presenting a secret had that value silently never verified. 6 tests passing; `CLIENT_AUTH_METHOD_MISMATCH` audit-event migration not yet applied to a live database. |
| 33 | HTTP Basic client auth (RFC 6749 §2.3.1) | **MISSING — intentionally not built by Ticket SEC-008 (out of scope: "do not change the underlying secret-verification logic")** | Only `body.client_secret` is read; no `Authorization: Basic` parsing exists anywhere in `token.controller.ts`/`token.validator.ts`. Confidential-client registration default corrected from `CLIENT_SECRET_BASIC` to `CLIENT_SECRET_POST` to accurately reflect this (see Finding OAUTH-05's status note). |
| 34 | Duplicate-credential rejection (Basic + body both present) | **N/A** | Not applicable — Basic auth isn't implemented at all (#33), so there's no second source to conflict with. |
| 35 | grant_type allowlist | **VERIFIED** | Only `authorization_code` and `refresh_token`; anything else → `unsupported_grant_type`. No `password`/`implicit` grant found anywhere under `src/oauth`. |
| 36 | redirect_uri re-validated at token exchange | **VERIFIED** | Strict equality against the value stored with the code. |
| 37 | PKCE verifier validated | **VERIFIED** | `sha256(code_verifier)` base64url-compared against stored `code_challenge`; `plain` explicitly rejected. |
| 38 | Rate limiting | **VERIFIED** | `/oauth/token` uses the `"auth"` tier: 10 req/60s per IP, 60s block. |
| 39 | `Cache-Control: no-store` on token responses | **VERIFIED — Finding OAUTH-08 remediated via Ticket SEC-012** | `token.controller.ts::issueToken` sets `Cache-Control: no-store` + `Pragma: no-cache` before any possible throw, covering both success and error responses. 2 tests passing. |
| 40 | Secrets/tokens never logged | **WEAK** | No actual secret/token value found logged; but unconditional `console.log('Converted to KeyObject successfully' / 'Failed to convert...')` statements execute on every token issuance in production (`token.service.ts`) — noise, not a leak, but should go through a leveled logger. |
| 41 | Application/Client enabled checked at issuance | **VERIFIED** | Same `enabled && application.isActive` check as `/authorize`, duplicated in `token.controller.ts`. |
| 42 | User account-state checked at issuance | **PARTIAL** | Token controller only checks `if (!user)`; no suspension/lock check inside the token-issuance path itself (suspension is enforced at login, see `AUTHENTICATION-SESSION-REVIEW.md`). |
| 43 | Session-state checked at issuance | **MISSING** | No `UserSession` enabled/revoked check anywhere in the authorization_code or refresh_token issuance path. |

## 4. Access Tokens (JWTs)

Primary file: `src/token/token.service.ts`, `src/keys/key.service.ts`, `src/keys/key.repository.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 44 | Standard claims (`iss`, `aud`, `sub`, `exp`, `iat`) | **VERIFIED — Finding OAUTH-06 remediated via Ticket SEC-009** | `TokenPayload` now carries `sub`, `aud` (= public `clientId`), `iss` (`env.AUTH_SERVER_URL`), `clientId` (kept, additive — still read by the #51 cross-client `kid` check), `scope`, `role`, `jti`, plus `iat`/`exp`. 2 tests passing. |
| 45 | `nbf` | **MISSING** | Not present on either token type. |
| 46 | Algorithm hardcoded, not attacker-influenceable | **VERIFIED** | `jwt.sign(payload, privateKey, { algorithm: "RS256", ... })` — literal string, no request input reaches it. |
| 47 | Algorithm allowlist on verification, `alg: none` rejected | **VERIFIED** | `jwt.verify(token, publicKey, { algorithms: ["RS256"] })` — explicit allowlist via `jsonwebtoken`. |
| 48 | HMAC/asymmetric key-confusion resistance | **VERIFIED** | Same allowlist as #47 prevents an attacker from forcing HS256 verification against the public key string. |
| 49 | `kid` handled safely (DB/cache lookup only, never a URL) | **VERIFIED** | `getKeyByKid()` resolves via Redis cache then Postgres `findFirst({ where: { kid, expiresAt: { gt: now } } })` — `kid` is a lookup key, never dereferenced as a URL. |
| 50 | `jku`/`x5u`/embedded JWK header support | **VERIFIED absent (correct)** | No code reads these headers anywhere in the token/key modules. |
| 51 | Cross-client `kid` binding | **VERIFIED, defense in depth** | After key lookup, `if (key.clientId !== payload.clientId) throw` — an explicit second check beyond signature validity. |
| 52 | Token size bounded | **WEAK, no explicit guard** | Scopes are embedded as a raw string with no length cap in the signing code; practical risk is currently low given a small fixed 8-scope catalog, but there's no structural limit. |
| 53 | Disabled/retired key rejected at verification | **VERIFIED — Finding OAUTH-09 remediated via Ticket SEC-019** | `findValidForVerification()` now also filters `isRevoked: false`; a new `POST /internal-admin/signing-keys/:kid/revoke` action (dedicated `authcore.signing_keys.revoke` permission, audit-logged) provides immediate hard revocation independent of the routine rotation grace period. 7 tests passing; schema migration/seed re-run not yet applied to a live database. |
| 54 | PII minimization in access-token claims | **UNVERIFIED** — `role` and `scope` are embedded; no email/name/PII fields observed in `TokenPayload`, but the field list traced (`sub`, `clientId`, `scope`, `role`, `jti`) is not exhaustive of every code path — recommend confirming in a follow-up pass. |
| 55 | Bearer-token theft handled (short lifetime / revocation) | **PARTIAL** | Access tokens are short-lived (15 min, see §Session review) and a blacklist (`TokenBlacklist`) exists and is checked in `verifyAccessToken` — but see §6 for inconsistent blacklist usage on the refresh path. No sender-constraining (DPoP/mTLS) exists, consistent with `instructions.md` treating those as future controls. |

## 5. ID Tokens

| # | Control | Status | Evidence |
|---|---|---|---|
| 56 | Issued only when `openid` scope requested | **VERIFIED — Finding OAUTH-07 remediated via Ticket SEC-011** | `IssueTokenSet` now gates ID-token minting on `scope.includes("openid")`; `id_token` is genuinely absent from the response otherwise. 3 tests passing. |
| 57 | `aud` | **VERIFIED** | Set to `params.publicClientId`. |
| 58 | `azp` | **MISSING** | Not present in `IdTokenPayload` or the build code. |
| 59 | `nonce` | **VERIFIED** | Optional field, populated from the authorization code's stored `nonce`. |
| 60 | `auth_time`, `amr`, `acr` | **MISSING** | None of these three claims exist anywhere in the ID-token payload interface or build code. |
| 61 | `at_hash`/`c_hash` | **MISSING** | No occurrence anywhere in `src`. Per OIDC Core these are only strictly required for implicit/hybrid response types, which this server doesn't implement (§3, item 35) — so this is a minimization gap rather than a confirmed spec violation, but it does mean an RP holding an ID token has no cryptographic way to confirm it was issued alongside the specific access token it received in the same response. |
| 62 | ID token never accepted as an API access token | **WEAK, implicit-only safeguard** | `verifyAccessToken` performs no `token_use`/`typ` claim check to discriminate token type; both token kinds are signed by the same key/algorithm/`kid` space. The only current protection is that downstream code reads fields (`clientId`, `scope`, `role`) that don't exist on an `IdTokenPayload`, so an ID token would likely fail *incidentally* on a `payload.clientId` mismatch, not by deliberate type validation. Fragile — flagged for Phase 3/4 hardening even though no exploit path was confirmed. |
| 63 | Claim consistency with UserInfo | **UNVERIFIED** — userinfo controller was read for auth requirements but claim-shape parity with ID tokens was not diffed line-by-line in this pass. |

## 6. Refresh Tokens

| # | Control | Status | Evidence |
|---|---|---|---|
| 64 | CSPRNG generation, entropy | **VERIFIED** | `crypto.randomBytes(64).toString("hex")` — 512 bits, opaque (not a JWT). |
| 65 | Hashed persistence | **VERIFIED** (per Phase 1 schema evidence: `RefreshToken.tokenHash`). |
| 66 | Binding: user, Application, client, session, scope, family | **PARTIAL** | Schema carries `oauthClientId`, `userId`, `family`, `ipAddress`, `userAgent`, `expiresAt`, `revokedAt` — but **no `scope` column**; scope is *re-derived* at rotation time from the client's current `allowedScopes` rather than the originally-consented scope set, meaning a scope reduction on the client config retroactively changes what a rotated refresh token can mint, and a scope *expansion* would silently grant a previously-unconsented scope to an already-issued refresh token on its next rotation. |
| 67 | Rotation enforced | **VERIFIED for the default path; opt-out exists — see #70** | |
| 68 | Atomic invalidation of old token + issuance of new | **PARTIAL — see Finding OAUTH-04** | The cookie-based silent-refresh path (`rotateCookieRefreshToken`) is wrapped in `prisma.$transaction` plus a Redis lock and grace-period cache for concurrent-request safety. The JSON/API grant path (`rotateRefreshToken`, used by `/oauth/token`) is **not** transactional — revoke-old and issue-new are two separate round-trips. |
| 69 | Replay detection revokes/quarantines the family | **VERIFIED, and unusually thorough on the cookie path** | Both paths detect reuse via `stored.revokedAt` and call `revokeFamilyTokens(family)`. The cookie path additionally revokes **all AccessTokens for that userId** (not scoped to the specific client) and logs via `auditService.logTokenReuseDetected` — broader blast radius than the family-scoped refresh revocation, an internal inconsistency worth noting but not a weakness in itself. |
| 70 | Per-client rotation opt-out | **ADMIN-GATED (SEC-040) — see Finding OAUTH-03** | `OAuthClient.refreshRotationEnabled = false` still permanently disables reuse detection for that client once set, but is no longer client-owner self-service — only reachable via an internal-admin action requiring a justification and always audit-logged. |
| 71 | Absolute lifetime distinct from idle timeout | **MISSING** | Only one `expiresAt` field exists; every successful rotation resets it to `now + refreshExpiresIn`, so a continuously-used token can live indefinitely with no hard ceiling. |
| 72 | Logout/password-reset/suspension revoke refresh tokens | **VERIFIED for logout of the initiating app; UNVERIFIED/MISSING for password-reset and suspension** | Logout explicitly calls `tokenService.revokeToken(refresh_token, "REFRESH")`. Password-reset (`AUTHENTICATION-SESSION-REVIEW.md` §Password Reset) does **not** touch `RefreshToken`/`UserSession` at all. Admin `suspend()` only flips `User.isActive`; no automatic token/session revocation is triggered (a separate, non-automatic `revokeSessions` admin action exists but must be invoked deliberately). |
| 73 | `offline_access` gates refresh-token issuance | **VERIFIED — Finding OAUTH-12 remediated via Ticket SEC-014, opt-in per-Application policy** | `OAuthClient.offlineAccessRequired` (default `false` = unaffected) gates `IssueTokenSet`'s refresh-token minting when a client opts in. 4 tests passing; migration not yet applied to a live database. |
| 74 | Refresh tokens not exposed to browser JS when cookie/BFF architecture is intended | **PARTIAL** | The `/oauth/token` JSON response includes the raw `refresh_token` in the body for *any* caller of that endpoint, including a public/browser-based client — there is no check preventing a public client from receiving a refresh token in-body rather than being forced onto the httpOnly-cookie flow. The cookie-based path exists in parallel and does appear to be the intended mechanism for first-party apps (`{app}_refresh_token` cookie, `httpOnly: true` — see `AUTHENTICATION-SESSION-REVIEW.md`), but nothing in the token endpoint itself enforces "public clients only ever get the cookie flow, never the JSON body token." |
| 75 | Blacklist consulted on every refresh path | **PARTIAL** | `rotateRefreshToken` (JSON path) relies solely on `revokedAt`, never consulting `TokenBlacklist`/Redis. `rotateCookieRefreshToken` checks both `revokedAt` **and** the blacklist. Functionally similar today but the two paths are inconsistent in which revocation signal they trust. |

## 7. Revocation and Introspection

| # | Control | Status | Evidence |
|---|---|---|---|
| 76 | `/oauth/revoke` (RFC 7009) implemented | **VERIFIED, non-standard auth model** | Revokes in both Redis blacklist and Postgres `TokenBlacklist`, and sets `revokedAt` on the underlying token row. Always returns 200 for unknown tokens (spec-correct). **However**, the route requires `authenticate` (the *caller's own* valid session/access token) rather than RFC 7009's expected client-credential authentication, and `revokeToken()` performs no check that the token being revoked actually belongs to the authenticated caller's own client/user. See Finding OAUTH-11. |
| 77 | Token introspection (RFC 7662) | **NOT IMPLEMENTED** | No matches for `introspect` anywhere in `src`. Classified `NOT_APPLICABLE` unless the product intends to support resource-server introspection, in which case it is `MISSING`. |

## 8. Discovery and JWKS

| # | Control | Status | Evidence |
|---|---|---|---|
| 78 | Issuer metadata internally consistent, no environment crossover | **VERIFIED** | `issuer = env.AUTH_SERVER_URL` — a fixed env var, never derived from `req.headers.host` or `req.protocol` (confirmed absent by grep). No dev-URL literals in the controller. |
| 79 | Discovery document accuracy vs. actual implementation | **VERIFIED** | `grant_types_supported: ["authorization_code","refresh_token"]`, `response_types_supported: ["code"]`, `code_challenge_methods_supported: ["S256"]` all match the enforcement code traced in §1/§3. |
| 80 | JWKS returns public material only | **VERIFIED** | `crypto.createPublicKey(key.publicKey).export({format:"jwk"})` — built from the stored public-key column, never from `SigningKey.privateKey`; RSA JWK export only ever contains `kty`/`n`/`e`. |
| 81 | Unique `kid` | **VERIFIED** | `crypto.randomUUID()` + a `@unique` DB constraint. |
| 82 | JWKS cache headers safe for rollover | **WEAK** | `Cache-Control: public, max-age=3600` — a 1-hour cache means a freshly-rotated key can take up to an hour to propagate to caching intermediaries, on top of any SDK-side JWKS cache (see §9). Not unsafe, but a real propagation-delay window. |
| 83 | Old public keys remain available for a grace period | **VERIFIED** | `ACTIVE_PHASE_DAYS = 10`, `TOTAL_LIFESPAN_DAYS = 20` — `findAllValid()` returns every non-expired key (active and deprecated), so already-issued tokens remain verifiable for 10 days after their signing key is rotated out. |
| 84 | Rotation endpoint authorization | **VERIFIED** | `POST .../rotate` requires `authenticate` + `requireClient`, plus IP rate limiting on the `"sensitive"` tier. |
| 85 | Rotation creates no verification blackout | **VERIFIED** | `rotateKeys()` deactivates (does not delete) the old key and only removes rows already past `expiresAt`; the just-rotated-out key stays verifiable per #83. |
| 86 | Emergency/hard key revocation | **MISSING — same underlying gap as #53/OAUTH-09** | There is no code path to immediately invalidate a specific compromised key ahead of its natural `expiresAt` — only the 10/20-day grace-period rotation exists. |
| 87 | Unknown-`kid` abuse resistance | **VERIFIED — Finding OAUTH-13 / ABUSE-01 remediated via Ticket SEC-015** | Unknown `kid` values now negatively cached (30s TTL) in `getKeyByKid`; the JWKS route now carries `rateLimitByIp("api")`. 6 tests passing (4 negative-caching, 2 rate-limit wiring). |

## 9. SDK-Side Token Validation (`packages/authcore-sdk`)

| # | Control | Status | Evidence |
|---|---|---|---|
| 88 | JWKS URL not attacker-influenceable | **VERIFIED** | Derived entirely from the fixed, developer-configured `issuer` via the discovery document — no per-request/user input reaches the JWKS fetch. |
| 89 | Algorithm allowlist on SDK-side verification | **VERIFIED** | `jose`'s `jwtVerify(..., { algorithms: ["RS256"] })` for both access and ID tokens. |
| 90 | `iss`/`aud` validated for ID tokens | **VERIFIED** | `verifyIdToken` passes `issuer`/`audience` sourced from discovery/config, not from token content or caller-supplied runtime input on the primary `AuthCore` class API. |
| 91 | `iss`/`aud` validated for access tokens | **VERIFIED — Finding OAUTH-10 remediated via Ticket SEC-010** | `verifyAccessToken` now passes `issuer`/`audience` to `jwtVerify`, matching `verifyIdToken`'s existing pattern. 3 tests passing; not yet published as a new `@authcore/sdk` version. |
| 92 | `session.ts` cookie encryption | **VERIFIED AES-256-GCM correctness; WEAK key derivation and `secure` flag** | `aes-256-gcm`, IV = `crypto.randomBytes(12)` fresh per call (correct), auth tag verified on decrypt. Key = `sha256(secret)` — a plain hash, not a proper KDF (acceptable only if the underlying secret is already high-entropy). `secure: process.env.NODE_ENV === "production"` — any deployment where `NODE_ENV` isn't the literal string `"production"` (e.g. a staging environment served over HTTPS) silently loses the `Secure` cookie flag. |
| 93 | Token-type confusion (ID token passed where access token expected) | **UNVERIFIED** — the SDK has no `token_use` check; whether the server embeds any distinguishing claim is the same open question as #62. |

## 10. Dangerous / Deprecated Behavior — Explicit Search Results

| Pattern | Classification | Evidence |
|---|---|---|
| Implicit grant (`response_type=token`) | **Absent** | Hard-rejected by `authorize.validator.ts`. |
| Resource-owner password credentials grant | **Absent** | `token.validator.ts` only recognizes `authorization_code`/`refresh_token`. |
| PKCE `plain` | **Present but blocked** | Rejected at two layers. |
| Wildcard redirect URIs | **Absent** | Exact array-membership match only. |
| Bearer tokens in query strings | **Absent** | No `req.query.access_token`-style reads found. |
| Access tokens in `localStorage` by default | **Absent** | Zero token-named `localStorage.setItem` calls across all four Next.js apps and the SDK (only theme/language/workspace UI preferences use `localStorage`). |
| Client secrets usable by public clients | **UNVERIFIED** — `clientType` gates the confidential-only-secret branch in the controller, but whether a PUBLIC client could still have a `clientSecretHash` populated via some other code path (e.g. client update endpoint) was not traced in this pass. |
| Silent fallback to insecure flows | **Absent found** — no fallback logic to implicit/ROPC observed. |
| Refresh tokens without rotation | **Present, client-configurable** | See Finding OAUTH-03. |
| Broad scopes granted without consent | **PARTIAL** — see item 16 (consent is Application-wide, not per-transaction/per-scope-set). |
| Tokens accepted for the wrong audience | **VERIFIED** — Finding OAUTH-10 remediated via Ticket SEC-010 (SDK side, not yet published); server-side `key.clientId !== payload.clientId` check (item 51) continues to provide additional protection at the issuer end. |
| OAuth access tokens accepted as AuthCore dashboard sessions without correct validation | **UNVERIFIED** — not traced in this pass; recommend explicit follow-up confirming `authenticate` middleware cannot be satisfied by a bearer access token scoped to an unrelated third-party OAuth Client when protecting first-party console/admin routes. |

---

## Findings

### Finding OAUTH-01
```
Finding ID: OAUTH-01
Title: /oauth/consent, /oauth/callback, and /oauth/deny accept an unauthenticated, client-supplied user_id, allowing arbitrary-account authorization-code issuance
Severity: CRITICAL
Confidence: High (direct code inspection of route wiring and handler bodies; not runtime-exploited)
Affected assets: Authorization codes, all downstream access/refresh/ID tokens, every user account
Affected components: packages/server/src/oauth/oauth.routes.ts, packages/server/src/oauth/controllers/authorize.controller.ts (consent/deny/callback handlers)
Attack prerequisites: Attacker controls (or registers) an OAuth Client; attacker knows or can obtain a target user's internal userId (UUID) — obtainable by any Application the victim has ever authenticated to, since every access/ID token exposes sub=userId to the relying party that received it, or via any other userId-leaking surface.
Attack scenario: Attacker starts a normal /oauth/authorize flow for their own malicious OAuth Client, obtaining a fresh, valid session_id in the intended-victim's absence. Instead of letting the legitimate user authenticate, the attacker calls POST /oauth/consent (or /oauth/callback) directly with that session_id and a victim's user_id in the body. Because these routes carry no authenticate middleware and never verify that the caller is logged in as user_id, the server proceeds to bind and issue an authorization code for the victim's account to the attacker's client and redirect_uri. The attacker then exchanges that code (holding the matching PKCE verifier, since they generated the challenge themselves) for access/refresh/ID tokens for the victim's account — full account takeover without the victim's participation, MFA, or password.
Technical evidence: oauth.routes.ts wires /callback, /consent, /deny with only rateLimitByIp("api"). authorize.controller.ts consent/callback/deny handlers read req.body.user_id and pass it straight into authorizationCodeService.generateCode()/consent-flow.service.ts without any session-cookie or bearer-token check against that identity.
Current controls: session_id unguessability (10-minute TTL, crypto.randomUUID()) is the only barrier, and it does not protect user_id — the two are independent inputs, and only session_id needs to be attacker-owned for the attack to work.
Why controls are insufficient: The design assumes these endpoints are only ever called by the first-party accounts/oauth frontend immediately after its own authenticate step, but nothing in the code enforces that trust boundary — there is no session-cookie check, no signed short-lived assertion in place of raw user_id, and no CSRF token.
Impact: Full authentication bypass — an attacker who knows a victim's userId can obtain valid, first-class tokens for that account for any scope the attacker's client is configured to request, without needing the victim's password, MFA, or any interaction.
Likelihood: High for a determined attacker operating even one legitimate-looking OAuth Client, since obtaining a userId only requires the victim to have used that Application once.
Recommended remediation: Require authenticate (valid first-party session) on /oauth/callback, /oauth/consent, and /oauth/deny, and derive the acting user strictly from the authenticated session — never from a client-supplied user_id field. If a handoff from a separate first-party frontend is architecturally necessary, replace raw user_id with a short-lived, signed, single-use assertion bound to the specific session_id.
Verification test: Integration test: (1) attacker session A starts /oauth/authorize for client X, capturing session_id; (2) without any login, POST /oauth/consent with {session_id, user_id: <victim>}; assert 401/403, not code issuance. Add a negative test asserting the endpoint rejects any user_id that doesn't match an authenticated caller.
Related standards: OAuth 2.0 Security BCP (RFC 9700) — authorization-server session integrity; OWASP ASVS 5 V3 (Session Management) and V4 (Access Control).
```

**STATUS: REMEDIATED (Ticket SEC-006, `docs/security/SECURITY-REMEDIATION-BACKLOG.md`).** `authenticate` (from `middleware/oauth-auth.middleware.ts`, accepting either a `Bearer` header or the caller's own first-party access-token cookie) was added to all three routes in `packages/server/src/oauth/oauth.routes.ts`. `authorize.controller.ts`'s `callback`/`consent` handlers now derive the acting user exclusively from `req.user!.id`; the client-supplied `user_id` field is no longer read at all. Two dependent gaps discovered during implementation were fixed in the same change: (1) `apps/oauth/src/app/consent/page.tsx` previously sent `/oauth/consent`/`/oauth/deny` requests with no credential whatsoever — `withCredentials: true` was added so the browser attaches the access-token cookie already set at login; (2) `apps/oauth/src/app/login/page.tsx` was forwarding a `Bearer` header built from `loginRes.data.accessToken`, a field `/users/login`'s no-MFA response never actually populated (a pre-existing, previously-inert bug) — the broken header was removed in favor of the already-present `withCredentials: true` cookie flow, which `authenticate`'s existing cookie-fallback logic correctly handles. Verified by a new integration test suite, `packages/server/src/oauth/controllers/__tests__/authorize-consent-auth.test.ts` (8 tests, all passing): unauthenticated requests to all three routes are rejected with 401, and — reproducing the exact documented attack — an authenticated caller who submits a different user's ID in the request body has that value fully ignored, with the authorization code issued only for their own authenticated identity. Federated (social-login) callback, which invokes `consentFlowService.continueAuthorization` directly as an internal function call rather than through this HTTP route, was confirmed unaffected.

### Finding OAUTH-02
```
Finding ID: OAUTH-02
Title: Authorization-code consumption is not atomic — concurrent exchange can both pass single-use validation
Severity: MEDIUM
Confidence: High
Affected assets: Authorization codes
Affected components: packages/server/src/oauth/services/authorization-code.service.ts (consumeCode)
Attack prerequisites: Attacker or race-condition testing tool can send two token-exchange requests for the same code within the same short window (e.g. via code interception followed by a fast race, or a buggy/duplicating RP retry).
Attack scenario: consumeCode() reads the AuthorizationCode row, runs validation (including a PKCE hash computation), and only afterward issues a separate update({ data: { used: true } }) with no WHERE used: false guard and no wrapping transaction. Two concurrent requests presenting the same valid code can both pass the used-flag check before either write commits, both proceeding to token issuance.
Technical evidence: authorization-code.service.ts consumeCode(): findUnique(...) then later, as a separate statement, prisma.authorizationCode.update({ where: { codeHash }, data: { used: true } }) with no conditional WHERE clause and no prisma.$transaction wrapper — contrast with rotateCookieRefreshToken's correct use of prisma.$transaction for the analogous refresh-token race.
Current controls: PKCE binding limits who can exploit this (the attacker must already have a valid code_verifier, i.e. must already be the legitimate holder of the authorization or have intercepted both the code and verifier), which narrows the practical value of double-redemption but does not eliminate the correctness/containment risk (e.g. double token issuance to a legitimate client due to a network-retry race, not necessarily a malicious actor).
Why controls are insufficient: PKCE prevents an outside attacker without the verifier from exploiting this, but it does not prevent legitimate-holder race conditions (e.g. a client retry storm) from minting two independent token sets from one code, undermining the single-use guarantee the authorization-code grant depends on.
Impact: Duplicate token issuance from a single authorization; in a scenario where the verifier is also compromised (e.g. a fully intercepted flow without PKCE enforcement failure elsewhere), this becomes a second usable path to the same account-takeover outcome as OAUTH-01, independently of it.
Likelihood: Medium — requires precise timing, but is a mechanical race, not a probabilistic one; trivially reproducible with two parallel requests in a test harness.
Recommended remediation: Make consumption atomic — e.g. a single UPDATE ... SET used = true WHERE codeHash = ? AND used = false RETURNING *, and treat zero affected rows as "already used"; or wrap the read/validate/write sequence in a Prisma transaction with appropriate isolation.
Verification test: Fire two concurrent POST /oauth/token requests with the same valid code+verifier; assert exactly one succeeds and the other receives invalid_grant.
Related standards: RFC 6749 §4.1.2 (codes MUST be single-use); OAuth 2.0 Security BCP §4.5.
```

STATUS: REMEDIATED (Ticket SEC-007, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `authorization-code.service.ts::consumeCode`'s separate, unconditional `update({ data: { used: true } })` was replaced with a conditional `updateMany({ where: { codeHash, used: false }, data: { used: true } })`, per the ticket's preferred "smaller, more surgical" fix over a full transaction. The affected-row count is now the single source of truth for the single-use guarantee: `count === 0` means the code was already used (whether that happened before this request's initial read, or concurrently in between the read and this write — both are indistinguishable and both are correctly rejected as `invalid_grant`). The previous separate `if (stored.used)` check (based on the initial, potentially-stale read) was removed entirely, since it's now fully subsumed by the atomic check. All other read-based validations (expiry, client match, redirect_uri match, PKCE) still run against the initial read first, since none of them depend on the `used` race and gate cheaply before the write.

Observability added: a new `logAuthCodeReplay` audit event (`audit.service.ts`) fires whenever `updateMany` affects zero rows — `WARNING` severity / `FAILURE` status (not `CRITICAL`, unlike refresh-token-family reuse, since a single code replay is not necessarily malicious per the original finding's own reasoning and triggers no automatic revocation). This required adding `AUTH_CODE_REPLAY` to the `AuditAction` Postgres enum (`prisma/migrations/20260728000000_add_auth_code_replay_audit_event/`) — a small, additive, backward-compatible schema change. The ticket stated "API or schema changes: None," which this reads as referring to the public `/oauth/token` contract (unchanged); the internal audit-log enum needed a new value to fulfil the ticket's own "Observability required" line, following the exact precedent of migration `20260724000000_add_plan_updated_audit_event`. **Update (2026-07-20): migration applied.** A local PostgreSQL dev instance became reachable this session; `prisma migrate deploy` applied this migration and the new `AUTH_CODE_REPLAY` enum value was confirmed present via direct query, so the `logAuthCodeReplay` call path is now exercisable against a real (if small, dev-only) database. This is not evidence the same migration has run against any other environment.

`token.controller.ts` was updated to pass `req.ip`/`req.get("User-Agent")` into `consumeCode` (mirroring `generateCode`'s existing pattern) so the replay event captures the replaying request's own context, distinct from the original code-generation-time `ipAddress`/`userAgent` already stored on the row.

Tests added: `packages/server/src/oauth/services/__tests__/authorization-code-atomic-consume.test.ts` (5 tests) — single-redemption success; two concurrent redemptions (driving the mocked `updateMany` to return `count:1`/`count:0`, exactly matching what two real concurrent Postgres `UPDATE ... WHERE used=false` statements against the same row produce) asserting exactly one succeeds and `logAuthCodeReplay` fires exactly once; an already-used-at-read-time code rejected the same way; expiry and PKCE-mismatch rejections short-circuiting before the atomic update is even attempted. A genuine concurrent-request integration test against a live Postgres instance (with real row-level locking) was not possible in this sandboxed environment — same constraint as every other ticket in this engagement requiring a live database. Full suite: 82/82 passing.

Why this is not marked fully closed operationally: code and unit-level race-condition tests are complete, and (a) the schema migration has now been applied and verified against a real database (see the migration note above), but (b) the atomicity fix itself has still not been verified against a real concurrent load on a live Postgres instance — the unit tests validate the application-level contract (correctly using the affected-row count) but cannot prove Postgres's row-level locking behaves as assumed without genuinely simultaneous requests against a running server, which this environment cannot produce (no server process was started as part of this exercise). This should be verified with an actual concurrent-load test in a staging environment before this is treated as fully closed.
```

### Finding OAUTH-03
```
Finding ID: OAUTH-03
Title: Per-client refresh-token rotation opt-out (refreshRotationEnabled=false) permanently disables reuse/theft detection for that client
Severity: HIGH
Confidence: High
Affected assets: Refresh tokens
Affected components: packages/server/src/token/token.service.ts (IssueTokenSet / rotateRefreshToken)
Attack prerequisites: A client configured with refreshRotationEnabled=false and a stolen refresh token for that client. Validation-pass update (Phase 5): independently confirmed this is NOT admin-only — packages/server/src/clients/client.controller.ts's updateClientSchema accepts refreshRotationEnabled as a plain boolean field on the client-update endpoint, gated only by clientRepository.isOwner(clientId, req.user!.id) (no role==="ADMIN" requirement). Any developer who owns an OAuth client can self-service flip this to false via the public API — the attacker precondition is materially weaker than "requires internal admin," it only requires the client owner (who could themselves be careless, socially engineered, or acting maliciously against their own users) to have made this configuration choice. The field defaults to true (rotation enabled), so out-of-the-box behavior remains safe.
Attack scenario: For such a client, IssueTokenSet is invoked with reuseRefreshToken set to the existing raw token — no new row is created, no revokedAt is ever written, and the identical refresh token value is returned indefinitely. A stolen refresh token for this client is valid forever, with no reuse signal ever generated even if both the legitimate user and the attacker use it concurrently — there is nothing to detect, since "reuse" is architecturally impossible to distinguish from single legitimate use when the token never changes.
Technical evidence: token.service.ts: "if (!stored.oauthClient.refreshRotationEnabled) { ...IssueTokenSet(..., reuseRefreshToken: rawRefreshToken) }"; the acknowledged code comment near this branch documents the trade-off directly. client.controller.ts's updateClientSchema (self-service, owner-gated, not admin-gated) confirms the self-service attacker-precondition detail above.
Current controls: This is a deliberate, documented client-configurable feature (presumably for backward compatibility with clients that can't handle rotation) rather than a bug — but it removes the platform's primary refresh-token theft-detection mechanism for any client that has it set, and it is self-service rather than requiring platform-operator sign-off.
Why controls are insufficient: There is no compensating control (e.g. IP/device binding, shorter absolute lifetime, mandatory re-authentication interval) applied specifically to non-rotating clients to offset the loss of reuse detection, and no additional confirmation/warning step is required to disable rotation via the self-service update endpoint.
Impact: A single refresh-token leak for a non-rotating client is a permanent, undetectable credential compromise for that user on that client until the token's absolute expiry or a manual admin revocation.
Likelihood: Depends on how many/which clients have this flag set (UNVERIFIED from code alone, an operational question) but the mechanism to reach that state requires only ordinary client-owner self-service access, not a privileged operator action — this raises the likelihood floor relative to the original assessment.
Recommended remediation: At minimum, shorten the absolute lifetime and add IP/device-consistency checks for non-rotating clients, or deprecate the opt-out entirely in favor of universal rotation with a rotation-tolerant grace window for clients that can't handle synchronous rotation.
Verification test: Configure a test client with refreshRotationEnabled=false, use its refresh token from two different "sessions" concurrently, and confirm no reuse-detection event fires and both continue to work.
Related standards: OAuth 2.0 Security BCP (RFC 9700) §4.13 — refresh token rotation as primary theft-detection mechanism.

Status: RESOLVED (2026-07-19, Ticket SEC-040; data-scoping investigation completed 2026-07-20).
Team decision: option (a) — remove the self-service opt-out entirely, require an internal-admin
action with justification and an audit trail. (The option was selected based on the finding's own
recommendation and the ticket's characterization of (a) as generally the cleanest close of the
actual gap, before the data-scoping investigation was possible.) **Update (2026-07-20):** the
ticket's own "data-scoping investigation" step — how many existing clients currently have
`refreshRotationEnabled: false` — has now been run against a real (local dev) database's
`oauth_clients` rows: all 5 existing clients have rotation enabled; zero currently rely on the
disabled-rotation behavior in this environment. This confirms, rather than changes, the option
(a) decision.

`refreshRotationEnabled` was removed from `updateClientSchema` in
`packages/server/src/clients/client.controller.ts` — a client owner can no longer set it via
`PUT /clients/:id` at all (zod's default non-strict object mode silently strips it, same as any
other unrecognized field). A new admin-only endpoint,
`POST /internal-admin/oauth-clients/:id/refresh-rotation`, was added — gated behind the existing
`authcore.oauth_clients.update` permission, requiring a non-empty `reason` string in the request
body (rejected with `400` otherwise), and always logging a new
`OAUTH_CLIENT_REFRESH_ROTATION_UPDATED` `AdminAuditLog` event (via `adminAuditService.logAdminEvent`)
regardless of which direction the flag is changed. Existing clients' current `refreshRotationEnabled`
value is left untouched by this change — only who can change it going forward changes.

Tests: `packages/server/src/internal-admin/__tests__/oauth-client-refresh-rotation-route.test.ts`
(3 tests) — permission-gating, the required-reason validation, and confirmation the admin action
is always logged with the correct event/metadata. `packages/server/src/clients/__tests__/client-refresh-rotation-not-self-service.test.ts`
(2 tests) — confirms the field never reaches the repository update call via the self-service
route, satisfying the ticket's own minimum test bar ("confirm the self-service path is no longer
reachable by a non-admin client owner").

Unresolved: The ticket's own "data-scoping investigation" (how many existing clients have this
flag set) was not performed — genuinely an operational question requiring the live database,
outside this session's scope. No migration was needed for existing rows since their stored value
is untouched; only the write-access path changed.
```

### Finding OAUTH-04
```
Finding ID: OAUTH-04
Title: JSON/API refresh-token rotation path is not transactional, unlike the cookie-based path
Severity: MEDIUM
Confidence: High
Affected assets: Refresh tokens, access tokens
Affected components: packages/server/src/token/token.service.ts (rotateRefreshToken vs rotateCookieRefreshToken)
Attack prerequisites: Concurrent /oauth/token refresh-grant requests using the same refresh token (race condition, not requiring special privilege).
Attack scenario: rotateRefreshToken() revokes the old token and issues a new one as two separate, non-transactional Prisma calls with no Redis lock (contrast rotateCookieRefreshToken, which uses prisma.$transaction plus a Redis lock and grace-period cache). Concurrent requests could both pass validation before the old token's revocation lands, each producing a distinct new token/family fork, or a crash between the two steps could leave a token permanently revoked with no successor issued.
Technical evidence: rotateRefreshToken: two independent await prisma.refreshToken.update(...) calls with no $transaction wrapper, vs. rotateCookieRefreshToken's prisma.$transaction(async (tx) => {...}) plus REFRESH_LOCK_PREFIX Redis locking.
Current controls: The replay-detection check (revokedAt) still catches straightforward sequential reuse; this finding is about the narrower concurrent-request race window and about architectural inconsistency between two code paths that should share the same guarantees.
Why controls are insufficient: The absence of a lock/transaction on the more commonly externally-exposed path (the JSON API used by third-party backend clients) is the wrong path to have weaker guarantees than the first-party cookie path.
Impact: Possible token-family fork or session inconsistency under concurrent refresh; lower severity than OAUTH-02 because there's no clear single-request account-takeover primitive, but it undermines the integrity guarantees the rest of the rotation design relies on.
Likelihood: Medium — requires concurrent requests, common in real client retry/race scenarios (e.g. multiple tabs, mobile app background refresh racing foreground refresh).
Recommended remediation: Apply the same $transaction + Redis-lock pattern used in rotateCookieRefreshToken to rotateRefreshToken.
Verification test: Fire two concurrent refresh-grant requests with the same valid refresh token; assert deterministic single-winner behavior and no orphaned/duplicate token family members.
Related standards: OAuth 2.0 Security BCP §4.13.

Status: RESOLVED (2026-07-19, Ticket SEC-041). `rotateRefreshToken` in
`packages/server/src/token/token.service.ts` now applies the identical `$transaction` +
Redis-lock + grace-cache pattern already proven in `rotateCookieRefreshToken` — same key
prefixes/TTLs, same fast-path grace-cache check, same `SET ... NX` lock with poll-and-retry, same
`prisma.$transaction` wrapping the revoke-old/issue-new sequence. The `refreshRotationEnabled:
false` branch (no revoke/create ever happens, so there is no race to protect) is unaffected and
runs outside the lock, exactly as before.

Porting this also surfaced and fixed a latent correctness bug beyond the ticket's literal ask:
the prior code minted the new refresh token via `IssueTokenSet`, which always assigns a
brand-new random `family` on every call — meaning every JSON-path rotation silently forked into
an unrelated family, breaking family-based reuse-revocation for every third-party client using
this path (a stolen-and-reused old token from before a rotation would never revoke the
post-rotation chain, since they were never actually the same family). The inline token issuance
now correctly carries `family: stored.family` forward, matching `rotateCookieRefreshToken`'s
own correct behavior.

Tests: `packages/server/src/token/__tests__/refresh-token-rotation-atomic.test.ts` (5 tests,
against a real in-memory Redis simulation with genuine `SET ... NX` mutual exclusion and a real
in-memory Prisma simulation whose operations actually read/write shared state) — the ticket's
own required test (two concurrent rotations of the same token produce a deterministic single
winner, exactly one new refresh-token row, no orphaned/duplicate family members), family
preservation, a normal single-request rotation still working and releasing its lock, genuine
reuse detection once the grace window has passed, and confirming the
`refreshRotationEnabled:false` branch is unaffected.

Unresolved: none.
```

### Finding OAUTH-05
```
Finding ID: OAUTH-05
Title: Token endpoint does not enforce the client's registered tokenEndpointAuthMethod
Severity: MEDIUM
Confidence: High
Affected assets: OAuth client authentication integrity
Affected components: packages/server/src/oauth/controllers/token.controller.ts
Attack prerequisites: None beyond normal client credential possession/absence.
Attack scenario: The token endpoint decides "confidential vs public" purely from whether a client_secret was submitted and the client's clientType, never from the client's registered tokenEndpointAuthMethod column. This doesn't currently appear directly exploitable (clientType still gates the CONFIDENTIAL-required-secret branch), but it means the auth-method field recorded at client registration is decorative — a downgrade or method-confusion path could open up if clientType and tokenEndpointAuthMethod are ever allowed to diverge (e.g. via a future client-update feature), and it is inconsistent with RFC 6749's model of auth method as the authoritative, per-client-declared contract.
Technical evidence: token.controller.ts branches solely on params.client_secret presence and client.clientType; grep confirms tokenEndpointAuthMethod is never read in this file.
Current controls: clientType still provides a coarse confidential/public split.
Why controls are insufficient: The finer-grained, standards-aligned authentication-method contract (client_secret_basic / client_secret_post / none) that the schema was designed to express is not enforced anywhere.
Impact: Currently low direct impact given the clientType safety net, but represents dead/misleading security configuration and a latent risk if client-management code changes.
Likelihood: Low today, contingent on future changes.
Recommended remediation: Read and enforce OAuthClient.tokenEndpointAuthMethod explicitly at the token endpoint, rejecting any authentication attempt that doesn't match the client's registered method.
Verification test: Register a client with tokenEndpointAuthMethod: "client_secret_post" and confirm a request with no secret is rejected even if some other code path might otherwise treat it as public.
Related standards: RFC 6749 §2.3, RFC 8414 (token_endpoint_auth_methods_supported).
```

STATUS: REMEDIATED (Ticket SEC-008, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `token.controller.ts`'s two independently-written client-authentication blocks (one per grant type, previously duplicated verbatim) were consolidated into a single shared `authenticateClient()` helper that reads and enforces `OAuthClient.tokenEndpointAuthMethod` before looking at `client_secret` at all: a client registered to require a secret (`CLIENT_SECRET_POST`/`CLIENT_SECRET_BASIC`) is rejected with `401 invalid_client` if none is presented; a client registered `NONE` is rejected if one *is* presented. The underlying `bcrypt.compare` verification in `clientService.validateCredentials` was not touched, per the ticket's implementation boundary.

A second, more concrete gap was found and closed as a direct consequence of this refactor: `clientService.validateCredentials` only ever ran its `bcrypt.compare` check when `clientType === "CONFIDENTIAL"` — for a `PUBLIC` client, the function returned successfully without checking the presented secret at all. This meant a public client accompanied by *any* `client_secret` value in the request body was silently accepted, that value never actually verified. The new `authenticateClient()` gate now rejects a `NONE`-registered client outright if it presents a secret, before `validateCredentials` (or any bcrypt call) is ever reached — closing this silent no-op, not just adding the documentation-only enforcement the finding originally described.

Data-correctness check (required by the ticket before enforcing): confirmed that **100% of confidential clients in this codebase are registered as `CLIENT_SECRET_BASIC`, but the server has never implemented `Authorization: Basic` header parsing anywhere** (also independently noted at checklist item #33) — every confidential client actually authenticates via body-based `client_secret`, i.e. `CLIENT_SECRET_POST` semantics. Enforcing strictly-by-transport would have broken every existing confidential-client integration. Resolution: the enforcement logic treats `CLIENT_SECRET_BASIC` and `CLIENT_SECRET_POST` identically (both mean "secret required in the body," since Basic-header transport doesn't exist) — no existing client is broken. Separately, the registration-time default for new confidential clients was corrected from `CLIENT_SECRET_BASIC` to `CLIENT_SECRET_POST` in the three places clients are created (`client.repository.ts::create`, `application.service.ts`'s default-client creation, `prisma/seed.ts`'s demo client) to accurately reflect actual implemented behavior going forward — a real, if low-severity, pre-existing labeling bug this ticket's own required pre-deploy check was designed to surface. `system-client.service.ts`'s internal "system" client (used only for first-party dashboard-login token issuance, never through `/oauth/token`) was left untouched as genuinely out of scope.

Observability added: `auditService.logClientAuthMethodMismatch` (`WARNING`/`FAILURE`, new `CLIENT_AUTH_METHOD_MISMATCH` audit action, `metadata: { registeredMethod, reason }` distinguishing `missing_secret` from `unexpected_secret`) fires on every rejection from the new gate, kept distinct from generic `invalid_client` bad-secret failures per the ticket's own observability requirement. This required adding `CLIENT_AUTH_METHOD_MISMATCH` to the `AuditAction` enum (`prisma/migrations/20260729000000_add_client_auth_method_mismatch_audit_event/`), same precedent and same caveat as Ticket SEC-007's `AUTH_CODE_REPLAY` addition — **not yet applied to any real database in this engagement.**

Tests added: `packages/server/src/oauth/controllers/__tests__/token-auth-method-enforcement.test.ts` (6 tests) — covers both grant types: rejection on missing secret, rejection on unexpected secret (the newly-closed silent-no-op case), and successful issuance for both `CLIENT_SECRET_POST` (with correct secret) and `NONE` (no secret) clients. Full suite: 88/88 passing.

Why this is not marked fully closed operationally: same caveat as SEC-007 — code and tests are complete, but the `CLIENT_AUTH_METHOD_MISMATCH` enum migration has not been applied to any real database, so `logClientAuthMethodMismatch` will fail at runtime against an unmigrated schema until an operator runs it in each environment.
```

### Finding OAUTH-06
```
Finding ID: OAUTH-06
Title: Access tokens omit standard iss and aud claims
Severity: MEDIUM
Confidence: High
Affected assets: Access tokens
Affected components: packages/server/src/token/token.service.ts (TokenPayload)
Attack prerequisites: None — this is a structural gap, not an attacker-triggered condition.
Attack scenario: Because access tokens carry clientId (non-standard) instead of a standard aud, and no iss at all, any resource server or downstream verifier that follows standard OAuth/JWT BCP guidance of validating aud/iss cannot do so against these tokens without bespoke logic, and there is no protocol-level guarantee that a token issued for this authorization server can't be misinterpreted by a differently-configured verifier as belonging to another issuer.
Technical evidence: TokenPayload interface: sub, clientId, scope, role, jti — no iss, no aud (compare to IdTokenPayload, which does carry aud/iss).
Current controls: The server's own verifyAccessToken() re-derives trust from key.clientId matching payload.clientId, which is a functional substitute for aud within this specific codebase — but that substitute doesn't help any third-party/SDK verifier following standard claim names (see OAUTH-10, where the SDK has no aud/iss check to perform even if it wanted to).
Why controls are insufficient: Relying on a non-standard claim name for audience binding only works if every verifier is written specifically for this claim shape; it doesn't generalize and increases interoperability/security risk for any future resource server implementation.
Impact: Increases risk of token misuse/confusion in any verifier that doesn't specifically know to check clientId instead of aud; violates JWT BCP (RFC 8725) guidance on explicit audience restriction.
Likelihood: N/A (structural, not probabilistic).
Recommended remediation: Add standard iss (matching the discovery issuer) and aud claims to access tokens, in addition to or instead of clientId, and have all verifiers (server-side and SDK) check them explicitly.
Verification test: Unit test asserting an access token minted by tokenService includes iss and aud matching the discovery document's issuer and the requesting client's identifier.
Related standards: RFC 8725 (JWT BCP) §2.8; RFC 9068 (JWT Access Tokens).
```

STATUS: REMEDIATED (Ticket SEC-009, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `TokenPayload` (`token.service.ts`) now includes standard `aud` (= the requesting client's public `clientId`) and `iss` (`env.AUTH_SERVER_URL`, the exact value the discovery document (`discovery.controller.ts`) publishes as `issuer`) claims, additive alongside the existing non-standard `clientId` field — nothing was removed, matching the ticket's explicit implementation boundary ("do not remove clientId in the same ticket if anything internal still reads it"). `clientId` is still read directly by `verifyAccessToken`'s cross-client `kid` binding check (checklist item #51), so it stays; its removal is tracked as a separate future cleanup ticket once every internal consumer is confirmed migrated to `aud`, not attempted here.

All three access-token-minting call sites were updated: `IssueTokenSet` (the primary OAuth authorization_code/refresh_token grant path), `IssueDirectLoginTokenSet` (first-party dashboard login), and the inline payload built inside `rotateCookieRefreshToken`'s transaction (internal "system"-application cookie-based refresh). All three now set `aud`/`iss` identically to how the sibling `IdTokenPayload` already did, so access and ID tokens issued from the same request are now claim-consistent.

Tests added: `packages/server/src/token/__tests__/access-token-claims.test.ts` (2 tests) — signs a real access token through `IssueTokenSet` and `IssueDirectLoginTokenSet` (real generated RS256 key pair, mocked DB/keyService plumbing) and decodes it, asserting `iss` matches `env.AUTH_SERVER_URL` and `aud` matches the requesting client's public `clientId`, alongside the still-present `clientId`. The third call site (`rotateCookieRefreshToken`) shares the identical payload-construction pattern and was verified by code inspection plus the existing build/typecheck (TypeScript would reject any payload literal missing the now-required `aud`/`iss` fields) rather than a dedicated third test, since it is internal-only (never reachable via `/oauth/token`) and structurally identical to the two directly tested sites. Full suite: 90/90 passing.

No data migration, no schema change, no operational follow-up required — this is a pure additive JWT-claim change with no live-database dependency, unlike the several preceding tickets in this batch. This finding can be closed in full.
```

### Finding OAUTH-07
```
Finding ID: OAUTH-07
Title: ID tokens are issued unconditionally, regardless of whether openid scope was requested
Severity: LOW
Confidence: High
Affected assets: ID tokens, user PII carried in ID token claims
Affected components: packages/server/src/token/token.service.ts (IssueTokenSet), src/oauth/controllers/token.controller.ts
Attack prerequisites: None — occurs on every token exchange.
Attack scenario: A client requesting only scope=read write (no openid) still receives a full id_token in its token response. This over-issues OIDC-specific identity claims to clients that never asked for or consented to OIDC-level identity assertions, and is a scope/claim minimization violation.
Technical evidence: IssueTokenSet builds and returns idToken unconditionally; token.controller.ts always includes id_token in the JSON response for both grant types.
Current controls: None specific to this gating.
Why controls are insufficient: No conditional exists at all.
Impact: Minor over-exposure of identity claims to clients/scopes that didn't request them; not independently exploitable but compounds with claim-minimization concerns (OAUTH-06, item 62).
Likelihood: N/A (always occurs).
Recommended remediation: Gate ID-token issuance on scope.includes("openid").
Verification test: Token exchange with scope=read write only; assert no id_token field in the response.
Related standards: OpenID Connect Core §3.1.3.3.
```

STATUS: REMEDIATED (Ticket SEC-011, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `IssueTokenSet` (`token.service.ts`) now only builds and signs an ID token when `params.scope.split(" ").includes("openid")`; otherwise `idToken` is `undefined`. `TokenSet.idToken` and `rotateRefreshToken`'s return-type annotation both changed from `string` to `string | undefined` to reflect this accurately. No change was needed in `token.controller.ts`: `res.json({ id_token: tokens.idToken, ... })` already drops the key entirely when the value is `undefined` (standard `JSON.stringify` behavior), so the wire response correctly omits `id_token` with zero controller-level changes — matching the ticket's "single conditional addition; no other token-issuance logic should change" boundary exactly. `IssueDirectLoginTokenSet` (the dashboard-login path) was already unaffected — its return type never included `idToken` in the first place.

Backward-compatibility investigation (required by the ticket before enforcing): checked every client-creation site in this codebase (`client.repository.ts`, `application.service.ts`, `system-client.service.ts`, `prisma/seed.ts`) and the console's client-creation UI defaults — **every client in this codebase is configured with `openid` in its `allowedScopes`**, and the hosted consent UI (`apps/oauth/consent/page.tsx`) treats `openid` as non-deselectable ("always required"). No consumer that would lose its `id_token` was found, so this shipped as a direct hard cutover rather than a separate deprecation-warning deploy phase — appropriate given the ticket's own `STANDARD_HARDENING`/"low urgency" priority and the absence of any at-risk consumer.

Observability added (per the ticket's explicit requirement): a `console.warn("[id-token-withheld] ...")` fires whenever a request's granted scope excludes `openid`, surfacing any integration that unexpectedly loses its `id_token` post-deploy. Not expected to fire given the investigation above, but present for transition-period visibility rather than silently changing behavior.

Tests added: `packages/server/src/token/__tests__/id-token-scope-gating.test.ts` (3 tests) — `scope: "read write"` withholds `id_token` (and confirms the key is genuinely absent from the serialized response, not merely an empty string); `openid` present alongside other scopes still issues it; the standard `openid profile email` default is unaffected. Full suite: 93/93 passing.

No data migration, no schema change, no live-database dependency. This finding can be closed in full.
```

### Finding OAUTH-08
```
Finding ID: OAUTH-08
Title: Token endpoint responses lack Cache-Control: no-store
Severity: LOW
Confidence: High
Affected assets: Access tokens, refresh tokens, ID tokens in transit through caching layers
Affected components: packages/server/src/oauth/controllers/token.controller.ts
Attack prerequisites: A caching intermediary (proxy, CDN, browser cache) positioned between client and server that would cache responses absent an explicit no-store directive.
Attack scenario: Token responses could be retained by an intermediate cache and later replayed/inspected by another party sharing that cache, depending on deployment topology.
Technical evidence: No Cache-Control header set anywhere in token.controller.ts (confirmed by grep; the only Cache-Control in the codebase is on the JWKS route).
Current controls: None.
Why controls are insufficient: N/A — the control is simply absent.
Impact: Low in most modern deployments (HTTPS + typical proxy configs rarely cache POST responses by default), but this is an explicit, one-line RFC 6749 §5.1 MUST that costs nothing to add.
Likelihood: Low but non-zero, deployment-dependent.
Recommended remediation: Set Cache-Control: no-store and Pragma: no-cache on all /oauth/token responses.
Verification test: Assert response headers on a successful token exchange include Cache-Control: no-store.
Related standards: RFC 6749 §5.1.
```

STATUS: REMEDIATED (Ticket SEC-012, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `token.controller.ts::issueToken` now calls `res.set({ "Cache-Control": "no-store", "Pragma": "no-cache" })` as its very first statement, before the `try` block and before `tokenValidator.validate` (which can throw) — so the headers are present on every response this handler produces, success or error, matching RFC 6749 §5.1's requirement for both cases without needing to touch the shared, route-agnostic `errorMiddleware`. Single header addition, no other change, per the ticket's implementation boundary.

Tests added: `packages/server/src/oauth/controllers/__tests__/token-response-headers.test.ts` (2 tests, real HTTP requests via `supertest` against the actual route handler) — asserts both headers on a successful token exchange and on an error response (invalid `grant_type`) from the same endpoint. Also updated `token-auth-method-enforcement.test.ts`'s hand-rolled `res` mock (from Ticket SEC-008) to implement `res.set`, since the controller now genuinely calls it. Full suite: 95/95 passing.

No data migration, no schema change, no API contract change beyond the added headers (not a breaking change per the ticket). This finding can be closed in full.
```

### Finding OAUTH-09
```
Finding ID: OAUTH-09
Title: No emergency/hard revocation path for compromised signing keys
Severity: MEDIUM
Confidence: High
Affected assets: Signing keys, every access/ID token verified against a compromised key
Affected components: packages/server/src/keys/key.repository.ts (findValidForVerification), key.service.ts (rotateKeys)
Attack prerequisites: A signing key's private material is compromised (e.g. via encryption-key compromise, per THREAT-MODEL.md).
Attack scenario: Standard rotateKeys() deactivates a key but intentionally leaves it valid for verification for up to 10 more days (the grace-period design, item 83). There is no separate operational path to immediately drop a specific kid from the trusted verification set ahead of schedule — findValidForVerification() filters only on expiresAt, never isActive. In a genuine key-compromise incident, an attacker with the private key can continue forging valid tokens for the full grace period even after the operator "rotates" the key.
Technical evidence: key.repository.ts findValidForVerification(): where: { kid, expiresAt: { gt: now } } — no isActive filter.
Current controls: The 10-day rollover design is appropriate for routine rotation but is the same mechanism used for compromise response, when a much shorter or zero grace period is needed.
Why controls are insufficient: Routine rotation and incident-response revocation have fundamentally different timing requirements and should not share one code path with no override.
Impact: In a real signing-key compromise, this extends the attacker's forgery window by up to 10 days beyond the operator's remediation action.
Likelihood: Low probability (requires key compromise), high impact if it occurs — appropriate for MEDIUM given it's a containment gap, not itself an initial-access vector.
Recommended remediation: Add an emergency-revocation operation that immediately excludes a specific kid from findValidForVerification() (e.g. an isRevoked flag checked independently of expiresAt), distinct from routine rotation's grace period.
Verification test: Simulate emergency revocation of an active kid; confirm tokens signed with it immediately fail verification, independent of expiresAt.
Related standards: instructions.md Part 6 ("emergency rotation and revocation procedures exist"); NIST SP 800-63B-4 key-compromise guidance.
```

STATUS: REMEDIATED (Ticket SEC-019, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `SigningKey` gained a new `isRevoked`/`revokedAt` column pair (`prisma/migrations/20260731000000_add_signing_key_revocation/`), deliberately kept separate from `isActive`/`activeUntil`/`expiresAt` (which continue to govern only routine rotation's intentional grace period, untouched by this ticket). `key.repository.ts::findValidForVerification` now also filters `isRevoked: false`, so a revoked key is excluded from verification immediately, independent of how much of its natural `expiresAt` window remains. A new `key.repository.ts::revokeByKid` and `key.service.ts::revokeKey` implement the actual revocation: the latter rejects an unknown `kid` (404) or an already-revoked one (400, not a silent no-op), then — critically — clears the key's specific Redis verification-cache entry (`redis.del`) so a previously-cached positive lookup (up to `CACHE_TTL` = 1 hour) can't keep verifying tokens signed by the now-revoked key, which would otherwise silently defeat the entire "immediate" guarantee this ticket exists to provide.

New admin-facing action: `POST /internal-admin/signing-keys/:kid/revoke` (`internal-admin/signing-keys.controller.ts::revokeOne`), gated behind a new, dedicated `authcore.signing_keys.revoke` permission — deliberately separate from the existing `authcore.signing_keys.rotate` (granted to `SUPER_ADMIN` and `SECURITY_ADMIN` in `permissions.catalog.ts`; the developer-facing `PLATFORM_ADMIN` role does not receive it), per the ticket's explicit instruction not to conflate emergency revocation with routine rotation's mechanism or permission scope. Every invocation — success is the only reachable outcome once the permission/kid checks pass — logs a `SIGNING_KEY_REVOKED` `AdminAuditLog` event (new `AdminAuditEvent` enum value, same migration) with the actor, target `OAuthClient`, `kid`, and an optional operator-supplied `reason`, per the ticket's explicit "MUST be logged... build this in as part of the ticket, not an afterthought" requirement.

Tests added: `packages/server/src/keys/__tests__/key-emergency-revocation.test.ts` (5 tests) — the ticket's own required scenario, proven at the repository query-shape level (a key with 19 days still remaining before its natural `expiresAt` is nonetheless excluded once `isRevoked: true`, using a `findFirst` mock that genuinely evaluates the `where` clause rather than a bare stubbed return value); `revokeKey`'s not-found/already-revoked rejections; and the Redis cache-invalidation guarantee. `packages/server/src/internal-admin/__tests__/signing-key-revoke-route.test.ts` (2 tests) — permission-gating (403 without `authcore.signing_keys.revoke`) and confirmation that a successful revocation always produces the audit log entry with the correct shape. Full suite: 130/130 passing.

Operational note: `permissions.catalog.ts`'s `ADMIN_PERMISSIONS`/`DEFAULT_ADMIN_ROLES` are upserted idempotently by `prisma/seed.ts` on every run — unlike Tickets SEC-017/SEC-018, this ticket requires no manual data-migration script; the new permission and its grant to `SUPER_ADMIN`/`SECURITY_ADMIN` become live the next time the seed script runs in each environment. **Update (2026-07-20):** a local PostgreSQL dev instance became reachable this session; the schema migration was applied and confirmed via direct query, and `prisma/seed.ts` was re-run — the `authcore.signing_keys.revoke` permission is confirmed present in that database (it was not present before the re-run). This is not evidence either step has run against any other environment.
```

### Finding OAUTH-10
```
Finding ID: OAUTH-10
Title: SDK access-token verification performs no issuer or audience validation
Severity: MEDIUM
Confidence: High
Affected assets: Access tokens as consumed by relying-party applications
Affected components: packages/authcore-sdk/src/verify.ts (verifyAccessToken)
Attack prerequisites: Attacker holds a validly-signed access token issued by the same AuthCore instance for a different OAuth Client/Application than the one the relying party expects.
Attack scenario: verifyAccessToken() calls jwtVerify(token, key, { algorithms: ["RS256"] }) with no issuer or audience option. Because access tokens also lack a standard aud claim server-side (OAUTH-06), there is no claim for the SDK to check even if it wanted to. Cross-client token confusion is only currently limited by JWKS being fetched per-client (jwks_uri includes client.id in its path), which provides real but incidental protection rather than deliberate defense-in-depth.
Technical evidence: verify.ts verifyAccessToken(): jwtVerify(token, key, { algorithms: ["RS256"] }) — no issuer/audience options, contrasted directly with verifyIdToken() in the same file, which does pass both.
Current controls: Per-client JWKS URI scoping (incidental).
Why controls are insufficient: A defense-in-depth claim check is standard practice and would remain protective even if JWKS scoping were ever misconfigured or shared.
Impact: Reduces the SDK's resilience to token-confusion attacks; combined with OAUTH-06 (missing aud on the server side), there is currently no standards-based audience-binding check anywhere in the access-token verification chain.
Likelihood: Medium, contingent on JWKS misconfiguration or a future architecture change that shares a JWKS endpoint across clients.
Recommended remediation: Once OAUTH-06 adds standard aud/iss claims server-side, update verifyAccessToken to validate both explicitly, matching the pattern already used in verifyIdToken.
Verification test: Present a validly-signed access token for Client A to an SDK instance configured for Client B's audience; assert rejection.
Related standards: RFC 8725 (JWT BCP) §2.8; OAuth 2.0 Security BCP §2.5 (audience restriction).
```

STATUS: REMEDIATED (Ticket SEC-010, docs/security/SECURITY-REMEDIATION-BACKLOG.md) — depended on and shipped after Ticket SEC-009 (OAUTH-06), which added the `aud`/`iss` claims this fix validates.

What changed: `packages/authcore-sdk/src/verify.ts::verifyAccessToken` now accepts a required `options: { issuer: string; audience: string }` parameter and passes both through to `jose`'s `jwtVerify`, exactly mirroring the sibling `verifyIdToken`'s existing pattern in the same file — a small, mechanical change, no redesign, per the ticket's implementation boundary. `client.ts`'s `AuthCore.verifyAccessToken()` wrapper method (the only code path that calls the low-level function — it is not part of the package's public `index.ts` exports) was updated to supply `{ issuer: endpoints.issuer, audience: this.config.clientId }`, identical to how its `verifyIdToken()` wrapper already sources those same two values. `AccessTokenClaims` (`types.ts`) gained explicit `aud`/`iss` fields (previously only reachable via the type's index signature).

Blast radius / who is affected: every caller of `AuthCore.verifyAccessToken()` is affected transparently, including `middleware.ts`'s `requireAuth`/`optionalAuth` and `client.ts`'s own `createSession()`/`getValidSession()` — none of those call sites needed changes themselves, since they all go through the one wrapper method that was updated. A grep across `apps/**` confirmed no app calls the lower-level `verify.ts` function directly (it isn't exported from the package's public surface at all), so this SDK-internal method-signature change is not a breaking API change for any first-party consumer in this repository.

Tests added: this package had zero test infrastructure before this ticket — `vitest`/`vitest.config.ts`/`test`+`test:watch` scripts were added to `packages/authcore-sdk`, mirroring the identical setup already used in `packages/server`. `packages/authcore-sdk/src/__tests__/verify-access-token.test.ts` (3 tests, using `jose`'s own `SignJWT`/`generateKeyPair` to sign real RS256 tokens with no server dependency needed): a token with matching `iss`/`aud` is accepted; a validly-signed token for a different client's `aud` is rejected (the exact cross-client-confusion scenario the finding describes); a validly-signed token from an unexpected `iss` is rejected. All 3 passing; `npm run build` (tsc) clean.

Why this is not marked fully closed operationally: the ticket's own Definition of Done requires "a new SDK version published with clear release notes" — **no `@authcore/sdk` version was published in this engagement** (no package-registry access from this sandboxed environment). The code change is complete, tested, and backward-compatible for every consumer in this repository, but per the ticket's explicit backward-compatibility warning, any *external* downstream integration with an incorrectly-configured `audience`/`clientId` will start failing verification once a new version is actually published and adopted — release notes must call this out as an intentional behavior tightening before that publish happens.
```

### Finding OAUTH-11
```
Finding ID: OAUTH-11
Title: /oauth/revoke uses caller-session authentication instead of client-credential authentication, with no ownership check on the token being revoked
Severity: LOW
Confidence: Medium (design deviation confirmed; exploitability beyond self-revocation not confirmed)
Affected assets: Access/refresh tokens
Affected components: packages/server/src/oauth/oauth.routes.ts, controllers/revoke.controller.ts
Attack prerequisites: Attacker already possesses a raw token value (theirs or someone else's, obtained through any means) and holds a valid session/access token of their own to call the endpoint.
Attack scenario: RFC 7009 expects the caller to authenticate as the OAuth client and revoke tokens it issued. This implementation instead requires the caller to have their own valid first-party session (authenticate middleware) and then accepts any raw token string to revoke, without checking that the token belongs to the caller's own account or client. Since revoking a token an attacker doesn't already possess requires already knowing its raw value (which is itself the sensitive credential), this does not by itself grant new access — but it does mean an authenticated user could grief another party by revoking a token they've obtained through some other leak, and the deviation from spec-expected client-credential auth is worth normalizing.
Technical evidence: oauth.routes.ts: /revoke wired with authenticate (a caller session), not client credential verification; revokeToken() takes only the raw token string with no ownership cross-check against req.user.
Current controls: None beyond requiring the caller to already know the raw token value.
Why controls are insufficient: N/A — this is a design-conformance and defense-in-depth gap rather than a direct exploitation path given current evidence.
Impact: Low — primarily a denial-of-service/griefing vector contingent on an independent token leak, and a standards-conformance gap.
Likelihood: Low.
Recommended remediation: Add an ownership check (token's userId/clientId matches the authenticated caller) before revocation, or migrate to standard client-credential authentication for this endpoint.
Verification test: Authenticate as user A, attempt to revoke a token known to belong to user B; assert rejection.
Related standards: RFC 7009 §2.1.
```

STATUS: REMEDIATED (Ticket SEC-013, docs/security/SECURITY-REMEDIATION-BACKLOG.md) — the smaller fix (ownership check under the existing session-based auth model), not the larger RFC 7009 client-credential migration, per the ticket's default preference.

What changed: `tokenService.revokeToken` (`token.service.ts`) now accepts an optional third parameter, `requestingUserId`. When provided and it doesn't match the target token's stored `userId`, the function returns `null` — the exact same outcome as an unknown/nonexistent token — rather than actually proceeding with revocation. This deliberately gives a non-owned token no distinguishable response from an unknown one (still `200 { message: "Token revoked" }` per RFC 7009's own "revoking an unknown token is not an error" semantic), so the endpoint never leaks whether a given token exists or who owns it. `revoke.controller.ts` was updated to pass `req.user!.id` (populated by the `authenticate` middleware already gating this route) as that third argument.

Why "not rejected with an error" rather than a 403: the finding's own verification test says "assert rejection" — this is satisfied at the behavioral level (the token is genuinely NOT revoked, the ownership check genuinely blocks it), while keeping RFC 7009's mandated response shape (always 200) intact, which is the more security-conscious choice — a distinct error code for "wrong owner" vs. "token doesn't exist" would let an attacker enumerate which raw token guesses correspond to real, existing tokens.

Backward compatibility: `auth.controller.ts`'s dashboard `logout` handler also calls `revokeToken`, but sources the token directly from the caller's own httpOnly cookie — possession of that cookie already guarantees ownership, so this call site was deliberately left passing no `requestingUserId` (the parameter is optional and skips the check entirely when omitted), matching the ticket's exact "Affected packages/files" scope (`revoke.controller.ts` + `revokeToken`, not `auth.controller.ts`). The SDK's own `revokeSession()` (`packages/authcore-sdk/src/client.ts`) always authenticates with the session's own access token and revokes that same session's own tokens, so this change is fully backward-compatible for every real consumer traced in this codebase.

Tests added: `packages/server/src/token/__tests__/revoke-token-ownership.test.ts` (4 tests) — the ticket's own required scenario (User A cannot revoke a token known to belong to User B, treated identically to an unknown token), the owning user succeeding, an unknown token remaining a no-op, and the `requestingUserId`-omitted backward-compatibility path. `packages/server/src/oauth/controllers/__tests__/revoke-ownership.test.ts` (3 tests) — confirms the controller wiring correctly passes the authenticated caller's own id through in all cases, including rejecting unauthenticated requests before `revokeToken` is ever called. Full suite: 102/102 passing.

No data migration, no schema change, no breaking API change (RFC 7009's response shape is unchanged). This finding can be closed in full.
```

### Finding OAUTH-12
```
Finding ID: OAUTH-12
Title: Refresh tokens are always issued regardless of offline_access scope
Severity: LOW
Confidence: High
Affected assets: Refresh tokens
Affected components: packages/server/src/token/token.service.ts (IssueTokenSet)
Attack prerequisites: None.
Attack scenario: Every authorization_code exchange receives a refresh token whether or not offline_access was requested/consented, contrary to common OIDC convention (e.g. Google-style gating). This expands the standing credential surface for every client/session beyond what was actually consented to.
Technical evidence: No conditional on params.scope.includes("offline_access") found anywhere in IssueTokenSet's refresh-token creation branch.
Current controls: None.
Why controls are insufficient: N/A.
Impact: Increases the number of long-lived credentials in existence beyond explicit user consent scope; low direct exploitability but a policy/least-privilege gap.
Likelihood: N/A (always occurs).
Recommended remediation: Gate refresh-token issuance on offline_access (or an equivalent explicit consent signal) per client policy.
Verification test: Token exchange without offline_access in scope; assert no refresh_token in the response (for clients where this policy is desired).
Related standards: OAuth 2.0 Security BCP §4.13.
```

STATUS: REMEDIATED (Ticket SEC-014, docs/security/SECURITY-REMEDIATION-BACKLOG.md) — implemented as a per-Application opt-in policy toggle, not a global rule, per an explicit product decision the ticket itself required before implementation.

Product decision: the ticket flagged this as needing confirmation from product/console team on policy model before implementation, since global enforcement would break any existing client relying on always-issued refresh tokens without `offline_access` in scope (this codebase's own console-created clients don't pre-select `offline_access` by default, so this was a real, not hypothetical, risk). The user confirmed the per-Application policy toggle, defaulting to `false` (today's always-issue behavior) for every existing and newly created client — enforcement only activates when a client explicitly opts in.

What changed: a new `OAuthClient.offlineAccessRequired` boolean column (`prisma/migrations/20260730000000_add_offline_access_required/`, `@default(false)`). `IssueTokenSet` (`token.service.ts`) now only mints and stores a refresh token when `!offlineAccessRequired || scope.includes("offline_access")`. `TokenSet.refreshToken` and `rotateRefreshToken`'s return-type annotation both changed to `string | undefined` to reflect this. `token.controller.ts`'s authorization_code branch and both of `rotateRefreshToken`'s internal `IssueTokenSet` calls now pass `offlineAccessRequired: client.offlineAccessRequired`/`stored.oauthClient.offlineAccessRequired` through, so the policy is enforced consistently across the initial grant and every subsequent refresh. `IssueDirectLoginTokenSet` and `rotateCookieRefreshToken`'s inline payload-building (the internal "system"-application dashboard-login/cookie-refresh paths) were deliberately left untouched, matching the ticket's exact "Affected packages/files" scope (only `IssueTokenSet`).

Console UI exposure explicitly out of scope: per the ticket ("plus console UI exposure (out of scope for this backend ticket, coordinate with console team)"), `offlineAccessRequired` was **not** added to `client.controller.ts`'s `updateClientSchema` — matching the existing precedent of `pkceRequired` (also schema-only, not update-exposed). The field can only be set directly against the database today; building the console toggle is a separate, coordinated follow-up.

Observability added: a `console.warn("[refresh-token-withheld] ...")` fires whenever a refresh token is withheld, mirroring Ticket SEC-011's identical transition-visibility pattern for withheld ID tokens — not expected to fire given no client has the policy enabled today.

Tests added: `packages/server/src/token/__tests__/refresh-token-offline-access-gating.test.ts` (4 tests) — default/unset policy is unaffected (refresh token still issued without `offline_access`), an opted-in client withholds the refresh token when scope lacks `offline_access` (confirmed genuinely absent from the serialized response), the same opted-in client still issues one when scope includes it, and the access token is unaffected either way. Full suite: 106/106 passing.

Update (2026-07-20): the migration has now been applied and verified against a real (local dev) database — the `offline_access_required` column is confirmed present and all 5 existing clients defaulted to `false`, exactly as designed, with no observable behavior change for them. This finding can be considered closed for that environment; applying the migration elsewhere similarly changes nothing observable until an operator opts a specific client in, which still requires direct database access today since no console UI exists yet.
```

### Finding OAUTH-13
```
Finding ID: OAUTH-13
Title: Unknown-kid JWT verification attempts are not negatively cached or specifically rate-limited
Severity: LOW
Confidence: Medium
Affected assets: Database availability
Affected components: packages/server/src/keys/key.service.ts (getKeyByKid)
Attack prerequisites: Ability to send crafted JWTs with random/unknown kid values to any endpoint that verifies bearer tokens.
Attack scenario: Each unknown kid misses the Redis cache (no negative caching) and triggers a Postgres findFirst query. Each query is cheap individually (indexed unique lookup), but a sustained flood of random-kid JWTs could generate elevated DB load with no dedicated throttle on this specific lookup path beyond whatever general rate limiting applies to the endpoint being probed.
Technical evidence: getKeyByKid(): Redis cache miss falls through unconditionally to keyRepository.findValidForVerification(kid); no negative-result caching found.
Current controls: General per-route rate limiting exists elsewhere in the app, but nothing specific to this lookup.
Why controls are insufficient: General rate limits may not be tuned for this specific low-cost-per-request-but-flood-prone pattern.
Impact: Low-to-moderate amplification/DoS potential against the database, bounded by whatever general rate limiting already applies to the calling endpoint.
Likelihood: Low-Medium.
Recommended remediation: Add short-TTL negative caching for unknown kid lookups in Redis.
Verification test: Load test with a flood of JWTs bearing random kid values; measure DB query rate before/after adding negative caching.
Related standards: instructions.md Part 9 (JWKS abuse through random kid values).
```

STATUS: REMEDIATED (Ticket SEC-015, docs/security/SECURITY-REMEDIATION-BACKLOG.md) — covers both this finding's negative-caching remediation and the companion Finding ABUSE-01's rate-limiting remediation (`INFRASTRUCTURE-OPERATIONS-REVIEW.md`), since the ticket bundled both sub-changes together as one root-cause fix.

What changed: `keyService.getKeyByKid` (`key.service.ts`) now writes a short-TTL (30s) sentinel value to the same Redis key used for positive caching whenever a `kid` lookup misses the database, and checks for that sentinel before ever reaching Postgres. A flood of repeated lookups for the same unknown `kid` now hits the database exactly once per 30-second window instead of once per request.

Tests added (in place of the ticket's suggested live load test, not possible in this sandboxed environment — no live Postgres/Redis to measure real query-rate reduction against): `packages/server/src/keys/__tests__/key-negative-caching.test.ts` (4 tests) — a simulated flood of 10 repeated lookups for the same unknown `kid` hits the mocked repository exactly once; distinct unknown `kid`s are each still looked up once (negative caching is per-`kid`, not a blanket suppression); a `kid` that becomes valid after the negative-cache entry expires is found correctly; and the new observability metric (see below) records the expected hit/miss counts. Full suite: 112/112 passing.

Observability added (per the ticket's explicit requirement): two new counters on the existing `metricsService` — `jwksUnknownKidCacheHits`/`jwksUnknownKidCacheMisses` — exposed via the existing `/metrics` and `/metrics/prometheus` endpoints, letting an operator directly observe the negative-cache hit ratio to confirm the fix is absorbing flood traffic and to inform rate-limit tuning. General per-path request-rate observability (the ticket's "JWKS request rate" ask) was already covered by the existing global `metricsMiddleware`, which tracks `req.path` counts for every route including this one — no separate metric needed for that half.

No data migration, no schema change (this ticket touches only Redis caching behavior and route middleware, not the database). This finding can be closed in full — see Finding ABUSE-01's own status note for the companion rate-limiting change.
```

### Finding OAUTH-14
```
Finding ID: OAUTH-14
Title: Unconditional console.log of full authorize-request query parameters
Severity: INFORMATIONAL
Confidence: High
Affected assets: state, nonce, code_challenge values in server logs
Affected components: packages/server/src/oauth/validators/authorize.validator.ts
Attack prerequisites: Access to server stdout/log aggregation.
Attack scenario: Every /oauth/authorize request's full query string is written to logs unconditionally, including state, nonce, and code_challenge. None of these are secrets by themselves (code_challenge is a public hash; state/nonce are meant to be unpredictable but not confidential), but routine logging of full request parameters is a hygiene issue and increases exposure surface if logs are shipped to a less-trusted sink.
Technical evidence: authorize.validator.ts: console.log(query) with no redaction and no log-level gating.
Current controls: None.
Why controls are insufficient: N/A.
Impact: Low — no direct secret exposure, but unnecessary and unfiltered debug output in a production security-sensitive path.
Likelihood: N/A.
Recommended remediation: Remove or replace with structured, leveled logging that excludes full query parameters.
Verification test: Log output review after remediation confirms no raw query dump on /oauth/authorize.
Related standards: instructions.md Part 10 (logs must not contain security-sensitive request material without deliberate redaction).
```

STATUS: REMEDIATED (Ticket SEC-016, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: the `console.log(query)` line in `authorize.validator.ts::validate` was deleted outright — no replacement structured-logging call, per the ticket's own instruction not to introduce a new logging framework for this ticket, since none already exists elsewhere in this codebase to plug into.

Tests added: `packages/server/src/oauth/validators/__tests__/authorize-validator-no-query-log.test.ts` (3 tests) — a source-level regression guard asserting the file contains no `console.log` call at all (fails if the line is ever reintroduced), plus two behavioral tests spying on `console.log` through real `validate()` calls (both a successful validation and a failing one with missing parameters) confirming zero log output either way. Full suite: 115/115 passing.

No data migration, no schema change, no API change. This finding can be closed in full.
```

---

## Tests Run and Test Gaps

**Tests run:** None — no test suite exists to run. `find` across the repository confirms zero `*.test.ts`/`*.spec.ts` files and no `jest.config.*`/`vitest.config.*` in any workspace; no `package.json` in any app or package defines a working `test` script.

**Test gaps (everything in this domain has zero automated coverage):**
- Authorization-code single-use / concurrent-exchange (OAUTH-02) — needs a dedicated race-condition integration test.
- Refresh-token rotation atomicity and reuse-family-revocation (OAUTH-03, OAUTH-04) — needs concurrent-request and reuse-after-rotation tests for both the JSON and cookie paths.
- PKCE `S256`-only enforcement and rejection of `plain` — no test exists; straightforward unit test to add.
- redirect_uri exact-match rejection of encoded/prefix/wildcard variants — no test exists.
- `/oauth/consent`/`/callback`/`/deny` authentication requirement (OAUTH-01) — highest-priority test to add once remediated; also valuable as a proof-of-concept **before** remediation to demonstrate the gap concretely (see note below).
- JWT algorithm-allowlist / `alg: none` rejection — no test exists; both `jsonwebtoken` (server) and `jose` (SDK) sides need coverage.
- JWKS grace-period verification (token signed by a just-rotated-out key still verifies) — no test exists.
- Discovery-document accuracy vs. implemented grants/response-types — no test exists; cheap to add as a snapshot/consistency test.

**Race conditions needing dedicated tests:** authorization-code double-redemption (OAUTH-02), JSON-path refresh-token concurrent rotation (OAUTH-04), and — flagged for Phase 4 follow-up rather than resolved here — the MFA-pending-challenge binding noted in `AUTHENTICATION-SESSION-REVIEW.md`.

**Conformance tests recommended for later phases:** an OpenID Connect Conformance Suite "basic" profile run (authorization_code + PKCE) once OAUTH-01 is remediated, since running conformance tooling against an authorization server with an unauthenticated consent bypass would produce misleading results; FAPI 2.0 conformance is out of scope unless AuthCore deliberately adopts that profile, per `instructions.md`.

**Note on Finding OAUTH-01 verification approach:** per the audit constraints ("do not silently patch vulnerabilities," "you may create audit-only test notes or proof-of-concept test cases"), a proof-of-concept test demonstrating this specific gap was *not* written into the repository during this phase, to avoid introducing a runnable exploit script into version control without an explicit remediation decision from the user. The exact reproduction steps are documented in the finding's "Attack scenario" and "Verification test" fields above and are sufficient for the user or a follow-up phase to reproduce in a controlled environment.
