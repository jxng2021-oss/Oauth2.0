# AuthCore Security Test Plan — Phase 5

> This is a **plan**, not a test run. AuthCore's repository contains zero automated tests and no test-runner configuration in any workspace (confirmed independently in Phases 2, 3, and 4). Every test below is proposed and unimplemented. Where a test directly targets a confirmed finding from `OAUTH-OIDC-SECURITY-REVIEW.md`, `AUTHENTICATION-SESSION-REVIEW.md`, `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`, `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`, or `INFRASTRUCTURE-OPERATIONS-REVIEW.md`, the Finding ID is cited so the test can double as a regression guard once remediated. Per `instructions.md`: successful unit tests do not by themselves prove protocol conformance, and conformance must not be claimed without running the official suites named in §5.

---

## 1. Unit Tests

| # | Target | Motivating finding(s) | What to assert |
|---|---|---|---|
| 1 | Redirect URI matching | AUTHZ-01/02 (`OAUTH-OIDC-SECURITY-REVIEW.md`) | Exact-match acceptance; rejection of trailing-slash, case, encoded-character, userinfo-syntax, fragment, and port variants that are not byte-identical to a registered URI. |
| 2 | PKCE `S256` verification | AUTHZ-08/09, TOKEP-06 | Correct verifier→challenge SHA-256/base64url match accepted; `plain` method rejected; mismatched verifier rejected; missing `code_challenge` rejected for every client type. |
| 3 | Authorization-code binding | CODE-05/06 | Code redemption rejects mismatched `client_id`, `redirect_uri`, or PKCE verifier even when the code itself is otherwise valid and unexpired. |
| 4 | Authorization-code replay / concurrent exchange | **Finding OAUTH-02 (MEDIUM)** | Fire two concurrent redemption requests for the same code+verifier; assert exactly one succeeds once the read-then-write race is fixed (documents the current failure mode pre-fix too). |
| 5 | JWT algorithm allowlisting | ATOK-03/04, SDK-02 | `alg:none`, HS256-confusion, and any algorithm outside `["RS256"]` are rejected by both the server's `jsonwebtoken` verification and the SDK's `jose` verification. |
| 6 | Issuer and audience validation | ATOK-01, SDK-04, **Finding OAUTH-06/OAUTH-10** | Once standard `iss`/`aud` claims are added, assert a token issued for Client A is rejected when verified against Client B's expected audience. |
| 7 | Token claim validation (`exp`/`iat`/`nbf`) | ATOK-01/02 | Expired token rejected; token issued in the future (if `nbf` is added) rejected before its `nbf`. |
| 8 | Refresh-token rotation | RTOK-04/05, **Finding OAUTH-04 (MEDIUM)** | Successful rotation invalidates the old token and issues exactly one new token; concurrent rotation requests with the same token produce a deterministic single winner once the JSON-path transaction gap is fixed. |
| 9 | Refresh-token reuse detection | RTOK-06/07, **Finding OAUTH-03 (HIGH)** | Reuse of an already-rotated-out token revokes the entire family; a client with `refreshRotationEnabled:false` should have this behavior explicitly documented/tested as an accepted exception rather than silently untested. |
| 10 | Tenant-scoped repository access | **Finding TENANT-01 (CRITICAL)** | Direct unit tests against `application.controller.ts`'s `listOAuthClients`/`createOAuthClient`/`upsertOAuthProvider`/`removeOAuthProvider` asserting a 403/404 when the caller doesn't own the target `applicationId`, once `requireApplication` is added. |
| 11 | Permission evaluation | `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` §1 | `requireInternalAdmin`/`requirePermission` correctly reject a session with only workspace/Application-domain roles; `getEffectiveAccess` correctly resolves roles/groups/permissions for a given Application-scoped user. |
| 12 | Password hashing | PWD-01 | `bcrypt.hash`/`compare` round-trip at the configured cost factor; confirm cost factor is read correctly if ever made configurable. |
| 13 | Password-reset tokens | RESET-01/02/04, **Finding AUTH-04 (MEDIUM)** | Hash generation/storage correctness; single-use enforcement under concurrent redemption once the TOCTOU gap is fixed. |
| 14 | TOTP windows | TOTP-04 | Codes accepted within the ±1 step (~90s) window; codes outside the window rejected. |
| 15 | TOTP replay | TOTP-05, **Finding MFA-02 (MEDIUM)** | The same valid code, submitted twice within its window, is accepted once and rejected on the second submission once same-timestep tracking is added. |
| 16 | Recovery-code reuse | TOTP-09, **Finding MFA-03 (MEDIUM)** | Concurrent submission of the same valid backup code succeeds exactly once once the TOCTOU gap is fixed. |
| 17 | Encryption and associated data | CRYPTO-M11, **Finding CRYPTO-01 (MEDIUM)** | `encrypt`/`decrypt` round-trip correctness; once AAD is added, a ciphertext encrypted under one record's AAD context must fail to decrypt under a different record's context. |
| 18 | Passkey origin and RP ID | PKEY-01/02 | `verifyRegistrationResponse`/`verifyAuthenticationResponse` reject an assertion whose `origin` is not in `EXPECTED_ORIGINS`, and whose RP ID hash doesn't match the configured `RP_ID`. |
| 19 | WebAuthn challenge replay | PKEY-07, **Finding PASSKEY-02 (LOW)** | A failed registration-verification attempt invalidates its challenge (no second attempt permitted with the same challenge) once the `finally`-block fix is applied. |
| 20 | Audit redaction | LOG-C02 | Every `auditService` convenience method, called with a representative payload including a raw secret-shaped string, never persists that raw value into `metadata`/any field (a regression guard for the currently-clean state). |
| 21 | Webhook signature verification | WEBHOOK-02/05, **Finding CRYPTO-05 (LOW)** | Correct HMAC-SHA256 verification of a valid signature; a signature of a different byte length than expected returns `false` rather than throwing, once the length pre-check is added. |

