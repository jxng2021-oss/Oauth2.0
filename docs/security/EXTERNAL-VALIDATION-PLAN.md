# AuthCore External Security Validation Plan

> **This is a plan, not evidence of validation.** Nothing in this document should be read as a
> claim that any of the exercises below have been run, that AuthCore has passed them, or that
> AuthCore is production-ready, enterprise-grade, compliant, or certified against any standard.
> Every prior security document in this repository (`SECURITY-AUDIT.md`,
> `OAUTH-OIDC-SECURITY-REVIEW.md`, `AUTHENTICATION-SESSION-REVIEW.md`,
> `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`, `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`,
> `INFRASTRUCTURE-OPERATIONS-REVIEW.md`) was produced by **static source-code review only** — no
> runtime testing, no penetration test, no conformance suite, no live infrastructure inspection,
> and no third-party review has ever been performed against AuthCore. This plan exists precisely
> because code review cannot substitute for any of that. Do not claim conformance, certification,
> "penetration tested," "audited," or production readiness based on this document's existence —
> only based on the actual, completed, evidenced outcome of each exercise it describes.

---

## 1. Is AuthCore ready to *begin* external validation today?

**Partially, and not uniformly across exercise types.** `SECURITY-REMEDIATION-BACKLOG.md` tracks
53 remediation tickets against the findings in the documents above. As of this plan's writing,
the great majority of that backlog is **code-complete but not deployed** — many tickets are
explicitly marked "do not treat as closed" pending one of: a data migration being run against a
real database (none is reachable from the engagement that produced this backlog), an SDK version
being published, or an operational rollout window actually elapsing. No production or
production-parity environment has ever existed for any of this work to run against. Concretely:

- **Blocking every exercise below:** the Phase 0 (`RELEASE_BLOCKER`) findings — cross-tenant
  authorization (TENANT-01), the OAuth consent account-takeover gap (OAUTH-01), CSRF (API-01),
  and MFA-secret-at-rest encryption (MFA-01) — must actually be **deployed**, not merely
  code-complete, before any external party is given access to a live instance. Running a
  conformance suite or a pentest against an instance still carrying an open CRITICAL from this
  project's own prior findings would produce misleading, non-representative results and put any
  test data used at real risk.
- **Blocking any exercise requiring a live, deployed instance** (conformance testing,
  penetration testing, API/web testing, multi-tenant testing, passkey/WebAuthn review, all three
  live-fire simulations): a deployed staging environment must exist. None does today. Provisioning
  one — with its own database, Redis, signing keys, and synthetic tenant/user data, fully isolated
  from any future production environment — is a prerequisite to this entire plan, not a step
  inside it.
- **Blocking the cloud/deployment configuration review specifically:** a named, real cloud
  environment must exist to review. If AuthCore has not yet chosen a hosting/cloud provider or
  finalized a deployment topology, this exercise cannot be scheduled at all yet — it is not
  deferrable to staging the way the others are, since its entire purpose is verifying what static
  review structurally cannot see.
- **Not blocking, and can start now:** the dependency/supply-chain review and the
  source-assisted cryptography review both need only source access (plus, for the crypto review,
  the SEC-017/SEC-018 encryption migrations actually applied so dual-read fallback code isn't
  reviewed in isolation from its real-world state). The incident-response tabletop can also start
  now, since it is a process exercise, not a technical one — though it will be more valuable once
  a written IR plan exists to walk through, which itself does not yet exist in this repository and
  should be treated as a prerequisite deliverable, not assumed.

**Recommended sequencing**, in short: (1) finish deploying the Phase 0/1 backlog and stand up an
isolated staging environment → (2) dependency/supply-chain review and cryptography review can run
in parallel with (1) since they don't need the deployment → (3) conformance testing, API/web
testing, and multi-tenant authorization testing against staging → (4) the three live-fire
simulations (signing-key, refresh-token, admin-compromise) and the incident-response tabletop,
ideally sequenced so the tabletop follows shortly after the simulations while the concrete
findings are fresh → (5) full penetration test, timed after the above so the pentest firm is
testing a codebase that has already had its own known gaps closed, not re-discovering findings
this project already knows about → (6) cloud/deployment configuration review and the backup/DR
exercise, run against the real production (or production-parity) environment once one exists —
these two cannot be meaningfully front-loaded the way the others can.

---

## 2. OAuth and OpenID Connect conformance testing

