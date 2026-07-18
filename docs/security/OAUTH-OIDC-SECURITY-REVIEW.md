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
| 20 | Login/consent/deny CSRF protection | **CRITICAL GAP — see Finding OAUTH-01** | `/oauth/callback`, `/oauth/consent`, `/oauth/deny` are wired with only `rateLimitByIp("api")` — no `authenticate` middleware. The handlers trust a `user_id` supplied directly in the POST body with no verification that the caller is authenticated as that user. |
| 21 | Clickjacking protection on hosted login/consent | **UNVERIFIED** — not traced in this pass (helmet is present as a dependency per Phase 1; specific `frame-ancestors`/`X-Frame-Options` configuration on these routes not confirmed here) — recommend closing in Part 8 (API/web security) follow-up. |
| 22 | Safe error redirects (no open redirect via error path) | **VERIFIED** | Pre-validation errors (bad `client_id`/`redirect_uri`/scope) render an error page, never redirect to an unvalidated `redirect_uri`. Post-consent errors redirect only to a `redirectUri` that was already whitelist-validated at `/authorize` time. |
| 23 | Sensitive-value referrer leakage | **UNVERIFIED** — no `Referrer-Policy` header configuration was traced in this pass. |

### Notable non-checklist observation
`authorize.validator.ts` contains an unconditional `console.log(query)` that writes every authorize request's full query string (`client_id`, `redirect_uri`, `code_challenge`, `state`, `nonce`) to server logs on every request. Not a token/code leak (the code doesn't exist yet at this point), but a log-hygiene issue and a minor `state`/`nonce`/PKCE-challenge exposure surface if logs are shipped to a less-trusted sink. See Finding OAUTH-14.

## 2. Authorization Codes

Primary file: `src/oauth/services/authorization-code.service.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 24 | CSPRNG generation, sufficient entropy | **VERIFIED** | `crypto.randomBytes(32).toString("hex")` — 256 bits. |
| 25 | Hashed storage | **VERIFIED** | `codeHash = sha256(rawCode)`; only the hash is persisted to Postgres. Raw code is never written to the DB; it does appear transiently in the JSON response to the first-party accounts app and in the final redirect URL — both are inherent/expected in the authorization-code grant, not a storage defect. |
| 26 | Expiry | **VERIFIED** | `CODE_TTL = 600s`, stored as `expiresAt`, checked with a plain date comparison at redemption. |
| 27 | Single-use, atomic consumption | **WEAK — see Finding OAUTH-02** | `consumeCode()` does `findUnique` → multiple checks (including PKCE hash computation) → a *separate* `update({ data: { used: true } })` with no `WHERE used: false` guard and no wrapping transaction. Genuine TOCTOU window for concurrent redemption. |
| 28 | Binding at creation | **VERIFIED** | `oauthClientId`, `userId`, `redirectUri`, `scope`, `codeChallenge`, `codeChallengeMethod`, `nonce`, `correlationId` (session id), `ipAddress`, `userAgent`, `expiresAt` are all set at creation. |
| 29 | Binding re-verified at redemption | **VERIFIED for client/redirect/PKCE; NOT re-validated for scope/nonce (expected — those are outputs, not inputs)** | `consumeCode()` re-checks `oauthClientId`, `redirectUri`, and PKCE. |
| 30 | Replay-attempt security logging | **MISSING** | A used/expired code throws a generic `invalid_grant` error; no distinct `auditService` call (e.g. `logAuthCodeReplay`) exists, unlike the deliberate `logAuthCodeGenerated` call on success. A replayed code — a strong signal of a leaked/intercepted code — is indistinguishable in the audit trail from an ordinary malformed request. |
| 31 | Postgres/Redis consistency | **VERIFIED — single source of truth, no cross-store desync** | The pending pre-consent session lives only in Redis (deleted on code issuance); the code itself lives only in Postgres. There is no duplicated "used" state across both stores — the only consistency risk is the intra-Postgres TOCTOU in #27. |

## 3. Token Endpoint

Primary files: `src/oauth/controllers/token.controller.ts`, `src/oauth/validators/token.validator.ts`, `src/clients/client.service.ts`, `src/token/token.service.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 32 | Client authentication method enforced per `tokenEndpointAuthMethod` | **DECLARED_NOT_ENFORCED — see Finding OAUTH-05** | Auth branches purely on `client_secret` presence + `clientType === "CONFIDENTIAL"`; the `OAuthClient.tokenEndpointAuthMethod` column is never read in the token controller. |
| 33 | HTTP Basic client auth (RFC 6749 §2.3.1) | **MISSING** | Only `body.client_secret` is read; no `Authorization: Basic` parsing exists anywhere in `token.controller.ts`/`token.validator.ts`. |
| 34 | Duplicate-credential rejection (Basic + body both present) | **N/A** | Not applicable — Basic auth isn't implemented at all (#33), so there's no second source to conflict with. |
| 35 | grant_type allowlist | **VERIFIED** | Only `authorization_code` and `refresh_token`; anything else → `unsupported_grant_type`. No `password`/`implicit` grant found anywhere under `src/oauth`. |
| 36 | redirect_uri re-validated at token exchange | **VERIFIED** | Strict equality against the value stored with the code. |
| 37 | PKCE verifier validated | **VERIFIED** | `sha256(code_verifier)` base64url-compared against stored `code_challenge`; `plain` explicitly rejected. |
| 38 | Rate limiting | **VERIFIED** | `/oauth/token` uses the `"auth"` tier: 10 req/60s per IP, 60s block. |
| 39 | `Cache-Control: no-store` on token responses | **MISSING — see Finding OAUTH-08** | No `Cache-Control` header set anywhere in `token.controller.ts`; the only such header in the codebase is on the JWKS endpoint. |
| 40 | Secrets/tokens never logged | **WEAK** | No actual secret/token value found logged; but unconditional `console.log('Converted to KeyObject successfully' / 'Failed to convert...')` statements execute on every token issuance in production (`token.service.ts`) — noise, not a leak, but should go through a leveled logger. |
| 41 | Application/Client enabled checked at issuance | **VERIFIED** | Same `enabled && application.isActive` check as `/authorize`, duplicated in `token.controller.ts`. |
| 42 | User account-state checked at issuance | **PARTIAL** | Token controller only checks `if (!user)`; no suspension/lock check inside the token-issuance path itself (suspension is enforced at login, see `AUTHENTICATION-SESSION-REVIEW.md`). |
| 43 | Session-state checked at issuance | **MISSING** | No `UserSession` enabled/revoked check anywhere in the authorization_code or refresh_token issuance path. |