## 2. Integration Tests

| # | Scenario | Motivating finding(s) | Pass criteria |
|---|---|---|---|
| 1 | Full Authorization Code + PKCE flow | AUTHZ/CODE/TOKEP families | End-to-end: authorize → login → consent → code issuance → token exchange → valid access/ID/refresh tokens returned, all claims correct. |
| 2 | Confidential-client flow | TOKEP-01 | Client-secret-authenticated token exchange succeeds; a public client attempting to authenticate as confidential (or vice versa) is rejected once `tokenEndpointAuthMethod` enforcement (Finding OAUTH-05) is added. |
| 3 | Wrong redirect URI | AUTHZ-01, TOKEP-05 | Token exchange with a `redirect_uri` differing from the one used at `/authorize` is rejected with `invalid_grant`. |
| 4 | Wrong client | CODE-06 | Redeeming a code with a different `client_id` than the one that generated it is rejected. |
| 5 | Wrong audience | ATOK-01, SDK-04 | Once standard `aud` is added: a token issued for Application A rejected when presented to a resource expecting Application B's audience. |
| 6 | Wrong issuer | DISC-01, SDK-03 | A token/discovery document with a mismatched issuer is rejected by SDK-side verification. |
| 7 | Code replay | CODE-04, **Finding OAUTH-02** | A second redemption attempt of an already-used code fails with `invalid_grant`, and (once Finding CODE-07 is remediated) generates a distinct audit event. |
| 8 | Concurrent code exchange | **Finding OAUTH-02 (MEDIUM)** | Two simultaneous redemption requests for the same code: exactly one succeeds. |
| 9 | Refresh reuse | RTOK-06, **Finding OAUTH-03** | Reusing a rotated-out refresh token revokes the whole token family; subsequent legitimate refresh attempts by the family also fail post-revocation. |
| 10 | Concurrent refresh | **Finding OAUTH-04 (MEDIUM)** | Two simultaneous refresh requests with the same token produce a deterministic single winner and no orphaned family members, on both the JSON and cookie paths. |
| 11 | Disabled Application | DISABLE-01/02, **Finding SESSION-03 (HIGH)** | New token issuance is blocked immediately; an already-issued token/session (obtained before disablement) is also rejected once cascading revocation (Finding SESSION-03) is implemented — this test should be written to fail against the *current* code and pass post-remediation, documenting the gap explicitly. |
| 12 | Disabled OAuth Client | DISABLE-03/04, **Finding SESSION-03** | Same pattern as #11, for `OAuthClient.enabled`. |
| 13 | Suspended user | DISABLE-05/06, **Finding SESSION-03** | New logins blocked; existing session/tokens (per Finding SESSION-03) also rejected once cascading revocation is added. |
| 14 | Consent revocation | AUTHZ-15 | Revoking consent invalidates future token issuance under that consent grant; existing tokens' fate should be explicitly asserted (revoked or not) rather than left implicit. |
| 15 | MFA policies (required/optional/disabled) | TOTP-14/18, `security-policy.service.ts` | An Application with `mfaPolicy: REQUIRED` correctly gates authorization; `OPTIONAL` does not; disabling MFA for a user under a `REQUIRED` policy is blocked once Finding MFA-04 is remediated. |
| 16 | Passkey policies | PKEY-21 | Passkey login satisfies an MFA-required policy; once Finding PASSKEY-01 is remediated, confirm `userVerification:"required"` is actually enforced end-to-end (ceremony fails without verification, not just presence). |
| 17 | Social callback swapping | `SOCIAL-06` (callback-to-transaction binding) | A callback with a `state` value belonging to a different, unrelated initiated flow is rejected; a code issued for Application A's federation flow cannot complete Application B's pending flow. |
| 18 | Account-linking attacks | **Finding SOCIAL-01 (MEDIUM — downgraded from HIGH in Phase 5 validation)** | A GitHub account whose public profile email matches an existing AuthCore account's email, but is not confirmed via the `/user/emails` verified-list, does not auto-link once remediated (this test should demonstrate the *current* vulnerable behavior first, then pass post-fix). |
| 19 | Session fixation | Session §4 (`AUTHENTICATION-SESSION-REVIEW.md`) | No pre-auth session token is ever promoted to a post-auth one (regression guard for the currently-sound behavior). |
| 20 | Password-reset replay | RESET-04, **Finding AUTH-04 (MEDIUM)** | Concurrent redemption of the same reset token succeeds exactly once. |
| 21 | Cross-tenant access | **Finding TENANT-01 (CRITICAL)**, TEN-05/06/07 | Comprehensive sweep: for every `:id`-parameterized route inventoried in `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` §2, attempt access with a foreign tenant's resource ID and assert rejection — this single test suite would have caught Finding TENANT-01 and should be the first integration-test investment made. |

