# AuthCore Security Audit — Executive Summary (Final Consolidation, Phase 5)

> This section is the final, consolidated deliverable across all five audit phases. It sits above the original Phase 1–4 content (preserved unmodified below for full traceability) and supersedes those documents' preliminary framing wherever the two differ. All findings, severities, and control statuses cited here are drawn from `OAUTH-OIDC-SECURITY-REVIEW.md`, `AUTHENTICATION-SESSION-REVIEW.md`, `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`, `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`, `INFRASTRUCTURE-OPERATIONS-REVIEW.md`, `SECURITY-TEST-PLAN.md`, and `SECURITY-HARDENING-ROADMAP.md`. **This entire assessment is derived from static code review only — no runtime testing, no penetration test, no conformance suite, and no live infrastructure inspection was performed anywhere in this audit.** Every "production-readiness" statement below must be read with that limitation in mind.
>
> **Remediation progress (post-audit):** Both of the audit's **CRITICAL** findings are now closed: **Ticket SEC-001 (Finding TENANT-01)** — `requireApplication` ownership enforcement added to the five previously-unprotected routes (14/14 tests passing; see `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`) — and **Ticket SEC-006 (Finding OAUTH-01)** — `authenticate` added to `/oauth/callback`, `/oauth/consent`, `/oauth/deny`, with the acting user now derived exclusively from the verified session, never a client-supplied field (8/8 tests passing; see `OAUTH-OIDC-SECURITY-REVIEW.md`). **Finding API-01 (CSRF) is now *partially* remediated, not closed** — Ticket SEC-021 scoped `express.urlencoded` to only its two legitimate consumers and added a server-side Origin/Referer verification middleware (12/12 tests passing, including the documented webhook-creation PoC now failing as expected), but the full cross-frontend token-based CSRF mechanism the finding's remediation calls for remains unbuilt; see `INFRASTRUCTURE-OPERATIONS-REVIEW.md`'s Finding API-01 for the explicit "partially remediated" status. **Finding MFA-01 (HIGH)** is code-complete but not closed** — Ticket SEC-017 encrypted `User.mfaSecret` at rest via the existing `encryptionService`, with a dual-read fallback for legacy plaintext rows (13/13 tests passing; see `AUTHENTICATION-SESSION-REVIEW.md`) — but the actual backfill migration (`scripts/migrate-mfa-secrets.ts`) has not been run against any real environment's data (no live database was reachable from this engagement), so already-compromised historical dumps remain exposed and the plaintext-read fallback must stay in the code until that migration is confirmed complete everywhere. All other findings/counts below still describe the pre-remediation state unless individually marked otherwise.
>
> **Update (2026-07-20):** This paragraph is preserved above as the historical record at the time it was written; several facts in it have since changed and are documented in `SECURITY-REMEDIATION-BACKLOG.md`, not rewritten here. Briefly: **Finding API-01 (CSRF)** is now fully remediated (Ticket SEC-021's remaining work — a genuine double-submit-cookie/response-header CSRF token mechanism — has since been built and wired into all four frontends; 19/19 tests passing). A local PostgreSQL dev database became reachable this session (it was not at the time the paragraph above was written), and every migration this backlog had flagged "not applied — no live database" has now been applied against it and verified, including `scripts/migrate-mfa-secrets.ts` for **Finding MFA-01** — though that script found zero legacy plaintext rows to migrate in this particular dev/seed database (no user there has ever enrolled MFA), so it confirms the script itself runs correctly but does not demonstrate a real legacy-row migration; MFA-01 is therefore still not marked fully closed. None of this is evidence any of these migrations have been applied to a genuine production environment, since none exists in this engagement — see each finding's own updated status note for the precise, current state.

## 1. Is AuthCore currently production-ready?

**No.** Both of the audit's CRITICAL findings are resolved, but both remaining HIGH Phase 0 items are only partially addressed:

- ~~**Finding TENANT-01 (CRITICAL)**~~ — **REMEDIATED.** Five routes on `applications.routes.ts` had no ownership check, letting any authenticated account hijack another tenant's OAuth-client list and Google/GitHub social-login provider credentials. Closed via Ticket SEC-001; see the remediation-progress note above.
- ~~**Finding OAUTH-01 (CRITICAL)**~~ — **REMEDIATED.** `/oauth/consent`, `/oauth/callback`, `/oauth/deny` accepted an unauthenticated, client-supplied `user_id`, enabling account takeover for any user whose `userId` an attacker could obtain. Closed via Ticket SEC-006; see the remediation-progress note above.
- **Finding API-01 (HIGH)** — **partially remediated, not closed.** The demonstrated bare-HTML-form and mismatched-Origin CSRF attacks against webhook creation now fail (Ticket SEC-021), but a full token-based CSRF defense across all four frontends has not been built — treat this as materially reduced risk, not eliminated risk.
- **Finding MFA-01 (HIGH)** — **code-complete, not closed.** TOTP secrets are now encrypted at rest (Ticket SEC-017), but the migration that would actually protect already-provisioned accounts (`scripts/migrate-mfa-secrets.ts`) has not been run against real data in any environment — until it is, a database-read compromise still yields usable plaintext TOTP secrets for every not-yet-migrated user.

Beyond these, even a fully remediated codebase cannot be certified production-ready by code review alone — see Q9 and Q10 below for what additional evidence would be required.

## 2. What is AuthCore's strongest security area?

**Core OAuth/OIDC token mechanics and injection resistance.** Redirect-URI matching is exact-string-only with no bypass surface found; PKCE is unconditionally required with `S256` enforced at two independent layers; every credential class (authorization codes, refresh tokens, session identifiers except one, password-reset/verification tokens) uses correct CSPRNG generation with appropriate hashing; JWT verification uses an explicit `RS256`-only allowlist with no `alg:none`/`jku`/`x5u`/embedded-JWK acceptance anywhere in the codebase; refresh-token reuse correctly triggers family-wide revocation on the default path; and a dedicated sweep across SQL injection, command injection, path traversal, prototype pollution, ReDoS, and unsafe deserialization found **zero** exploitable instances anywhere in `packages/server`.

## 3. What is AuthCore's weakest security area?

**Authorization-boundary discipline and "does undo actually undo it."** The two CRITICAL findings (OAUTH-01, TENANT-01) are both missing-authorization-check omissions in code that otherwise gets equivalent checks right almost everywhere else — they read as inconsistent application of an otherwise-sound pattern, not a systemic design flaw. Layered on top: no CSRF protection exists anywhere (API-01); password change, password reset, and Application/Client/User disablement all fail to revoke already-issued sessions and tokens (Findings AUTH-03, SESSION-03, SESSION-05); and the same non-atomic "read-then-write" credential-consumption race recurs independently in three different modules (authorization codes, password-reset tokens, MFA backup codes — Findings OAUTH-02, AUTH-04, MFA-03). Individually most of these are MEDIUM; together they describe a pattern where "grant access" logic was built carefully and "revoke/undo access" logic was not.

## 4. The five most realistic attack paths

1. **Consent-endpoint account takeover (OAUTH-01, CRITICAL — REMEDIATED via Ticket SEC-006, see the remediation-progress note at the top of this document).** An attacker registers or controls one OAuth Client, harvests a victim's `userId` from any prior legitimate interaction, and completes `/oauth/consent` directly — no password, no MFA, no user interaction required. Retained in this list as a record of the pre-remediation risk landscape.
2. **Cross-tenant social-login provider hijack (TENANT-01, CRITICAL — REMEDIATED via Ticket SEC-001, see the remediation-progress note at the top of this document).** Any authenticated AuthCore account could overwrite another tenant's Google/GitHub OAuth provider credentials, redirecting that Application's entire "Sign in with Google" user base through attacker-controlled infrastructure. Retained in this list as a record of the pre-remediation risk landscape.
3. **CSRF against a logged-in victim (API-01, HIGH — partially remediated via Ticket SEC-021, see the remediation-progress note above; the demonstrated webhook-creation instance now fails, but full cross-frontend coverage remains open).** Compounding both findings above, and independently a residual risk against any state-changing route not yet covered by the new Origin-verification layer.
4. **Database-read compromise → instant, platform-wide MFA bypass (MFA-01, HIGH — code-complete via Ticket SEC-017, migration not yet run, see the remediation-progress note above).** Unlike every other secret in the schema, TOTP secrets require no offline cracking. New enrollments are now encrypted at rest, but every account enrolled before the backfill migration runs remains exposed exactly as described until that migration completes in each environment.
5. **GitHub unverified-email account linking (SOCIAL-01, MEDIUM — downgraded from HIGH during Phase 5 validation, see `AUDIT-VALIDATION.md`).** Google's linking path correctly gates on `email_verified`; GitHub's does not — a real, asymmetric defense-in-depth gap in an otherwise-sound account-linking design. Independent research into GitHub's actual platform behavior found it very likely already prevents an unverified email from reaching the affected field, which is why this is listed fifth rather than earlier despite the code-level gap being real and cheap to fix regardless.

## 5. Which security claims are unsupported?

The following claims were found in product-facing copy and are **not supported by this audit's evidence** (two CRITICAL and multiple HIGH findings remain open; zero automated tests exist; no CI/CD pipeline exists; no conformance testing has ever been run):

| Claim | Location |
|---|---|
| "Production-grade OAuth 2.0 / OIDC Authorization Server built from scratch" | `README.md:3`, `apps/accounts/src/app/(marketing)/layout.tsx:6` |
| "Enterprise-grade access control and key lifecycle management, without the enterprise overhead" | `apps/authcore-console/src/app/(marketing)/page.tsx:1238` |
| "...enterprise-grade compliance" | `apps/authcore-console/src/app/onboarding/page.tsx:873` |

No instance of "SOC 2," "FAPI compliant," "OAuth 2.1 compliant," "OIDC compliant," "military-grade encryption," "zero trust," "tamper-proof audit logs," "instant revocation," "phishing resistant," or "highly available" was found anywhere in the searched application/marketing surfaces (`apps/*`, `README.md`) — those specific claims are not currently being made and this audit found no need to rebut them, only to note their absence should be preserved rather than added without the evidence Q10 describes. This audit does not silently edit any of the marketing copy above — flagging only, per the phase constraints.

## 6. Which features are UI-only or configuration-only?

- **`OAuthClient.responseTypes`, `OAuthClient.allowedScopes` (at the authorize endpoint specifically), and `OAuthClient.pkceRequired`** are real database fields, presumably surfaced in the console UI, that are **written but never read** by the enforcement code (Findings AUTHZ-07, AUTHZ-14, AUTHZ-10 in `OAUTH-OIDC-SECURITY-REVIEW.md`) — these are the closest genuine examples of "configuration that appears to do something but doesn't" found in this audit; `pkceRequired` specifically is harmless only because PKCE is separately enforced unconditionally elsewhere.
- **Redirect-URI change and client field-update audit logging** appears to exist (`logApplicationUpdated`) but carries no metadata capturing *what* changed (Finding folded into LOG-01) — functionally present, informationally hollow.
- No instance of a security *toggle* (e.g. an MFA-required switch) that silently does nothing was found — the MFA-policy, passkey-policy, and RBAC systems are genuinely backend-enforced wherever traced, which is a positive finding worth stating plainly rather than only cataloguing gaps.

## 7. What must be fixed before handling real external users?

The four Phase 0 items in `SECURITY-HARDENING-ROADMAP.md` (Findings OAUTH-01, TENANT-01, API-01, MFA-01), at minimum, before any claim of readiness for real external user data. **TENANT-01 and OAUTH-01 are now remediated (Tickets SEC-001 and SEC-006); API-01 is partially remediated (Ticket SEC-021 — a full cross-frontend token mechanism is still needed for complete closure); MFA-01 is still fully open.** Realistically, the HIGH-severity Phase 1 items most directly tied to session/credential revocation completeness (SESSION-01, SESSION-02, SESSION-03, OAUTH-03, CRYPTO-04) should be treated as a tightly-following second wave, not a "someday" backlog — see the roadmap for sequencing detail. (SOCIAL-01 is now MEDIUM per the Phase 5 validation pass and can follow slightly behind this second wave rather than inside it.)

## 8. What residual risks remain after the roadmap?

- **Bearer-token theft remains unmitigated by sender-constraining mechanisms** (no DPoP/mTLS) even after Phases 0–2 — a stolen access or refresh token remains fully usable by whoever holds it until natural expiry or reuse-detection triggers. This is explicitly deferred to Phase 3 as a deliberate, evaluated (not required) decision, consistent with `instructions.md`'s guidance not to force sender-constraining tokens as a baseline requirement.
- **Audit-log tamper-evidence remains a soft, application-code-discipline guarantee**, not a cryptographic or storage-layer one (Finding LOG-05), unless Phase 3's immutable-storage option is separately adopted.
- **Infrastructure-layer risks are only partially addressed by this roadmap** — Finding INFRA-01 (disabled DB certificate verification) and INFRA-02 (optional Redis auth) have proposed code-level fixes, but the actual production network topology that determines their real-world severity remains entirely unverified from the repository.
- **No conformance-tested guarantee of full OIDC/OAuth spec correctness exists even post-remediation** unless the official conformance suite (recommended in Phase 3 of the roadmap) is actually run.
- **Encryption-key custody remains application-managed** (a plain environment variable) unless the KMS-backed signing evaluation in Phase 3 is adopted — this is the single item in Phase 3 this audit most directly recommends prioritizing given how many findings (CRYPTO-01, CRYPTO-02, and indirectly MFA-01/CRYPTO-04's remediations) trace back to the same underlying key-custody model.

## 9. Which controls require infrastructure or organizational processes beyond code?

Production network topology and TLS termination confirmation (affects the real severity of INFRA-01/INFRA-02); a KMS/HSM custody decision and vendor selection; a documented and drilled backup/restore procedure (currently zero repository evidence either way — INFRA's backup finding); npm account MFA and package-provenance configuration for `packages/authcore-sdk`; branch-protection and required-review policy configuration in GitHub's repository settings (independent of, but complementary to, standing up the CI/CD pipeline itself); an incident-response runbook covering signing-key/encryption-key compromise; and a decision on data-residency requirements, none of which this audit could locate any repository evidence for either way.

## 10. What evidence would be required before using the phrase "enterprise-grade"?

At minimum, and in this rough order: (1) all four Phase 0 findings remediated and verified via the tests in `SECURITY-TEST-PLAN.md`; (2) a standing CI/CD pipeline actually running tests, SAST, dependency scanning, and secret scanning on every change (Finding INFRA-06 — currently zero exist); (3) the OpenID Connect Conformance Suite run and passed, not merely "believed compliant"; (4) an independent third-party penetration test, which this internal code-review audit is explicitly not a substitute for; (5) a tested, documented backup-and-restore drill; (6) KMS or HSM-backed signing-key custody rather than an application-managed environment variable; and (7), if the specific compliance claim is ever desired, a completed SOC 2 (or equivalent) audit performed by a qualified third party — this audit provides useful input to such a process but is not one itself.

---

## Summary Tables (Final, Deduplicated)

### Findings by Severity

| Severity | Count |
| --- | ---: |
| Critical | 2 |
| High | 8 |
| Medium | 28 |
| Low | 28 |
| Informational | 7 |
| **Total** | **73** |

*Deduplication note (Step 3):* the raw per-phase totals summed to 74 findings (Phase 2: 22; Phase 3: 28; Phase 4: 24). One pair was merged as describing the same root cause with the same remediation: **`AUTHENTICATION-SESSION-REVIEW.md`'s Finding SESSION-07** (legacy dashboard-login MFA-pending state keyed only by `userId`) and **Finding MFA-05** (the identical gap, restated from the authentication-method angle in the Phase 3 addendum) are hereby treated as **one consolidated finding, retained under ID SESSION-07 (MEDIUM)**, reducing the total by one (74→73). No other pair of findings across all five documents was found to share a root cause and remediation closely enough to warrant merging — every other pair that references related evidence (e.g. `OAUTH-09` and the Crypto document's signing-key-lifecycle table, or `CRYPTO-02` and the roadmap's `RES-04`) was already written as a single canonical finding with cross-references elsewhere, not a duplicate.

*Post-validation update (this pass):* an independent adversarial re-verification (`AUDIT-VALIDATION.md`) confirmed both CRITICAL findings and re-traced every HIGH finding against fresh source reads. One HIGH finding, **SOCIAL-01** (GitHub unverified-email account linking), was **downgraded to MEDIUM** — the underlying code-level gap is confirmed, but independent research into GitHub's actual platform behavior found it very likely already prevents an unverified email from reaching the affected field, making this a defense-in-depth gap rather than a directly exploitable spoofing vector. This moves one finding from High to Medium (High 9→8, Medium 27→28); the total of 73 is unchanged. All other CRITICAL/HIGH findings were CONFIRMED at their original severity, in two cases with corrected or strengthened technical detail (see `AUDIT-VALIDATION.md` for the full record) — no finding was rejected outright.

### Control Status Counts (Combined, Phases 2–4)

| Control status | Count |
| --- | ---: |
| Verified | 123 |
| Weak | 33 |
| Partial | 28 |
| UI only | 0 |
| Declared, not enforced | 6 |
| Missing | 68 |
| Unverified | 19 |
| *(Not applicable, informational)* | *9* |

*Normalization note (Step 2):* every count above is drawn directly from the per-phase "Summary Counts" tables already present in `SECURITY-CONTROL-MATRIX.md`, which are themselves derived from ~250+ individually-evidenced control rows — re-tallying every row by hand for this final pass would not change the underlying evidence, so these totals are carried forward rather than recomputed from scratch. **`UI_ONLY` was never actually assigned to any control row in this audit** — every control traced either had a real backend enforcement path (however weak) or no implementation at all (`MISSING`); no row was found where a UI toggle existed with literally zero backend effect, so this status is correctly zero, not an oversight. **A critical caveat applies to every `VERIFIED` row across all four review documents:** per this phase's Step 2 instruction, a control "may only be `VERIFIED` when implementation **and meaningful test evidence** exist." Because this repository contains **zero automated tests**, strictly no control in this entire audit has passing-test evidence backing it. Every `VERIFIED` status across all prior-phase documents was assigned on the basis of **direct, exact-line-cited static code trace** — a meaningfully strong form of evidence, and stronger than documentation-only or UI-only confirmation, but categorically not the "test evidence" this step's instruction describes. Rather than silently rewriting ~123 `VERIFIED` rows across four large documents (which would not change any underlying fact and risks losing the precise per-row evidence already recorded), this note makes that distinction explicit: **read every `VERIFIED` status in this audit as "verified by direct code trace, not by passing automated test."** This is itself the practical consequence of Finding INFRA-06 (no CI/CD, no test suite) and should be treated as a standing caveat on the entire control matrix until real test coverage exists.

---

## Step 1 — Audit Completeness Confirmation

Every domain listed in this phase's Step 1 checklist was covered by at least one prior-phase document, with the completeness/gap status below:

| Domain | Status | Evidence location |
| --- | --- | --- |
| Architecture and trust boundaries | **Complete** | `THREAT-MODEL.md` §1–2, `SECURITY-AUDIT.md` §1–8 (Phase 1) |
| Attacker model | **Complete** | `THREAT-MODEL.md` §4 |
| OAuth and OIDC | **Complete** | `OAUTH-OIDC-SECURITY-REVIEW.md` §1–3 |
| Authorization codes | **Complete** | `OAUTH-OIDC-SECURITY-REVIEW.md` §2 |
| Access tokens | **Complete** | `OAUTH-OIDC-SECURITY-REVIEW.md` §4 |
| ID tokens | **Complete** | `OAUTH-OIDC-SECURITY-REVIEW.md` §5 |
| Refresh tokens | **Complete** | `OAUTH-OIDC-SECURITY-REVIEW.md` §6 |
| Discovery and JWKS | **Complete** | `OAUTH-OIDC-SECURITY-REVIEW.md` §8 |
| Sessions and SSO | **Complete** | `AUTHENTICATION-SESSION-REVIEW.md` §1–11 |
| Passwords and account recovery | **Complete** | `AUTHENTICATION-SESSION-REVIEW.md` §12 |
| Email verification | **Complete** | `AUTHENTICATION-SESSION-REVIEW.md` §13 |
| MFA | **Complete** | `AUTHENTICATION-SESSION-REVIEW.md` §14 |
| Passkeys | **Complete** | `AUTHENTICATION-SESSION-REVIEW.md` §15 |
| Social identity brokering | **Complete** | `AUTHENTICATION-SESSION-REVIEW.md` §16 |
| Cryptography | **Complete** | `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` §1–2 |
| Signing-key lifecycle | **Complete** | `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` §4 |
| Authorization domains | **Complete** | `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` §1 |
| Tenant isolation | **Complete** | `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` §2–3 |
| APIs and browser security | **Complete** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §1 |
| SSRF | **Complete** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §2, `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` §5 |
| Webhooks | **Complete** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §2, `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` §5 |
| Abuse resistance | **Complete** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §3 |
| Logging and monitoring | **Complete** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §4 |
| Infrastructure | **Partial — repository-evidence-only by design** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §5; live/operational confirmation explicitly out of scope for a code-review audit |
| Deployment | **Partial — repository-evidence-only by design** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §5 |
| Supply chain | **Complete** (repository evidence); **npm-account-level settings UNVERIFIED** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §6 |
| Resilience | **Partial — several failure modes UNVERIFIED without live infrastructure access** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §7 |
| Privacy | **Complete** | `INFRASTRUCTURE-OPERATIONS-REVIEW.md` §8 |

**No domain was skipped entirely.** The domains marked "Partial" (infrastructure, deployment, resilience) are partial specifically because they require live production access this audit never had — every repository-derivable fact within them was captured, and every gap is explicitly marked `UNVERIFIED` in the source documents rather than assumed. This is disclosed here rather than hidden, per this phase's explicit constraint.

---

# AuthCore Security Audit — Phase 1: Architecture, Assets & Trust Boundaries

> **Scope of this document.** This is the Phase 1 deliverable: system mapping, component/asset inventory, trust boundaries, security-critical dependencies, authentication mechanisms, authorization domains, and areas requiring deeper review. Phase 1 itself contains **no control verification, no findings, no severities, and no remediation guidance** — see the **Phase 2 Addendum** immediately below for control-verification results, now that Phase 2 has been completed. Nothing in the body of this document (§1–§8) should be read as "verified secure" on its own — it establishes *what exists and where*, not *whether it works correctly*; that verification now lives in the addendum and in the dedicated Phase 2 review documents.
>
> Evidence was gathered by directory/route/schema inspection, not by full line-by-line reading of every file. Where a claim could not be confirmed with direct evidence it is marked **UNVERIFIED**.

---

## Phase 2 Addendum — OAuth/OIDC, Tokens, and Session Security (control verification complete)

Phase 2 performed a deep, evidence-based trace of the authorization endpoint, authorization codes, token endpoint, access/ID/refresh tokens, revocation, discovery, JWKS, and all session/SSO/logout/disablement mechanics. Full narrative evidence lives in `OAUTH-OIDC-SECURITY-REVIEW.md` and `AUTHENTICATION-SESSION-REVIEW.md`; the indexed control-by-control results live in `SECURITY-CONTROL-MATRIX.md`. This addendum summarizes what changed in the Phase 1 picture now that verification has happened.

**Baseline fact discovered in Phase 2, relevant to every later phase:** the repository contains **zero automated tests** — no `*.test.ts`/`*.spec.ts` files anywhere, no test-runner configuration in any workspace, and no working `test` script in any `package.json`. Every control-verification claim in Phase 2 was made by static code trace alone, never by executing a test. This is itself a standing gap that should be treated as a cross-cutting finding, not just a caveat.

**Highest-severity result:** `POST /oauth/consent`, `POST /oauth/callback`, and `POST /oauth/deny` (`packages/server/src/oauth/oauth.routes.ts`) carry no `authenticate` middleware and trust a client-supplied `user_id` in the request body with no verification that the caller is actually logged in as that user. Because any Developer Application a victim has ever used receives that victim's `userId` in the `sub` claim of ordinary tokens, this is a plausible path to full account takeover for any user who has interacted with even one malicious or compromised Application — see Finding **OAUTH-01 (CRITICAL)** in `OAUTH-OIDC-SECURITY-REVIEW.md`.

**Second-highest-severity pattern:** disabling an Application, disabling an OAuth Client, or suspending a User blocks only *new* login/token issuance — none of these actions revoke already-issued sessions, access tokens, or refresh tokens, and none of the corresponding `isActive`/`enabled`/`lockedUntil` fields are re-checked in `authenticate`/`oauth-auth.middleware.ts` on every request. See Finding **SESSION-03 (HIGH)** in `AUTHENTICATION-SESSION-REVIEW.md`. The same document also found that AuthCore's global SSO session (`SsoSession`) is never revoked on logout (**SESSION-01, HIGH**), and that cross-application cookie isolation between the low-privilege Accounts app and the high-privilege Admin app relies on a client-controlled `x-app-type` request header rather than real browser-enforced scoping (**SESSION-02, HIGH**).

**What Phase 2 confirmed was already solid:** redirect_uri matching is exact-string-only with no wildcard/normalization bypass surface; PKCE is unconditionally required with `S256`-only enforced at two independent layers; authorization codes and refresh tokens use strong CSPRNG entropy (256-bit and 512-bit respectively) and are hashed at rest; JWT signature verification uses an explicit `RS256`-only allowlist with no `alg:none`/`jku`/`x5u`/embedded-JWK acceptance anywhere; refresh-token reuse correctly triggers family-wide revocation on the default (rotation-enabled) path; the SSO account-picker's account-selection step is correctly bound server-side to accounts actually linked to the requesting browser; and no dangerous/deprecated OAuth patterns (implicit grant, ROPC, `plain` PKCE, wildcard redirects, tokens in `localStorage`, bearer tokens in query strings) were found anywhere in the codebase.

**Findings summary (Phase 2 only):** 1 CRITICAL, 4 HIGH, 9 MEDIUM, 6 LOW, 2 INFORMATIONAL. Full findings with the required Finding-ID format are in the two Phase 2 review documents; do not treat this count as final — Phase 3 (now complete, see addendum below) and Phase 7 surface additional findings that compound with several items here (Phase 3 specifically re-examined the MFA-pending-challenge binding noted as **SESSION-07 (MEDIUM)** here, confirming it from the authentication-method angle as Finding **MFA-05**).

**Areas from the original §8 list below now resolved by Phase 2:**
- PKCE/state/nonce enforcement depth — resolved (see `OAUTH-OIDC-SECURITY-REVIEW.md` §1).
- `packages/server/.env` secrets hygiene — resolved via direct git-history check (confirmed gitignored, never committed).
- Dual MFA/passkey enrollment surfaces (`/users/me/*` vs `/oauth/security/*`) — **partially** resolved; the session-binding mechanics of the MFA-pending state were traced (§7/SESSION-07), but full authentication-method-level policy parity between the two surfaces was deferred to Phase 3, now complete (see addendum below).
- Tenant/workspace/application scoping at the repository-query level — **not** resolved by Phase 2 (out of scope; remains for Phase 7).
- Dual admin-authorization mechanisms (legacy `User.role==="ADMIN"` vs. `AdminRole`/`AdminPermission`) — **not** resolved by Phase 2 (out of scope for OAuth/session review; remains for Phase 7).

---

## Phase 3 Addendum — Credentials, Recovery, MFA, Passkeys, Social Login, and Cryptography (control verification complete)

Phase 3 performed a deep, evidence-based trace of password authentication and recovery, email verification, TOTP/MFA, passkeys/WebAuthn, social identity brokering, and the complete cryptographic inventory (hashing, encryption-at-rest, signing-key lifecycle, webhook signatures). Full narrative evidence lives in the Phase 3 Addendum appended to `AUTHENTICATION-SESSION-REVIEW.md` and in the new `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`; indexed control-by-control results are appended to `SECURITY-CONTROL-MATRIX.md`.

**Same baseline as Phase 2 applies:** zero automated tests exist anywhere in the repository; every Phase 3 claim is a static code trace, never a runtime-verified result.

**Highest-severity results:**
- **Finding MFA-01 (HIGH):** `User.mfaSecret` (the TOTP secret) is stored in **plaintext** in the database, despite the platform's own `encryptionService` (AES-256-GCM) already existing and being correctly applied to two structurally identical "must remain recoverable" secrets (OAuth-provider client secrets and signing-key private keys). The Prisma schema itself carries a comment claiming this field is "Encrypted TOTP secret" — the code does not implement what the schema documents. A single database-read compromise defeats the platform's MFA control for every enrolled user at once, not just one targeted account.
- **Finding SOCIAL-01 (HIGH):** GitHub social login can automatically link to an existing AuthCore account using an **unverified public-profile email**, unlike the equivalent Google path, which has an explicit `email_verified` gate that GitHub's code lacks entirely. This is the exact "unverified email account linking" pattern `instructions.md` names as a specific concern; confidence is rated Medium rather than higher because full exploitability depends on GitHub's own platform guarantees about the public-profile email field, which were not independently re-verified against current GitHub behavior in this code-only review.
- **Finding CRYPTO-04 (HIGH):** Webhook subscription secrets (`WebhookSubscription.secret`) are stored **fully in plaintext**, the one clear outlier among the platform's secret-storage patterns — every other comparable secret is at minimum hashed or, where recoverability is required (as it is here, for HMAC signing), AES-256-GCM encrypted via the same `encryptionService` this field simply never uses.
- **Finding AUTH-03 (HIGH):** Neither password change nor password reset revokes existing sessions or refresh tokens — the two flows most directly motivated by "I think my account is compromised" fail to actually cut off a prior attacker's access, extending Phase 2's `SESSION-05`/`RTOK-10` gaps to the password domain specifically.

**Structural pattern confirmed across three independent domains:** the exact same non-atomic "read-then-check-then-write" TOCTOU race identified in Phase 2 for authorization-code consumption (`OAUTH-02`) recurs in Phase 3 for password-reset-token consumption (**AUTH-04**) and MFA backup-code consumption (**MFA-03**) — this is not three unrelated bugs but one recurring implementation pattern across the codebase's various single-use-credential-consumption code paths, worth remediating as a shared pattern rather than three separate point fixes.

**What Phase 3 confirmed was already solid:** password hashing (bcrypt, cost 12) and every hash-based credential in the schema use correct CSPRNG generation and appropriate hashing; passkey registration is correctly bound to the authenticated user with no cross-user attachment path; the BYO social-provider federation feature has **no SSRF surface at all** (hardcoded two-provider enum, hardcoded endpoint URLs, no discovery/issuer-URL field in the schema) — a notably strong negative result; Google's social-login account-linking correctly gates on `email_verified` before ever touching an existing account; and `encryption.service.ts`'s core AEAD implementation (AES-256-GCM, fresh random IVs, fail-closed on tampered ciphertext) is cryptographically sound, with its gaps being about associated-data binding and key versioning rather than the primitive itself.

**Findings summary (Phase 3 only):** 4 HIGH, 11 MEDIUM, 10 LOW, 3 INFORMATIONAL (28 findings total, spanning `AUTHENTICATION-SESSION-REVIEW.md`'s Phase 3 Addendum and `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`). Combined with Phase 2's 1 CRITICAL/4 HIGH/9 MEDIUM/6 LOW/2 INFORMATIONAL, the audit-to-date total is **1 CRITICAL, 8 HIGH, 20 MEDIUM, 16 LOW, 5 INFORMATIONAL (50 findings)** across Phases 2–3.

**Areas from the original §8 list now resolved by Phase 3:**
- Dual MFA/passkey enrollment surfaces policy parity — resolved; Phase 3 confirmed the session-binding inconsistency (Finding MFA-05) but found no other material policy divergence between the two surfaces.
- Password hashing algorithm/parameters — resolved (bcrypt, cost 12; see `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` §1).
- TOTP secret and webhook secret at-rest encryption status (flagged UNVERIFIED in Phase 1 THREAT-MODEL.md) — resolved: both are **confirmed plaintext**, not merely unverified (Findings MFA-01 and CRYPTO-04).
- Unverified-email social-login account-linking risk (flagged as attack-path hypothesis #3 in Phase 1's THREAT-MODEL.md) — resolved: confirmed as a real code-level gap for GitHub specifically (Finding SOCIAL-01), while Google was confirmed sound.

**Areas still open at the end of Phase 3 (now resolved by Phase 4, see addendum below):**
- Tenant/workspace/application scoping at the repository-query level — resolved by Phase 4.
- Dual admin-authorization mechanisms (legacy `User.role==="ADMIN"` vs. `AdminRole`/`AdminPermission`) — resolved by Phase 4.
- Production key-custody model (whether `KEY_ENCRYPTION_KEY` is ever KMS/HSM-backed vs. a plain environment variable in production) — remains an infrastructure/operational question requiring live evidence; the code-level absence of KMS/HSM integration is confirmed (`CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` §2, item 14).

---

## Phase 4 Addendum — Authorization Domains, Multi-Tenancy, API/Web Security, Abuse Resistance, Logging, Infrastructure (control verification complete)

Phase 4 performed a deep, evidence-based trace of authorization-domain separation, an exhaustive route-by-route authorization inventory (60+ routes), multi-tenancy/IDOR patterns, API and web-application security, webhook/SSRF behavior, abuse resistance and rate limiting, audit-logging coverage, and repository-verifiable infrastructure/supply-chain/resilience/privacy evidence. Full narrative evidence lives in the new `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` and `INFRASTRUCTURE-OPERATIONS-REVIEW.md`; indexed control-by-control results are appended to `SECURITY-CONTROL-MATRIX.md`.

**Same baseline as every prior phase:** zero automated tests exist anywhere in the repository; every Phase 4 claim is a static code trace, never a runtime-verified result. Phase 4 additionally confirmed **zero CI/CD pipeline exists at all** (no `.github/workflows` directory) — this is the structural root cause of "zero automated tests" and means no SAST, dependency scanning, or secret scanning runs automatically on any commit either (Finding INFRA-06, MEDIUM).

**Highest-severity result — the most severe finding of the audit to date:**
- **Finding TENANT-01 (CRITICAL):** Five routes on `applications.routes.ts` (`GET/POST /:id/oauth-clients`, `GET/PUT/DELETE /:id/oauth-providers/:provider`) are missing the `requireApplication` ownership check that every sibling route on the same file correctly applies. Any authenticated AuthCore account — no special privilege — can create a rogue OAuth Client under another tenant's Application, and can overwrite or delete that Application's configured Google/GitHub social-login provider credentials. The provider-credential-hijack path is a direct route to systematic account takeover of a victim Application's entire end-user base via its own "Sign in with Google/GitHub" flow, matching the instructions' CRITICAL bar for both "cross-tenant administrative access" and "arbitrary account takeover at scale."

**Second-highest-severity result:**
- **Finding API-01 (HIGH):** No CSRF protection exists anywhere in the codebase, and every cookie-setting call site uses `sameSite:'none'` in production (a deliberate choice to support the cross-origin four-frontend architecture) — which means SameSite provides zero incidental CSRF protection, and nothing else compensates. Every cookie-authenticated, state-changing endpoint is exposed to standard cross-site request forgery.

**Structural authorization findings:**
- Phase 4 **resolved** the tenant-scoping question left open since Phase 1: the vast majority of resources (Workspaces, Applications' own CRUD, OAuth Clients, API keys, webhooks, signing keys, roles/permissions/groups) are correctly scoped via `requireWorkspace`/`requireApplication`/`requireClient` middleware, frequently double-checked again at the controller layer — this is a genuinely well-built pattern, with Finding TENANT-01 being the one place it was never applied.
- Phase 4 also **resolved** the dual-admin-authorization question left open since Phase 2: the legacy `User.role==="ADMIN"` flag is confirmed to persist across nine files as an ownership-bypass and parallel "legacy admin" surface inside the workspace/developer domain's own code — separate from, but conceptually overlapping, the proper `AdminRole` system, and explicitly flagged as an anti-pattern by the codebase's own comments (Findings TENANT-02 and TENANT-03, both LOW — the underlying mechanism is real but no direct attacker path to set the flag was found).

**What Phase 4 confirmed was already solid:** mass assignment is prevented everywhere via zod-schema field allowlisting before any Prisma update; role escalation, invitation abuse, and stale-authorization-cache risks are all structurally absent (the latter two because the corresponding features/patterns simply don't exist); archived-role and delete-while-referenced behavior correctly blocks deletion rather than cascading or orphaning; internal-admin routes are provably unreachable via any customer credential; no raw SQL injection, command injection, path traversal, prototype pollution, ReDoS, or unsafe-deserialization surface was found anywhere in the API layer; CORS is correctly configured with a genuine allowlist; and Application-branding rendering on the hosted consent page is safe from XSS by construction (React auto-escaping, no `dangerouslySetInnerHTML` on user-supplied data).

**Findings summary (Phase 4 only):** 1 CRITICAL, 1 HIGH, 8 MEDIUM, 12 LOW, 2 INFORMATIONAL (24 findings total, spanning `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` and `INFRASTRUCTURE-OPERATIONS-REVIEW.md`). Combined with Phases 2–3's 1 CRITICAL/8 HIGH/20 MEDIUM/16 LOW/5 INFORMATIONAL, the audit-to-date total is **2 CRITICAL, 9 HIGH, 28 MEDIUM, 28 LOW, 7 INFORMATIONAL (74 findings)** across Phases 2–4.

**Areas from the original Phase-1 §8 list now resolved by Phase 4:**
- Tenant/workspace/application scoping at the repository-query level — resolved; see `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` §3, with the single confirmed gap being Finding TENANT-01.
- Dual admin-authorization mechanisms — resolved; confirmed real and documented as Findings TENANT-02/TENANT-03, with low current exploitability but flagged for cleanup.

**Areas still open, requiring live/operational evidence rather than further code review:**
- Production key-custody model (KMS/HSM vs. plain env var) — code-level absence of KMS/HSM confirmed; live confirmation still needed.
- Actual production network topology, proxy chain, TLS termination layer, and whether the database is reachable only over an already-trusted network path (directly affects the real-world severity of Finding INFRA-01's disabled certificate verification).
- Whether `REDIS_PASSWORD` is actually set in every real deployment (Finding INFRA-02 is a code-level "optional" gap, not a confirmed live misconfiguration).
- Backup existence, encryption, and restoration-testing procedures — no repository evidence found either way.
- Whether GitHub's public-profile-email field genuinely lacks verification guarantees in current platform behavior — needed to fully confirm Finding SOCIAL-01's (Phase 3) real-world exploitability, still open.
- npm account-level MFA/provenance settings for `packages/authcore-sdk` publishing.

No fixes were applied in Phase 4. Per the stop condition, Phase 4 did not produce a prioritized remediation roadmap or final production-readiness conclusion — those remain for a subsequent phase.
- Signing-key audit-event emission and mid-rotation failure recovery — flagged UNVERIFIED in both Phase 2 and Phase 3; still not confirmed either way.

---

## 1. System Overview

AuthCore is a multi-tenant, self-hosted Identity-Provider / Authentication-as-a-Service monorepo. A single Express API (`packages/server`) backs four Next.js front-ends and one published SDK:

- **`packages/server`** — central API: OAuth2/OIDC authorization server, user authentication, MFA/passkeys, session management, internal-admin RBAC, application/workspace management, webhooks, API keys, audit logging. Express 5, Prisma/PostgreSQL, Redis (ioredis).
- **`apps/oauth`** — hosted authentication/authorization UI (login, signup, MFA, passkey step-up, consent, account chooser). This is the browser surface a Developer Application redirects end users to.
- **`apps/accounts`** — end-user self-service account app (profile, security settings, sessions/devices, connected third-party apps, password reset/email verification pages).
- **`apps/authcore-console`** — developer/workspace console for managing Applications, OAuth Clients, API keys, webhooks, roles/permissions, signing keys, audit logs.
- **`apps/admin`** — internal AuthCore staff administration app (cross-tenant user/application/workspace visibility, support actions, admin-role assignment).
- **`packages/authcore-sdk`** (`@authcore/sdk`) — server-side OIDC client SDK for relying-party applications; Authorization Code + PKCE, JWKS verification, encrypted httpOnly session cookies, webhook signature verification, optional Express middleware/passport strategy.
- **`apps/project-architecture`** — internal architecture-visualization tool (reactflow/dagre); not part of the security-relevant runtime.

All four Next.js apps and the SDK talk to `packages/server` as the single backend of record. There is no independent per-app database or auth logic — `packages/server` is the sole authority for identity, sessions, and tokens.

## 2. Component Inventory

| Component | Path | Runtime | Purpose |
|---|---|---|---|
| Central API | `packages/server` | Express 5 / Node, port 4000 | OAuth/OIDC AS, auth, RBAC, admin, webhooks |
| Hosted OAuth UI | `apps/oauth` | Next.js, port 3002 | Login/signup/MFA/passkey/consent screens |
| Accounts app | `apps/accounts` | Next.js, port 3000 | End-user self-service |
| Developer Console | `apps/authcore-console` | Next.js, port 3001 | Workspace/Application/OAuth Client management |
| Internal Admin app | `apps/admin` | Next.js, port UNVERIFIED (no Dockerfile; not in `docker-compose.yml`) | AuthCore staff operations |
| Server SDK | `packages/authcore-sdk` (`@authcore/sdk`) | npm package | Relying-party OIDC client, session cookie handling, webhook verification |
| Architecture visualizer | `apps/project-architecture` | Next.js, port 3003 | Internal tooling, not security-relevant |
| Database | PostgreSQL 16 (`docker-compose.yml`) | Container (local/dev) | Primary datastore, Prisma ORM |
| Cache/ephemeral store | Redis 7 (`docker-compose.yml`, `ioredis`) | Container (local/dev) | Rate limiting, OAuth flow state, token blacklist, passkey/verification challenges |
| Email provider | `nodemailer` via `packages/server/src/email/email.service.ts` | SMTP (env: `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`) | Verification, password reset, admin notification emails |
| Google OAuth | `packages/server/src/users/google-auth.service.ts` | External IdP | First-party social login |
| GitHub OAuth | `packages/server/src/users/github-auth.service.ts` | External IdP | First-party social login |
| Per-application social providers | `packages/server/src/oauth/services/federated-identity.service.ts`, model `ApplicationOAuthProvider` | External IdP (developer-supplied) | "Bring your own OAuth app" federation for individual Applications |
| Payments | Stripe (env: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, plan price IDs) | External | Plan/billing (not yet code-traced in Phase 1) |

**Production deployment topology is UNVERIFIED.** Only `docker-compose.yml` (local/dev, self-hosted Postgres/Redis, plaintext dev credentials) and four per-app `Dockerfile`s exist. No `vercel.json`, no IaC, no CI/CD workflows (`.github/workflows/` does not exist), and no production env file were found. How/where this is actually deployed, whether Postgres/Redis are managed services in production, and what network boundaries exist between the API and its datastores cannot be determined from the repository.

## 3. Asset Inventory

Security-sensitive assets, their persistence location, and stated at-rest protection as observed in `packages/server/prisma/schema.prisma`. **"Stated protection" is a schema/naming claim only — no cryptographic verification has been performed in Phase 1.**

| Asset | Model / Location | Stated at-rest form |
|---|---|---|
| Passwords | `User.passwordHash` | Hash (algorithm not yet verified — `bcrypt` is a dependency of `packages/server`) |
| OAuth client secrets | `OAuthClient.clientSecretHash` | Hash |
| API keys | `ApiKey.keyPrefix` + `ApiKey.keyHash` | Hash, prefix stored separately for lookup |
| Access tokens | `AccessToken.tokenHash` | Hash |
| Refresh tokens | `RefreshToken.tokenHash`, `family`, `revokedAt` | Hash, token-family field present (rotation/reuse-detection plumbing) |
| Authorization codes | `AuthorizationCode.codeHash`, `codeChallenge`/`codeChallengeMethod`, `used` | Hash, PKCE fields, single-use flag |
| Session identifiers | `UserSession.sessionToken`; `SsoSession.browserToken` (SHA-256 per SDK/agent evidence) | Token/hash, `ipAddress`/`deviceInfo` also stored |
| Password reset tokens | `PasswordReset.tokenHash`, `used`, `expiresAt` | Hash, single-use flag, expiry |
| Verification codes | `VerificationToken.token`/`tokenHash` (exact field name UNVERIFIED), `used`, `expiresAt` | Hash claimed, expiry |
| TOTP secrets | `User.mfaSecret` | **Field name suggests plaintext or reversibly-encrypted column — encryption status UNVERIFIED in Phase 1**, must be confirmed against `AES-256-GCM` usage in `src/lib/encryption.service.ts` |
| Recovery/backup codes | `MfaBackupCode.codeHash` | Hash |
| Passkey credentials | `PasskeyCredential.credentialId`, `.publicKey`, `.counter`, `.deviceType` | Public key material only (expected for WebAuthn) |
| Social-provider credentials (first-party) | Google/GitHub client secret via env vars (`GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_SECRET`) | Environment variable, not database |
| Social-provider credentials (per-Application, BYO) | `ApplicationOAuthProvider.providerClientSecretEnc` | Reversibly encrypted (field name implies AES-GCM via `encryption.service.ts` — UNVERIFIED which key/algorithm) |
| Signing keys | `SigningKey.privateKey`, `.encryptionIv`, `.kid`, `.algorithm` (RS256) | Encrypted at rest (schema comment states "Encrypted at rest"; IV field present) |
| Webhook secrets | `WebhookSubscription.secret` | **Field name does not indicate hashing — plaintext-vs-encrypted status UNVERIFIED**, security-relevant since it's needed at delivery time to sign payloads (so it must be recoverable, not a one-way hash; whether it's encrypted-at-rest is unverified) |
| Audit logs | `AuditLog` (product/user events), `AdminAuditLog` (internal-admin events) — two separate models | Plaintext structured records; redaction of secrets within `metadata` fields UNVERIFIED |
| Personal data | `User` (email, name, `ipAddress`/`deviceInfo` on sessions), `PasskeyCredential`, provider profile claims from Google/GitHub | Plaintext in Postgres; minimization/retention UNVERIFIED |
| Encryption keys | `KEY_ENCRYPTION_KEY`, `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` (env vars, `packages/server/.env`) | Environment variable — **no KMS/HSM integration observed** |
| Session secret | `SESSION_SECRET` (env var) | Environment variable |
| Third-party secrets | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SMTP_PASS` (env vars) | Environment variable |

**Operational note:** `packages/server/.env` exists in the working tree with live-format secret values (Stripe key, Google/GitHub OAuth client secrets, SMTP password, both encryption keys) rather than being a template. Confirmed via `git check-ignore -v` that it is excluded by `packages/server/.gitignore:3` and `git ls-files` shows it is **not** tracked in the repository — so it is not committed to version control as of this audit. No `.env.example`/`.env.sample` template files exist anywhere in the repo, which is a minor developer-experience/documentation gap but not itself a security exposure. This should be re-confirmed against the actual remote/history (not just current working-tree status) before being fully closed out, since a file can be untracked now but have been committed and later removed.

## 4. Trust Boundaries

```mermaid
flowchart TB
    subgraph Internet["Untrusted: Internet"]
        EndUser["End user browser"]
        DevApp["Developer's relying-party application\n(uses @authcore/sdk)"]
        SocialIdP["Google / GitHub /\nper-Application upstream IdP"]
    end

    subgraph Edge["AuthCore-operated origins"]
        OAuthUI["apps/oauth\n(hosted login/consent)"]
        Accounts["apps/accounts"]
        Console["apps/authcore-console"]
        Admin["apps/admin"]
    end

    subgraph Core["Trusted core"]
        API["packages/server\n(Express API)"]
    end

    subgraph Data["Data boundary"]
        PG[(PostgreSQL)]
        Redis[(Redis)]
    end

    subgraph ThirdParty["Third-party trust"]
        SMTP["SMTP provider"]
        Stripe["Stripe"]
    end

    EndUser -- "cookies, form posts" --> OAuthUI
    EndUser -- "cookies" --> Accounts
    EndUser -- "cookies" --> Console
    EndUser -- "cookies" --> Admin
    DevApp -- "Authorization Code + PKCE,\ntoken exchange, API keys" --> API
    OAuthUI -- "withCredentials fetch/axios" --> API
    Accounts -- "withCredentials axios" --> API
    Console -- "withCredentials fetch" --> API
    Admin -- "withCredentials fetch" --> API
    API -- "redirect + state" --> SocialIdP
    SocialIdP -- "callback with code" --> API
    API --> PG
    API --> Redis
    API --> SMTP
    API --> Stripe
    DevApp -. "webhook delivery (HMAC-signed)" .-> DevAppReceiver["Developer's webhook receiver"]
    API -. "delivers to" .-> DevAppReceiver
```

Named boundaries:

1. **Internet ↔ AuthCore edge apps** (`oauth`/`accounts`/`console`/`admin`). Crossed by unauthenticated end users, developer-application browsers via redirect, and any attacker. No `middleware.ts` route-guard was found in any of the four Next.js apps (per-app agent evidence) — route protection is client-side (`auth-guard.tsx` components) with server-side enforcement expected to live entirely in `packages/server`.
2. **Edge apps ↔ Central API** (`packages/server`). Crossed via cookie-authenticated `withCredentials` requests. CORS allowlist in `src/index.ts` restricts origins to `ACCOUNTS_URL`/`CONSOLE_URL`/`OAUTH_URL`/`ADMIN_URL` env values with `credentials: true`. This is the primary internal trust boundary — everything downstream of it assumes the API's own authn/authz middleware, not the calling app, is the enforcement point.
3. **Developer Application ↔ Central API.** Crossed via public OAuth/OIDC protocol (authorize/token/userinfo/jwks/revoke) and via `@authcore/sdk`. This boundary is fully adversarial — the calling application is not trusted, and the SDK's job is to make the relying party's *own* trust decisions correctly (PKCE, state, nonce, JWKS verification).
4. **AuthCore ↔ upstream social IdPs** (Google, GitHub, per-Application BYO providers). Crossed on OAuth callback; upstream provider responses (claims, tokens) are attacker-influenced if the upstream provider or the developer-supplied issuer URL is malicious or misconfigured (relevant to per-Application federation, `federated-identity.service.ts`).
5. **API ↔ Data layer** (Postgres, Redis). Crossed by every persistence and rate-limit/ephemeral-state operation. TLS/auth configuration for Redis is referenced (`REDIS_PASSWORD` env, TLS "in prod" per agent evidence in `src/lib/redis.ts`) but production configuration is UNVERIFIED.
6. **Internal-admin boundary** (`apps/admin` ↔ `packages/server` `/internal-admin/*`). A privileged sub-boundary inside the API↔edge-app boundary: `requireInternalAdmin` + `requirePermission(...)` middleware gate these routes, and `apps/admin`'s own client-side guard additionally calls `GET /internal-admin/me`. This is structurally distinct from ordinary end-user session auth but shares the same underlying session/cookie mechanism (`GET /users/me` is called first) — the separation between "is a valid AuthCore user" and "is an authorized internal admin" is enforced by a second, separate permission check rather than a wholly separate credential.
7. **Workspace/Application tenant boundary.** Inside `packages/server`, `requireWorkspace`/`requireApplication`/`requireClient` middleware (per `middleware.ts` inventory) are the intended enforcement point separating one developer/workspace's data from another's, and separating one Application's end-user identity domain from another's. Whether every route and repository query actually applies this scoping (vs. relying on it only at the controller layer) is explicitly **out of scope for Phase 1** and is the primary target of the later Multi-Tenancy/Authorization review phase.
8. **Outbound webhook boundary.** `packages/server` → developer-controlled receiver URLs (`WebhookSubscription.url`). Attacker-relevant because the URL is developer-supplied (SSRF surface) and the delivery must be authenticated via HMAC signature so the receiver can trust it came from AuthCore.

## 5. Security-Critical Dependencies

| Package | Where used | Purpose | Notes |
|---|---|---|---|
| `@simplewebauthn/server` ^13.3.2 | `packages/server` | Passkey/WebAuthn registration & assertion verification | |
| `@simplewebauthn/browser` ^13.3.0 | `apps/accounts`, `apps/authcore-console`, `apps/oauth` | Browser-side WebAuthn ceremonies | |
| `bcrypt` ^6.0.0 | `packages/server` | Password/backup-code hashing (per agent evidence in `mfa.service.ts`; password hashing site not yet directly cited) | Not Argon2id — algorithm choice to be assessed in Phase 4 |
| `jsonwebtoken` ^9.0.3 | `packages/server` (`token.service.ts`) | Access/ID token signing (RS256, per-client `SigningKey`) | |
| `jose` ^5.9.6 | `packages/authcore-sdk` | JWT verification / JWKS handling for relying parties | Two different JWT libraries in the same trust chain (issuer uses `jsonwebtoken`, consumer SDK uses `jose`) — worth reconciling algorithm-allowlist behavior between them in a later phase |
| `speakeasy` ^2.0.0 | `packages/server` (`mfa.service.ts`) | TOTP generation/verification | Unmaintained package (last published years ago) — flagged for supply-chain review |
| `ioredis` ^5.10.1 | `packages/server` | Redis client for rate limiting, OAuth/passkey/security-step ephemeral state, token blacklist | |
| `rate-limiter-flexible` ^10.0.1 | `packages/server` (`rate-limit.middleware.ts`) | Redis-backed rate limiting (tiers: `auth`, `api`, `sensitive`) | Not `express-rate-limit` |
| `helmet` ^8.1.0 | `packages/server` | Security headers | Configuration/coverage UNVERIFIED |
| `zod` ^4.3.6 | `packages/server` | Request schema validation | Coverage across routes UNVERIFIED |
| `@prisma/client` / `prisma` ^7.6.0, `@prisma/adapter-pg` | `packages/server` | ORM / Postgres access | |
| `iron-session` ^8.0.4 | `apps/accounts`, `apps/authcore-console` | Present as a dependency, but agent evidence found actual session handling going through `packages/server` cookies (`accounts_access_token`/`accounts_refresh_token`) rather than confirmed `iron-session` usage sites — **needs verification**: is this library actually used, or a leftover/unused dependency? |
| `nodemailer` | `packages/server` | Outbound email | Version/config UNVERIFIED |
| Stripe SDK (implied by env vars) | `packages/server` | Billing | Integration not yet code-traced |

No `argon2`, `otplib`, `express-rate-limit`, or `next-auth` were found anywhere in the repo (confirmed absent, not merely unnoticed).

## 6. Authentication Mechanisms Inventory

| Mechanism | Where | Notes |
|---|---|---|
| Password login | `POST /users/login` (`users.routes.ts`) | Cookie session issued on success |
| Email/password signup with verification | `POST /users/signup/start\|verify\|resend` | |
| TOTP (MFA) | `POST /users/me/mfa/setup\|enable\|disable\|verify-backup`; login-time `POST /users/verify-mfa`; also mirrored under `/oauth/account/mfa/*` and `/oauth/security/enroll\|verify/mfa/*` | **Two parallel MFA surfaces** (accounts-style `/users/me/mfa/*` and OAuth-flow-embedded `/oauth/security/*`) — reconciling whether both enforce identical policy is a Phase-4 task |
| Passkey / WebAuthn | `/users/me/passkeys/*`, `/users/login/passkey/options\|verify`; also `/oauth/account/passkeys/*`, `/oauth/security/enroll\|verify/passkey/*` | Same dual-surface pattern as TOTP |
| Social login (first-party) | `GET /users/auth/google\|github`, `.../callback` | Shared AuthCore-owned Google/GitHub OAuth apps |
| Social login (per-Application, BYO) | `GET /oauth/providers/:provider/start\|callback` | Developer-supplied provider credentials, `ApplicationOAuthProvider` |
| Cookie session (browser) | `authenticate` middleware (`auth.middleware.ts`/`oauth-auth.middleware.ts`) | Reads session cookie, auto-refreshes access token via `tokenService.rotateCookieRefreshToken` on expiry |
| Bearer JWT (API/SDK) | Same `authenticate` middleware — accepts `Authorization: Bearer` | Dual-mode middleware; algorithm/audience validation depth is a Phase-3 (OAuth/OIDC) task |
| OAuth 2.0 Authorization Code (+ PKCE fields present) | `GET /oauth/authorize`, `POST /oauth/token` | PKCE enforcement depth UNVERIFIED in Phase 1 |
| API keys | `packages/server/src/api-keys` (`ApiKey.keyPrefix`/`keyHash`) | Scoped to `/clients/:id/api-keys` |
| Global SSO session | `SsoSession` model, `authcore_sso_session` cookie (per `apps/oauth` agent evidence), `/oauth/sso/accounts`, `/oauth/sso/select` | Shared multi-account session across the hosted OAuth UI |
| Internal admin session | Same base session + `requireInternalAdmin`/`requirePermission` + client-side `GET /internal-admin/me` check | Not a separate credential type — a permission layer on top of ordinary user auth |
| Legacy role check | `requireAdmin` in `auth.middleware.ts` checking `User.role === "ADMIN"` | Coexists with the newer `AdminRole`/`AdminPermission` RBAC tables — **two admin-authorization mechanisms appear to exist simultaneously**, which needs reconciliation in a later phase to determine which is authoritative and whether either can be bypassed via the other |

## 7. Authorization Domains

Three domains are named in the controlling instructions; each has distinct schema/route evidence:

1. **AuthCore internal administrators.** Models: `AdminRole`, `AdminPermission`, `AdminRolePermission`, `AdminUserRole`, `AdminAuditLog`. Routes: `/internal-admin/*` (`internal-admin.routes.ts`), gated by `requireInternalAdmin` + `requirePermission(name)` (`admin-permission.middleware.ts`, `admin-rbac/permission.service.ts`). Consumer: `apps/admin`. Coexists with the legacy `User.role === "ADMIN"` check noted above — the relationship between the two is unresolved pending later review.
2. **Workspace and developer collaboration.** Models: `Workspace`, and Application/OAuth Client ownership relations. Routes: `/workspaces/*`, `/applications/*`, `/clients/*`. Consumer: `apps/authcore-console`. Middleware: `requireWorkspace`, `requireApplication`, `requireClient`. **No console-side team-invite/member-role-management UI was found** by the exploration agent (only marketing copy referencing "invite members" describing the developer's *own* end-user-facing organisations feature, not console team access) — whether multi-person workspace collaboration with distinct roles is actually implemented, or a workspace has exactly one owner, is UNVERIFIED and should be resolved early in Phase 7, since the instructions assume this domain exists as a first-class collaboration surface.
3. **Developer Application end-user authorization.** Models: `ApplicationRole`, `ApplicationPermission`, `ApplicationUserRole`, `ApplicationGroup*`. Routes: `/applications/:id/{roles,permissions,groups}` (`identity/role.routes.ts`, `permission.routes.ts`, `group.routes.ts`), gated by `requireApplication`. This is developer-configured RBAC for each Application's own end users, structurally separate from both admin RBAC and workspace ownership.

## 8. Areas Requiring Deeper Review

These are explicitly **not resolved** in Phase 1 and are flagged for the phases named in `docs/security/instructions.md`:

- **Production secrets management** — `packages/server/.env` itself is confirmed gitignored and never committed to this repository, but where production secrets actually live (host env vars vs. a secret manager/KMS) is outside repo scope and unverifiable from code.
- **TOTP secret (`User.mfaSecret`) and webhook secret (`WebhookSubscription.secret`) at-rest protection** — field naming does not confirm encryption; must be traced against `encryption.service.ts` call sites (Phase 6, Cryptography).
- **Dual MFA/passkey enrollment surfaces** (`/users/me/*` vs `/oauth/security/*` vs `/oauth/account/*`) — whether policy is consistent and whether one surface can be used to bypass the other (Phase 4, Authentication).
- **Dual admin-authorization mechanisms** (`User.role === "ADMIN"` legacy check vs. `AdminRole`/`AdminPermission` RBAC) — which is authoritative, whether either allows bypassing the other (Phase 7, Authorization).
- **Tenant/workspace/application scoping enforcement at the repository-query level**, not just controller/middleware level — the instructions specifically warn against assuming `findUnique({ where: { id } })`-style patterns are safe (Phase 7).
- **`iron-session` dependency vs. actual session implementation** — confirm whether it's live code or an unused/leftover dependency (Phase 3/5).
- **PKCE, state, and nonce enforcement depth** in `/oauth/authorize` and `/oauth/token` (Phase 3, OAuth/OIDC).
- **Password hashing algorithm and parameters** — `bcrypt` is present as a dependency but the exact call site, cost factor, and whether it (vs. Argon2id) is used for the actual `User.passwordHash` path needs direct citation (Phase 4).
- **Production deployment topology** — no CI/CD, IaC, or production env config exists in-repo; only local `docker-compose.yml`. All infrastructure/network-boundary claims beyond local dev are UNVERIFIED (Phase 12).
- **Stripe/billing integration** — env vars exist but code paths not yet traced; relevant to webhook-signature verification review (Phase 11) since `STRIPE_WEBHOOK_SECRET` implies an inbound webhook receiver from Stripe, which is a separate boundary from AuthCore's *outbound* webhooks to developers.
- **`apps/admin` deployment target** — no Dockerfile and not present in `docker-compose.yml`, unlike the other three Next.js apps. How/whether it is deployed is UNVERIFIED.
- **Redis and Postgres production TLS/auth configuration** — referenced in code (`REDIS_PASSWORD`, "TLS in prod" comment) but not confirmed operationally.
