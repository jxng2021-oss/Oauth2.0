# AuthCore Security Control Matrix

> Columns per `docs/security/instructions.md` Part 17. Status values: VERIFIED / WEAK / PARTIAL / UI_ONLY / DECLARED_NOT_ENFORCED / MISSING / NOT_APPLICABLE / UNVERIFIED. Full narrative evidence and finding write-ups live in `OAUTH-OIDC-SECURITY-REVIEW.md`, `AUTHENTICATION-SESSION-REVIEW.md`, `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`, `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`, and `INFRASTRUCTURE-OPERATIONS-REVIEW.md`; this matrix is the indexed summary. **§§ below the first divider are Phase 2** (OAuth/OIDC, tokens, discovery/JWKS, sessions, SSO, logout, disablement). **§§ after "Phase 3" are Phase 3** (credentials, recovery, email verification, MFA, passkeys, social login, cryptography, signing keys, webhooks). **§§ after "Phase 4" are Phase 4** (authorization domains, multi-tenancy/IDOR, API/web security, webhook SSRF, abuse resistance, logging, infrastructure, supply chain, resilience, privacy). Remaining out-of-scope items (deep infra/operational evidence requiring live access) are noted UNVERIFIED inline rather than deferred to a numbered future phase.
>
> **Test evidence — repo-wide baseline:** the repository contains zero test files (`*.test.ts`/`*.spec.ts`) and no test runner configuration in any workspace. Every row's "Test evidence" column below is therefore `NONE — no test suite exists` unless otherwise noted; this is not repeated per-row narrative to keep the table readable, but applies universally.

## Authorization Endpoint

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| AUTHZ-01 | OAuth | Exact redirect_uri matching (no wildcard/prefix/substring) | VERIFIED | `client.service.ts` `validateRedirectUri()`: `registered.includes(redirectUri)` | Authorization endpoint | NONE | CRITICAL | None — control is sound |
| AUTHZ-02 | OAuth | Resistance to encoded/Unicode/userinfo/fragment redirect bypass | VERIFIED | Same as AUTHZ-01 (literal string match, not parse-then-compare) | Authorization endpoint | NONE | CRITICAL | None |
| AUTHZ-03 | OAuth | Registration-time redirect_uri scheme/host restriction | MISSING | `client.service.ts` `validateRedirectUris()` only checks `new URL()` doesn't throw | Client registration | NONE | LOW | Add scheme/host allowlist policy at registration |
| AUTHZ-04 | OAuth | Native-app loopback/custom-scheme handling (RFC 8252) | MISSING | No special-casing found in `client.service.ts`/`authorize.validator.ts` | Authorization endpoint | NONE | LOW | Add loopback-port-wildcard support if native apps are a target client type |
| AUTHZ-05 | OAuth | Client + Application enabled check before code issuance | VERIFIED | `authorize.validator.ts`: `if (!client.enabled \|\| !client.application.isActive) throw` | Authorization endpoint | NONE | HIGH | None |
| AUTHZ-06 | OAuth | `response_type` restricted to `code` | VERIFIED | `authorize.validator.ts`: exact-match check | Authorization endpoint | NONE | HIGH | None |
| AUTHZ-07 | OAuth | Per-client allowed `responseTypes` enforced | DECLARED_NOT_ENFORCED | `OAuthClient.responseTypes` written, never read | Authorization endpoint | NONE | LOW | Read and enforce the field, or remove it |
| AUTHZ-08 | OAuth | PKCE required (all client types) | VERIFIED | `authorize.validator.ts` required-params check | Authorization endpoint | NONE | CRITICAL | None |
| AUTHZ-09 | OAuth | PKCE `plain` rejected, `S256` only | VERIFIED (dual-enforced) | `authorize.validator.ts` + `authorization-code.service.ts` `verifyPkce()` | Authorization endpoint + code redemption | NONE | CRITICAL | None |
| AUTHZ-10 | OAuth | `state` server-side binding | WEAK | Passed through in Redis session blob, no independent signature | Authorization endpoint | NONE | MEDIUM | Consider signing `state` independently of session_id unguessability |
| AUTHZ-11 | OAuth | `nonce` required/validated for OIDC | VERIFIED (over-strict: required for all requests, not just openid) | `authorize.validator.ts` | Authorization endpoint | NONE | MEDIUM | Relax to only require when `openid` scope present (minor UX/spec-alignment item) |
| AUTHZ-12 | OAuth | Duplicate/array-valued query parameters rejected deterministically | WEAK | No `Array.isArray` guard before `client_id as string` cast | Authorization endpoint | NONE | MEDIUM | Add explicit array-type rejection with a clean `invalid_request` |
| AUTHZ-13 | OAuth | Unknown scopes rejected | VERIFIED (global allowlist) | `authorize.validator.ts` `SUPPORTED_SCOPES` filter | Authorization endpoint | NONE | MEDIUM | None for global gate |
| AUTHZ-14 | OAuth | Per-client `allowedScopes` enforced at `/authorize` | DECLARED_NOT_ENFORCED | Field exists, never read in `authorize.validator.ts` | Authorization endpoint | NONE | MEDIUM | Enforce per-client scope allowlist at authorize time, not only at refresh |
| AUTHZ-15 | OAuth | Consent bound to the specific transaction (client/redirect/scope) | PARTIAL | `UserConsent` keyed `userId_applicationId`, app-wide not per-client/per-transaction | Consent flow | NONE | MEDIUM | Consider per-client or per-scope-set consent granularity |
| AUTHZ-16 | OAuth | Authorization-session expiry | VERIFIED | Redis `SESSION_TTL = 600s` | Authorization endpoint | NONE | HIGH | None |
| AUTHZ-17 | OAuth | Session single-use | VERIFIED | Session deleted on code issuance/denial | Authorization endpoint | NONE | HIGH | None |
| AUTHZ-18 | OAuth | Denial path cannot issue a code | VERIFIED | `deny()` handler traced, no `generateCode` call | Authorization endpoint | NONE | HIGH | None |
| AUTHZ-19 | OAuth | Login/consent/deny CSRF & authentication | **VERIFIED — remediated by Ticket SEC-006, Finding OAUTH-01 closed** | `authenticate` added to `/callback`,`/consent`,`/deny` in `oauth.routes.ts`; handlers derive the acting user from `req.user!.id` only; enforcement confirmed by direct code read and by `authorize-consent-auth.test.ts` (8 passing tests, including the exact documented forged-`user_id` attack payload) | Authorization endpoint (consent stage) | `packages/server/src/oauth/controllers/__tests__/authorize-consent-auth.test.ts` (8/8 passing) | N/A (remediated) | None — remediated |
| AUTHZ-20 | OAuth | Clickjacking protection on hosted login/consent | UNVERIFIED | Not traced this phase | Response headers | NONE | MEDIUM | Confirm `frame-ancestors`/`X-Frame-Options` in Phase 8 (web security) |
| AUTHZ-21 | OAuth | Safe error redirects (no open redirect) | VERIFIED | Pre-validation errors render error page; post-consent errors redirect only to pre-whitelisted `redirectUri` | Authorization endpoint | NONE | HIGH | None |
| AUTHZ-22 | OAuth | Referrer leakage protection | UNVERIFIED | Not traced this phase | Response headers | NONE | LOW | Confirm `Referrer-Policy` in Phase 8 |

## Authorization Codes

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| CODE-01 | OAuth | CSPRNG generation, 256-bit entropy | VERIFIED | `authorization-code.service.ts`: `crypto.randomBytes(32)` | Code service | NONE | CRITICAL | None |
| CODE-02 | OAuth | Hashed storage | VERIFIED | `codeHash = sha256(rawCode)`, only hash persisted | Code service | NONE | HIGH | None |
| CODE-03 | OAuth | Short expiry | VERIFIED | `CODE_TTL = 600s`, DB-field enforced | Code redemption | NONE | HIGH | None |
| CODE-04 | OAuth | Single-use, atomic consumption | **VERIFIED — Finding OAUTH-02 (MEDIUM), closed via Ticket SEC-007** | `consumeCode()`: conditional `updateMany({ where: { codeHash, used: false } })`, `count===0` is the sole "already used" source of truth | Code redemption (`authorization-code.service.ts`) | `authorization-code-atomic-consume.test.ts` (5/5 passing) | MEDIUM | None — migration applied and verified in the local dev environment; re-apply to any other real deployment target |
| CODE-05 | OAuth | Binding to user/client/redirect/PKCE/scope/nonce/session at creation | VERIFIED | All fields set in `authorization-code.service.ts` creation call | Code service | NONE | CRITICAL | None |
| CODE-06 | OAuth | Client/redirect/PKCE re-verified at redemption | VERIFIED | `consumeCode()` explicit checks | Code redemption | NONE | CRITICAL | None |
| CODE-07 | OAuth | Replay-attempt security logging | **VERIFIED — closed via Ticket SEC-007** | `auditService.logAuthCodeReplay` now fires whenever the atomic `updateMany` affects zero rows (WARNING/FAILURE, `AUTH_CODE_REPLAY` action) | Code redemption (`authorization-code.service.ts`) | `authorization-code-atomic-consume.test.ts` (5/5 passing) | LOW | None — migration applied and verified in the local dev environment |
| CODE-08 | OAuth | DB/Redis consistency (no cross-store desync) | VERIFIED | Session (Redis) and code (Postgres) are distinct lifecycle objects, no duplicated state | Code service | NONE | HIGH | None (see CODE-04 for the real single-store gap) |