## 3. Adversarial Tests

| # | Attack | Motivating finding(s) | Pass criteria |
|---|---|---|---|
| 1 | Malformed JWTs | ATOK-04 | Truncated, re-encoded-with-different-payload, and structurally invalid JWTs are all rejected without a server error leaking internal detail. |
| 2 | Algorithm confusion (RS256→HS256) | ATOK-04/05, SDK-02 | A token signed with HS256 using the RSA public key as the HMAC secret is rejected by both server and SDK verification. |
| 3 | Oversized tokens | ATOK-09 | A token with an artificially bloated `scope`/claims payload is either rejected outright or handled without resource exhaustion — establish and enforce an explicit size bound (currently absent per Finding noted in `OAUTH-OIDC-SECURITY-REVIEW.md` item 52). |
| 4 | Random `kid` flooding | **Finding OAUTH-13 (LOW)**, **Finding ABUSE-01 (MEDIUM)** | A flood of JWTs with random `kid` values does not cause unbounded database load once negative caching and/or JWKS rate limiting is added. |
| 5 | Parameter pollution | AUTHZ-12 | Duplicate `client_id`/`redirect_uri` query parameters produce a deterministic `invalid_request` rejection, not a 500 or ambiguous behavior. |
| 6 | Unicode redirect tricks | AUTHZ-02 | Unicode-homoglyph or punycode-manipulated redirect URIs fail to match a registered ASCII URI (regression guard for the currently-sound exact-match behavior). |
| 7 | Encoded redirects | AUTHZ-02 | URL-encoded and double-encoded variants of a registered redirect URI do not match (regression guard). |
| 8 | Login CSRF | **Finding API-01 (HIGH)** | A cross-site form submission cannot complete a login/account-linking action on behalf of a victim once CSRF protection is added. |
| 9 | Consent CSRF | **Finding OAUTH-01 (CRITICAL)**, **Finding API-01 (HIGH)** | A cross-site request cannot complete `/oauth/consent` on behalf of a victim once both the missing-authentication (OAUTH-01) and missing-CSRF-protection (API-01) gaps are remediated — this is the highest-priority adversarial test in the entire plan. |
| 10 | XSS through developer branding | API-C12 | Application `name`/`logoUri`/`description` fields containing script payloads render as inert text on the consent page (regression guard for the currently-sound behavior). |
| 11 | SSRF through webhooks | **Finding CRYPTO-07 (MEDIUM)** | A webhook URL pointing at `127.0.0.1`, an RFC 1918 address, or a cloud metadata address (`169.254.169.254`) is rejected at registration and/or delivery time once remediated. |
| 12 | SSRF through provider configuration | SOC-16 | Confirm the BYO social-provider feature continues to reject any attempt to configure a non-`google`/`github` provider or inject a custom endpoint URL (regression guard — currently sound by design, no URL field exists). |
| 13 | IDOR | **Finding TENANT-01 (CRITICAL)**, TENANT-04/05 | Systematic ID-substitution sweep across every ownership-checked resource type (Application, OAuthClient, ApiKey, Webhook, SigningKey, Role, Permission, Group); assert every substitution is rejected. |
| 14 | Race conditions | **Findings OAUTH-02, OAUTH-04, AUTH-04, MFA-03** | Consolidated race-condition suite covering all four confirmed TOCTOU patterns (authorization code, JSON-path refresh rotation, password-reset token, MFA backup code) with a shared concurrent-request test helper. |
| 15 | Rate-limit bypass | ABUSE-02, API-C08 | Attempt to bypass IP-based rate limiting via spoofed `X-Forwarded-For` headers beyond the configured `trust proxy: 1` hop; confirm the limiter's effective key doesn't shift with attacker-supplied headers. |
| 16 | Log injection | LOG-C02 | Submit newline/control-character-laden input (email, user-agent, application name) into fields that reach `auditService`/`console.*`; confirm no log-forging via injected line breaks (not explicitly tested in any prior phase — flagged as a genuine gap in this plan). |
| 17 | Sensitive-data leakage | API-C11, API-C22 | Confirm `/users/me`, `/oauth/userinfo`, session-listing, `/health`, and `/metrics/prometheus` responses contain no more than the documented minimum fields once Findings API-04 and the Cache-Control gap are remediated. |