**Objective:** Obtain independently-verified, evidence-backed conformance results against the
official OpenID Foundation conformance suite. Per this project's own `instructions.md`: do not
claim conformance without running the official tests. No amount of internal unit testing (this
repo's `authorize-consent-auth.test.ts`, PKCE tests, etc.) substitutes for this.

**Scope:** OAuth 2.0 Authorization Code grant with mandatory PKCE (`S256`); OIDC Core "Basic",
"Config", and "Dynamic" client-registration-adjacent profiles as applicable (dynamic client
registration itself is not a feature of this codebase — scope the suite accordingly); OIDC
Discovery (`/.well-known/openid-configuration`); JWKS endpoint and key rollover behavior; ID Token
issuance and claims; the refresh-token grant. **Explicitly excluded unless a separate product
decision is made:** the FAPI 2.0 profile — AuthCore does not currently implement PAR, JAR, JARM,
DPoP, or mTLS (all listed as Phase-3 "evaluate, do not automatically implement" items in
`SECURITY-HARDENING-ROADMAP.md`), so FAPI conformance testing would only produce expected failures
against features never claimed. **Also excluded:** RP-Initiated Logout conformance — no such
endpoint exists in this codebase (confirmed `NOT_APPLICABLE` in
`OAUTH-OIDC-SECURITY-REVIEW.md` §10).

**Prerequisites:** a deployed, network-reachable staging instance with valid (non-self-signed) TLS
reachable by the conformance suite runner; at least one confidential and one public OAuth Client
pre-registered with suite-controlled redirect URIs; Tickets SEC-001, SEC-006, and SEC-021 fully
deployed (the suite will drive real login/consent flows, so any open authorization bypass would
contaminate results); a dedicated signing-key pair never reused elsewhere in this plan.

**Test environment:** dedicated staging tier, isolated Postgres/Redis instances, synthetic data
only. Can be the same staging tier used for API/web testing and multi-tenant testing (§4–5 below)
provided test-account fixtures don't collide.

**Prohibited actions:** no testing against production; no use of real user credentials or PII;
suite-generated traffic volume should be confirmed in advance not to trip any shared rate-limiting
or alerting pipeline that also watches production.

**Required test accounts and tenants:** one dedicated "conformance" tenant/Application; a
confidential client and a public client both registered under it; one test user with MFA disabled
(fast path) and one with MFA/TOTP enabled (to confirm the suite's flow completion isn't blocked by
AuthCore's own MFA gate, which sits outside the strict OIDC spec surface).

**Evidence to collect:** raw conformance-suite result exports (JSON/HTML) per test module;
screenshots or logs of any FAIL/WARNING result; the exact suite version and configuration used,
archived alongside results so a future re-run is comparable.

**Success criteria:** the full Authorization Code + PKCE profile and the applicable OIDC Core
profile modules pass; any FAIL is filed as a ticket in this repo's remediation-backlog format
before any conformance claim is made; no claim of "OIDC conformant" is made for any profile or
module not actually run.

**Remediation and retest process:** a failing module is triaged into a new
`SECURITY-REMEDIATION-BACKLOG.md`-style ticket; once fixed, the specific failing module is
re-run first for a fast feedback loop, then the full suite is re-run before final sign-off, since
fixes to shared code (e.g. token-claim logic) can affect modules that previously passed.

---

## 3. Penetration-testing scope

**Objective:** Independent, adversarial, black-box-and-gray-box testing by a qualified third
party, going beyond the static code review this project has relied on exclusively to date.

**Scope:** the full `packages/server` API surface across all route families (OAuth/OIDC, users,
sessions, passkeys, clients, applications, audit, internal-admin, webhooks, API keys,
workspaces); the four Next.js frontends' client-facing attack surface; session/cookie handling
including the Path-scoping introduced in SEC-046; CSRF defenses introduced in SEC-021 (both the
Origin-verification layer and the double-submit-cookie token layer) — these should be actively
probed, not assumed effective because unit-tested; MFA and passkey bypass attempts; internal-admin
RBAC boundary testing; webhook-delivery SSRF surface (flagged alongside CRYPTO-07 in this
project's own review); rate-limiting bypass; broad IDOR/cross-tenant probing (narrower, systematic
multi-tenant testing is its own exercise, §5 below — this pentest's authorization testing is
meant to be exploratory and adversarial, not a checklist walk).

**Prerequisites:** Phase 0 and Phase 1 backlog items deployed (not merely code-complete — see §1);
a signed rules-of-engagement document and written testing authorization; a provisioned staging
environment; an agreed emergency-stop/kill-switch contact on both sides.

**Test environment:** dedicated staging mirroring production topology (same middleware stack,
same database/cache versions) but populated with synthetic data only.

**Prohibited actions:** no testing of any production system; no denial-of-service or load testing
without separate prior written approval; no social engineering of real staff without a distinct
authorization scope; no data exfiltration beyond proof-of-concept scope; no automated scanning
outside agreed hours if the environment is shared with other exercises; no pivoting into
infrastructure outside the agreed scope.

**Required test accounts and tenants:** at least two independent tenants (Applications), each
with their own OAuth Clients, users, webhooks, and API keys, to give cross-tenant testing real
boundaries to probe; one internal-admin test account per `AdminRole` tier; a `SUPER_ADMIN` test
account and at least one lower-privilege admin account to test the RBAC boundary between them.

**Evidence to collect:** a full findings report with severity scoring (CVSS or an equivalent
documented methodology), reproduction steps, redacted request/response captures (no real secrets
retained in the report), an explicit coverage statement of what was and wasn't tested, and formal
retest confirmation for every finding closed.

**Success criteria:** no CRITICAL or HIGH finding outstanding at report sign-off; every finding
cross-referenced against this repo's own `SECURITY-CONTROL-MATRIX.md` IDs where applicable, to
surface anywhere static review's assumptions didn't hold under live testing; any accepted-risk
finding carries an explicit, written risk acceptance, not silence.

**Remediation and retest process:** findings are triaged into the existing remediation-backlog
ticket format; fixes deployed to staging; the pentest firm performs a scoped retest of the
specific fixed findings; a formal closure letter is obtained before any "penetration tested" claim
is made anywhere in product-facing copy.

---

## 4. API and web application testing

**Objective:** Systematic coverage against a recognized checklist (OWASP API Security Top 10 and
OWASP ASVS) — distinct from the broader, adversarial pentest above. This exercise is about
completeness against a known standard; the pentest is about creative, goal-directed attack.

**Scope:** every documented REST endpoint (an exported route inventory/OpenAPI spec is itself a
prerequisite deliverable — none currently exists in this repository); input validation and mass
assignment; broken object-level and function-level authorization (BOLA/BFLA); rate-limiting
effectiveness against each tier defined in the codebase (`auth`, `sensitive`, `api`); security
response headers (this project's own review flagged `helmet()` as unconfigured/generic — Finding
API-02); CORS policy validation against the real deployed origins; session/cookie security
attributes (`httpOnly`, `secure`, `sameSite`, `Path`) across all four frontends; HTML-injection and
XSS surfaces (the admin-to-user email path was flagged unescaped — Finding API-03); clickjacking
protections (`frame-ancestors`, checklist item AUTHZ-20, previously unverified in this project's
own review).

**Prerequisites:** a route inventory/OpenAPI spec produced; API-02 and API-03 remediation status
confirmed one way or the other before testing begins, so results reflect current, not stale,
behavior; a staging environment with representative data volumes (empty-database testing tends to
mask pagination/BOLA issues that only surface with real record counts).

**Test environment:** the same staging tier used for the pentest (§3); the two exercises can be
combined into one engagement if resourcing favors it, provided ASVS-checklist coverage is tracked
as its own deliverable rather than folded silently into the pentest report.

**Prohibited actions:** no fuzzing against production; no destructive delete/mass-mutation testing
without a restorable environment snapshot taken immediately before; no testing of third-party
integrations (Google/GitHub OAuth, the HIBP breach-check endpoint) beyond what's necessary,
respecting those providers' own rate limits and terms of service.

**Required test accounts and tenants:** representative accounts across every `role`/`AdminRole`
combination; at least one account linked via each social-login provider (to exercise the
account-linking paths, including the GitHub verified-email gate closed in Ticket SEC-038); one
account with every MFA/passkey combination enrolled.

**Evidence to collect:** DAST tool output; a manual ASVS checklist with an explicit pass/fail per
control (not a summary judgment); screenshots or request captures for any confirmed
injection/XSS proof-of-concept; header-inspection reports per app and per environment.

**Success criteria:** zero BOLA/BFLA findings against the multi-tenant and admin-RBAC boundaries;
ASVS Level 2 controls satisfied at minimum for the Authentication, Session Management, and Access
Control chapters; zero unescaped-HTML-injection sinks confirmed anywhere admin- or
user-supplied content reaches a rendered surface (web or email).

**Remediation and retest process:** the standard ticketed backlog flow; header/configuration-only
findings (e.g. a missing CSP directive) can be fixed and retested quickly; authorization-logic
findings follow the full fix → deploy → retest cycle, with the specific ASVS control re-verified
by hand, not assumed fixed from the code diff alone.

---

## 5. Multi-tenant authorization testing

**Objective:** Focused, exhaustive (not sampled) validation that tenant isolation — the same
defect class as this project's own CRITICAL finding TENANT-01 — has no remaining or regressed
gap, across every tenant-scoped resource, not only the routes already covered by this repo's own
unit tests.

**Scope:** every `:id`-parameterized route catalogued in `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`
§2; Application, OAuthClient, webhook, API-key, audit-log, and workspace boundaries; the
internal-admin RBAC surface (`AdminRole`/`AdminPermission`) tested as a *separate* boundary from
tenant isolation, since the two systems answer different questions ("which tenant" vs. "which
platform-level permission").

**Prerequisites:** at least two, ideally three, fully independent tenants provisioned with
realistic data volumes (their own Applications, OAuth Clients, users, webhooks, API keys); the
route inventory produced for §4 (shared prerequisite between the two exercises).

**Test environment:** staging; can run in parallel with §4 using the same tenant fixtures to avoid
duplicating setup.

**Prohibited actions:** no cross-tenant data modification attempted without first confirming a
rollback/restore path for the affected fixture; no testing against real customer tenants under
any circumstance, including after AuthCore has real customers, without a separate, explicitly
scoped authorization.

**Required test accounts and tenants:** Tenant A, Tenant B, and a Tenant C held back as a control
group not touched by any cross-tenant attempt (to confirm the testing methodology itself isn't
accidentally leaking data between the two active test tenants); one user with legitimate
membership across more than one tenant, specifically to test the workspace-switching boundary,
since that is an easy place for accidental scope-bleed; one internal-admin test account, to
confirm legitimate platform-admin cross-tenant access is itself fully audit-logged rather than
silently exempted from the boundary tests.

**Evidence to collect:** a completed test matrix (route × cross-tenant-access-attempt × pass/fail)
covering the full route inventory, not a sample; request/response pairs for every attempted
cross-tenant access; confirmation that legitimate, authorized platform-admin cross-tenant access
produces the audit trail `SECURITY-CONTROL-MATRIX.md` claims exists.

**Success criteria:** zero successful cross-tenant reads or writes across the entire route matrix;
100% of the inventoried routes actually exercised; every rejected cross-tenant attempt produces a
corresponding audit-log entry.

**Remediation and retest process:** any successful cross-tenant access is treated as CRITICAL
severity regardless of which specific resource was reached, given this project's own TENANT-01
precedent; after a fix, the *entire* route matrix is re-run before sign-off, not just the
previously-failing row, since a fix to shared middleware (e.g. `requireApplication`) could
regress an unrelated route that previously passed.

---

## 6. Source-assisted cryptography review

**Objective:** Expert third-party review of AuthCore's actual cryptographic implementation with
full source access — distinct from black-box penetration testing, and distinct from this
project's own self-conducted, static-only `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`.

**Scope:** signing-key generation, rotation, and emergency revocation (`key.service.ts`,
`key.repository.ts`, the `isRevoked` mechanism added in Ticket SEC-019); `encryptionService`'s
AES-256-GCM implementation and every site it's used at (`mfaSecret`, webhook secrets, social-login
provider client secrets); whether authenticated-encryption associated-data (AAD) binds ciphertext
to its owning record (flagged as a gap — Finding CRYPTO-01 — confirm current status); password
hashing configuration (bcrypt cost factor); JWT signing/verification configuration (`RS256`-only
allowlist, no `alg:none`/`jku`/`x5u`/embedded-JWK acceptance — confirmed absent by this project's
own static review, but worth independent confirmation); every CSPRNG usage site for session,
token, and code generation.

**Prerequisites:** the SEC-017 (MFA-secret encryption) and SEC-018 (webhook-secret encryption)
backfill migrations actually run in the environment under review — reviewing dual-read-legacy
fallback code in isolation from its real-world post-migration state would understate risk in one
direction and overstate it in the other; source access granted under NDA.

**Test environment:** read access to a source snapshot plus a running staging instance to observe
actual key-material handling in memory and in transit. No production key material is ever shared,
under any circumstance.

**Prohibited actions:** no extraction of real production key material; no exfiltration of review
findings outside the agreed disclosure channel; no source changes during the review window
without going through the same change-control process as any other change.

**Required test accounts and tenants:** not application test accounts in the traditional sense —
this review needs read-only infrastructure access (database schema, secrets-manager
*configuration*, never secret *values*) more than it needs application logins. One staging tenant
with encrypted secrets already populated, so ciphertext shape/format can be inspected (never
plaintext).

**Evidence to collect:** a written findings report per cryptographic primitive covering algorithm,
mode, key length, key lifecycle, and storage location; explicit confirmation of whether AAD
binding (Finding CRYPTO-01) has been closed; confirmation no plaintext secret remains in the
database once the relevant migrations are complete; confirmation key material never appears in
application logs.

**Success criteria:** no use of a broken or deprecated primitive (MD5, SHA-1-for-security, ECB
mode, non-CSPRNG randomness) anywhere key material is touched; zero plaintext secrets found
post-migration; key material confirmed absent from logs and error messages.

**Remediation and retest process:** cryptographic findings default to HIGH severity given their
blast radius unless the reviewer explicitly justifies a lower rating; fixes are reviewed by the
same reviewer before closure (not signed off by AuthCore's own team alone), since cryptographic
mistakes are easy to reintroduce subtly during a fix.

---

## 7. Passkey and WebAuthn review

**Objective:** Specialist review of the WebAuthn/FIDO2 implementation
(`@simplewebauthn/server`), a narrower and more specialized domain than general web testing.
This project's own passkey findings (PASSKEY-01 through 05) were all caught by static code
review — none has ever been validated against a real authentication ceremony.

**Scope:** registration and authentication ceremony correctness (origin and RP ID validation,
single-use challenge enforcement fixed in Ticket SEC-034); `userVerification: "required"`
enforcement (Ticket SEC-033 — code-complete, but its own status note explicitly flags the
compatibility-monitoring period as not yet performed); the explicit algorithm allowlist (Ticket
SEC-036); passkey-as-MFA-equivalent policy interaction (does a passkey correctly satisfy an
Application's `mfaPolicy: REQUIRED`?); the passkey-removal step-up requirement (Ticket SEC-035,
recently completed across both backend and the `apps/accounts`/`apps/authcore-console` frontends —
worth an independent retest given how recently it shipped); cross-device and cross-platform
authenticator compatibility.

**Prerequisites:** Tickets SEC-033/034/035/036 all deployed; access to a range of real
authenticators — at minimum one platform authenticator (Touch ID, Windows Hello, or an Android
equivalent) and one roaming FIDO2 security key — since software/emulated authenticators can mask
ceremony bugs real hardware exposes.

**Test environment:** staging, tested from real client devices and browsers (Chrome, Safari, and
Firefox at minimum) rather than headless automation alone, since WebAuthn ceremony behavior is
highly browser-implementation-dependent.

**Prohibited actions:** no testing with any real production user's registered passkey; no attempt
to extract private key material from a hardware authenticator (not a meaningful attack against
hardware-backed keys, noted here only for scope clarity).

**Required test accounts and tenants:** one test user per browser/authenticator combination; a
user enrolled in both TOTP and a passkey simultaneously (to test the override/fallback UX present
in both apps' settings screens); an Application configured `mfaPolicy: REQUIRED` to test the
passkey-satisfies-MFA path end-to-end, not just at the unit-test level.

**Evidence to collect:** ceremony transcripts (client- and server-side logs) per
browser/authenticator combination; an explicit pass/fail against each PASSKEY-0X finding's
remediation claim; confirmation `userVerification: "required"` actually blocks a
presence-only ceremony on real hardware, not only in a mocked unit test.

**Success criteria:** no successful registration or authentication using an authenticator that
satisfies only user presence, not verification; no successful challenge replay; the removal
step-up requirement cannot be bypassed via any of the four frontends or a direct API call.

**Remediation and retest process:** WebAuthn findings are retested by the same specialist given
the domain's subtlety; any finding here should also prompt a check of whether this repository's
existing mocked unit tests would have caught it — if not, that test gap is filed as its own
finding, separate from the WebAuthn bug itself.

---

## 8. Cloud and deployment configuration review

**Objective:** Independent review of the actual production infrastructure — network topology,
secrets management, database/cache configuration, TLS — none of which static code review can
verify. This project's own `INFRASTRUCTURE-OPERATIONS-REVIEW.md` repeatedly notes that findings
like disabled database certificate verification (INFRA-01) and optional Redis authentication
(INFRA-02) have a real-world severity entirely dependent on network topology this repository
cannot see.

**Scope:** cloud-provider IAM policies and least-privilege posture; network segmentation (is
Postgres/Redis actually reachable only from the API tier, or merely intended to be?); TLS
certificate configuration and cipher suites at the edge; secrets storage (are secrets loaded from
a real secrets manager in production, not a checked-in `.env`-style file — this is not a
hypothetical concern for this repository specifically); database TLS certificate verification
(INFRA-01); Redis authentication (INFRA-02); backup encryption at rest; logging/SIEM pipeline
configuration; WAF/DDoS posture in front of the public API.

**Prerequisites:** a named, real cloud environment to review; infrastructure-as-code if any exists,
or a manual configuration export if not; INFRA-01 and INFRA-02's code-level fixes deployed.

**Test environment:** production or a genuine production-parity environment. This is one of the
few exercises in this plan where reviewing staging alone is insufficient — its entire purpose is
verifying the *real* deployment's configuration, not application code behavior.

**Prohibited actions:** no configuration changes made directly by the reviewer without
change-control sign-off; no secret *values* copied out of the secrets manager during review
(configuration and access-policy review only); no live traffic interception.

**Required test accounts and tenants:** a read-only cloud-console/IAM-audit role for the reviewer.
No application-level test accounts are needed for this exercise.

**Evidence to collect:** an IAM policy export with a least-privilege gap analysis; a network
diagram reflecting *actual*, confirmed reachability (not intended/documented reachability); TLS
scan results (e.g. a standard TLS-quality scanner's output); confirmation database connections
use verified TLS certificates; confirmation Redis requires authentication in the reviewed
environment.

**Success criteria:** no service reachable from the public internet beyond the intended
API/frontend surfaces; no overly-permissive IAM role identified; TLS configuration scores at
minimum in the top tier of a standard scan; no secret found in plaintext in infrastructure-as-code
or container images.

**Remediation and retest process:** infrastructure findings are typically fast to remediate
(configuration change, not code) but require change-control discipline regardless; retest via the
same scan/review tooling before closure; any finding here should also prompt an update to
`INFRASTRUCTURE-OPERATIONS-REVIEW.md`, which explicitly could not verify these items from source
alone.

---

## 9. Dependency and supply-chain review

**Objective:** Verify the security posture of AuthCore's actual dependency tree and
build/release process, beyond a single `npm audit` run.

**Scope:** `package-lock.json` across every workspace (`packages/server`,
`packages/authcore-sdk`, and all four `apps/*`); transitive dependency risk; license compliance;
build reproducibility; CI/CD pipeline integrity (no CI/CD pipeline currently exists in this
repository — its absence is itself part of this exercise's scope, not an assumption to route
around); the `@authcore/sdk` npm-publish process (directly relevant to Ticket SEC-010, whose own
status note flags "no package-registry access" as a blocker in the engagement that produced it);
any unpinned or `latest`-tagged dependency; SBOM generation.

**Prerequisites:** SBOM tooling run once as a baseline before external review begins;
confirmation of whether a CI/CD pipeline exists by the time this review runs — if not, that gap
needs closing operationally before "supply-chain review" can mean more than "we reviewed a
lockfile."

**Test environment:** source repository access, plus the actual CI/CD system configuration if one
exists by the time this runs.

**Prohibited actions:** no publishing of any package to a real registry as part of testing; no
dependency-version changes made outside the same PR/review process used for any other change.

**Required test accounts and tenants:** not applicable — this is a repository/pipeline-level
review, not an application-testing exercise.

**Evidence to collect:** an SBOM (CycloneDX or SPDX format); dependency vulnerability scan output
with triage notes per finding; a license report; CI/CD pipeline configuration review notes,
including build provenance, artifact signing (if any), and exactly who is authorized to trigger a
release.

**Success criteria:** no known-exploitable CRITICAL/HIGH CVE in the dependency tree at time of
review; every dependency pinned to a specific resolved version, not a floating range that
undermines lockfile guarantees; a documented, auditable process exists for who can publish
`@authcore/sdk` and under what review.

**Remediation and retest process:** dependency findings are typically a version bump, retested by
re-running the scan; supply-chain *process* findings (e.g. "anyone with npm publish access can
ship unreviewed code") require an actual process change, not a code fix, and are tracked as such
rather than closed by a diff.

---

## 10. Incident-response tabletop exercise

**Objective:** Validate that AuthCore has a rehearsed, actionable incident-response capability —
not merely documentation — since this class of organizational/operational readiness cannot be
verified by code review at all, a point made repeatedly throughout this project's prior audit
documents.

**Scope:** a facilitated tabletop walking through at least one realistic incident scenario
end-to-end (e.g. "a signing key appears to have leaked," "a customer reports OAuth-client-secret
misuse from an unrecognized source," or a scenario drawn directly from one of the three live-fire
simulations below, run as this tabletop's narrative companion).

**Prerequisites:** a written incident-response plan must exist before this exercise is meaningful
— if none exists yet, producing a first draft is itself a prerequisite deliverable, not something
to skip past; defined roles for detection, triage, containment, communication, and postmortem,
even if one person currently holds multiple roles at this project's scale.

**Test environment:** a conference room or video call. This is explicitly a process exercise, not
a technical one, to avoid conflating it with the live-fire simulations below.

**Prohibited actions:** no actual system changes during the tabletop; no real customer
communication sent as part of the exercise (any drafted communication is explicitly marked
simulation-only).

**Required test accounts and tenants:** none.

**Evidence to collect:** a facilitator's written summary of the scenario walked through, the
decisions made and by whom, time-to-decision at each stage, and every gap identified between the
written plan and what the team actually did when talking through it live.

**Success criteria:** the team can articulate, without consulting notes mid-exercise, who has
authority to declare an incident, who has authority to trigger platform-wide session/token
revocation or signing-key revocation (directly exercising the capability this project built in
Tickets SEC-019 and SEC-051), and what the customer-communication timeline commitment is.

**Remediation and retest process:** gaps become action items against the written IR plan itself,
not code tickets; the tabletop should be re-run periodically — at minimum once before any claim
of "incident-response-ready" is made, and again after any material change to the revocation or
audit tooling it depends on.

---

## 11. Backup and disaster-recovery exercise

**Objective:** Prove, via an actual restore, that AuthCore's backups are usable — not merely that
a backup job runs on schedule. "We take backups" and "we can recover from backups" are different
claims, commonly conflated.

**Scope:** PostgreSQL backup and restore (the system of record for users, sessions, OAuth clients,
applications, and audit logs); Redis data-loss tolerance (Redis here holds ephemeral
session/MFA-pending/rate-limit state — this exercise should produce an explicit, written answer to
whether losing that state entirely is acceptable, rather than leaving it silently assumed);
signing-key material recovery (if keys are ever regenerated from a backup, does that break
verification of tokens issued before the restore? — this needs an explicit, tested answer, not a
guess); a full recovery-time measurement end to end.

**Prerequisites:** an actual, documented backup schedule and mechanism must exist before this
exercise is meaningful; a designated recovery environment separate from both production and the
staging tier used for the other exercises in this plan, so a corrupted-restore test can't
contaminate another exercise's fixtures.

**Test environment:** an isolated recovery environment, network-segmented from production, that
can safely be destroyed and rebuilt.

**Prohibited actions:** no restore performed directly onto production; no real customer data
seeded into the recovery environment beyond what the backup itself already contains.

**Required test accounts and tenants:** not applicable at the application layer — success is
measured by data integrity post-restore, though a smoke-test login as a known pre-backup test
account is a reasonable final verification step.

**Evidence to collect:** a timestamped backup manifest; a restore execution log; the actual
recovery-time-objective (RTO) and recovery-point-objective (RPO) achieved versus the documented
target; data-integrity verification (row counts, checksums, or an application-level smoke test
confirming a known pre-backup record is present and correct after restore).

**Success criteria:** a full restore completes within the documented RTO target; the RPO loss
window matches or beats the documented target; the restored environment passes the same
smoke-test login/API-health-check used elsewhere in this plan.

**Remediation and retest process:** any RTO/RPO miss or restore failure is treated as a
HIGH-priority operational finding, since data durability is a foundational claim; the full
exercise is re-run after any change to the backup mechanism or the database migration process —
not only after a fix to the specific gap found.

---

## 12. Signing-key compromise simulation

**Objective:** Live-fire test of the emergency signing-key revocation capability built in Ticket
SEC-019 (`isRevoked`/`revokedAt`, `POST /internal-admin/signing-keys/:kid/revoke`) — proving the
capability this project's own mocked unit tests exercise actually works end-to-end under
simulated real conditions.

**Scope:** simulate discovery of a compromised signing key; execute the emergency-revocation admin
action; verify immediate rejection of tokens signed by the revoked key; verify tokens signed by
other, non-revoked keys remain valid (routine rotation's grace period must be unaffected);
verify the Redis positive-verification-cache invalidation this ticket specifically built —
necessary for revocation to take effect immediately rather than waiting out the cache's TTL —
actually fires in a real deployment, not only in the unit test's mocked Redis.

**Prerequisites:** Ticket SEC-019 deployed and its schema migration applied; a mechanism to mint a
test token signed by a specific, known `kid` for the simulation, without needing to actually
compromise a real key to run this exercise.

**Test environment:** staging, using its own dedicated signing-key set never shared with any other
exercise in this plan, to avoid cross-exercise contamination of key material or results.

**Prohibited actions:** no use of any production signing key, including a decommissioned one; no
actual key-exfiltration attempt as part of this exercise — this tests the *response* capability,
not the key-generation process itself (that belongs to §6, the cryptography review).

**Required test accounts and tenants:** a test admin account holding the specific `SUPER_ADMIN` or
`SECURITY_ADMIN` permission this ticket scoped the action to (not `PLATFORM_ADMIN` — worth
explicitly confirming that boundary holds in the live environment, not just in code); at least one
active OAuth Client with outstanding, valid tokens signed by the key that will be revoked.

**Evidence to collect:** a measured timestamp from "revocation triggered" to "token verification
actually rejects" — the real-world equivalent of the unit test's assertion; confirmation of the
resulting `AdminAuditLog`/`SIGNING_KEY_REVOKED` entry; confirmation the published JWKS document
updates so relying parties stop trusting the key going forward, not only that local verification
rejects it.

**Success criteria:** revocation takes effect within a defined target window (this ticket was
specifically built around avoiding the up-to-1-hour cache TTL — the simulation should confirm a
window closer to seconds, not the TTL's outer bound); zero false-positive rejection of tokens
signed by keys that remain valid.

**Remediation and retest process:** any gap between the unit-tested behavior and the live
simulation's actual behavior is treated as HIGH priority regardless of root cause (configuration
drift, a cache-invalidation bug, or a deployment difference); retest using the identical
simulation script after the fix, so results are directly comparable to the original run.

---

## 13. Refresh-token theft simulation

**Objective:** Live-fire validation of refresh-token reuse detection and family-wide revocation —
the mechanism made transactional for the JSON/API path in Ticket SEC-041, and central to
AuthCore's stolen-credential containment story — plus the absolute-lifetime ceiling added in
Ticket SEC-042.

**Scope:** simulate an attacker possessing a valid refresh token (the *how* of theft is out of
scope here — that belongs to the pentest and API-testing exercises; this exercise assumes
possession and tests the server's containment response); race a legitimate client and the
simulated attacker to rotate the same token first; confirm reuse detection revokes the *entire*
token family, not only the reused token; confirm the 30-day absolute-lifetime ceiling rejects a
token regardless of how continuously it has been rotated; test both the cookie-based and
JSON/API rotation paths, since they have historically diverged in this codebase (Ticket SEC-041
fixed the JSON path specifically, after the cookie path was already correct).

**Prerequisites:** Tickets SEC-041 and SEC-042 deployed; a way to script two near-simultaneous
rotation requests against the same refresh token from independent "legitimate" and "attacker"
contexts.

**Test environment:** staging, with an isolated test user/session so family-wide revocation's side
effects don't disrupt any other exercise's fixtures.

**Prohibited actions:** no testing against any real user's actual refresh token; no attempt to
steal a token via a real client-side exploit as part of *this specific* exercise.

**Required test accounts and tenants:** one dedicated test user with an active session across at
least two independently-obtained token families (simulating two devices), to confirm revocation
is correctly scoped to the compromised family and doesn't collaterally log out the user's other,
unrelated legitimate device.

**Evidence to collect:** a timeline of the rotation race's outcome (which request won, which was
rejected as reuse); confirmation of family-wide revocation via a subsequent legitimate-client
refresh attempt failing appropriately; confirmation the user's other, unrelated device/family is
unaffected; confirmation of the corresponding audit-log entry.

**Success criteria:** reuse is always detected and always revokes the full family, on both
rotation paths; a stolen-then-reused token can be leveraged at most once before full containment;
the legitimate user's other sessions are never collaterally revoked; the absolute-lifetime ceiling
holds even under continuous legitimate rotation.

**Remediation and retest process:** any successful continued use of a token after reuse-detection
should have triggered revocation is treated as a HIGH/CRITICAL finding, given this mechanism's
role as the platform's primary stolen-credential containment; both rotation paths are retested
after any fix, since they have already diverged from each other once in this codebase's history.

---

## 14. Administrator-account compromise simulation

**Objective:** Live-fire test of blast-radius containment and detection when an internal-admin
account — the platform's highest-privilege identity class — is compromised, validating that the
layered defenses built across several tickets (SEC-046's Path-scoped admin cookies, the
`AdminRole`/`AdminPermission` RBAC system, `AdminAuditLog` coverage) hold together as a system,
not only individually.

**Scope:** simulate a compromised admin session (the tester is handed a valid admin session/token
directly, narratively representing theft — the theft mechanism itself is out of scope, covered by
the pentest); attempt privilege escalation beyond the compromised account's granted `AdminRole`
(e.g. a `PLATFORM_ADMIN` account attempting a `SUPER_ADMIN`-only action such as signing-key
revocation); attempt actions across tenant boundaries from the compromised admin context; confirm
`AdminAuditLog` captures every attempted action, successful and rejected alike; test the actual
admin-session-revocation response — can an incident responder immediately terminate every session
for a specific admin account platform-wide, and how quickly.

**Prerequisites:** Ticket SEC-046 deployed (Path-scoped admin cookies), so this exercise tests the
current, remediated state rather than the pre-fix gap this project already found and partially
closed; a defined admin-compromise incident-response runbook to actually execute against — this
exercise pairs naturally as the live-fire companion to the tabletop in §10.

**Test environment:** staging, with a full `AdminRole`/`AdminPermission` matrix provisioned (at
minimum one account per role tier) so escalation attempts have real, meaningful boundaries to test
against.

**Prohibited actions:** no use of any real admin account or real admin session; no action taken
against real tenant data; no permanent role/permission change made outside the test's own
fixtures.

**Required test accounts and tenants:** one test account per `AdminRole` tier; at least two
unrelated test tenants so cross-tenant admin-action boundaries can be exercised alongside the
RBAC-tier boundaries; a designated "incident responder" test account with authority to execute the
actual revocation response.

**Evidence to collect:** a full `AdminAuditLog` export covering the simulation window; confirmation
every attempted action, allowed and denied, is present and attributable in that log; a measured
time-to-containment from "compromise declared" to "all sessions for that admin account revoked";
confirmation the compromised account's Path-scoped cookies could not be leveraged from a
non-admin-origin context, per SEC-046's design.

**Success criteria:** no privilege escalation beyond the compromised account's actual granted
permissions succeeds; every attempted action is audit-logged with enough detail to reconstruct the
incident after the fact; full session revocation for the compromised admin account completes
within a defined target window and is *confirmed* effective — a subsequent request using the old
session must actually fail, not merely have the revocation call return success.

**Remediation and retest process:** any successful escalation is a CRITICAL finding given the
admin surface's blast radius; any audit-logging gap found is filed as its own finding even absent
a successful escalation, since detection capability matters independently of prevention; the full
scenario is retested after a fix, not only the specific gap — admin-boundary fixes in this
project's own history have already needed a second pass once (SEC-046 initially missed that the
admin frontend called shared, not admin-exclusive, routes, and required a follow-up scoping
question before the fix was complete).

---

## 15. Claims AuthCore must avoid until these validations are complete

Do not use any of the following, in any product-facing, marketing, sales, or documentation
context, until the specific validation that would support it has actually been run and its
results archived as described above:

| Claim | Requires |
|---|---|
| "OIDC conformant" / "OAuth 2.0 conformant" / any conformance-suite badge | §2, full suite pass, results archived |
| "Penetration tested" | §3, closure letter obtained |
| "Independently security-reviewed" / "audited" | §3 and/or §6, whichever was actually performed — specify which |
| "FAPI compliant" / "FAPI 2.0 certified" | A deliberate product decision to implement the FAPI profile, followed by §2 scoped to FAPI specifically — not currently true and not planned by default |
| "Enterprise-grade" (security context) | No single exercise supports this alone — see `SECURITY-AUDIT.md` Q10 and this plan's §1; requires the full sequence, sustained over time, not a one-time pass |
| "SOC 2 compliant" / "SOC 2 certified" | A formal SOC 2 audit, which is not in scope of this plan at all and requires its own separate engagement |
| "PCI compliant" | Not addressed by this plan; AuthCore does not currently handle payment card data, and no exercise here substitutes for a PCI assessment if that ever changes |
| "Zero known vulnerabilities" | Never a permanently true claim for any software; do not make it after any exercise, including a clean pentest report |
| "Military-grade encryption" | Meaningless as a technical claim regardless of any review outcome; do not use it |
| "Tamper-proof audit logs" | `AUDIT-LOG` tamper-evidence remains an application-code-discipline guarantee, not a cryptographic or storage-layer one, per `SECURITY-AUDIT.md` §8 — do not claim tamper-*proof* without adopting and independently verifying immutable storage |
| "Instant revocation" | §12/§13 measure actual revocation latency; use the measured number, not "instant," once available |
| "Phishing resistant" | Only defensible for the passkey/WebAuthn authentication path specifically (per §7's results), never for the platform as a whole, since password + TOTP remains a supported, non-phishing-resistant path |
| "Production-ready" / "ready for real users" | Requires, at minimum, the Phase 0/1 backlog fully deployed (not code-complete) *and* §3–5 and §8 completed with no outstanding CRITICAL/HIGH finding — see §1 above |
| "Disaster-recovery tested" | §11, with a documented, met RTO/RPO |
| "Incident-response ready" | §10, tabletop actually run against a written plan, not merely a plan's existence |
| Any specific ASVS/OWASP level claim (e.g. "ASVS Level 2 certified") | §4, full checklist completed and archived — ASVS has no official certification body, so phrase any claim as "assessed against," not "certified to" |

This list is not exhaustive. As a general rule: any claim implying a third party validated
AuthCore's security requires that the specific third-party exercise actually happened, its
results actually support the claim's specific wording, and the results are retained as evidence —
not inferred from the existence of this plan, this repository's internal audit documents, or
AuthCore's own remediation backlog, none of which are a substitute for external validation.
