# AuthCore Security Hardening Roadmap — Phase 5

> Consolidates all findings from `OAUTH-OIDC-SECURITY-REVIEW.md`, `AUTHENTICATION-SESSION-REVIEW.md`, `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`, `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`, and `INFRASTRUCTURE-OPERATIONS-REVIEW.md` into a phased program. No remediation has been implemented — this is a plan only. Every item cites its originating Finding ID; do not treat an item's presence here as evidence it has been fixed.

---

## Phase 0 — Release Blockers

These four findings mean AuthCore should not be presented as safe for production use handling real external users until resolved. All four are proven via direct code trace, not theoretical.

### 1. Finding OAUTH-01 — Unauthenticated OAuth consent/callback/deny endpoints (CRITICAL)
- **Risk:** `POST /oauth/consent`, `/oauth/callback`, `/oauth/deny` carry no `authenticate` middleware and trust a client-supplied `user_id`. Any Application a victim has ever used can harvest their `userId` (exposed as `sub` in every token) and mint authorization codes/tokens for that account without password or MFA.
- **Affected components:** `packages/server/src/oauth/oauth.routes.ts`, `src/oauth/controllers/authorize.controller.ts`.
- **Remediation:** Require `authenticate` on all three routes; derive the acting user strictly from the verified session, never from request body. If a first-party-frontend handoff is architecturally required, replace raw `user_id` with a short-lived, signed, single-use assertion bound to the specific `session_id`.
- **Required tests:** Adversarial test #9 (consent CSRF) and integration test #21 (cross-tenant access sweep) from `SECURITY-TEST-PLAN.md`; a dedicated regression test asserting `user_id` cannot diverge from the authenticated caller.
- **Migration impact:** None to data; a behavioral change to the accounts-app→oauth-app handoff flow, which must be updated in lockstep (the accounts app currently expects this endpoint to trust its own call).
- **Operational dependencies:** Coordinated deploy of `packages/server` and `apps/accounts`/`apps/oauth` frontend changes if the handoff mechanism changes shape.
- **Estimated complexity:** Medium — the fix itself is small, but the first-party handoff redesign (if a signed assertion is chosen over a simple auth-middleware add) requires coordinated frontend changes.
- **Verification criteria:** Test from `SECURITY-TEST-PLAN.md` §3 item 9 passes; a manual reproduction of the finding's documented attack scenario fails post-fix.

### 2. Finding TENANT-01 — Missing ownership checks on Application OAuth-client/provider routes (CRITICAL)
- **Risk:** `GET/POST /applications/:id/oauth-clients` and `GET/PUT/DELETE /applications/:id/oauth-providers/:provider` have no ownership check. Any authenticated account can create a rogue OAuth Client under another tenant's Application, or hijack/delete that Application's Google/GitHub social-login credentials — a direct path to systematic account takeover of the victim Application's entire end-user base.
- **Affected components:** `packages/server/src/applications/applications.routes.ts`, `src/applications/application.controller.ts`.
- **Remediation:** Add `requireApplication` middleware (or the equivalent inline `isOwner || isAdmin` check already used by every sibling route in the same file) to all five routes.
- **Required tests:** Integration test #21 (cross-tenant access sweep), adversarial test #13 (IDOR sweep) from `SECURITY-TEST-PLAN.md`.
- **Migration impact:** None — this is a pure authorization-check addition with no schema or data change.
- **Operational dependencies:** None beyond a standard deploy.
- **Estimated complexity:** Low — the exact fix pattern already exists one function away in the same file; this is the fastest fix-to-impact ratio in the entire roadmap.
- **Verification criteria:** As a non-owning user, all five routes return 403/404 for a foreign `applicationId`.