## 4. Property and Fuzz Testing Targets

| Target | Why it's suitable | Suggested approach |
|---|---|---|
| Redirect URI validation | String-equality logic with many edge-case categories already enumerated in `OAUTH-OIDC-SECURITY-REVIEW.md` §1 | Property test: for any generated string that is not byte-identical to a registered URI, the matcher must reject it — generate near-miss variants (case, whitespace, encoding, trailing characters) as the fuzz corpus. |
| URL allowlisting (webhook destinations, once added) | New validation code to be introduced per Finding CRYPTO-07's remediation | Fuzz private/public IP ranges, IPv6 forms, DNS names resolving to private ranges, and redirect chains. |
| JWT parsing | Untrusted-input boundary (any bearer token) | Fuzz malformed base64url segments, missing segments, oversized headers, and non-JSON payloads against `jwt.verify`/`jose`'s `jwtVerify`. |
| OAuth request parameter parsing | `authorize.validator.ts`/`token.validator.ts` manual parsing (Finding API-C01's PARTIAL zod-coverage gap) | Fuzz duplicate parameters, array-valued parameters, and oversized query strings. |
| Scope parsing | Space-separated string parsing throughout the OAuth stack | Fuzz malformed scope strings (leading/trailing/repeated delimiters, non-ASCII, extremely long strings). |
| Webhook signature verification | `crypto.timingSafeEqual` length-mismatch behavior (Finding CRYPTO-05) | Fuzz signature-header lengths and encodings. |
| Cookie parsing | `cookie-parser` middleware boundary | Fuzz malformed/oversized cookie headers to confirm no crash or unexpected fallback behavior. |
| Identifier validation | Every `:id`/`:clientId`/`:userId` route parameter | Fuzz non-UUID strings, SQL-metacharacter-laden strings, and extremely long strings against every parameterized route to confirm clean 400/404 rejection rather than a 500 or unexpected Prisma error surfaced to the client. |
| Provider metadata/response parsing | Google/GitHub `as Type` casts with no runtime validation (Finding noted in `AUTHENTICATION-SESSION-REVIEW.md` §16 item 17) | Fuzz malformed-but-200 provider responses (missing fields, wrong types) to confirm graceful rejection rather than an unhandled exception or unsafe `undefined` propagation into Prisma. |

## 5. Conformance Testing Readiness

| Suite | Readiness | Prerequisites before running |
|---|---|---|
| OpenID Connect Conformance Suite (Basic / Authorization Code profile) | **Not ready** | Finding OAUTH-01 (CRITICAL, unauthenticated consent) **must** be remediated first — running conformance tooling against an authorization server with an open consent-bypass would produce misleading pass/fail results and risks exercising the vulnerability against the conformance harness itself. `at_hash`/`c_hash` (Finding IDTOK-06, currently MISSING) and full ID-token claim set (`azp`, `auth_time`, `amr`) should be reviewed against the specific conformance profile's requirements before a run, since the Basic profile's exact claim requirements depend on which flows are exercised. |
| OAuth 2.0 protocol testing (general) | **Partially ready** | PKCE, redirect-URI matching, and grant-type restrictions are all independently confirmed sound (Phase 2). `Cache-Control: no-store` on the token endpoint (Finding OAUTH-08) should be fixed first since it's an explicit RFC 6749 §5.1 MUST that conformance tooling will likely flag directly. |
| FAPI 2.0 Security Profile | **Not applicable — not adopted** | AuthCore does not currently implement PAR, JAR, JARM, DPoP, or mTLS (see `SECURITY-HARDENING-ROADMAP.md` Phase 3). Per `instructions.md`, do not pursue FAPI conformance testing unless a deliberate product decision is made to adopt the profile; testing against it now would only demonstrate non-conformance with features AuthCore never intended to support. |

**No conformance claim should be made anywhere in product documentation or marketing copy until an official conformance suite has actually been run and passed** — see `SECURITY-AUDIT.md`'s "Unsupported Claims" section for currently-unsupported claims already found in the codebase.