## 4. Access Tokens (JWTs)

Primary file: `src/token/token.service.ts`, `src/keys/key.service.ts`, `src/keys/key.repository.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 44 | Standard claims (`iss`, `aud`, `sub`, `exp`, `iat`) | **PARTIAL — see Finding OAUTH-06** | `TokenPayload` carries `sub`, `clientId` (non-standard name in place of `aud`), `scope`, `role`, `jti`, plus `iat`/`exp` from `jwt.sign`'s `expiresIn`. **No standard `aud` or `iss` claim** on access tokens (ID tokens do carry both). |
| 45 | `nbf` | **MISSING** | Not present on either token type. |
| 46 | Algorithm hardcoded, not attacker-influenceable | **VERIFIED** | `jwt.sign(payload, privateKey, { algorithm: "RS256", ... })` — literal string, no request input reaches it. |
| 47 | Algorithm allowlist on verification, `alg: none` rejected | **VERIFIED** | `jwt.verify(token, publicKey, { algorithms: ["RS256"] })` — explicit allowlist via `jsonwebtoken`. |
| 48 | HMAC/asymmetric key-confusion resistance | **VERIFIED** | Same allowlist as #47 prevents an attacker from forcing HS256 verification against the public key string. |
| 49 | `kid` handled safely (DB/cache lookup only, never a URL) | **VERIFIED** | `getKeyByKid()` resolves via Redis cache then Postgres `findFirst({ where: { kid, expiresAt: { gt: now } } })` — `kid` is a lookup key, never dereferenced as a URL. |
| 50 | `jku`/`x5u`/embedded JWK header support | **VERIFIED absent (correct)** | No code reads these headers anywhere in the token/key modules. |
| 51 | Cross-client `kid` binding | **VERIFIED, defense in depth** | After key lookup, `if (key.clientId !== payload.clientId) throw` — an explicit second check beyond signature validity. |
| 52 | Token size bounded | **WEAK, no explicit guard** | Scopes are embedded as a raw string with no length cap in the signing code; practical risk is currently low given a small fixed 8-scope catalog, but there's no structural limit. |
| 53 | Disabled/retired key rejected at verification | **WEAK — see Finding OAUTH-09** | `findValidForVerification()` filters only on `expiresAt`, not `isActive` — a rotated-out ("deactivated") key remains trusted for verification until its natural `expiresAt` (documented as intentional grace-period behavior), meaning there is no way to *hard*-revoke a compromised signing key short of forcibly expiring its DB row. |
| 54 | PII minimization in access-token claims | **UNVERIFIED** — `role` and `scope` are embedded; no email/name/PII fields observed in `TokenPayload`, but the field list traced (`sub`, `clientId`, `scope`, `role`, `jti`) is not exhaustive of every code path — recommend confirming in a follow-up pass. |
| 55 | Bearer-token theft handled (short lifetime / revocation) | **PARTIAL** | Access tokens are short-lived (15 min, see §Session review) and a blacklist (`TokenBlacklist`) exists and is checked in `verifyAccessToken` — but see §6 for inconsistent blacklist usage on the refresh path. No sender-constraining (DPoP/mTLS) exists, consistent with `instructions.md` treating those as future controls. |

## 5. ID Tokens

| # | Control | Status | Evidence |
|---|---|---|---|
| 56 | Issued only when `openid` scope requested | **MISSING — see Finding OAUTH-07** | `IssueTokenSet` unconditionally builds and returns an ID token for every authorization_code and refresh_token exchange, regardless of requested scope. |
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
| 70 | Per-client rotation opt-out | **DECLARED_NOT_ENFORCED for that client — see Finding OAUTH-03** | `OAuthClient.refreshRotationEnabled = false` causes the same raw refresh token to be returned indefinitely with no new row ever created and no `revokedAt` ever written — permanently disabling reuse detection for that client. This is a client-configurable flag, not a platform-wide setting, and its existence is acknowledged directly in a code comment. |
| 71 | Absolute lifetime distinct from idle timeout | **MISSING** | Only one `expiresAt` field exists; every successful rotation resets it to `now + refreshExpiresIn`, so a continuously-used token can live indefinitely with no hard ceiling. |
| 72 | Logout/password-reset/suspension revoke refresh tokens | **VERIFIED for logout of the initiating app; UNVERIFIED/MISSING for password-reset and suspension** | Logout explicitly calls `tokenService.revokeToken(refresh_token, "REFRESH")`. Password-reset (`AUTHENTICATION-SESSION-REVIEW.md` §Password Reset) does **not** touch `RefreshToken`/`UserSession` at all. Admin `suspend()` only flips `User.isActive`; no automatic token/session revocation is triggered (a separate, non-automatic `revokeSessions` admin action exists but must be invoked deliberately). |
| 73 | `offline_access` gates refresh-token issuance | **MISSING — see Finding OAUTH-12** | A refresh token is always created on every authorization_code exchange regardless of whether `offline_access` was requested/granted. |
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
| 87 | Unknown-`kid` abuse resistance | **WEAK — see Finding OAUTH-13** | Unknown `kid` values miss the Redis cache (no negative caching) and fall through to an indexed-but-real Postgres query on every request; the public JWKS/verification path has no dedicated rate limiter for this specific lookup. |

## 9. SDK-Side Token Validation (`packages/authcore-sdk`)

| # | Control | Status | Evidence |
|---|---|---|---|
| 88 | JWKS URL not attacker-influenceable | **VERIFIED** | Derived entirely from the fixed, developer-configured `issuer` via the discovery document — no per-request/user input reaches the JWKS fetch. |
| 89 | Algorithm allowlist on SDK-side verification | **VERIFIED** | `jose`'s `jwtVerify(..., { algorithms: ["RS256"] })` for both access and ID tokens. |
| 90 | `iss`/`aud` validated for ID tokens | **VERIFIED** | `verifyIdToken` passes `issuer`/`audience` sourced from discovery/config, not from token content or caller-supplied runtime input on the primary `AuthCore` class API. |
| 91 | `iss`/`aud` validated for access tokens | **MISSING — see Finding OAUTH-10** | `verifyAccessToken` calls `jwtVerify(token, key, { algorithms: ["RS256"] })` with **no `issuer` or `audience` option at all** — cross-client token confusion is possible in principle, partially mitigated by JWKS being scoped per-client (`jwks_uri` includes the `client.id`), but there is no claim-level defense-in-depth check. |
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
| Tokens accepted for the wrong audience | **WEAK** — see Finding OAUTH-10 (SDK side); server-side `key.clientId !== payload.clientId` check (item 51) provides some protection at the issuer end. |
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