### 3. Finding API-01 — No CSRF protection anywhere, compounded by SameSite=None in production (HIGH, escalated to Phase 0 given its interaction with OAUTH-01)
- **Risk:** No CSRF token mechanism exists; every cookie is `sameSite:'none'` in production, so SameSite provides zero incidental protection. Combined with OAUTH-01, this materially widens the practical exploitability of the consent-bypass finding and independently exposes every other cookie-authenticated, state-changing endpoint (password change, MFA/passkey removal, webhook/API-key management, session revocation) to standard CSRF.
- **Affected components:** `packages/server/src/index.ts` (no CSRF middleware), every cookie-setting call site across `auth.middleware.ts`, `users/auth.controller.ts`, `passkeys/passkey.controller.ts`, `sso/sso.service.ts`.
- **Remediation:** Add a CSRF-token mechanism (double-submit cookie or synchronizer token) for state-changing cookie-authenticated requests, or require a custom header (which plain HTML forms cannot set) as a lightweight defense layered on the existing SameSite=none architecture.
- **Required tests:** Adversarial tests #8 and #9 from `SECURITY-TEST-PLAN.md`.
- **Migration impact:** Frontend changes required across all four Next.js apps to attach the new CSRF token/header to state-changing requests.
- **Operational dependencies:** Coordinated deploy across `packages/server` and all four frontend apps.
- **Estimated complexity:** Medium — server-side middleware addition is straightforward; ensuring every one of the four frontends correctly attaches the token to every mutating request requires careful, exhaustive frontend auditing to avoid silently breaking legitimate flows.
- **Verification criteria:** Adversarial test #8/#9 pass; a manual cross-site form-POST reproduction against a real session fails post-fix.

### 4. Finding MFA-01 — TOTP secrets stored in plaintext (HIGH, escalated to Phase 0 given platform-wide MFA-bypass impact on database compromise)
- **Risk:** `User.mfaSecret` is stored in plaintext despite the platform's own `encryptionService` (AES-256-GCM) being available and already used for two structurally identical secrets. A single database-read compromise defeats MFA for every enrolled user simultaneously, not just one targeted account — this converts a "database compromise" precondition into "platform-wide authentication bypass," which is a materially different and more severe outcome than the database-read attacker's baseline capability.
- **Affected components:** `packages/server/src/users/mfa.service.ts` (`setupMfa`).
- **Remediation:** Encrypt `User.mfaSecret` at rest using the existing `encryptionService`, matching the pattern already implemented for `ApplicationOAuthProvider.providerClientSecretEnc` and `SigningKey.privateKey`.
- **Required tests:** Unit test #17 from `SECURITY-TEST-PLAN.md` (encryption round-trip), plus a migration-correctness test confirming existing plaintext secrets are re-encrypted (not silently invalidated) during rollout.
- **Migration impact:** Requires a data migration to encrypt every existing `User.mfaSecret` value — this must be carefully sequenced (encrypt in place, or force re-enrollment) since existing enrolled users must not lose MFA functionality mid-migration.
- **Operational dependencies:** A migration script and a rollout plan that avoids a window where some rows are encrypted and some aren't while both old and new code might be running (a brief mixed-version deploy window is likely unavoidable in a rolling-deploy setup and should be explicitly planned for).
- **Estimated complexity:** Medium — the encryption call itself is trivial (the pattern exists elsewhere in the codebase); the data migration and safe-rollout sequencing is the real work.
- **Verification criteria:** Direct DB query post-migration confirms no plaintext base32 TOTP secret remains; existing users can still complete MFA verification without re-enrollment.

**A fifth candidate considered and deliberately excluded from Phase 0:** Finding CRYPTO-04 (webhook secrets plaintext) and Finding SOCIAL-01 (GitHub unverified-email linking) were both evaluated against the Phase-0 bar. CRYPTO-04 is excluded because its exploitation still requires a database-read compromise with no MFA-bypass-style force-multiplier (unlike MFA-01, it doesn't independently defeat a second authentication factor at scale) — it is scheduled in Phase 1 instead. SOCIAL-01 is excluded because its real-world exploitability depends on an unconfirmed GitHub platform-behavior assumption (documented explicitly in the finding's confidence rating) — it is scheduled early in Phase 1 pending that confirmation, not deferred indefinitely.

---

## Phase 1 — Identity-Core Hardening