## Token Endpoint

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| TOKEP-01 | OAuth | `tokenEndpointAuthMethod` enforced per client | **VERIFIED — Finding OAUTH-05 (MEDIUM), closed via Ticket SEC-008** | Shared `authenticateClient()` helper enforces the registered method before any secret is considered; also closed a public-client silent-unverified-secret gap. Pre-deploy data-correctness check re-run against real `oauth_clients` rows: all 5 confidential clients registered `CLIENT_SECRET_BASIC`, none broken by enforcement | `token.controller.ts` (`authenticateClient`) | `token-auth-method-enforcement.test.ts` (6/6 passing) | MEDIUM | None — migration applied and verified in the local dev environment |
| TOKEP-02 | OAuth | HTTP Basic client authentication supported | MISSING | No `Authorization: Basic` parsing found | Token endpoint | NONE | LOW | Add Basic-auth support if third-party client compatibility requires it |
| TOKEP-03 | OAuth | Duplicate credential (Basic + body) rejection | NOT_APPLICABLE | Basic auth not implemented (TOKEP-02) | Token endpoint | NONE | N/A | Revisit once TOKEP-02 addressed |
| TOKEP-04 | OAuth | grant_type allowlist (no ROPC/implicit) | VERIFIED | `token.validator.ts`: only `authorization_code`/`refresh_token` | Token endpoint | NONE | CRITICAL | None |
| TOKEP-05 | OAuth | redirect_uri re-validated at exchange | VERIFIED | `authorization-code.service.ts`: strict equality | Token endpoint | NONE | CRITICAL | None |
| TOKEP-06 | OAuth | PKCE verifier validated | VERIFIED | `verifyPkce()` | Token endpoint | NONE | CRITICAL | None |
| TOKEP-07 | OAuth | Token endpoint rate limiting | VERIFIED | `"auth"` tier: 10/60s per IP | Token endpoint | NONE | MEDIUM | None |
| TOKEP-08 | OAuth | `Cache-Control: no-store` on responses | **VERIFIED — Finding OAUTH-08 (LOW), closed via Ticket SEC-012** | `res.set({"Cache-Control":"no-store","Pragma":"no-cache"})` set before any possible throw, covering success and error responses | `token.controller.ts` | `token-response-headers.test.ts` (2/2 passing) | LOW | None |
| TOKEP-09 | OAuth | Secrets/tokens never logged | WEAK | No secret values logged; stray unconditional `console.log` debug statements in issuance path | Token service | NONE | LOW | Remove/gate debug logging behind a leveled logger |
| TOKEP-10 | OAuth | Application/Client enabled checked at issuance | VERIFIED | Duplicated `enabled && isActive` check | Token endpoint | NONE | HIGH | None |
| TOKEP-11 | OAuth | User account-state checked at issuance | PARTIAL | Only `if (!user)`; no suspension check in controller itself | Token endpoint | NONE | MEDIUM | Add explicit suspension check at issuance (independent of SESSION-03's broader request-time gap) |
| TOKEP-12 | OAuth | Session-state checked at issuance | MISSING | No `UserSession` check in issuance path | Token endpoint | NONE | MEDIUM | See SESSION-03 |

## Access Tokens / JWTs

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| ATOK-01 | Crypto/OAuth | Standard `iss`/`aud` claims present | **VERIFIED — Finding OAUTH-06 (MEDIUM), closed via Ticket SEC-009** | `TokenPayload` now includes `aud`/`iss` (additive, `clientId` retained); all 3 minting call sites updated | `token.service.ts` (`IssueTokenSet`, `IssueDirectLoginTokenSet`, `rotateCookieRefreshToken`) | `access-token-claims.test.ts` (2/2 passing) | MEDIUM | None — unblocks SEC-010 (SDK-04) |
| ATOK-02 | Crypto | `nbf` claim | MISSING | Not present on either token type | Token issuance | NONE | LOW | Add if freshness-window semantics are desired |
| ATOK-03 | Crypto | Algorithm hardcoded (RS256), not attacker-influenceable | VERIFIED | `jwt.sign(..., { algorithm: "RS256" })` literal | Token issuance | NONE | CRITICAL | None |
| ATOK-04 | Crypto | Algorithm allowlist on verification, `alg:none` rejected | VERIFIED | `jwt.verify(..., { algorithms: ["RS256"] })` | Token verification | NONE | CRITICAL | None |
| ATOK-05 | Crypto | HMAC/asymmetric key-confusion resistance | VERIFIED | Same allowlist as ATOK-04 | Token verification | NONE | CRITICAL | None |
| ATOK-06 | Crypto | Safe `kid` handling (DB/cache lookup only) | VERIFIED | `getKeyByKid()` DB/Redis lookup, never a URL | Token verification | NONE | CRITICAL | None |
| ATOK-07 | Crypto | `jku`/`x5u`/embedded JWK headers rejected/absent | VERIFIED | No code reads these headers | Token verification | NONE | CRITICAL | None |
| ATOK-08 | OAuth | Cross-client `kid` binding (defense in depth) | VERIFIED | `key.clientId !== payload.clientId` check | Token verification | NONE | HIGH | None |
| ATOK-09 | OAuth | Token size bounded | WEAK | No explicit cap; low risk given current 8-scope catalog | Token issuance | NONE | LOW | Add explicit size guard as a defensive measure |
| ATOK-10 | Crypto | Disabled/retired key rejected at verification | **VERIFIED — Finding OAUTH-09 (MEDIUM), closed via Ticket SEC-019** | `findValidForVerification()` now also filters `isRevoked: false`, independent of `expiresAt` | `key.repository.ts` | `key-emergency-revocation.test.ts` (5/5 passing) | MEDIUM | None |
| ATOK-11 | Privacy | PII minimization in access-token claims | UNVERIFIED | Traced fields show no PII, but not exhaustively confirmed | Token issuance | NONE | LOW | Confirm in Phase 4/15 |
| ATOK-12 | OAuth | Bearer-token theft mitigations (short lifetime, blacklist) | PARTIAL | 15-min lifetime; blacklist exists and checked on `verifyAccessToken` | Token issuance/verification | NONE | HIGH | See TOKEP/REV rows for blacklist consistency gaps |

## ID Tokens

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| IDTOK-01 | OIDC | Issued only for OIDC (`openid` scope) requests | **VERIFIED — Finding OAUTH-07 (LOW), closed via Ticket SEC-011** | `IssueTokenSet` gates minting on `scope.includes("openid")`; confirmed no client in this codebase would lose its `id_token` | `token.service.ts` | `id-token-scope-gating.test.ts` (3/3 passing) | LOW | None |
| IDTOK-02 | OIDC | `aud` present | VERIFIED | `IdTokenPayload.aud = publicClientId` | Token issuance | NONE | HIGH | None |
| IDTOK-03 | OIDC | `azp` present (multi-audience) | MISSING | Not in `IdTokenPayload` | Token issuance | NONE | LOW | Add if multi-audience ID tokens are ever issued |
| IDTOK-04 | OIDC | `nonce` present when supplied | VERIFIED | Threaded from authorization code | Token issuance | NONE | HIGH | None |
| IDTOK-05 | OIDC | `auth_time`, `amr`, `acr` present | MISSING | Not in `IdTokenPayload` | Token issuance | NONE | MEDIUM | Add if step-up/assurance-level claims are needed by RPs |
| IDTOK-06 | OIDC | `at_hash`/`c_hash` computed | MISSING | No occurrence found | Token issuance | NONE | LOW | Add if hybrid/implicit ever supported; optional for code-only flow |
| IDTOK-07 | OIDC | ID tokens not accepted as API access tokens | WEAK | No `token_use`/`typ` discriminator; relies on incidental payload-shape mismatch | Token verification | NONE | MEDIUM | Add explicit `typ`/`token_use` claim and check |
| IDTOK-08 | OIDC | Claims consistent with UserInfo | UNVERIFIED | Not diffed line-by-line this phase | Userinfo endpoint | NONE | LOW | Confirm in follow-up pass |

## Refresh Tokens

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| RTOK-01 | OAuth | CSPRNG generation, 512-bit entropy | VERIFIED | `crypto.randomBytes(64)` | Token service | NONE | CRITICAL | None |
| RTOK-02 | OAuth | Hashed persistence | VERIFIED | `tokenHash` column (Phase 1 evidence) | Token service | NONE | HIGH | None |
| RTOK-03 | OAuth | Binding: user/client/session/scope/family | PARTIAL | No `scope` column; scope re-derived from current client config at rotation | Schema/token service | NONE | MEDIUM | Persist originally-granted scope on the token record |
| RTOK-04 | OAuth | Rotation enforced by default | VERIFIED | Default path rotates | Token service | NONE | CRITICAL | None |
| RTOK-05 | OAuth | Atomic invalidation + issuance | **VERIFIED — Finding OAUTH-04 (MEDIUM), closed via Ticket SEC-041** | Both cookie and JSON paths now use the identical `$transaction` + Redis-lock + grace-cache pattern; JSON-path rotation also now correctly preserves the refresh-token family (a latent bug fixed alongside the ticket's literal scope) | Token service | `refresh-token-rotation-atomic.test.ts` (5/5 passing) | MEDIUM | None |
| RTOK-06 | OAuth | Replay detection revokes family | VERIFIED | `revokeFamilyTokens()` on `revokedAt` reuse | Token service | NONE | CRITICAL | None |
| RTOK-07 | OAuth | Per-client rotation opt-out | **ADMIN-GATED — Finding OAUTH-03 (HIGH), closed via Ticket SEC-040 (option a)** | `refreshRotationEnabled` removed from self-service `updateClientSchema`; only settable via a new admin-only, justification-required, always-audit-logged endpoint. Data-scoping investigation now run against real `oauth_clients` rows: all 5 existing clients have rotation enabled, zero rely on the disabled-rotation path | `client.controller.ts`, `internal-admin/applications.controller.ts` | `oauth-client-refresh-rotation-route.test.ts` (3/3), `client-refresh-rotation-not-self-service.test.ts` (2/2) | HIGH | None — migration applied and data-scoping investigation complete in the local dev environment |
| RTOK-08 | OAuth | Absolute lifetime distinct from idle timeout | **VERIFIED — closed via Ticket SEC-042** | New `absoluteExpiresAt` field (30 days, confirmed with product), set once at initial issuance, carried forward unchanged by every rotation, checked alongside the rolling `expiresAt` on both the JSON and cookie rotation paths | Token service | `refresh-token-absolute-lifetime.test.ts` (4/4 passing) | MEDIUM | None |
| RTOK-09 | OAuth | Logout revokes refresh token | VERIFIED | `logout()` calls `tokenService.revokeToken(refresh_token,"REFRESH")` | Auth controller | NONE | HIGH | None |
| RTOK-10 | OAuth | Password-reset revokes refresh tokens | MISSING | `resetPassword()` touches only `passwordHash`/`PasswordReset` | User service | NONE | HIGH | Add cascading revocation on password reset |
| RTOK-11 | OAuth | Suspension revokes refresh tokens | **VERIFIED — Finding SESSION-03 (HIGH), closed via Ticket SEC-049 + SEC-051** | `suspend()` now uses the shared `securityRevocationService.revokeAllForUser` primitive (established by SEC-051), revoking `UserSession`, `RefreshToken`, and blacklisting `AccessToken` together | Internal-admin service | `user-suspend-revocation.test.ts` (4/4, sessions + tokens) | HIGH | None |
| RTOK-12 | OAuth | Application/Client disablement revokes refresh tokens | **VERIFIED — closed via Tickets SEC-047 (Application) + SEC-048 (OAuth Client)** | Both entity levels now cascade into `tokenService.revokeAllTokensForClient`/`revokeAllTokensForApplication` on disablement, across both developer- and admin-initiated paths | `internal-admin/applications.controller.ts`, `clients/client.controller.ts`, `applications/application.controller.ts`, `token.service.ts` | `application-deactivation-revocation.test.ts` (3/3), `client-disable-revocation.test.ts` (4/4), `oauth-client-disable-cascade.test.ts` (3/3) | HIGH | None |
| RTOK-13 | OAuth | `offline_access` gates refresh-token issuance | **VERIFIED — Finding OAUTH-12 (LOW), closed via Ticket SEC-014 (opt-in per-Application policy, default off)** | `OAuthClient.offlineAccessRequired` (`@default(false)`) gates `IssueTokenSet`'s refresh-token minting | `token.service.ts` (`IssueTokenSet`, `rotateRefreshToken`) | `refresh-token-offline-access-gating.test.ts` (4/4 passing) | LOW | None — column migration applied and verified in the local dev environment |
| RTOK-14 | OAuth | Not exposed to browser JS when cookie/BFF intended | **VERIFIED — closed via Ticket SEC-043 (hard enforcement, user-confirmed rollout)** | `refresh_token` stripped from the JSON `/oauth/token` response for `clientType: PUBLIC` on both grant types; every suppression logged + counted for transition-period visibility | `token.controller.ts` | `public-client-refresh-token-suppression.test.ts` (5/5 passing) | MEDIUM | Monitor `publicClientRefreshTokenSuppressed` post-deploy for any public-client integration that was actually relying on this |
| RTOK-15 | OAuth | Blacklist consulted on every refresh path | PARTIAL | JSON path checks only `revokedAt`; cookie path checks both `revokedAt` and blacklist | Token service | NONE | LOW | Align both paths to consult the blacklist |

## Revocation / Introspection

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| REV-01 | OAuth | `/oauth/revoke` implemented (RFC 7009) | VERIFIED, non-standard auth model | Revokes in Redis blacklist + Postgres + `revokedAt`; requires caller session, not client credentials | Revoke endpoint | NONE | HIGH | None for functional revocation |
| REV-02 | OAuth | Revocation ownership check | **VERIFIED — Finding OAUTH-11 (LOW), closed via Ticket SEC-013** | `revokeToken` rejects (treated as unknown-token no-op) when `requestingUserId` doesn't match the token's owner; controller passes `req.user!.id` | `token.service.ts` (`revokeToken`), `revoke.controller.ts` | `revoke-token-ownership.test.ts` + `revoke-ownership.test.ts` (7/7 passing) | LOW | None |
| REV-03 | OAuth | Token introspection (RFC 7662) | NOT_APPLICABLE / MISSING (depends on product intent) | No `introspect` code found | N/A | NONE | LOW | Implement if resource-server introspection is a product requirement |

## Discovery

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| DISC-01 | OIDC | Issuer metadata internally consistent, no environment crossover | VERIFIED | `issuer = env.AUTH_SERVER_URL`, no `req.headers.host` usage | Discovery endpoint | NONE | HIGH | None |
| DISC-02 | OIDC | Discovery document accuracy vs. implementation | VERIFIED | Grants/response-types/PKCE-methods cross-checked against enforcement code | Discovery endpoint | NONE | MEDIUM | None |

## JWKS

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| JWKS-01 | Crypto | Public material only, no private JWK params | VERIFIED | `crypto.createPublicKey(key.publicKey).export({format:"jwk"})` | JWKS endpoint | NONE | CRITICAL | None |
| JWKS-02 | Crypto | Unique `kid` | VERIFIED | `crypto.randomUUID()` + `@unique` | Key service | NONE | HIGH | None |
| JWKS-03 | Crypto | Safe caching, supports rollover | WEAK | 1-hour `Cache-Control` on JWKS response | JWKS endpoint | NONE | LOW | Consider shorter max-age or cache-busting on rotation |
| JWKS-04 | Crypto | Rollover grace period (old keys stay published) | VERIFIED | 10-day active, 20-day total lifespan | Key repository | NONE | HIGH | None |
| JWKS-05 | OAuth | Rotation endpoint authorization | VERIFIED | `authenticate + requireClient`, rate-limited | Keys routes | NONE | HIGH | None |
| JWKS-06 | Crypto | Rotation creates no verification blackout | VERIFIED | Old key deactivated not deleted, remains valid until `expiresAt` | Key service | NONE | HIGH | None |
| JWKS-07 | Crypto | Emergency/hard key revocation | **VERIFIED — Finding OAUTH-09 (MEDIUM), closed via Ticket SEC-019** | `POST /internal-admin/signing-keys/:kid/revoke` (dedicated `authcore.signing_keys.revoke` permission, audit-logged, immediate Redis cache invalidation) | `key.service.ts`, `internal-admin/signing-keys.controller.ts` | `key-emergency-revocation.test.ts` + `signing-key-revoke-route.test.ts` (7/7 passing) | MEDIUM | None — schema migration applied and `prisma/seed.ts` re-run in the local dev environment; repeat in any other real deployment target |
| JWKS-08 | Availability | Unknown-`kid` abuse resistance | **VERIFIED — Finding OAUTH-13 (LOW), closed via Ticket SEC-015** | 30s negative caching in `getKeyByKid`, plus `jwksUnknownKidCacheHits`/`Misses` metrics | `key.service.ts` | `key-negative-caching.test.ts` (4/4 passing) | LOW | None |

## SDK-Side Validation

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| SDK-01 | OAuth | JWKS URL not attacker-influenceable (no SSRF) | VERIFIED | Derived from fixed configured issuer via discovery | SDK `client.ts`/`jwks.ts` | NONE | HIGH | None |
| SDK-02 | Crypto | Algorithm allowlist on SDK verification | VERIFIED | `jose` `{ algorithms: ["RS256"] }` for both token types | SDK `verify.ts` | NONE | CRITICAL | None |
| SDK-03 | OIDC | `iss`/`aud` validated for ID tokens | VERIFIED | `verifyIdToken` passes both options | SDK `verify.ts` | NONE | HIGH | None |
| SDK-04 | OAuth | `iss`/`aud` validated for access tokens | **VERIFIED — Finding OAUTH-10 (MEDIUM), closed via Ticket SEC-010** | `verifyAccessToken` now passes `issuer`/`audience` to `jwtVerify`, matching `verifyIdToken` | `packages/authcore-sdk/src/verify.ts`, `client.ts` | `verify-access-token.test.ts` (3/3 passing) | MEDIUM | Publish a new `@authcore/sdk` version with release notes calling out this behavior tightening |
| SDK-05 | Crypto | Session cookie AES-256-GCM correctness | VERIFIED | Random 96-bit IV per call, auth tag verified | SDK `session.ts` | NONE | HIGH | None |
| SDK-06 | Crypto | Session cookie key derivation | WEAK | Plain `sha256(secret)`, not a proper KDF | SDK `session.ts` | NONE | LOW | Use HKDF or similar if defense-in-depth against a weak configured secret is desired |
| SDK-07 | Session | `secure` cookie flag correctness | WEAK | Gated on literal `NODE_ENV==="production"`, not protocol-aware | SDK `session.ts` | NONE | MEDIUM | Base on protocol/deployment config rather than `NODE_ENV` string match |
| SDK-08 | OAuth | Token-type confusion resistance | UNVERIFIED | No `token_use` check on SDK side; server-side claim shape not conclusively confirmed | SDK `verify.ts` | NONE | MEDIUM | Resolve jointly with IDTOK-07 |

## Browser Callback Handling / Dangerous Patterns

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| BRWS-01 | Web | No tokens in `localStorage`/`sessionStorage` | VERIFIED | Zero token-named `localStorage.setItem` calls repo-wide across all 4 apps + SDK | Frontend code | NONE | CRITICAL | None |
| BRWS-02 | Web | Implicit grant absent | VERIFIED (absent) | Rejected server-side | N/A | NONE | CRITICAL | None |
| BRWS-03 | Web | ROPC (password grant) absent | VERIFIED (absent) | Rejected server-side | N/A | NONE | CRITICAL | None |
| BRWS-04 | Web | Wildcard redirects absent | VERIFIED (absent) | Exact-match only | N/A | NONE | CRITICAL | None |
| BRWS-05 | Web | Bearer tokens in query strings absent | VERIFIED (absent) | No `req.query.access_token` reads found | N/A | NONE | HIGH | None |
| BRWS-06 | Web | Debug/verbose logging of request parameters | **VERIFIED — Finding OAUTH-14 (INFORMATIONAL), closed via Ticket SEC-016** | `console.log(query)` removed outright from `authorize.validator.ts` | Authorization endpoint | `authorize-validator-no-query-log.test.ts` (3/3 passing) | INFORMATIONAL | None |

## Sessions

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| SESS-01 | Session | `UserSession` identifier entropy | VERIFIED | `crypto.randomBytes(32)` (256-bit) | Session service | NONE | HIGH | None |
| SESS-02 | Session | `UserSession` hashed at rest | **CODE COMPLETE, TRANSITION PENDING — Finding SESSION-04 (MEDIUM), Ticket SEC-050** | New sessions hashed (SHA-256) matching `SsoSession`; legacy raw rows dual-looked-up and left to age out naturally over ~7 days (no backfill, by design) | Session repository | `session-token-hashing.test.ts` (6/6 passing) | MEDIUM | Monitor `sessionTokenLookupsLegacy` metric in production; remove the raw-value fallback once it reaches zero |
| SESS-03 | Session | Absolute expiry enforced per-request | VERIFIED | `expiresAt` checked in `validateSession()`/`authenticate` | Middleware | NONE | HIGH | None |
| SESS-04 | Session | Idle/sliding timeout | MISSING | Only `lastActiveAt` bumped; `expiresAt` never extended | Session service | NONE | LOW | Add if idle-timeout policy is desired |
| SESS-05 | Session | Cookie `maxAge` consistent with DB expiry | **VERIFIED — Finding SESSION-08 (LOW), closed via Ticket SEC-053 (pending deployment)** | Cookie 7d, matching DB `SESSION_TTL` 7d, at all `session_token`-setting call sites | Auth controller, passkey controller | `session-token-cookie-maxage.test.ts` (2/2) | LOW | None |
| SESS-06 | Session | Fixation resistance | VERIFIED | No pre-auth session cookie exists | Auth controller | NONE | HIGH | None |
| SESS-07 | Session | Rotation after MFA completion | VERIFIED | Fresh `sessionToken` minted only post-MFA; no pre-MFA cookie exists | Auth controller | NONE | HIGH | None |
| SESS-08 | Session | Concurrent-session limit | MISSING (Finding SESSION-06, INFORMATIONAL) | No cap logic | Session service | NONE | INFORMATIONAL | Product decision |
| SESS-09 | Session | Session-revocation IDOR protection | VERIFIED | `session.userId !== req.user.id` check with admin bypass | Session controller | NONE | HIGH | None |
| SESS-10 | Session | "Revoke all sessions" revokes refresh/access tokens too | **VERIFIED — Finding SESSION-05 (MEDIUM), closed via Ticket SEC-051** | Self-service `revokeAllSessions` now calls the new shared `securityRevocationService.revokeAllForUser` primitive (also used by SEC-024/SEC-049), which revokes `UserSession`, `RefreshToken`, and blacklists `AccessToken` together | `session.controller.ts`, `security/security-revocation.service.ts` | `revoke-all-sessions-tokens.test.ts` (2/2), `revoke-all-sessions-route.test.ts` (1/1) | MEDIUM | None |

## Global SSO

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| SSO-01 | Session | `SsoSession` identifier entropy | VERIFIED | `crypto.randomBytes(32)` (256-bit) | SSO service | NONE | HIGH | None |
| SSO-02 | Session | `SsoSession` hashed at rest | VERIFIED | SHA-256, explicit schema comment | SSO service | NONE | HIGH | None |
| SSO-03 | OAuth | Account-selection bound to browser's actual SSO session | VERIFIED | `isRecognized()` keyed lookup on `(hash(cookie), userId)` | SSO controller | NONE | CRITICAL | None |
| SSO-04 | Session | Revoked on logout | **VERIFIED — Finding SESSION-01 (HIGH), closed via Ticket SEC-044** | `ssoService.revokeAccount()` deletes the caller's `SsoSession` row; wired into `logout()` | Auth controller / SSO service | `sso-session-revoke-on-logout.test.ts` (4/4), `logout-sso-revocation.test.ts` (2/2) | HIGH | None |

## Cross-Application Session Boundaries

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| XAPP-01 | Session | Cookie `Domain`/`Path` scoping between apps | MISSING | No cookie sets `Domain` or `Path` anywhere | Cookie-setting code | NONE | HIGH | Use subdomain-scoped or fully host-separated architecture |
| XAPP-02 | Session | App-context resolution not spoofable by client | **VERIFIED — Finding SESSION-02 (HIGH), mitigated via Ticket SEC-045** | `resolveAppType()` now resolves strictly from server-verified Origin/Referer against the CORS allowlist; `x-app-type` demoted to a logged, non-authoritative hint | `lib/app-type.ts` | `app-type-origin-authoritative.test.ts` (8/8 passing) | HIGH | None |
| XAPP-03 | Session | Browser-enforced cookie isolation for the highest-privilege app | **VERIFIED for admin, PARTIAL overall — Finding SESSION-02 (HIGH), mitigated via Ticket SEC-046 (Path-scoping option)** | `admin_access_token`/`admin_refresh_token` carry `Path=/internal-admin`; admin frontend's own login/me/logout calls moved to matching `/internal-admin/auth/*` aliases | `lib/app-type.ts` (`appCookiePath`), `internal-admin/admin-auth.routes.ts`, all per-app cookie-setting sites | `app-cookie-path.test.ts` (3/3), `login-cookie-path-scoping.test.ts` (4/4), `admin-auth-routes.test.ts` (4/4) | HIGH | console/accounts remain `Path=/` (unaddressed, lower severity); full subdomain separation (option a) is the complete fix if ever pursued |
| XAPP-03 | Session | Internal-admin session cryptographically distinct from end-user session | MISSING (by design) | Same `authenticate` path, permission-layered only | Middleware | NONE | HIGH | Consider a distinct admin credential/step-up requirement given the privilege gap |

## Disablement Enforcement

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| DISABLE-01 | OAuth | Application disablement blocks new issuance | VERIFIED | Checked at `/authorize` and `/token` | Authorize/token endpoints | NONE | HIGH | None |
| DISABLE-02 | OAuth | Application disablement revokes already-issued credentials | **VERIFIED — Finding SESSION-03 (HIGH), closed via Ticket SEC-047** | Developer-initiated `deactivate()` already cascaded correctly (found during investigation); admin-initiated `disable()` now also calls `tokenService.revokeAllTokensForApplication`, blacklisting outstanding access tokens and revoking refresh tokens across every OAuthClient under the Application | `internal-admin/applications.controller.ts`, `token.service.ts` | `application-deactivation-revocation.test.ts` (3/3), `application-disable-cascade.test.ts` (3/3) | HIGH | None |
| DISABLE-03 | OAuth | OAuth Client disablement blocks new issuance | VERIFIED | Same call sites as DISABLE-01 | Authorize/token endpoints | NONE | HIGH | None |
| DISABLE-04 | OAuth | OAuth Client disablement revokes already-issued credentials | **VERIFIED — Finding SESSION-03 (HIGH), closed via Ticket SEC-048** | Both the developer-facing `PUT /clients/:id` (enabled true→false) and the admin-facing `disableOAuthClient` now call `tokenService.revokeAllTokensForClient`; the admin path also gained audit logging it previously had none of at all | `clients/client.controller.ts`, `internal-admin/applications.controller.ts` | `client-disable-revocation.test.ts` (4/4), `oauth-client-disable-cascade.test.ts` (3/3) | HIGH | None |
| DISABLE-05 | Auth | User suspension blocks new logins | VERIFIED | `validateCredentials()` checks `isActive`/`lockedUntil` | User service (login) | NONE | HIGH | None |
| DISABLE-06 | Auth | User suspension revokes already-issued credentials | **VERIFIED — Finding SESSION-03 (HIGH), closed via Ticket SEC-049 + SEC-051** | `suspend()` automatically revokes all `UserSession`, `RefreshToken`, and blacklists `AccessToken` rows via the shared `securityRevocationService` primitive, full parity with SEC-047/SEC-048 | `internal-admin/users.service.ts` | `user-suspend-revocation.test.ts` (4/4), `user-suspend-route.test.ts` (2/2) | HIGH | None |

## Logout

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| LOGOUT-01 | Session | Server-side `UserSession` revocation on logout | VERIFIED | `sessionService.revokeSessionByToken()` called | Auth controller | NONE | HIGH | None |
| LOGOUT-02 | OAuth | Refresh-token revocation on logout | VERIFIED | `tokenService.revokeToken(refresh_token,"REFRESH")` called | Auth controller | NONE | HIGH | None |
| LOGOUT-03 | Session | Cookie clearing on logout | VERIFIED | All three app-scoped cookies cleared | Auth controller | NONE | MEDIUM | None |
| LOGOUT-04 | Session | Global SSO session revocation on logout | **VERIFIED — Finding SESSION-01 (HIGH), closed via Ticket SEC-044** | See SSO-04 | Auth controller | See SSO-04 | HIGH | None |
| LOGOUT-05 | OIDC | RP-initiated logout / `post_logout_redirect_uri` support | NOT_APPLICABLE / MISSING (product-scope question) | No such endpoint exists | N/A | NONE | LOW | Implement if RP-initiated logout is a product requirement |

## Pending MFA State

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| MFA-01 | Session | Pending-MFA state cannot reach protected resources | VERIFIED | No cookie set pre-MFA; `authenticate` hard-requires `session_token` | Auth controller / middleware | NONE | CRITICAL | None |
| MFA-02 | Session | Step-2 bound to the specific step-1 login attempt | **VERIFIED — Finding SESSION-07 (MEDIUM), closed via Ticket SEC-052 (pending deployment)** | `login()` issues a server-issued opaque `challengeToken`; `verifyMfa()` requires it and cross-checks the stored `userId` | Auth controller | `mfa-challenge-token-continuity.test.ts` (5/5) | MEDIUM | None — frontend deployment coordination outstanding |

---

## Summary Counts (Phase 2 scope only)

| Status | Count (approx., across all tables above) |
|---|---|
| VERIFIED | 53 |
| WEAK | 13 |
| PARTIAL | 10 |
| DECLARED_NOT_ENFORCED | 6 |
| MISSING | 22 |
| NOT_APPLICABLE | 3 |
| UNVERIFIED | 6 |

Counts are derived directly from the rows above and are indicative, not independently re-audited totals — the per-domain tables are the authoritative source.

---
---

# Phase 3 — Credentials, Recovery, MFA, Passkeys, Social Login, Cryptography

> Row IDs in this section use domain-specific prefixes (`PWD-`, `RESET-`, `EMAILV-`, `TOTP-`, `PKEY-`, `SOC-`, `CRYPTO-`, `SIGN-`, `WEBHOOK-`) distinct from the Phase 2 `MFA-01`/`MFA-02` row IDs above (which are unrelated matrix-row identifiers, not to be confused with the `MFA-01`..`MFA-06` **Finding IDs** introduced in this phase — see `AUTHENTICATION-SESSION-REVIEW.md`'s Phase 3 Addendum for those). Full narrative evidence lives in `AUTHENTICATION-SESSION-REVIEW.md` (Phase 3 Addendum) and `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`.

## Password Authentication

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| PWD-01 | Crypto | Password hashing algorithm/cost | VERIFIED | `bcrypt`, cost 12 | `user.service.ts` | NONE | CRITICAL | None |
| PWD-02 | Crypto | Unique per-password salt | VERIFIED | bcrypt-internal | `user.service.ts` | NONE | HIGH | None |
| PWD-03 | Crypto | Server-side pepper | MISSING | No pepper found anywhere | `user.service.ts` | NONE | LOW | Optional hardening; not required given bcrypt's own salting |
| PWD-04 | Auth | Rehash-on-login upgrade strategy | MISSING | No cost-factor check/rehash path | `user.service.ts` | NONE | LOW | Add if `SALT_ROUNDS` is ever raised |
| PWD-05 | Auth | Constant-behavior account lookup | **VERIFIED — Finding AUTH-06 (LOW), closed via Ticket SEC-026** | Not-found path now runs a dummy `bcrypt.compare` against a fixed placeholder hash | `validateCredentials()` | `login-timing-side-channel.test.ts` (2/2 passing) | LOW | None |
| PWD-06 | Auth | Breached-password screening — signup | VERIFIED (but see PWD-07) | `passwordValidator.validate` called from `startSignup` | User service | NONE | MEDIUM | None for signup coverage itself |
| PWD-07 | Auth | Breached-password screening — change/reset | **VERIFIED — Finding AUTH-01 (MEDIUM), closed via Ticket SEC-022** | `passwordValidator.validate` now called from both `changePassword` and `resetPassword` | `user.service.ts` | `password-strength-change-reset.test.ts` (5/5 passing) | MEDIUM | None |
| PWD-08 | Crypto | HIBP endpoint correctness | **VERIFIED — Finding AUTH-02 (LOW), closed via Ticket SEC-023** | Corrected to `api.pwnedpasswords.com/range/{prefix}`; both fail-open paths now logged | `password.service.ts` | `hibp-endpoint.test.ts` (5/5 passing) | LOW | None |
| PWD-09 | Auth | Minimum length enforced | VERIFIED | Effective minimum 10 chars (duplicated in two places) | zod schema / `PasswordValidator` | NONE | MEDIUM | None |
| PWD-10 | Auth | Maximum length / bcrypt-truncation handling | MISSING | No `.max()`; bcrypt silently truncates at 72 bytes | zod schema | NONE | LOW | Add explicit max-length validation |
| PWD-11 | Auth | Composition rules | MISSING (intentional, NIST-aligned) | Entropy/banned-word model instead of forced character classes | `PasswordValidator` | NONE | N/A | None — defensible design |
| PWD-12 | Crypto | Unicode normalization | MISSING | No `.normalize()` call | `user.service.ts` | NONE | LOW | Add NFC normalization before hashing |
| PWD-13 | Auth | Password-change reauthentication | VERIFIED | `currentPassword` verified via `bcrypt.compare` | `changePassword()` | NONE | HIGH | None |
| PWD-14 | Auth | Password-change session revocation | **VERIFIED — Finding AUTH-03 (HIGH), closed via Ticket SEC-024** | `changePassword()` calls `revokeAllSecurityContext`, cascading into session + token revocation, audit-logged with counts | `user.service.ts` (`changePassword`) | `password-revocation-cascade.test.ts` (3/3 passing) | HIGH | None — migration applied and verified in the local dev environment |
| PWD-15 | Auth | Account lockout DoS resistance | **PARTIALLY VERIFIED — Finding AUTH-05 (MEDIUM), device/IP-consistency signal closed via Ticket SEC-025; CAPTCHA deliberately deferred** | Distributed pattern (2+ distinct IPs) requires 3× the attempts (15) before locking; single-source unchanged (5) | `validateCredentials()`/`lockAccount()` | `lockout-ip-consistency.test.ts` (4/4 passing) | MEDIUM | `failed_login_ips` column migration applied and verified in the local dev environment; scope a follow-up CAPTCHA ticket if product signs off |

## Password Reset / Recovery

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| RESET-01 | Crypto | Reset-token entropy | VERIFIED | `crypto.randomBytes(32)` (256 bits) | `user.service.ts` | NONE | CRITICAL | None |
| RESET-02 | Crypto | Reset-token hashed storage | VERIFIED | SHA-256 hash only | `user.service.ts` | NONE | HIGH | None |
| RESET-03 | Auth | Reset-token expiry | VERIFIED | 1-hour TTL | `resetPassword()` | NONE | HIGH | None |
| RESET-04 | Auth | Single-use / atomic consumption | **VERIFIED — Finding AUTH-04 (MEDIUM), closed via Ticket SEC-030** | Atomic conditional `updateMany({ where: { tokenHash, used: false } })` checked via affected-row count before the password hash is written | `resetPassword()` | `password-reset-token-atomic-consumption.test.ts` (3/3 passing) | MEDIUM | None |
| RESET-05 | Auth | Bound to correct user | VERIFIED | Redeemed strictly via `reset.userId` | `resetPassword()` | NONE | CRITICAL | None |
| RESET-06 | Auth | Enumeration resistance (response) | VERIFIED | Identical response body for existing/non-existing email | `requestPasswordReset()` | NONE | MEDIUM | None |
| RESET-07 | Auth | Enumeration resistance (timing) | WEAK | Non-existent-email path completes faster (no row/email work) | `requestPasswordReset()` | NONE | LOW | Add dummy-work delay on not-found path |
| RESET-08 | Web | Safe redirect behavior | UNVERIFIED | No redirect logic found in `packages/server`; frontend not re-examined | Frontend (out of this pass's scope) | NONE | MEDIUM | Confirm in a follow-up pass covering `apps/accounts` |
| RESET-09 | Auth | Rate limiting on forgot/reset routes | VERIFIED | `"sensitive"` tier, 5/15min per IP | `users.routes.ts` | NONE | MEDIUM | None |
| RESET-10 | Audit | Reset request/completion audit logging | VERIFIED | `logPasswordResetRequested`/`logPasswordResetCompleted` | `user.service.ts` | NONE | MEDIUM | None |
| RESET-11 | Auth | Session revocation on successful reset | **VERIFIED — Finding AUTH-03 (HIGH), closed via Ticket SEC-024** | Same fix as PWD-14, shared finding — `resetPassword()` calls the same `revokeAllSecurityContext` helper | `user.service.ts` (`resetPassword`) | `password-revocation-cascade.test.ts` (3/3 passing) | HIGH | None — migration applied and verified in the local dev environment |

## Email Verification

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| EMAILV-01 | Crypto | Code/link entropy | VERIFIED | `crypto.randomBytes(32)` | `verification.controller.ts` | NONE | HIGH | None |
| EMAILV-02 | Crypto | Hashed storage | VERIFIED | SHA-256 hash | `verification.controller.ts` | NONE | HIGH | None |
| EMAILV-03 | Auth | Expiration | VERIFIED | 1-hour TTL | `verification.controller.ts` | NONE | MEDIUM | None |
| EMAILV-04 | Auth | Resend invalidates prior tokens | VERIFIED | `deleteMany({used:false})` before reissue | `verification.controller.ts` | NONE | LOW | None |
| EMAILV-05 | Auth | Attempt/rate limiting | **VERIFIED — Finding EMAIL-01 (LOW), closed via Ticket SEC-027** | `"sensitive"`-tier rate limiting added to both verify and resend routes | `users.routes.ts` | `email-verification-rate-limit.test.ts` (4/4 passing) | LOW | None |
| EMAILV-06 | Auth | Bound to user and specific email | PARTIAL | Bound to `userId` only; email-change feature doesn't exist so gap is currently unreachable | Schema / `verification.controller.ts` | NONE | LOW | Add `email` binding defensively if email-change is ever added |
| EMAILV-07 | Auth | Replay protection | VERIFIED | `used` flag checked+set atomically in one transaction | `verification.controller.ts` | NONE | HIGH | None |
| EMAILV-08 | Privacy | Safe logging (no raw token) | VERIFIED | No token value found in any log call | `verification.controller.ts`/`email.service.ts` | NONE | MEDIUM | None |
| EMAILV-09 | Auth | Not treated as MFA/step-up | VERIFIED | No code path uses `emailVerified` to satisfy an MFA gate | Repo-wide | NONE | HIGH | None |

## TOTP / MFA

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| TOTP-01 | Crypto | Secret generation | VERIFIED | `speakeasy.generateSecret({length:20})` | `mfa.service.ts` | NONE | CRITICAL | None |
| TOTP-02 | Crypto | Encryption at rest | **PARTIALLY VERIFIED — Finding MFA-01 (HIGH), Ticket SEC-017 code-complete, migration pending** | `mfaSecret` now encrypted (AES-256-GCM) via `packMfaSecret`/`unpackMfaSecret`, dual-read fallback retained for legacy plaintext rows until `scripts/migrate-mfa-secrets.ts` is run to completion in each environment | `mfa.service.ts` `setupMfa()`/`enableMfa()`/`disableMfa()`/`verifyTotp()` | `mfa-secret-encryption.test.ts` (13/13 passing) | HIGH | Run `scripts/migrate-mfa-secrets.ts` in every environment, confirm zero legacy rows remain, then remove the plaintext dual-read branch |
| TOTP-03 | Auth | Enrollment confirmed before enable | VERIFIED | Two-phase setup/enable split, TOTP proof required | `mfa.service.ts` | NONE | HIGH | None |
| TOTP-04 | Auth | Clock-drift window documented/limited | VERIFIED | `window: 1` (~90s total) | `mfa.service.ts` | NONE | MEDIUM | None |
| TOTP-05 | Auth | Same-timestep replay prevention | **VERIFIED — Finding MFA-02 (MEDIUM), closed via Ticket SEC-028** | Redis-backed short-TTL (90s) used-code cache (`isFreshTotpCode`, atomic `SET NX EX`) rejects exact-repeat codes at all three call sites; fails open on Redis errors specifically (not on the TOTP check itself) per explicit product decision | `mfa.service.ts` (`enableMfa`, `disableMfa`, `verifyTotp`) | `totp-replay-prevention.test.ts` (5/5 passing) | MEDIUM | None |
| TOTP-06 | Auth | Rate limiting on setup/enable/backup-verify | **VERIFIED — Finding MFA-06 (LOW), closed via Ticket SEC-032** | `rateLimitByUser("sensitive")` added to all 3 routes | `users.routes.ts` | `mfa-routes-rate-limit.test.ts` (6/6 passing) | LOW | None |
| TOTP-07 | Crypto | Recovery-code entropy | WEAK | 40 bits (5 bytes) | `mfa.service.ts` | NONE | LOW | Consider increasing entropy |
| TOTP-08 | Crypto | Recovery-code hashed storage | VERIFIED (bcrypt, stronger than schema comment claims) | `bcrypt.hash(code,10)` | `mfa.service.ts` | NONE | HIGH | None |
| TOTP-09 | Auth | Recovery-code single-use / atomicity | **VERIFIED — Finding MFA-03 (MEDIUM), closed via Ticket SEC-029** | Atomic conditional `updateMany({ where: { id, used: false } })` checked via affected-row count, mirroring SEC-007/SEC-024's pattern | `mfa.service.ts` (`verifyBackupCode`) | `backup-code-atomic-consumption.test.ts` (4/4 passing) | MEDIUM | None |
| TOTP-10 | Auth | Regeneration invalidates prior codes | VERIFIED | `deleteMany` before recreate | `mfa.service.ts` | NONE | MEDIUM | None |
| TOTP-11 | Auth | Removal reauthentication | PARTIAL | Requires valid TOTP, not password re-entry | `disableMfa()` | NONE | MEDIUM | Acceptable alternative; document as intentional |
| TOTP-12 | Auth | Final-compliant-method removal protection | **VERIFIED — Finding MFA-04 (LOW), closed via Ticket SEC-031** | `disableMfa()` blocks (`409 mfa_required_by_policy`) if the user has an active consent with a REQUIRED-mfa Application and no passkey alternative | `disableMfa()`, `security-policy.service.ts` (`hasActiveRequiredMfaDependency`) | `mfa-disable-policy-gate.test.ts` (5/5), `security-policy-mfa-dependency.test.ts` (3/3) | LOW | None |
| TOTP-13 | Auth | MFA reset/support-bypass risk | VERIFIED absent (no such feature exists) | Full search of `internal-admin` found no MFA-reset/bypass action | N/A | NONE | N/A | None |
| TOTP-14 | Auth | Global-credential vs. Application-policy separation | VERIFIED | `User.mfaEnabled` (global) vs. `Application.mfaPolicy` (per-app) | `security-policy.service.ts` | NONE | MEDIUM | None |
| TOTP-15 | Session | MFA result bound to authorization session | **VERIFIED — Finding MFA-05/SESSION-07 (MEDIUM), closed via Ticket SEC-052 (pending deployment)** | Both `/oauth/security/*` and legacy `/verify-mfa` now enforce continuity binding (`sessionId:userId` and challenge-token respectively) | `auth.controller.ts` vs. `security-step.controller.ts` | `mfa-challenge-token-continuity.test.ts` (5/5) | MEDIUM | None — frontend deployment coordination outstanding |
| TOTP-16 | Audit | MFA event logging | VERIFIED | `MFA_SETUP/ENABLED/DISABLED/VERIFIED/FAILED` all logged | `audit.service.ts` call sites | NONE | MEDIUM | None |

## Passkeys / WebAuthn

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| PKEY-01 | WebAuthn | RP ID fixed, server-derived | VERIFIED | `env.PASSKEY_RP_ID` / `AUTH_SERVER_URL` hostname | `passkey.service.ts` | NONE | CRITICAL | None |
| PKEY-02 | WebAuthn | Allowed origins exact, not reflected | VERIFIED | Hardcoded-from-env array | `passkey.service.ts` | NONE | CRITICAL | None |
| PKEY-03 | WebAuthn | Environment separation (no dev origins in prod) | PARTIAL | No code-level guard; env defaults to `localhost` | `env.ts` | NONE | MEDIUM | Add a production-mode guard rejecting non-HTTPS/localhost origins |
| PKEY-04 | WebAuthn | Challenge randomness | VERIFIED | Via `@simplewebauthn/server` | `passkey.service.ts` | NONE | CRITICAL | None |
| PKEY-05 | WebAuthn | Challenge expiration | VERIFIED | 5-minute Redis TTL | `passkey.service.ts` | NONE | HIGH | None |
| PKEY-06 | WebAuthn | Challenge single-use (login) | VERIFIED | Deleted before verification | `verifyLogin()` | NONE | HIGH | None |
| PKEY-07 | WebAuthn | Challenge single-use (registration) | **VERIFIED — Finding PASSKEY-02 (LOW), closed via Ticket SEC-034** | Deleted immediately upon retrieval, before verification, regardless of outcome — matches PKEY-06's pattern | `verifyRegistration()` | `passkey-registration-challenge-single-use.test.ts` (3/3 passing) | LOW | None |
| PKEY-08 | WebAuthn | Registration bound to authenticated user | VERIFIED | `req.user!.id` only; no client-supplied `userId` | `passkey.controller.ts` | NONE | CRITICAL | None |
| PKEY-09 | WebAuthn | Login user resolution via server-side lookup | VERIFIED | Resolved via `findByCredentialId`, not client input | `passkey.service.ts` | NONE | CRITICAL | None |
| PKEY-10 | WebAuthn | User-verification policy | **VERIFIED — Finding PASSKEY-01 (MEDIUM), closed via Ticket SEC-033** | `userVerification: "required"` at both registration and login | `passkey.service.ts` | `passkey-user-verification.test.ts` (4/4 passing) | MEDIUM | Complete the compatibility-monitoring period called for in the ticket's own definition-of-done |
| PKEY-11 | WebAuthn | Discoverable-credential setting deliberate | VERIFIED | `residentKey: "required"`, consistent with usernameless login | `passkey.service.ts` | NONE | MEDIUM | None |
| PKEY-12 | WebAuthn | Credential-ID uniqueness | VERIFIED (schema); WEAK error handling | `@unique` constraint; unhandled P2002 → generic 500 | `passkey.repository.ts` | NONE | LOW | Add a dedicated duplicate-credential error handler |
| PKEY-13 | WebAuthn | Public-key-only storage | VERIFIED | No private key material stored | `passkey.service.ts` | NONE | CRITICAL | None |
| PKEY-14 | WebAuthn | Explicit algorithm allowlist | **VERIFIED — Finding PASSKEY-04 (INFORMATIONAL), closed via Ticket SEC-036** | `supportedAlgorithmIDs: [-8, -7, -257]` declared explicitly | `passkey.service.ts` | `passkey-algorithm-allowlist.test.ts` (1/1 passing) | INFORMATIONAL | None |
| PKEY-15 | WebAuthn | Attestation policy explicit | VERIFIED | `attestationType: "none"` | `passkey.service.ts` | NONE | LOW | None |
| PKEY-16 | WebAuthn | Signature/counter handling, multi-device safe | VERIFIED | Delegated to `@simplewebauthn/server` | `passkey.service.ts` | NONE | HIGH | None |
| PKEY-17 | WebAuthn | Backup state handled as metadata only | VERIFIED | Stored/shown, never gates logic | `passkey.service.ts` | NONE | LOW | None |
| PKEY-18 | WebAuthn | Transports treated as hint only | VERIFIED | Never used for trust decisions | `passkey.service.ts` | NONE | LOW | None |
| PKEY-19 | Auth | Registration requires reauthentication | VERIFIED | Email-OTP step-up required (`consumeVerification`) | `passkey.controller.ts` | NONE | HIGH | None |
| PKEY-20 | Auth | Removal requires reauthentication | **VERIFIED — Finding PASSKEY-03 (MEDIUM), closed via Ticket SEC-035** | `consumeVerification(userId, "passkey_remove")` required before delete; `apps/accounts` and `apps/authcore-console` both trigger the request/confirm step-up before calling delete | `passkey.controller.ts` `remove()`, both apps' passkey-settings UI | `passkey-remove-step-up.test.ts` (4/4 passing) | MEDIUM | None — pending real deployment only |
| PKEY-21 | Auth | Passkey login satisfies MFA policy | VERIFIED (explicit design decision) | Deliberate, commented bypass of TOTP step | `passkey.controller.ts` | NONE | MEDIUM | Acceptable given PKEY-10 is remediated |
| PKEY-22 | WebAuthn | Cross-user credential attachment prevented | VERIFIED | See PKEY-08 | `passkey.service.ts` | NONE | CRITICAL | None |
| PKEY-23 | Web | Safe error handling (no internal leakage) | VERIFIED | Generic error messages only in production | `error.middleware.ts` | NONE | MEDIUM | None |
| PKEY-24 | Audit | Registration/removal/login audit events | **VERIFIED — Finding PASSKEY-05 (INFORMATIONAL), closed via Ticket SEC-037** | Failed registration now logs `logPasskeyFailed`, symmetric with the login path | `passkey.controller.ts` | `passkey-registration-failure-audit.test.ts` (3/3 passing) | INFORMATIONAL | None |

## Social Login / Identity Brokering

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| SOC-01 | OAuth | Per-Application provider credential isolation | VERIFIED | AES-256-GCM per-Application encrypted secret | `client-oauth-provider.service.ts` | NONE | HIGH | None |
| SOC-02 | OAuth | No fallback to first-party credentials | VERIFIED absent | `federated-identity.service.ts` always requires per-Application config | `federated-identity.service.ts` | NONE | HIGH | None |
| SOC-03 | OAuth | State generation/validation/single-use | VERIFIED (all 3 flows) | Random, TTL'd, deleted-on-use | Google/GitHub/federated services | NONE | CRITICAL | None |
| SOC-04 | OIDC | Nonce generation (Google) | **PARTIAL — Ticket SEC-039** | Nonce now generated and sent outbound (`getAuthUrl`), but not validated against the ID token, since the ID token itself is still never decoded/validated anywhere (see SOC-06/SOC-07/SOC-08) — genuine nonce validation is blocked on those separate, still-open findings | `google-auth.service.ts` | `social-login-pkce-nonce.test.ts` (5/5, covers generation only) | MEDIUM | Add nonce validation once/if ID-token decoding (SOC-07/SOC-08) is implemented |
| SOC-05 | OAuth | PKCE with upstream providers | **VERIFIED — Ticket SEC-039** | `code_challenge`/`code_challenge_method=S256` sent on outbound requests for both providers (first-party AuthCore dashboard flow only — not extended to `federated-identity.service.ts`'s separate BYO-provider flow, out of this ticket's stated scope); `code_verifier` included at token-exchange time when supplied | Google/GitHub services | `social-login-pkce-nonce.test.ts` (5/5 passing) | LOW | Consider extending to the federated/BYO-provider flow as a follow-up |
| SOC-06 | OAuth | Callback-to-transaction binding | VERIFIED | Derived from validated, single-use `state` record only | `federated-identity.service.ts` | NONE | CRITICAL | None |
| SOC-07 | OIDC | Issuer validation (Google ID token) | **MISSING** | ID token never decoded/verified; identity via userinfo REST call instead | `google-auth.service.ts` | NONE | MEDIUM | Verify ID token `iss`/`aud` explicitly, or document the userinfo-call substitute as the deliberate design |
| SOC-08 | OIDC | Audience validation | **MISSING**, same reasoning as SOC-07 | — | `google-auth.service.ts` | NONE | MEDIUM | See SOC-07 |
| SOC-09 | Privacy | Provider tokens not persisted | VERIFIED | No schema field for end-user provider tokens | Schema / service files | NONE | HIGH | None |
| SOC-10 | Privacy | Provider tokens not logged | VERIFIED (success path); minor caveat on error-body logging | Only error-response bodies logged on failure | `google-auth.service.ts` | NONE | MEDIUM | None |
| SOC-11 | OAuth | Email-verification semantics — Google | VERIFIED | Hard `email_verified` gate before linking | `google-auth.service.ts` | NONE | CRITICAL | None |
| SOC-12 | OAuth | Email-verification semantics — GitHub / unverified-email takeover prevention | **VERIFIED — Finding SOCIAL-01 (MEDIUM, downgraded from HIGH in Phase 5 validation — see AUDIT-VALIDATION.md), closed via Ticket SEC-038** | Linking email now resolved exclusively via `/user/emails`' `e.primary && e.verified` filter; `profile.email` never used for account-matching | `github-auth.service.ts` | `github-linking-email-verified.test.ts` (4/4 passing) | MEDIUM | Consider a one-time audit of existing GitHub-linked accounts for pre-fix linkages (lower-priority follow-up, not a blocker) |
| SOC-13 | Auth | Explicit link/unlink with reauthentication | NOT_APPLICABLE (feature doesn't exist) | No link/unlink endpoint found anywhere | N/A | NONE | N/A | Design reauthentication requirement if this feature is ever added |
| SOC-14 | Auth | Unlink cannot strand an account | NOT_APPLICABLE, same reasoning as SOC-13 | — | N/A | NONE | N/A | See SOC-13 |
| SOC-15 | Web | Defensive parsing of provider responses | WEAK | Blind `as Type` casts, no runtime schema validation | Google/GitHub services | NONE | LOW | Add zod validation of provider response shapes |
| SOC-16 | Web | SSRF via BYO-provider metadata/discovery URLs | VERIFIED absent — no such capability exists | Fixed 2-provider enum, hardcoded endpoint URLs, no discovery-URL schema field | `client-oauth-provider.service.ts` / schema | NONE | N/A | None |

## Cryptography, Signing Keys, Webhooks

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| CRYPTO-M01 | Crypto | AEAD (AES-256-GCM) correctness | VERIFIED | Auth tag verified before decrypt finalizes | `encryption.service.ts` | NONE | CRITICAL | None |
| CRYPTO-M02 | Crypto | No unsafe unauthenticated encryption (no bare CBC) | VERIFIED | GCM used throughout | `encryption.service.ts` | NONE | CRITICAL | None |
| CRYPTO-M03 | Crypto | Nonce uniqueness | VERIFIED | Fresh `randomBytes` per call | `encryption.service.ts` | NONE | CRITICAL | None |
| CRYPTO-M04 | Crypto | IV length standard (12 bytes) | **WEAK — Finding CRYPTO-03 (LOW)** | 16 bytes used instead | `encryption.service.ts` | NONE | LOW | Optional alignment to 12 bytes |
| CRYPTO-M05 | Crypto | Secure random number generation | VERIFIED | `crypto.randomBytes` used throughout, no `Math.random()` found | Repo-wide | NONE | CRITICAL | None |
| CRYPTO-M06 | Crypto | Purpose-separated keys | PARTIAL | One symmetric key protects two distinct purposes | `encryption.service.ts` | NONE | LOW | Consider purpose-derived subkeys via HKDF |
| CRYPTO-M07 | Crypto | Signing/encryption key separation | VERIFIED | RSA signing keys distinct from the AES encryption key | `key.service.ts` / `encryption.service.ts` | NONE | HIGH | None |
| CRYPTO-M08 | Crypto | Dev/prod key separation | UNVERIFIED (operational) | Env-sourced; actual separation not confirmable from code | N/A | NONE | HIGH | Confirm operationally |
| CRYPTO-M09 | Crypto | Key versioning | **MISSING — Finding CRYPTO-02 (MEDIUM)** | No version tag in ciphertext format | `encryption.service.ts` | NONE | MEDIUM | Add key-version tagging |
| CRYPTO-M10 | Crypto | Ciphertext versioning | **MISSING** | Same gap as CRYPTO-M09 | `encryption.service.ts` | NONE | LOW | Add format-version tagging |
| CRYPTO-M11 | Crypto | Associated data (AAD) | **MISSING — Finding CRYPTO-01 (MEDIUM)** | No AAD parameter anywhere | `encryption.service.ts` | NONE | MEDIUM | Bind ciphertext to owning record via AAD |
| CRYPTO-M12 | Crypto | Fail-closed decryption | VERIFIED | Throws on auth-tag mismatch, uncaught/unsuppressed | `encryption.service.ts` | NONE | CRITICAL | None |
| CRYPTO-M13 | Crypto | Old-key decryption after rotation | **MISSING — Finding CRYPTO-02 (MEDIUM)** | No rotation support at all; any rotation bricks existing data | `encryption.service.ts` | NONE | MEDIUM | See CRYPTO-M09 |
| CRYPTO-M14 | Crypto | New-key encryption after rotation | N/A (no rotation mechanism exists) | — | — | NONE | N/A | See CRYPTO-M09 |
| CRYPTO-M15 | Crypto | Envelope-encryption readiness | MISSING | Single-layer key use, no envelope structure | `encryption.service.ts` | NONE | LOW | Evaluate for future hardening |
| CRYPTO-M16 | Crypto | KMS/HSM readiness | MISSING | Raw env-var key, no KMS/HSM integration | `encryption.service.ts` | NONE | MEDIUM | Evaluate for production hardening |
| CRYPTO-M17 | Crypto | Raw private-key memory exposure | VERIFIED safe | Decrypted fresh per operation, never cached (not even in Redis) | `key.repository.ts` | NONE | HIGH | None |
| CRYPTO-M18 | OAuth | Signing-operation authorization boundaries | **VERIFIED — Finding CRYPTO-08 (LOW), closed via Ticket SEC-020** | `getKeyForSigning` now re-verifies `oauthClientId` on the explicit-`kid` path, rejecting a mismatch identically to an unknown `kid` | `key.service.ts` | `get-key-for-signing-ownership.test.ts` (3/3 passing) | LOW | None |
| CRYPTO-M19 | Crypto | Emergency key rotation (encryption keys) | MISSING | No emergency-rotation procedure; tied to CRYPTO-M09's rotation gap | `encryption.service.ts` | NONE | MEDIUM | See CRYPTO-M09 |
| CRYPTO-M20 | Ops | Backup protection | UNVERIFIED (operational) | Outside repository scope | N/A | NONE | MEDIUM | Confirm operationally |
| CRYPTO-M21 | Privacy | Log/trace redaction of decrypted secrets | VERIFIED (static analysis only) | No decrypted value found in any log call | `key.service.ts` and others | NONE | HIGH | None |
| SIGN-01 | Crypto | TOTP-secret encryption at rest | **PARTIALLY VERIFIED — Finding MFA-01 (HIGH), Ticket SEC-017 code-complete, migration pending** | See TOTP-02 (same finding, cross-listed here for cryptographic-inventory completeness) | `mfa.service.ts` | `mfa-secret-encryption.test.ts` (13/13 passing) | HIGH | See TOTP-02 |
| SIGN-02 | Crypto | Webhook-secret encryption at rest | **PARTIALLY VERIFIED — Finding CRYPTO-04 (HIGH), Ticket SEC-018 code-complete, migration pending** | `secret` now encrypted (AES-256-GCM) via `packWebhookSecret`/`unpackWebhookSecret`, dual-read fallback retained for legacy plaintext rows until `scripts/migrate-webhook-secrets.ts` is run to completion in each environment | `webhooks.controller.ts`/`.service.ts` | `webhook-secret-encryption.test.ts` + `webhook-create-secret-encrypted.test.ts` (8/8 passing) | HIGH | Run `scripts/migrate-webhook-secrets.ts` in every environment, confirm zero legacy rows remain, then remove the plaintext dual-read branch |
| WEBHOOK-01 | Crypto | Webhook secret entropy | VERIFIED | `crypto.randomBytes(32)` | `webhooks.controller.ts` | NONE | HIGH | None |
| WEBHOOK-02 | Crypto | HMAC-SHA256 signing construction | VERIFIED | Sign-what-you-send pattern, no canonicalization mismatch risk | `webhooks.service.ts` | NONE | HIGH | None |
| WEBHOOK-03 | OAuth | Timestamp and event-ID signed | VERIFIED | Both are fields inside the HMAC-covered JSON payload | `webhooks.service.ts` | NONE | MEDIUM | None |
| WEBHOOK-04 | OAuth | Replay window enforced/documented for receivers | UNVERIFIED | Means exist (signed timestamp); no documentation found in this package | N/A | NONE | LOW | Document a recommended receiver-side replay window |
| WEBHOOK-05 | Crypto | Timing-safe signature comparison | VERIFIED, with a robustness caveat — see Finding CRYPTO-05 (LOW) | `crypto.timingSafeEqual`, but throws on length mismatch instead of returning `false` | `webhooks.service.ts` | NONE | LOW | Add a length pre-check |
| WEBHOOK-06 | Crypto | Secret rotation with overlap | **MISSING — Finding CRYPTO-06 (LOW)** | No rotation endpoint found | `webhooks` module | NONE | LOW | Add rotate-secret action with overlap window |
| WEBHOOK-07 | Web | SSRF protection on delivery URL | **MISSING — Finding CRYPTO-07 (MEDIUM)** | No validation of `sub.url` against internal/private ranges; unrestricted redirect-following | `webhooks.service.ts` `sendToWebhook()` | NONE | MEDIUM | Validate and re-validate resolved IP; restrict redirects |
| WEBHOOK-08 | Web | Retry safety (bounded, no amplification) | VERIFIED | `MAX_RETRIES=3`, fixed backoff, parallel-per-subscription not per-event-multiplied | `webhooks.service.ts` | NONE | MEDIUM | None |
| WEBHOOK-09 | Privacy | No internal-header leakage in delivery | VERIFIED | Only `Content-Type`/`X-Webhook-Signature` sent | `webhooks.service.ts` | NONE | HIGH | None |

## Signing-Key Lifecycle (Phase 3 crypto-generation detail, extending Phase 2's JWKS-0x rows)

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| SIGNLIFE-01 | Crypto | RSA-2048 generation via `node:crypto` | VERIFIED | `generateKeyPairSync` | `key.service.ts` | NONE | CRITICAL | None |
| SIGNLIFE-02 | Crypto | Private key encrypted at rest | VERIFIED | AES-256-GCM via `encryption.service.ts` | `key.repository.ts` | NONE | CRITICAL | None |
| SIGNLIFE-03 | Ops | External custody (KMS/HSM) | MISSING | Application-layer encryption only, no KMS/HSM | `key.service.ts` | NONE | MEDIUM | Evaluate for production hardening |
| SIGNLIFE-04 | Audit | Generation/activation/rotation/retirement audit events | UNVERIFIED | Not directly confirmed in Phase 2 or Phase 3 passes | `audit.service.ts` (unconfirmed) | NONE | MEDIUM | Confirm in a follow-up pass |
| SIGNLIFE-05 | Ops | Failure recovery mid-rotation | UNVERIFIED | No code path found handling a partial-rotation failure | `key.service.ts` | NONE | MEDIUM | Confirm/add transactional rotation handling |

---

## Phase 3 Summary Counts

| Status | Count (approx., across all Phase 3 tables above) |
|---|---|
| VERIFIED | 46 |
| WEAK | 12 |
| PARTIAL | 6 |
| MISSING | 24 |
| NOT_APPLICABLE | 4 |
| UNVERIFIED | 8 |

Counts are derived directly from the Phase 3 rows above and are indicative, not independently re-audited totals — the per-domain tables are the authoritative source. Combined with the Phase 2 summary above, the full audit-to-date spans roughly 99 VERIFIED, 25 WEAK, 16 PARTIAL, 6 DECLARED_NOT_ENFORCED, 46 MISSING, 7 NOT_APPLICABLE, and 14 UNVERIFIED control rows.

---
---

# Phase 4 — Authorization Domains, Multi-Tenancy, API/Web Security, Abuse Resistance, Logging, Infrastructure

> Full narrative evidence for this section lives in `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` and `INFRASTRUCTURE-OPERATIONS-REVIEW.md`. The exhaustive route-by-route authorization table (60+ rows) lives in `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` §2 and is not reproduced here to avoid triplication — this section covers the checklist-style controls only.

## Authorization Domains & Multi-Tenancy

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| TEN-01 | AuthZ | Internal-admin domain structurally separate from workspace/developer domain | VERIFIED | Distinct `AdminRole`/`AdminPermission` tables, `requireInternalAdmin` never satisfiable by workspace/Application roles | `admin-permission.middleware.ts` | NONE | CRITICAL | None |
| TEN-02 | AuthZ | Application end-user RBAC domain structurally separate from the other two | VERIFIED | Distinct `ApplicationRole`/`ApplicationPermission`/`ApplicationUserRole` schema | Identity routes | NONE | CRITICAL | None |
| TEN-03 | AuthZ | No shared middleware/role/permission string across domains | **VERIFIED — Finding TENANT-02 (LOW), closed via Ticket SEC-003** | All 13 confirmed call sites (route-level `requireAdmin` gates + inline `isOwner\|\|isAdmin` bypasses) migrated to `permissionService.isInternalAdmin`/`requireInternalAdmin`, backed by `AdminUserRole`; legacy `requireAdmin` middleware deleted | `admin-permission.middleware.ts`, `client.middleware.ts`, `application.middleware.ts`, `application.controller.ts`, `client.controller.ts`, `session.controller.ts`, `audit.routes.ts`, `applications.routes.ts`, `clients.routes.ts`, `metrics.routes.ts` | `no-legacy-admin-role-check.test.ts` + `client-application-admin-migration.test.ts` + `session-admin-bypass.test.ts` + route-level additions (68/68 passing) | LOW | None — `scripts/migrate-admin-roles.ts` run against the local dev environment (the sole legacy-flagged account already held the equivalent grant); run again in any other real deployment target before assuming the same |
| TEN-04 | AuthZ | Single global-audit-visibility mechanism | **VERIFIED — Finding TENANT-03 (LOW), closed via Ticket SEC-004** | `/audit/*`'s admin section (6 routes + controller methods) removed outright; `/internal-admin/audit-logs` (`authcore.audit_logs.read`) is now the sole platform-wide audit-visibility path — confirmed zero frontend/SDK consumers of the removed routes before removal | `audit.routes.ts`, `audit.controller.ts`, `internal-admin.routes.ts` | `audit-routes-consolidation.test.ts` (9/9 passing) | LOW | None |
| TEN-05 | Tenancy | Cross-workspace access to Applications/Clients/ApiKeys/Webhooks/SigningKeys | VERIFIED safe | `requireWorkspace`/`requireApplication`/`requireClient`, double-checked at controller layer for webhooks/api-keys | Multiple middleware + controllers | NONE | CRITICAL | None |
| TEN-06 | Tenancy | Cross-Application access to OAuth clients/provider config | **VERIFIED — remediated by Ticket SEC-001, Finding TENANT-01 closed** | `requireApplication` added to all 5 routes (`applications.routes.ts`); enforcement confirmed by direct code read and by `applications-tenant-isolation.test.ts` (14 passing tests: non-owner 403 on all 5 routes, owner/admin succeed, 404 on nonexistent application, sibling-route regression check) | `applications.routes.ts`, `middleware/application.middleware.ts` | `packages/server/src/applications/__tests__/applications-tenant-isolation.test.ts` (14/14 passing) | N/A (remediated) | None — remediated; residual observability work (dedicated `CROSS_TENANT_ACCESS_DENIED` audit category) tracked separately in the Phase 2 backlog |
| TEN-07 | Tenancy | Cross-client access to API keys/webhooks/signing keys | VERIFIED safe | `requireClient` + explicit double-check in controllers | `webhooks.controller.ts`, `api-keys.controller.ts` | NONE | CRITICAL | None |
| TEN-08 | Tenancy | Client-secret rotation ownership check | **VERIFIED — Finding TENANT-04 (MEDIUM), closed via Ticket SEC-002** | Service-layer `clientRepository.isOwner(clientId, userId)` check confirmed present in `client.service.ts::rotateSecret`, rejects with 403 before secret read/rotation | `client.service.ts` `rotateSecret` | `client-service-rotate-secret.test.ts` + `rotate-secret-route.test.ts` (7/7 passing) | MEDIUM | None |
| TEN-09 | Tenancy | User-controlled tenant identifiers trusted on writes | VERIFIED absent | `workspaceId`/`applicationId`/`clientId` always re-derived from a verified relationship, except within TENANT-01's gap | Multiple | NONE | CRITICAL | None (pending TENANT-01 fix) |
| TEN-10 | Tenancy | Mass assignment prevention | VERIFIED | zod schemas restrict update fields before reaching Prisma; no raw `...req.body` spreads found | `application.service.ts`, `client.controller.ts`, `workspace.service.ts` | NONE | HIGH | None |
| TEN-11 | Tenancy | Role escalation (self-service) prevention | VERIFIED absent | No self-role-assignment path exists; all assignment endpoints owner/admin-gated with `applicationId` cross-check | `application-users.controller.ts`, `group.service.ts` | NONE | HIGH | None |
| TEN-12 | Tenancy | Owner removal / last-owner-of-workspace protection | NOT_APPLICABLE | No membership model exists — single `ownerId` field, no "remove owner" operation | `workspace.repository.ts` | NONE | N/A | None needed given current model |
| TEN-13 | Tenancy | Invitation abuse resistance | NOT_APPLICABLE | Feature doesn't exist (zero grep matches for "invite") | N/A | NONE | N/A | Design reauthentication/binding if ever added |
| TEN-14 | Tenancy | Stale authorization caches | VERIFIED absent | `getEffectiveAccess` computed live from Postgres on every call; no Redis caching of authz decisions | `identity-resolution.service.ts` | NONE | MEDIUM | None |
| TEN-15 | Tenancy | Archived-role / delete-while-referenced behavior | VERIFIED safe | Deletion blocked (`409 role_in_use`) while referenced; archiving is non-destructive by design | `role.service.ts`, `group.service.ts` | NONE | MEDIUM | None |
| TEN-16 | Tenancy | Internal-admin routes unreachable via customer tokens | VERIFIED | `requireInternalAdmin` performs an independent `AdminUserRole` DB check | `internal-admin.routes.ts` | NONE | CRITICAL | None |
| TEN-17 | Tenancy | Management API-key scoping to intended Application/environment | **N/A — Finding TENANT-05 (INFORMATIONAL), resolved via Ticket SEC-005: confirmed management-only, no consuming authentication path exists** | `api-keys.repository.ts` has no `findByKeyHash`-equivalent method anywhere in the codebase; `ApiKey.lastUsedAt` is written nowhere — no code path can validate a presented key, so there is no scoping to verify yet | `api-keys/*` (management only, confirmed complete) | N/A (no enforcement code exists to test) | N/A | If/when API-key bearer auth is built, treat as new security-sensitive functionality requiring its own review |

## API and Web Application Security

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| API-C01 | Web | Consistent strict request schema validation | PARTIAL | zod present in ~⅔ of controllers; absent in `oauth` (token/authorize), `webhooks`, `api-keys` | Various controllers | NONE | MEDIUM | Extend zod coverage to remaining controllers |
| API-C02 | Web | Unknown-property rejection | DECLARED_NOT_ENFORCED | No `.strict()` anywhere; default zod silently strips extras | Zod schemas | NONE | LOW | Add `.strict()` where explicit rejection is desired |
| API-C03 | Web | Request body-size limit | MISSING | `express.json()` with no `limit`, falls back to ~100KB implicit default | `index.ts` | NONE | LOW | Set an explicit, deliberate limit |
| API-C04 | Web | Query/header/upload size limits | MISSING | No explicit configuration found | `index.ts` | NONE | LOW | Add explicit limits |
| API-C05 | Web | CORS allowlist | VERIFIED | Fixed env-sourced array, `credentials:true` paired correctly | `index.ts` | NONE | CRITICAL | None |
| API-C06 | Web | CSRF protection | **VERIFIED — Ticket SEC-021 / Finding API-01, closed** | `express.urlencoded` scoped to 2 legitimate routes only; global `verifyOrigin` Origin/Referer check; double-submit-cookie `verifyCsrfToken` (response-header-carried token, since the 4 frontends live on separate origins from the API) wired into all four frontends | `middleware/csrf-origin.middleware.ts`, `middleware/csrf-token.middleware.ts`, `oauth.routes.ts`, `index.ts`, all 4 apps' `use-api.ts`/`lib/csrf.ts` | `csrf-origin.test.ts` (8/8), `webhook-csrf.test.ts` (4/4), `csrf-token.test.ts` (7/7) | N/A (remediated) | None — pending real deployment only |
| API-C07 | Web | Host-header trust | VERIFIED safe | No `req.headers.host`/`hostname`/`protocol` usage anywhere in first-party source | Repo-wide | NONE | HIGH | None |
| API-C08 | Web | Proxy-trust configuration | PARTIAL | `trust proxy: 1` (deliberate, not blind `true`); correctness depends on unverified infra topology | `index.ts` | NONE | MEDIUM | Confirm actual proxy topology matches this setting |
| API-C09 | Web | Safe redirects | VERIFIED | Phase 2 dedicated trace found no open-redirect primitive | `authorize.controller.ts` | NONE | HIGH | None |
| API-C10 | Web | Security response headers (helmet) | **PARTIAL — Finding API-02 (LOW)** | Zero customization; generic CSP, no HSTS preload, no Permissions-Policy | `index.ts` | NONE | LOW | Tailor helmet configuration |
| API-C11 | Web | Cache-Control on sensitive responses | MISSING | No header on `/users/me`, `/oauth/userinfo`, session-listing | Multiple controllers | NONE | LOW | Add `Cache-Control: no-store` |
| API-C12 | Web | XSS resistance in Application branding rendering | VERIFIED | Plain JSX text interpolation / non-executing `img src`; zero `dangerouslySetInnerHTML` on Application-supplied data | `apps/oauth` consent page | NONE | CRITICAL | None |
| API-C13 | Web | HTML/email template escaping | **WEAK — Finding API-03 (LOW)** | Transactional templates safe by construction; admin-to-user free-text email unescaped | `email.service.ts` | NONE | LOW | Escape `sendManualAdminEmail`'s message field |
| API-C14 | Web | Raw SQL injection resistance | VERIFIED | All `$queryRaw` sites parameterized/literal; zero `$queryRawUnsafe` | Repo-wide | NONE | CRITICAL | None |
| API-C15 | Web | Command injection resistance | VERIFIED absent | No `child_process`/`exec`/`spawn` anywhere | Repo-wide | NONE | CRITICAL | None |
| API-C16 | Web | Path traversal resistance | VERIFIED absent (targeted check) | No filesystem-serving endpoints found | Repo-wide | NONE | HIGH | None |
| API-C17 | Web | Prototype pollution resistance | VERIFIED absent | No unsafe merge/spread patterns found | Repo-wide | NONE | HIGH | None |
| API-C18 | Web | ReDoS resistance | VERIFIED absent | No catastrophic-backtracking regex on user input | Repo-wide | NONE | MEDIUM | None |
| API-C19 | Web | Unsafe deserialization resistance | VERIFIED absent | No `eval`/`new Function` anywhere | Repo-wide | NONE | HIGH | None |
| API-C20 | Web | Error response sanitization | VERIFIED | Central `error.middleware.ts` correctly hides internals in production; no controller bypass found | `error.middleware.ts` | NONE | MEDIUM | None |
| API-C21 | Web | Source-map exposure | VERIFIED (4 apps); UNVERIFIED (server) | No `productionBrowserSourceMaps`; server build sourcemap setting not checked | `next.config.ts` ×4 | NONE | LOW | Confirm server-side build config |
| API-C22 | Web | Debug/health/status endpoint exposure | **PARTIAL — Finding API-04 (LOW)** | `/health*` and `/metrics/prometheus` unauthenticated, leak version/connectivity/traffic signals | `health.routes.ts`, `metrics.routes.ts` | NONE | LOW | Restrict or trim exposed detail |

## Webhook / SSRF

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| SSRF-C01 | Web | Webhook URL SSRF protection | **MISSING — Finding CRYPTO-07 (Phase 3, MEDIUM)** | No private-IP/localhost/metadata blocking anywhere | `webhooks.service.ts` | NONE | MEDIUM | See Phase 3 CRYPTO-07 |
| SSRF-C02 | Web | Outbound request timeout | **MISSING — Finding SSRF-01 (LOW)** | No `AbortController`/timeout on webhook delivery `fetch` | `webhooks.service.ts` | NONE | LOW | Add explicit timeout |
| SSRF-C03 | Web | Redirect-following restriction | MISSING | Node `fetch` follows redirects unrestricted by default | `webhooks.service.ts` | NONE | LOW | Restrict/disable redirect-following |
| SSRF-C04 | Web | No other outbound-SSRF surfaces exist | VERIFIED | Every other outbound fetch (Google/GitHub/HIBP) targets a hardcoded first-party URL | Repo-wide | NONE | CRITICAL | None |
| SSRF-C05 | Web | Retry bounding (amplification resistance) | VERIFIED | `MAX_RETRIES=3`, fixed backoff, per-subscription-parallel not per-event-multiplied | `webhooks.service.ts` | NONE | MEDIUM | None |

## Abuse Resistance and Rate Limiting

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| RL-01 | Abuse | Rate limiting present on high-value routes (login, token, reset) | VERIFIED | `auth`/`sensitive` tiers correctly applied | Multiple `*.routes.ts` | NONE | HIGH | None |
| RL-02 | Abuse | JWKS endpoint rate limiting | **VERIFIED — Finding ABUSE-01 (MEDIUM), closed via Ticket SEC-015** | `rateLimitByIp("api")` (60/60s/IP) added | `keys.routes.ts` | `jwks-rate-limit.test.ts` (2/2 passing) | MEDIUM | None |
| RL-03 | Abuse | Distributed/account-specific throttling | **WEAK — Finding ABUSE-02 (LOW)** | IP-only keying; account-lockout partially compensates for single-account attacks, not spraying across many accounts | `rate-limit.middleware.ts` | NONE | LOW | Add a global spray-detection signal |
| RL-04 | Abuse | Fail-safe behavior during Redis outage | VERIFIED (fails closed) — see Finding RESIL-01 (INFORMATIONAL) | Bare catch treats Redis errors as 429 | `rate-limit.middleware.ts` | NONE | INFORMATIONAL | Make the fail-mode an explicit product decision |
| RL-05 | Abuse | Rate-limit-exceeded events observable | VERIFIED | `auditService.logRateLimitExceeded` genuinely called from the middleware | `rate-limit.middleware.ts` | NONE | MEDIUM | None |
| RL-06 | Abuse | Internal-admin route rate limiting | **MISSING — Finding ABUSE-03 (MEDIUM)** | Zero rate limiting on any of ~40 `/internal-admin/*` routes, including bulk signing-key rotation | `internal-admin.routes.ts` | NONE | MEDIUM | Add rate limiting to bulk/irreversible admin actions |
| RL-07 | Abuse | API-key/webhook creation rate limiting | MISSING | Auth-only, no rate limit on either creation route | `api-keys.routes.ts`, `webhooks.routes.ts` | NONE | LOW | Add rate limiting |
| RL-08 | Abuse | Application/OAuthClient creation absolute cap | **MISSING — Finding ABUSE-04 (LOW)** | Rate-limited pace only, no hard maximum count | `applications.routes.ts` | NONE | LOW | Add a per-user/workspace cap |
| RL-09 | Abuse | Signup-specific abuse controls (CAPTCHA, domain restriction) | MISSING | None beyond general `auth`/`sensitive` tiers | `users.routes.ts` | NONE | LOW | Consider CAPTCHA for high-abuse deployments |
| RL-10 | Abuse | Expensive password-hashing DoS resistance | WEAK | No max password length; `auth` tier (10/60s/IP) is the only throttle before `bcrypt` | `password.service.ts`, `rate-limit.middleware.ts` | NONE | LOW | Add explicit max password length (cross-ref `AUTHENTICATION-SESSION-REVIEW.md` PWD-10) |

## Logging and Incident Detection

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| LOG-C01 | Audit | Required security-event coverage | **PARTIAL — Finding LOG-01 (MEDIUM)** | ~20 of ~30 required categories emitted; email-change, recovery-code use, social link/unlink, code replay, session creation, redirect-URI change detail, API-key use, webhook failure, access-control denial, crypto failures, cross-tenant attempts all MISSING | `audit.service.ts` and callers | NONE | MEDIUM | Add emission for missing categories, prioritizing those tied to Critical/High findings |
| LOG-C02 | Audit | Secret redaction in logs/audit records | VERIFIED | No raw secret found reaching any log/audit call in 34 `console.*` sites or any `auditService` call | Repo-wide | NONE | CRITICAL | None |
| LOG-C03 | Audit | Log/audit integrity (append-only) | **PARTIAL — Finding LOG-05 (LOW)** | `AdminAuditLog` fully append-only; `AuditLog` has FK-nulling updates on parent-record deletion | `application.repository.ts`, `client.repository.ts` | NONE | LOW | Reconsider FK-nulling pattern |
| LOG-C04 | Audit | Retention policy for audit logs | MISSING | No retention/purge job for `AuditLog`/`AdminAuditLog` | Repo-wide | NONE | LOW | Define and implement a retention window |
| LOG-C05 | Audit | Access control on audit-log reads (tenant-scoped) | VERIFIED | `/audit/mine*` correctly scoped to caller's own data via direct-ownership queries | `audit.controller.ts` | NONE | HIGH | None |
| LOG-C06 | Audit | Correlation/request ID applied uniformly | MISSING | Only populated within the OAuth flow; no generic per-request ID middleware | Repo-wide | NONE | MEDIUM | Add request-ID middleware threaded into all logs |
| LOG-C07 | Audit | Alerting/anomaly detection | **MISSING — Finding LOG-02 (LOW)** | Passive/pull-based only; no proactive notification on any event | Repo-wide | NONE | LOW | Add alerting for high-signal events (token reuse, repeated lockout) |
| LOG-C08 | Audit | Clock synchronization for audit timestamps | VERIFIED | DB-generated `@default(now())`, not application `new Date()` | `schema.prisma` | NONE | LOW | None |

## Infrastructure and Deployment

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| INF-01 | Infra | Database TLS with certificate verification | **WEAK — Finding INFRA-01 (MEDIUM)** | `sslmode=no-verify` explicitly set in production | `lib/prisma.ts` | NONE | MEDIUM | Use a proper CA-trusted certificate and `verify-full` |
| INF-02 | Infra | Redis TLS/auth enforcement | **WEAK — Finding INFRA-02 (LOW)** | Auth optional (`REDIS_PASSWORD` optional); TLS gated only by `NODE_ENV` | `lib/redis.ts` | NONE | LOW | Make password required; use a dedicated TLS flag |
| INF-03 | Infra | Connection pool configuration | UNVERIFIED (no explicit config) | Default `pg.Pool` sizing, no `connection_limit` | `schema.prisma`, `prisma.ts` | NONE | LOW | Confirm/tune explicitly for production load |
| INF-04 | Infra | Health/readiness endpoints functional and safe | PARTIAL | Functionally correct; leaks version string unauthenticated | `health/*` | NONE | LOW | Trim public response detail |
| INF-05 | Infra | Migration/runtime DB user privilege separation | UNVERIFIED | Same connection string used for both, no separation discoverable | `Dockerfile` | NONE | MEDIUM | Confirm/implement least-privilege separation operationally |
| INF-06 | Infra | Backup configuration/encryption/restoration | MISSING/UNVERIFIED | No repo evidence found | N/A | NONE | MEDIUM | Confirm operationally; document restoration testing |
| INF-07 | Infra | CI/CD pipeline existence | **MISSING — Finding INFRA-06 (MEDIUM)** | No `.github/workflows` exists at all | Repo-wide | NONE | MEDIUM | Stand up CI with tests, SAST, dependency/secret scanning |
| INF-08 | Infra | Dependency pinning / lockfile integrity | VERIFIED (lockfile); PARTIAL (caret ranges) | Single git-tracked root lockfile; all deps use `^` ranges | `package-lock.json` | NONE | LOW | Consider stricter pinning for security-critical deps |
| INF-09 | Infra | npm publishing security for `authcore-sdk` | PARTIAL | `files` allowlist present (safe); no `private` flag or `publishConfig` | `packages/authcore-sdk/package.json` | NONE | LOW | Add explicit `publishConfig`/access-level guard |
| INF-10 | Infra | `apps/admin` deployment path defined | MISSING/UNVERIFIED | No Dockerfile exists for this app, unlike the other three | Repo-wide | NONE | LOW | Confirm actual deployment mechanism for the highest-privilege frontend |

## Resilience

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| RES-01 | Availability | Rate-limiter failure-mode explicit/documented | **INFORMATIONAL — Finding RESIL-01** | Fails closed (blocks all) on Redis outage — a real but undocumented product tradeoff | `rate-limit.middleware.ts` | NONE | INFORMATIONAL | Make the choice explicit |
| RES-02 | Availability | Signing-key mid-rotation failure recovery | UNVERIFIED (carried from Phase 2/3) | No code path found handling partial-rotation failure | `key.service.ts` | NONE | MEDIUM | Confirm/add transactional rotation |
| RES-03 | Availability | JWKS rollover creates no verification blackout | VERIFIED (Phase 2/3) | 10-day grace period | `key.repository.ts` | NONE | HIGH | None |
| RES-04 | Availability | Encryption-key-rotation-tolerant recovery | **MISSING — Finding CRYPTO-02 (Phase 3, MEDIUM)** | No key versioning; rotation bricks existing data | `encryption.service.ts` | NONE | MEDIUM | See Phase 3 CRYPTO-02 |

## Privacy

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
|---|---|---|---|---|---|---|---|---|
| PRIV-C01 | Privacy | Self-service account deletion | **MISSING — Finding PRIV-01 (MEDIUM)** | Only admin-triggered soft-delete exists | `users.routes.ts` (absence) | NONE | MEDIUM | Add self-service deletion with step-up reauth |
| PRIV-C02 | Privacy | Self-service data export | **MISSING — Finding PRIV-02 (MEDIUM)** | No export endpoint found anywhere | Repo-wide | NONE | MEDIUM | Add export endpoint |
| PRIV-C03 | Privacy | IP/user-agent retention limits | **MISSING — Finding PRIV-03 (LOW)** | No TTL/cleanup for this data category | Repo-wide | NONE | LOW | Define and implement a retention window |
| PRIV-C04 | Privacy | Tenant/internal-admin access to personal data properly scoped | VERIFIED | Consistent with the RBAC findings in this same phase | Multiple | NONE | HIGH | None |

---

## Phase 4 Summary Counts

| Status | Count (approx., across all Phase 4 tables above) |
|---|---|
| VERIFIED | 24 |
| WEAK | 8 |
| PARTIAL | 12 |
| MISSING | 22 |
| NOT_APPLICABLE | 2 |
| UNVERIFIED | 5 |

Combined with Phases 2–3, the full audit-to-date spans roughly 123 VERIFIED, 33 WEAK, 28 PARTIAL, 6 DECLARED_NOT_ENFORCED, 68 MISSING, 9 NOT_APPLICABLE, and 19 UNVERIFIED control rows, and **2 CRITICAL, 9 HIGH, 28 MEDIUM, 28 LOW, 7 INFORMATIONAL findings (74 total)** across Phases 2–4. Counts are indicative, derived from the rows/findings above — the per-domain tables and individual finding documents remain the authoritative source.