### OAuth and OIDC correctness
- **Finding OAUTH-05** (MEDIUM) — Enforce `OAuthClient.tokenEndpointAuthMethod` explicitly at the token endpoint instead of branching only on `clientType`.
- **Finding OAUTH-06** (MEDIUM) — Add standard `iss`/`aud` claims to access tokens.
- **Finding OAUTH-07** (LOW) — Gate ID-token issuance on `openid` scope.
- **Finding OAUTH-08** (LOW) — Add `Cache-Control: no-store` to token endpoint responses.
- **Finding OAUTH-11** (LOW) — Add ownership check to `/oauth/revoke`, or migrate to client-credential authentication per RFC 7009.
- **Finding OAUTH-12** (LOW) — Gate refresh-token issuance on `offline_access`.
- **Finding OAUTH-14** (INFORMATIONAL) — Remove the unconditional `console.log(query)` in `authorize.validator.ts`.

### Redirect and token-endpoint validation
- **Finding OAUTH-13 / ABUSE-01** (LOW/MEDIUM) — Add negative caching for unknown `kid` lookups and rate-limit the JWKS endpoint.
- **Finding SDK-04 / OAUTH-10** (MEDIUM) — Add explicit `iss`/`aud` validation to the SDK's `verifyAccessToken`, once the server emits standard claims (OAUTH-06).

### Token lifecycle
- **Finding OAUTH-04** (MEDIUM) — Apply the same `$transaction` + Redis-lock pattern already used in `rotateCookieRefreshToken` to the JSON/API refresh path (`rotateRefreshToken`).
- **Finding OAUTH-03** (HIGH) — Deprecate or add compensating controls (shorter absolute lifetime, IP/device consistency) for the per-client `refreshRotationEnabled:false` opt-out that disables reuse detection.
- **RTOK-08** (MEDIUM, matrix) — Add a true absolute-lifetime ceiling for refresh tokens, independent of rotation activity.
- **RTOK-14** (MEDIUM, matrix) — Restrict JSON-body refresh-token issuance to confidential/server clients; force public clients onto the cookie flow.

### Refresh-replay protection
- **Finding OAUTH-02** (MEDIUM) — Make authorization-code consumption atomic (conditional `UPDATE ... WHERE used=false`, or a transaction).
- **Finding AUTH-04** (MEDIUM) — Same atomicity fix for password-reset token consumption.
- **Finding MFA-03** (MEDIUM) — Same atomicity fix for MFA backup-code consumption. *(These three share one implementation pattern and should be fixed together, ideally via a shared "atomic single-use credential consumption" helper to prevent a fourth recurrence.)*

### Sessions
- **Finding SESSION-01** (HIGH) — Revoke the global `SsoSession` on logout (currently only per-app session/refresh-token revocation happens).
- **Finding SESSION-02** (HIGH) — Replace the client-controlled `x-app-type` header-based cookie namespacing with real browser-enforced scoping (distinct subdomains + Domain-scoped cookies, or server-verified app context).
- **Finding SESSION-03** (HIGH) — Couple Application deactivation, OAuth Client disablement, and User suspension to automatic cascading revocation of sessions/tokens; alternatively (or additionally) add real-time `isActive`/`enabled`/`lockedUntil` checks to `authenticate`/`oauth-auth.middleware.ts`.
- **Finding SESSION-04** (MEDIUM) — Hash `UserSession.sessionToken` at rest, matching the `SsoSession` pattern.
- **Finding SESSION-05** (MEDIUM) — Extend "revoke all sessions" to also revoke refresh/access tokens.
- **Finding SESSION-07 / MFA-05** (MEDIUM — **consolidated, see `SECURITY-AUDIT.md`'s deduplication note**) — Replace the bare-`userId` legacy dashboard-login MFA-pending key with a server-issued opaque challenge token, unifying it with the already-correct `sessionId:userId`-scoped OAuth-flow surface.
- **Finding SESSION-08** (LOW) — Align `session_token` cookie `maxAge` with the actual server-side `UserSession.expiresAt` window.

### Passwords and recovery
- **Finding AUTH-01** (MEDIUM) — Call `passwordValidator.validate` from `changePassword`/`resetPassword`, not just signup.
- **Finding AUTH-02** (LOW) — Fix the malformed HIBP endpoint URL (`pwnedpassword.com` → `api.pwnedpasswords.com/range/`).
- **Finding AUTH-03** (HIGH) — Revoke sessions/refresh tokens on password change and reset.
- **Finding AUTH-05** (MEDIUM) — Add CAPTCHA/progressive-delay and/or a device-consistency signal to account lockout to prevent it being weaponized as a targeted DoS.
- **Finding AUTH-06** (LOW) — Add a dummy `bcrypt.compare` on the not-found login path to close the timing side-channel.
- **Finding EMAIL-01** (LOW) — Add rate limiting to `/verify-email` and `/me/send-verification`.

### MFA
- **Finding MFA-02** (MEDIUM) — Add same-timestep TOTP replay tracking.
- **Finding MFA-04** (LOW) — Block disabling the final MFA method when an Application's `mfaPolicy` requires it.
- **Finding MFA-06** (LOW) — Add rate limiting to `/me/mfa/setup`, `/me/mfa/enable`, `/me/mfa/verify-backup`.

### Passkeys
- **Finding PASSKEY-01** (MEDIUM) — Set `userVerification: "required"` for both registration and authentication, consistent with treating passkey login as a full MFA-equivalent.
- **Finding PASSKEY-02** (LOW) — Move the registration-challenge Redis deletion into a `finally` block.
- **Finding PASSKEY-03** (MEDIUM) — Require the same step-up reauthentication for passkey removal that registration already requires.
- **Finding PASSKEY-04** (INFORMATIONAL) — Explicitly declare `supportedAlgorithmIDs` rather than relying on library defaults.
- **Finding PASSKEY-05** (INFORMATIONAL) — Add audit logging to the failed-registration path.

### Account linking
- **Finding SOCIAL-01** (MEDIUM — downgraded from HIGH during the Phase 5 validation pass; see `AUDIT-VALIDATION.md`) — Add the equivalent of Google's `email_verified` gate to the GitHub linking path; always resolve the linking email via the verified `/user/emails` list, never the public-profile `email` field. Still recommended for Phase 1 given how cheap the fix is, but no longer time-critical given GitHub's own platform behavior likely already prevents the underlying spoof.
- **SOC-04/SOC-05** (matrix rows, `SECURITY-CONTROL-MATRIX.md`, LOW) — Consider adding nonce/PKCE to outbound provider requests where supported (lower priority given the confidential server-to-server exchange already mitigates most of the risk; this was tracked as a matrix row, not a full Finding write-up, since it was not independently exploitable).

### Signing keys
- **Finding OAUTH-09** (MEDIUM) — Add an emergency hard-revocation path for a specific `kid`, independent of the routine 10/20-day rotation grace period.
- **Finding CRYPTO-08** (LOW) — Add an `oauthClientId` ownership check to `findByKidWithDecryptedKey`/`getKeyForSigning`'s explicit-`kid` path as defense-in-depth.

### Tenant isolation
- **Finding TENANT-04** (MEDIUM) — Confirm and, if needed, add an ownership check to `client.service.ts`'s `rotateSecret`.
- **Finding TENANT-02** (LOW) — Migrate all nine legacy `User.role==="ADMIN"` call sites to the proper `AdminRole`/`requirePermission` system.
- **Finding TENANT-03** (LOW) — Consolidate the two independent global-audit-visibility code paths onto the `AdminRole` system.
- **Finding TENANT-05** (INFORMATIONAL) — Locate and re-verify the API-key bearer-authentication enforcement path (or confirm the feature is currently management-only/unused).

---

## Phase 2 — Abuse and Operational Hardening

### Distributed rate limiting
- **Finding ABUSE-01** (MEDIUM) — Add rate limiting to the JWKS endpoint.
- **Finding ABUSE-03** (MEDIUM) — Add rate limiting to internal-admin routes, particularly bulk/irreversible actions (`signing-keys/rotate-all`, mass suspension/revocation).
- **Finding ABUSE-02** (LOW) — Add a global (not per-account, not per-IP) failed-login-rate signal to catch breadth-oriented password spraying that neither the existing IP-based limiter nor account-lockout individually catches.
- **Finding ABUSE-04** (LOW) — Add an absolute cap on Application/OAuthClient creation per user/workspace.
- **RL-07** (LOW, matrix) — Add rate limiting to API-key and webhook creation.
- **RL-09/RL-10** (LOW, matrix) — Consider CAPTCHA for signup abuse resistance; add an explicit maximum password length ahead of the hashing call.

### Risk detection
- **Finding LOG-01** (MEDIUM) — Add audit-event emission for the ~10 missing required categories, prioritizing social-identity-linking, cross-tenant-access-denial, and authorization-code-replay given their direct relevance to this audit's Critical/High findings.
- **Finding LOG-02** (LOW) — Add proactive alerting for the highest-signal already-logged events (`TOKEN_REUSE_DETECTED`, repeated `ACCOUNT_LOCKED` for the same account, `RATE_LIMIT_EXCEEDED` spikes).
- **LOG-C06** (MEDIUM, matrix) — Add a generic per-request correlation-ID middleware threaded into every log/audit call, not just the OAuth flow.

### Audit integrity
- **Finding LOG-05** (LOW) — Reconsider the FK-nulling update pattern against `AuditLog` on Application/Client deletion; evaluate a genuinely append-only alternative (orphaned FK references, or a separate cleanup-marker table) if strict tamper-evidence becomes a requirement.
- **LOG-C04** (LOW, matrix) — Define and implement an audit-log retention policy.

### Security alerting
- Covered above under "Risk detection" (Finding LOG-02).

### Admin security
- **Finding TENANT-02/TENANT-03** — See Phase 1 (tenant isolation) — the legacy admin-flag cleanup is foundational admin-security work.
- **Finding ABUSE-03** — See "Distributed rate limiting" above.
- Consider requiring step-up reauthentication for the most sensitive `/internal-admin/*` actions (bulk revocation, admin-role assignment), mirroring the step-up pattern already used correctly for passkey registration.

### CI/CD hardening
- **Finding INFRA-06** (MEDIUM) — Stand up a CI/CD pipeline (currently none exists at all) running, at minimum: the eventual test suite from `SECURITY-TEST-PLAN.md`, SAST, dependency-vulnerability scanning, and secret scanning on every push/PR, plus branch-protection requiring these checks before merge to `main`.

### Dependency controls
- Replace or pin-and-monitor `speakeasy` (unmaintained TOTP library) — evaluate an actively-maintained alternative given it protects a security-critical path.
- **Finding INFRA-09** (LOW, matrix) — Add an explicit `publishConfig`/access-level guard to `packages/authcore-sdk`'s `package.json` (currently publishable with no `private` flag or provenance configuration).
- Establish routine `npm audit`/Dependabot-equivalent scanning as part of the CI/CD work above.

### Incident response
- Document an incident-response runbook covering, at minimum: signing-key compromise (tied to the emergency-revocation gap, Finding OAUTH-09), encryption-key compromise (tied to Finding CRYPTO-02's rotation-bricks-data gap), and mass-credential-compromise scenarios (tied to Findings SESSION-01/03/05's revocation-completeness gaps) — these three findings collectively mean the platform currently lacks the technical primitives an incident-response runbook would need to rely on, so the runbook and the underlying fixes should be planned together.

### Backup restoration
- **INF-06** (MEDIUM, matrix) — Confirm and document backup configuration, encryption, and restoration-testing procedures — currently entirely unverified from the repository.

### Resilience
- **Finding CRYPTO-02** (MEDIUM) — Add key-version tagging to `encryption.service.ts`'s ciphertext format, enabling old-key decryption and new-key encryption across a `KEY_ENCRYPTION_KEY` rotation (currently, any rotation permanently bricks all existing encrypted signing keys and provider secrets).
- **Finding RESIL-01** (INFORMATIONAL) — Make the rate-limiter's fail-closed-on-Redis-outage behavior an explicit, documented product decision rather than an implicit side effect of a bare `catch` block.
- **Finding INFRA-01** (MEDIUM) — Use a properly CA-trusted database certificate and `sslmode=verify-full` instead of the currently deliberately-disabled `sslmode=no-verify`.
- **Finding INFRA-02** (LOW) — Make `REDIS_PASSWORD` required (not optional) for non-development environments; gate TLS on an explicit dedicated flag rather than solely `NODE_ENV`.

---

## Phase 3 — High-Assurance Capabilities

These are evaluated, not automatically required. AuthCore should not adopt any of these purely because they exist in the standards landscape — each is assessed against AuthCore's actual current needs.

| Capability | Security value | Prerequisites | Complexity | Operational burden | Needed now? | Regulated-customer-only? |
|---|---|---|---|---|---|---|
| **PAR (Pushed Authorization Requests)** | Moves authorization-request parameters server-side, reducing tampering/leakage of request parameters via the browser URL; also closes some of the `AUTHZ-12` parameter-pollution surface class by construction. | Phase 0/1 fixes complete first (no value in hardening request-parameter handling while the consent stage itself is bypassable). | Medium | Low once implemented — mostly a new endpoint and client-library update. | Not currently — AuthCore's existing parameter-pollution posture (Finding AUTHZ-12, WEAK not exploited) doesn't clearly justify this yet. | Primarily valuable for regulated/high-assurance customers wanting FAPI-adjacent guarantees. |
| **JAR (JWT-Secured Authorization Requests)** | Signs/encrypts the authorization request itself, providing request integrity beyond what PAR alone offers. | PAR (commonly deployed together); signing-key infrastructure already exists and could be reused. | Medium-High | Medium — requires client-side JWT-signing support, a compatibility burden for third-party integrators. | Not currently. | Regulated-customer-only. |
| **JARM (JWT-Secured Authorization Response Mode)** | Signs the authorization response, mitigating response-tampering and some mix-up attack variants. | Signing-key infrastructure exists; would reuse the same per-client key model already built. | Medium | Low-Medium. | Not currently — no confirmed mix-up vulnerability was found in this audit's OAuth review. | Regulated-customer-only. |
| **DPoP (Demonstrating Proof of Possession)** | Sender-constrains bearer tokens, directly mitigating the "stolen access token"/"stolen refresh token" attacker categories named throughout `THREAT-MODEL.md` — this is the single highest-value item in this table given how many of this audit's findings involve bearer-token theft as a precondition. | Client-side DPoP-proof generation/verification support across all consuming applications and the SDK; token-binding changes to the token-issuance/verification pipeline. | High | Medium-High — requires coordinated client-side changes across every relying party, including third-party integrators using `@authcore/sdk`. | Not currently required, but **recommended as the first Phase 3 item to seriously evaluate** given its direct relevance to this audit's threat model. | Valuable for all customers eventually, not just regulated ones — but a significant compatibility-breaking change for existing integrators. |
| **mTLS (client-certificate-bound tokens)** | Alternative/complementary sender-constraining mechanism to DPoP; stronger in some threat models, heavier operationally. | Certificate-issuance/management infrastructure for every client — a substantial new operational surface. | High | High — ongoing certificate lifecycle management for every integrating client. | Not currently. | Regulated-customer-only; DPoP is likely the better first investment for AuthCore's actual customer base given lower integration burden. |
| **FAPI 2.0 Security Profile** | A composite of several of the above (PAR, JAR/JARM or equivalent, sender-constraining, stricter algorithm/PKCE requirements) plus formal conformance testing — the highest-assurance OAuth profile available. | All of Phase 0 and Phase 1 complete; PAR and a sender-constraining mechanism (DPoP or mTLS) implemented; a deliberate product decision to pursue this specific profile. | Very High | High — ongoing conformance maintenance as the profile evolves. | Not currently, and should not be claimed or marketed until officially tested and passed (per `instructions.md`'s explicit prohibition on claiming compliance without official verification). | Yes — this is specifically a regulated-industry (open banking, government, high-value financial) requirement, not a general-purpose need. |
| **KMS-backed signing keys** | Removes the application-layer AES-256-GCM encryption of `SigningKey.privateKey` as the sole protection, moving key custody to a dedicated, audited, access-controlled service; directly addresses this audit's repeated finding that the encryption key itself is "just an environment variable" (Findings CRYPTO-02, INFRA's KMS/HSM-readiness gaps). | A KMS integration (cloud-provider-specific or self-hosted) and a migration path for existing keys. | Medium-High | Medium — ongoing KMS operational cost and a new external dependency for every signing operation. | **Recommended as a near-term Phase 3 priority** given how directly it addresses this audit's own repeated cryptography findings, even though it's categorized here as "high-assurance" rather than a baseline requirement. | Valuable for all customers; not exclusively a regulated-industry need. |
| **HSM custody** | Strongest available key-custody guarantee (private key material never leaves hardware); typically only justified for the highest-assurance deployments. | KMS-backed signing (above) as a stepping stone; significant infrastructure investment. | Very High | High. | Not currently — KMS-backed signing likely delivers most of the practical security benefit at a fraction of the operational cost for AuthCore's current scale. | Regulated-customer-only. |
| **Immutable/tamper-evident audit storage** | Directly addresses Finding LOG-05's FK-mutation gap and provides a stronger tamper-evidence guarantee than the current Postgres-table-with-application-code-discipline model. | A dedicated append-only log store (e.g. a write-once object store, a cryptographically-chained log, or a managed tamper-evident logging service) and a migration/dual-write plan. | Medium-High | Medium — new operational component to maintain. | Not currently required for AuthCore's current scale, but worth revisiting once Finding LOG-01's coverage gaps are closed (no value in making an incomplete audit trail tamper-evident before it's complete). | Regulated-customer-only, generally a compliance-driven requirement (e.g. SOC 2, financial-services audit requirements). |
| **Multi-region failover** | Addresses the availability/resilience gaps noted throughout `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §7 (regional outage, backup restoration — both currently UNVERIFIED from the repository). | A confirmed, tested single-region deployment and backup/restore procedure first (currently unverified) — multi-region is premature before single-region resilience is even confirmed. | Very High | High — ongoing operational complexity, data-consistency considerations across regions. | Not currently — should follow, not precede, confirming basic backup/restore capability. | Depends on customer SLA requirements, not exclusively regulated-customer-driven. |
| **Advanced risk engine (impossible-travel, device fingerprinting, behavioral analytics)** | Would close Finding LOG-02's alerting/anomaly-detection gap with a more sophisticated signal than simple threshold-based alerting. | Basic alerting (Phase 2, Finding LOG-02) implemented first as a foundation; a decision on what risk signals are actually valuable for AuthCore's threat model. | High | Medium-High — ongoing tuning to avoid false-positive fatigue. | Not currently — basic proactive alerting (Phase 2) should be built and proven valuable before investing in a more sophisticated engine. | Valuable for all customers at sufficient scale; not exclusively regulated-industry. |
| **Formal conformance testing (OIDC Conformance Suite, FAPI conformance tests)** | Provides an authoritative, third-party-verifiable claim of protocol correctness — directly relevant given this audit found no evidence any conformance testing has ever been run, and given the marketing claims identified in this audit's "Unsupported Claims" section. | Phase 0 fixes complete (see `SECURITY-TEST-PLAN.md` §5's explicit readiness assessment — OAUTH-01 must be fixed before OIDC conformance testing is even meaningful to run). | Medium (running the suite) once prerequisites are met. | Low-Medium, primarily time investment. | **Recommended once Phase 0 is complete** — this is the only way to responsibly support any "OIDC compliant" or similar claim, which the audit found is not currently made in marketing copy but should be guarded against being added without this step. | Not regulated-customer-specific — this is baseline due diligence for any OIDC provider making protocol-correctness claims. |
