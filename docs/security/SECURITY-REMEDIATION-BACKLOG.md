    # AuthCore Security Remediation Backlog

    > Converts every validated **Phase 0** and **Phase 1** finding from `SECURITY-HARDENING-ROADMAP.md` (as corrected by `AUDIT-VALIDATION.md`) into implementation-ready engineering tickets. **No production code was modified to produce this document.** Each ticket cites the exact finding ID(s) it closes; do not treat a ticket's existence as evidence the fix has been applied — this is a backlog, not a changelog.
    >
    > Scope note: the required ordering categories 7 (abuse protection) and 8 (monitoring/operational controls) belong to `SECURITY-HARDENING-ROADMAP.md`'s **Phase 2**, not Phase 0/1, so no tickets are listed under them here — they are reserved as empty sections below for continuity with the requested numbering scheme and should be populated in a follow-up backlog covering Phase 2.
    >
    > Test-suite caveat carried from every prior audit document: the repository has **zero existing automated tests**. Every ticket's "Tests required" section therefore includes writing net-new test infrastructure alongside the fix, not just adding a test to an existing suite.

    ---

    ## Priority Legend

    | Tag | Meaning |
    |---|---|
    | `RELEASE_BLOCKER` | From `SECURITY-HARDENING-ROADMAP.md` Phase 0 — AuthCore should not be presented as production-ready until these ship. |
    | `HIGH_PRIORITY` | Phase 1 items addressing HIGH or structurally-significant MEDIUM findings; should closely follow Phase 0. |
    | `STANDARD_HARDENING` | Phase 1 items addressing MEDIUM/LOW findings; scheduled hardening work, not urgent. |
    | `OPERATIONAL` | Low-risk hygiene/observability items with no user-facing security behavior change. |

    ## Rollout Order Summary

    | Order | Category | Tickets |
    |---|---|---|
    | 1 | Tenant isolation & authorization bypasses | SEC-001 – SEC-005 |
    | 2 | Token & authorization-code correctness | SEC-006 – SEC-018 |
    | 3 | Signing-key & secret protection | SEC-019 – SEC-022 |
    | 4 | Account recovery & authentication bypasses | SEC-023 – SEC-039 |
    | 5 | Refresh-token replay containment | SEC-040 – SEC-043 |
    | 6 | Session & cookie hardening | SEC-044 – SEC-053 |
    | 7 | Abuse protection | *(none — reserved for Phase 2 backlog)* |
    | 8 | Monitoring & operational controls | *(none — reserved for Phase 2 backlog)* |

    ---

    ## 1. Tenant Isolation & Authorization Bypasses

    ### SEC-001 — `RELEASE_BLOCKER` — ✅ **IMPLEMENTED**
    - **Related findings:** TENANT-01 (CRITICAL)
    - **Implementation status:** `requireApplication` middleware added to all five routes; 14/14 tests passing (`packages/server/src/applications/__tests__/applications-tenant-isolation.test.ts`); a minimal Vitest+Supertest harness was bootstrapped for `packages/server` as part of this ticket. An interim `console.warn`-based denial log was added to `requireApplication`; the dedicated `CROSS_TENANT_ACCESS_DENIED` audit category remains open, tracked in the Phase 2 backlog. See `docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md`'s Finding TENANT-01 for the full remediation record.
    - **Title:** Add ownership enforcement to Application OAuth-client and OAuth-provider management routes
    - **Security objective:** Prevent any authenticated user from reading, creating, or mutating OAuth Client or social-login provider configuration belonging to an Application they do not own.
    - **Affected packages/files:** `packages/server/src/applications/applications.routes.ts` (lines defining `GET/POST /:id/oauth-clients`, `GET/PUT/DELETE /:id/oauth-providers/:provider`); `packages/server/src/applications/application.controller.ts` (`listOAuthClients`, `createOAuthClient`, `listOAuthProviders`, `upsertOAuthProvider`, `removeOAuthProvider`).
    - **Current vulnerable behavior:** These five routes are wired with only `authenticate`; the controller handlers perform no comparison of `application.ownerId` against `req.user.id` at any point in their call chain, unlike every sibling `:id` route in the same file.
    - **Required target behavior:** Every one of the five routes rejects with `403`/`404` when the caller does not own (or hold platform-admin rights over) the target Application, matching the pattern already used by `GET/PUT/DELETE /applications/:id`.
    - **Implementation boundaries:** Add the `requireApplication` middleware (already implemented in `middleware/application.middleware.ts`) to all five route definitions. Do not introduce a new authorization mechanism — reuse the existing, already-verified-correct pattern. Do not touch `clientService.createForApplication`'s internal validation logic beyond confirming it still receives a pre-authorized `applicationId`.
    - **API or schema changes:** None. This is a middleware-wiring change only; no request/response shape changes.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Any existing integration relying on cross-tenant access to these routes (there should be none by design) will start receiving `403`. This is the intended behavior change; no deprecation window is appropriate for a security-bypass fix of this severity.
    - **Rollout order:** First ticket in the entire backlog — no dependencies, smallest possible diff, highest severity.
    - **Tests required:** Integration tests (new test infrastructure, per the repo-wide test-suite caveat) for all five routes: (a) owner can read/write; (b) non-owner authenticated user receives 403/404; (c) platform admin can still access per existing admin-bypass semantics. This is the single highest-priority test in `SECURITY-TEST-PLAN.md` (integration test #21).
    - **Observability required:** Emit an audit event (new `CROSS_TENANT_ACCESS_DENIED` category, addressed more generally in the Phase 2 backlog) whenever `requireApplication` rejects a request on these specific routes, since a spike here would indicate active exploitation attempts against the pre-fix behavior.
    - **Rollback plan:** Revert the middleware addition (single-commit revert); no data was mutated by this change, so rollback is safe and immediate.
    - **Dependencies on other tickets:** None — this ticket has no prerequisites and blocks nothing else in this backlog.
    - **Acceptance criteria:** A non-owning authenticated user cannot read, create, or mutate another tenant's OAuth clients or provider configuration under any of the five routes.
    - **Definition of done:** Middleware added; integration tests passing; code review confirms the fix mirrors the existing `requireApplication` pattern with no new abstraction introduced; deployed to production.

    ### SEC-002 — `HIGH_PRIORITY`
    - **Status: ✅ VERIFIED SAFE — NOT A VULNERABILITY.** The required first sub-task (read `client.service.ts::rotateSecret`) is complete: the service layer already calls `clientRepository.isOwner(clientId, userId)` and rejects non-owners with 403 before any secret access — no production code change was needed. Added the required tests to convert this from unverified to evidence-backed: `packages/server/src/clients/__tests__/client-service-rotate-secret.test.ts` (4 tests) and `rotate-secret-route.test.ts` (3 tests), 7/7 passing. See `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` Finding TENANT-04's status note and `SECURITY-CONTROL-MATRIX.md` TEN-08 for details. This finding can be closed.
    - **Related findings:** TENANT-04 (MEDIUM, escalated to HIGH_PRIORITY given the sensitivity of the action)
    - **Title:** Confirm and, if needed, add ownership check to OAuth Client secret rotation
    - **Security objective:** Prevent any authenticated non-owner from rotating (and thereby invalidating) another tenant's OAuth Client secret.
    - **Affected packages/files:** `packages/server/src/clients/client.controller.ts` (`rotateSecret`); `packages/server/src/clients/client.service.ts` (`rotateSecret` — service-layer implementation, not yet confirmed to check ownership as of the audit).
    - **Current vulnerable behavior:** The controller confirms only that the client exists before delegating to `clientService.rotateSecret(clientId, req.user!.id)`; whether the service itself checks ownership was not confirmed during the audit.
    - **Required target behavior:** `rotateSecret` rejects with `403` when the caller does not own the target client, matching the `isOwner` check already used by the sibling `PUT /:id` handler in the same file.
    - **Implementation boundaries:** First sub-task: read `client.service.ts`'s `rotateSecret` implementation to determine whether this is a live vulnerability or already-safe. If unsafe, add `clientRepository.isOwner(clientId, req.user!.id)` check identical in shape to `client.controller.ts`'s `PUT /:id` handler. Do not change the secret-rotation cryptography itself.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None expected — no legitimate caller should currently be relying on cross-tenant rotation capability.
    - **Rollout order:** Second ticket — same route file family as SEC-001, natural follow-on investigation.
    - **Tests required:** Unit test on `client.service.ts`'s `rotateSecret` asserting rejection for non-owners; integration test confirming a rotated secret invalidates the old one only for the owning tenant's client.
    - **Observability required:** Audit log entry already exists (`logOAuthClientSecretRotated`) — confirm it fires only on successful, authorized rotations and add an explicit denial-path log entry if the service-layer check is added.
    - **Rollback plan:** Revert the added check; no destructive migration involved.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A non-owning authenticated user cannot rotate another tenant's client secret.
    - **Definition of done:** Ownership check confirmed present (or added); unit + integration tests passing; deployed.

    ### SEC-003 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED, migration applied and verified in a real database (2026-07-20).** All 13 confirmed legacy `role==="ADMIN"` call sites (the original estimate was 9; a full grep sweep found 4 more) migrated to `permissionService.isInternalAdmin`/`requireInternalAdmin` (`AdminUserRole`-backed), both legacy `requireAdmin` middleware functions deleted. **This is the critical difference from SEC-001/SEC-006's "additive" fixes: there is no dual-read fallback here.** The idempotent backfill script `packages/server/scripts/migrate-admin-roles.ts` was run against a reachable local PostgreSQL instance (a small dev/seed database — 4 users, matching `prisma/seed.ts`'s shape, not production data): the sole legacy `role==="ADMIN"` account already held a `SUPER_ADMIN` `AdminUserRole` grant (from `prisma/seed.ts`'s own seeding), confirmed via the script's "already granted: 1" output and a direct query. Tests: `no-legacy-admin-role-check.test.ts` (repo-wide regression), `client-application-admin-migration.test.ts`, `session-admin-bypass.test.ts`, plus route-level additions — 68/68 passing overall (full current suite 292/292). See `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` Finding TENANT-02's status note and `SECURITY-CONTROL-MATRIX.md` TEN-03 for details. **Still not "closed" in the deploy sense:** this confirms the migration script itself works correctly and this specific dev database has no legacy-flagged account left unmigrated — it is not evidence that any production environment (none exists in this engagement) has had the same script run against it. Re-run this script against each real deployment target before removing any doubt there.
    - **Related findings:** TENANT-02 (LOW, elevated to HIGH_PRIORITY as foundational cleanup blocking safe reasoning about the rest of the authorization surface)
    - **Title:** Migrate all legacy `User.role==="ADMIN"` authorization checks to the `AdminRole`/`requirePermission` system
    - **Security objective:** Eliminate the unaudited, un-scoped global-admin bypass that currently lives outside the platform's own sanctioned RBAC system.
    - **Affected packages/files:** `packages/server/src/middleware/auth.middleware.ts` (`requireAdmin`), `middleware/oauth-auth.middleware.ts` (unused duplicate `requireAdmin`), `middleware/application.middleware.ts`, `middleware/client.middleware.ts`, `applications/application.controller.ts` (4 sites), `clients/client.controller.ts` (2 sites), `session/session.controller.ts`, `audit/audit.routes.ts`, `metrics/metrics.routes.ts`.
    - **Current vulnerable behavior:** Nine call sites check `req.user.role === "ADMIN"` directly as an ownership-check bypass or route gate, entirely outside the `AdminRole`/`AdminPermission` tables and the `/internal-admin/administrators` grant/audit UI.
    - **Required target behavior:** All nine sites use `requireInternalAdmin`/`requirePermission("authcore.*")` (or an equivalent scoped permission) instead of the legacy field; the legacy `requireAdmin` middleware functions are deleted once no call sites remain.
    - **Implementation boundaries:** This is a **behavior-equivalence migration**, not a new-feature ticket — the goal is that any account currently possessing `role==="ADMIN"` continues to have equivalent access via a real `AdminRole` grant post-migration, not that access changes shape. Do not combine this with any actual policy change (e.g. narrowing who counts as admin) — that is a separate decision.
    - **API or schema changes:** None to public APIs. Internally, every account with the legacy flag set must be granted an equivalent `AdminRole` before the flag-based checks are removed (see Migration requirements).
    - **Migration requirements:** A one-time data migration script must (a) enumerate every `User` row with `role==="ADMIN"`, (b) grant each an appropriate `AdminRole` via the existing `AdminUserRole` table, (c) be run and verified in a staging environment before the code-level flag removal ships. This migration MUST run before the code change that removes the flag checks, or affected accounts will lose access.
    - **Backward-compatibility concerns:** Any operational tooling or documentation referencing the legacy flag must be updated in lockstep.
    - **Rollout order:** Third — independent of SEC-001/002 but should land before any ticket that further hardens `/internal-admin/*` (Phase 2 backlog), to avoid building new controls on top of a bypass slated for removal.
    - **Tests required:** A regression test (e.g. a CI-run repo-wide grep assertion) confirming no code path checks `User.role==="ADMIN"` post-migration; integration tests confirming migrated admin accounts retain equivalent access.
    - **Observability required:** Log the migration script's grant actions to `AdminAuditLog` for traceability.
    - **Rollback plan:** Because this is a data migration + code change pair, rollback requires reverting the code change first (restoring the flag-based checks) before considering reverting the data migration; the data migration itself (granting `AdminRole`s) is additive and safe to leave in place even if the code-level fix is rolled back.
    - **Dependencies on other tickets:** None strictly, but should precede SEC-004 (same legacy-flag cleanup family).
    - **Acceptance criteria:** Zero code paths reference `User.role==="ADMIN"`; all previously-admin accounts retain equivalent access via `AdminRole`.
    - **Definition of done:** Migration run and verified in staging; code changes deployed; regression test in place; legacy `requireAdmin` functions deleted.

    ### SEC-004 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED.** `/audit/*`'s admin section (`GET /`, `/today`, `/stats`, `/user/:userId`, `/client/:clientId`, `/correlation/:correlationId`) and its 6 corresponding controller methods removed outright — a full grep of `apps/**` and `packages/authcore-sdk` confirmed zero consumers, so a thin wrapper (the ticket's fallback option) was unnecessary. `/internal-admin/audit-logs` is now the sole cross-tenant audit-visibility path. Workspace-scoped `/audit/mine`, `/usage-summary`, `/mine/client/:clientId` and the underlying `auditRepository` data layer were untouched, per the ticket's scope boundary. Tests: `audit-routes-consolidation.test.ts` (9/9 passing, full suite 77/77). See `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` Finding TENANT-03's status note and `SECURITY-CONTROL-MATRIX.md` TEN-04. This finding can be closed — no operational/infrastructure work remains (unlike SEC-001/003/017/021, this ticket required no data migration).
    - **Related findings:** TENANT-03 (LOW)
    - **Title:** Consolidate the two independent global-audit-visibility code paths onto the `AdminRole` system
    - **Security objective:** Ensure exactly one, consistently-auditable mechanism grants cross-tenant audit-log read access.
    - **Affected packages/files:** `packages/server/src/audit/audit.routes.ts` (admin-gated section), `internal-admin/internal-admin.routes.ts` (`audit-logs` endpoint).
    - **Current vulnerable behavior:** `/audit/*`'s admin routes are gated by the legacy `requireAdmin` flag (see SEC-003); `/internal-admin/audit-logs` is gated by the proper `AdminRole` system — two independently-grantable paths to the same sensitive data class.
    - **Required target behavior:** A single code path (recommended: `/internal-admin/audit-logs`) serves this capability; `/audit/*`'s admin section is either removed or re-implemented as a thin wrapper delegating to the same `requirePermission("authcore.audit_logs.read")` check.
    - **Implementation boundaries:** Do not change the audit-log data model or query logic — this is purely a route-consolidation and authorization-check unification.
    - **API or schema changes:** If `/audit/*`'s admin routes are removed outright, this is a breaking API change for any consumer (the console app itself, per the codebase) — confirm no first-party frontend depends on the old path before removal, or keep it as a redirect/wrapper.
    - **Migration requirements:** None beyond SEC-003's prerequisite migration (this ticket depends on that one being complete, since it removes the last legitimate use of the legacy flag on this specific route family).
    - **Backward-compatibility concerns:** See API/schema changes above.
    - **Rollout order:** Fourth — depends on SEC-003.
    - **Tests required:** Integration test confirming both the old and new paths (if the old is kept as a wrapper) enforce identical permission checks; or confirming the old path returns 404 (if removed) with frontend updated accordingly.
    - **Observability required:** None beyond what SEC-003 already establishes.
    - **Rollback plan:** Revert the route consolidation; low risk since no data is touched.
    - **Dependencies on other tickets:** Depends on SEC-003 (must complete first).
    - **Acceptance criteria:** Exactly one authorization mechanism gates cross-tenant audit-log access.
    - **Definition of done:** Route consolidated; tests passing; any frontend dependency updated; deployed.

    ### SEC-005 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED (research-only ticket — investigation complete, no code change).** Re-swept all of `packages/server/src/**` (not just `middleware/*`) for any API-key-consuming authentication code: zero references to `ApiKey`/`keyHash`/an API-key header anywhere outside `api-keys/*`'s management CRUD; `api-keys.repository.ts` has no `findByKeyHash`-equivalent method at all (definitive — no code path is even capable of validating a presented raw key); `ApiKey.lastUsedAt` is written nowhere in the codebase, corroborating that no verification path exists. **Conclusion: option (a) confirmed — API keys are management-only (create/list/revoke, correctly owner-and-client-scoped) with no consuming authentication path today.** This is not a vulnerability (an unused feature has no attack surface); no follow-up ticket filed since no gap was found. See `MULTI-TENANCY-AUTHORIZATION-REVIEW.md` Finding TENANT-05's status note and `SECURITY-CONTROL-MATRIX.md` TEN-17. This finding can be closed.
    - **Related findings:** TENANT-05 (INFORMATIONAL)
    - **Title:** Locate and re-verify the API-key bearer-authentication enforcement path
    - **Security objective:** Resolve the open research question of whether/where `ApiKey` values are consumed as request-authenticating bearer credentials, and confirm correct per-Application/per-environment scoping once located.
    - **Affected packages/files:** Full `packages/server/src/**` sweep (unknown location as of the audit); `api-keys/*` (management-only, already confirmed).
    - **Current vulnerable behavior:** N/A — this is a research/verification ticket, not a confirmed vulnerability. Management (create/list/revoke) is correctly scoped; the consuming authentication path was not located during the audit.
    - **Required target behavior:** Either (a) confirm the feature is management-only/unused today and document that explicitly, or (b) locate the enforcement code and confirm it correctly scopes a presented key to its issuing `OAuthClient`/environment, opening a follow-up ticket if a gap is found.
    - **Implementation boundaries:** This ticket is investigation-only; do not implement new API-key authentication middleware as part of it unless the investigation concludes the feature is genuinely unused and a product decision is made to build it.
    - **API or schema changes:** None for this ticket.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None.
    - **Rollout order:** Can run in parallel with any other ticket in this section — pure research.
    - **Tests required:** None until the investigation's outcome determines follow-up work.
    - **Observability required:** None for this ticket.
    - **Rollback plan:** N/A (no code change).
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A definitive, documented answer to "where and how are API keys validated as bearer credentials, if at all."
    - **Definition of done:** Findings documented in an updated `MULTI-TENANCY-AUTHORIZATION-REVIEW.md`; a follow-up ticket filed if a gap is found.

    ---

    ## 2. Token and Authorization-Code Correctness

    ### SEC-006 — `RELEASE_BLOCKER` — ✅ **IMPLEMENTED**
    - **Related findings:** OAUTH-01 (CRITICAL)
    - **Implementation status:** Approach (A) was implemented (`authenticate` added directly; no signed-assertion handoff needed) after tracing the actual frontend call sites and confirming `withCredentials`/cookie-based auth was already architecturally present, just not enforced server-side. 8/8 tests passing (`packages/server/src/oauth/controllers/__tests__/authorize-consent-auth.test.ts`). Two coupled bugs were fixed in the same change (a dead/broken `Bearer undefined` header on the login path, and a completely credential-less consent-page request) — both were strictly required for the legitimate flow to keep working once enforcement was turned on, not separate unrelated fixes. See `docs/security/OAUTH-OIDC-SECURITY-REVIEW.md`'s Finding OAUTH-01 for the full remediation record.
    - **Title:** Require authentication on `/oauth/consent`, `/oauth/callback`, `/oauth/deny`
    - **Security objective:** Prevent an unauthenticated caller from completing an OAuth consent transaction on behalf of an arbitrary victim `user_id`.
    - **Affected packages/files:** `packages/server/src/oauth/oauth.routes.ts`; `packages/server/src/oauth/controllers/authorize.controller.ts` (`callback`, `consent`, `deny` handlers); `packages/server/src/oauth/services/consent-flow.service.ts`; `packages/server/src/sso/sso.service.ts` (`recordLogin`, which also currently trusts the caller-supplied `userId`); potentially `apps/accounts` (the first-party frontend that currently calls these endpoints).
    - **Current vulnerable behavior:** These three routes carry no `authenticate` middleware; handlers read `user_id` from the request body with no cross-check against any authenticated session.
    - **Required target behavior:** The acting user is derived exclusively from a verified, authenticated session (cookie or equivalent) — never from a client-supplied `user_id` field. `recordLogin` similarly must only be called with a server-verified user identity.
    - **Implementation boundaries:** Two viable approaches, to be decided with the frontend team before implementation: (A) add `authenticate` middleware directly to these three routes and remove the `user_id` body parameter entirely, deriving the user from `req.user.id`; (B) if the accounts app's handoff architecture requires a cross-service call that can't carry the end-user's own cookie, replace the raw `user_id` parameter with a short-lived, signed, single-use assertion minted by the accounts app and bound to the specific `session_id`. **This ticket should default to approach (A) unless the frontend team confirms a concrete architectural reason approach (B) is required** — (A) is materially simpler and lower-risk.
    - **API or schema changes:** The `/oauth/callback` and `/oauth/consent` request bodies change shape (removing `user_id` if approach A, or replacing it with a signed assertion if approach B) — this is a breaking change to an internal (not third-party-facing) API contract between `apps/accounts`/`apps/oauth` and `packages/server`.
    - **Migration requirements:** None to data. Requires a coordinated deploy: the frontend change (stop sending raw `user_id`, start sending credentials/assertion) and the backend change (stop trusting raw `user_id`) should ideally ship in the same release to avoid a window where old frontend code sends a now-unused parameter to a backend that silently ignores it (safe but confusing) versus a backend that has already stopped trusting it while frontend still relies on the old contract (breaks the flow) — sequence backend-permissive-then-frontend-then-backend-strict if a zero-downtime rolling deploy is required, or accept a brief coordinated-maintenance window otherwise.
    - **Backward-compatibility concerns:** Any external integration that might (incorrectly) be calling these first-party-only endpoints directly will break — this is intended; these were never meant to be a public API surface.
    - **Rollout order:** Highest-priority ticket after SEC-001 in overall backlog order (tenant isolation is ordered first per the requested category ordering, but this and SEC-001 are the two most severe findings in the entire audit and should realistically ship together as the first release).
    - **Tests required:** The proof-of-concept described in `AUDIT-VALIDATION.md` (two-request account-takeover reproduction using two test accounts) MUST be re-run against the fix and confirmed to fail; integration test #21-adjacent test asserting `/oauth/consent` rejects any request without a valid authenticated session; adversarial test #9 from `SECURITY-TEST-PLAN.md` (consent CSRF).
    - **Observability required:** Audit event on rejected consent/callback/deny attempts lacking valid authentication (new event, ties into the Phase 2 backlog's broader audit-coverage work); alert if this event spikes post-launch (would indicate active pre-fix-behavior probing).
    - **Rollback plan:** This fix cannot be safely "rolled back" to the vulnerable state once identified — if a regression is found post-deploy, the correct response is a forward-fix, not a revert to unauthenticated consent. Document this explicitly in the deploy runbook.
    - **Dependencies on other tickets:** None technically, but SEC-051 (Phase 1's CSRF ticket, if consent-flow CSRF defenses are added there too) should be sequenced to land no later than this ticket, since both target the same attack surface from different angles.
    - **Acceptance criteria:** No request to `/oauth/consent`, `/oauth/callback`, or `/oauth/deny` can succeed without a valid, server-verified authenticated session matching the acted-upon user.
    - **Definition of done:** Fix deployed; PoC reproduction fails; integration/adversarial tests passing; frontend coordinated and deployed; audit logging in place.

    ### SEC-007 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED, migration applied (2026-07-20).** `consumeCode()`'s unconditional `update` replaced with a conditional `updateMany({ where: { codeHash, used: false } })`; `count===0` is now the sole "already used" signal (the separate stale-read `used` check was removed, fully subsumed by the atomic path). Added `auditService.logAuthCodeReplay` (WARNING/FAILURE), backed by an additive migration adding `AUTH_CODE_REPLAY` to the `AuditAction` enum (`prisma/migrations/20260728000000_add_auth_code_replay_audit_event/`) — this reads the ticket's "API or schema changes: None" as referring to the public `/oauth/token` contract, not this internal audit-log enum. The migration was applied against a reachable local PostgreSQL dev database and the new enum value confirmed present via direct query. Tests: `authorization-code-atomic-consume.test.ts` (5/5 passing, full suite now 292/292) — covers the concurrent-redemption race via mocked `updateMany` count semantics (0 vs 1), matching exactly what two real concurrent Postgres `UPDATE...WHERE` statements against the same row produce. **Not fully closed:** a true live-concurrency load test (two genuinely simultaneous requests racing against a running server) still was not performed — only the migration and its schema effect were verified, not a real concurrent-request scenario, which needs a running server instance this engagement doesn't have.
    - **Related findings:** OAUTH-02 (MEDIUM, elevated given its role as one of three recurring instances of the same defect class)
    - **Title:** Make authorization-code consumption atomic
    - **Security objective:** Eliminate the read-then-write race allowing concurrent redemption of a single authorization code.
    - **Affected packages/files:** `packages/server/src/oauth/services/authorization-code.service.ts` (`consumeCode`).
    - **Current vulnerable behavior:** `consumeCode` performs `findUnique` → validation checks (including PKCE) → a separate, unconditional `update({ data: { used: true } })` with no `WHERE used:false` guard and no transaction.
    - **Required target behavior:** Code consumption is a single atomic operation — either a conditional `updateMany({ where: { codeHash, used: false }, data: { used: true } })` checked for affected-row count, or the full read-validate-write sequence wrapped in a database transaction with appropriate isolation.
    - **Implementation boundaries:** Prefer the conditional-`updateMany` approach over a full transaction if it satisfies the atomicity requirement alone, since it's the smaller, more surgical change; only introduce a transaction if PKCE/other validation genuinely must happen inside the atomic boundary.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None — legitimate single-redemption flows are unaffected; only concurrent-duplicate redemption attempts change behavior (now cleanly rejected instead of racily double-succeeding).
    - **Rollout order:** Can ship independently of SEC-006, though both target the OAuth authorization flow and are natural release-mates.
    - **Tests required:** Concurrent-request test firing two simultaneous redemption requests for the same code+verifier, asserting exactly one succeeds (per `SECURITY-TEST-PLAN.md` unit test #4 and integration test #8).
    - **Observability required:** Add the audit event recommended in the original finding (Finding CODE-07 in `OAUTH-OIDC-SECURITY-REVIEW.md`) for replay/double-redemption attempts — this can be implemented as part of this ticket since it's a natural byproduct of detecting the now-rejected second request.
    - **Rollback plan:** Revert to the prior read-then-write logic; low risk, no data migration.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Two concurrent redemption requests for the same authorization code result in exactly one success.
    - **Definition of done:** Atomic consumption implemented; concurrent-request test passing; audit event added; deployed.

    ### SEC-008 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED, migration applied and pre-deploy data-correctness check re-run against real data (2026-07-20).** Consolidated the two grant types' duplicated client-auth logic in `token.controller.ts` into a shared `authenticateClient()` helper that enforces `tokenEndpointAuthMethod` before considering `client_secret` at all — also closed a genuine gap found in the process: `clientService.validateCredentials` never verified a secret presented by a `PUBLIC` client (silently accepted, unchecked), now rejected outright. The ticket's own required pre-deploy data-correctness check was originally run only via static code trace; it has now also been re-run as a live query against the local dev database's actual `oauth_clients` rows: all 5 confidential clients present are registered `CLIENT_SECRET_BASIC` (0 rows of any other method), confirming the earlier static finding held for real data too — enforcement treats `BASIC`/`POST` identically, so no existing client breaks. The registration-time default was corrected to `CLIENT_SECRET_POST` in all 3 client-creation sites (`client.repository.ts`, `application.service.ts`, `prisma/seed.ts`). Added `auditService.logClientAuthMethodMismatch`, backed by an additive `CLIENT_AUTH_METHOD_MISMATCH` `AuditAction` enum migration (`prisma/migrations/20260729000000_...`), applied against the local dev database and confirmed present via direct query. Tests: `token-auth-method-enforcement.test.ts` (6/6 passing, full suite now 292/292). See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-05's status note and `SECURITY-CONTROL-MATRIX.md` TOKEP-01. This finding can be considered closed for this environment; re-run the same data-correctness query against any other real deployment target before assuming it holds there too.
    - **Related findings:** OAUTH-05 (MEDIUM)
    - **Title:** Enforce `OAuthClient.tokenEndpointAuthMethod` explicitly at the token endpoint
    - **Security objective:** Ensure the token endpoint authenticates clients according to their registered auth method contract, not merely `clientType`/secret-presence.
    - **Affected packages/files:** `packages/server/src/oauth/controllers/token.controller.ts`.
    - **Current vulnerable behavior:** Auth branches purely on `client_secret` presence and `clientType`; `tokenEndpointAuthMethod` is written at registration but never read.
    - **Required target behavior:** The token controller reads and enforces `tokenEndpointAuthMethod`, rejecting an authentication attempt that doesn't match the client's registered method (e.g. a client registered `client_secret_post` cannot authenticate as `none`).
    - **Implementation boundaries:** Do not change the underlying secret-verification (`bcrypt.compare`) logic — this ticket only adds the missing method-matching gate in front of it.
    - **API or schema changes:** None (the field already exists on the schema).
    - **Migration requirements:** Audit existing clients' `tokenEndpointAuthMethod` values for correctness before enforcing — if any client's stored value doesn't match its actual current behavior (e.g. a confidential client stored as `none`), enforcing strictly would break it. Run a data-correctness check as a pre-deploy step.
    - **Backward-compatibility concerns:** Any client whose stored `tokenEndpointAuthMethod` doesn't match its actual integration behavior will start failing token requests — the pre-deploy data-correctness check above is meant to catch this before it's user-facing.
    - **Rollout order:** Independent; can ship anytime after the pre-deploy data check.
    - **Tests required:** Unit test registering a client with `tokenEndpointAuthMethod: "client_secret_post"` and confirming a request with no secret is rejected even under conditions where the old `clientType`-only check would have allowed it.
    - **Observability required:** Log rejected auth-method-mismatch attempts distinctly from generic invalid-credential failures, to help distinguish "someone's misconfigured client" from "an attacker probing method confusion" during rollout.
    - **Rollback plan:** Revert the enforcement; safe, no data changes.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Token requests are rejected when the presented authentication doesn't match the client's registered `tokenEndpointAuthMethod`.
    - **Definition of done:** Data-correctness check run and clean; enforcement deployed; test passing.

    ### SEC-009 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED.** Added standard `aud`/`iss` claims to `TokenPayload` (`token.service.ts`), additive alongside the existing `clientId` field (not removed — still read by `verifyAccessToken`'s cross-client `kid` binding check; removal tracked as a separate future ticket once all consumers migrate). Updated all 3 access-token-minting call sites (`IssueTokenSet`, `IssueDirectLoginTokenSet`, `rotateCookieRefreshToken`'s inline payload) to match the sibling `IdTokenPayload`'s existing `aud`/`iss` values. Tests: `access-token-claims.test.ts` (2/2 passing, full suite 90/90). No schema change, no data migration, no live-database dependency. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-06's status note and `SECURITY-CONTROL-MATRIX.md` ATOK-01. This finding can be closed — unblocks SEC-010.
    - **Related findings:** OAUTH-06 (MEDIUM)
    - **Title:** Add standard `iss` and `aud` claims to access tokens
    - **Security objective:** Provide a standards-compliant audience/issuer binding on access tokens, enabling correct verification by any standards-conformant resource server or SDK.
    - **Affected packages/files:** `packages/server/src/token/token.service.ts` (`TokenPayload` interface and its build sites).
    - **Current vulnerable behavior:** Access tokens carry `clientId` (non-standard) in place of `aud`, and no `iss` claim at all.
    - **Required target behavior:** Access tokens include standard `iss` (matching the discovery issuer) and `aud` claims, in addition to or replacing `clientId` (decide based on whether any internal code currently keys off `clientId` specifically — if so, keep both during a transition period).
    - **Implementation boundaries:** This is an additive claim change; do not remove `clientId` in the same ticket if anything internal still reads it — track that removal as a separate, later cleanup ticket once all consumers are confirmed migrated to `aud`.
    - **API or schema changes:** Access-token JWT payload shape changes (additive). No REST API contract change.
    - **Migration requirements:** None to data; existing already-issued tokens will lack the new claims until they naturally expire and are reissued — no forced re-issuance needed given access tokens are short-lived (15 min per prior phase evidence).
    - **Backward-compatibility concerns:** Any consumer strictly validating the exact claim set (unlikely, but possible for a custom integration) could be affected by the additive claims; low risk given JWT consumers typically ignore unrecognized claims.
    - **Rollout order:** Should land before or alongside SEC-010 (SDK-side `aud`/`iss` validation), since the SDK fix has no claims to validate against until this ships.
    - **Tests required:** Unit test asserting a newly-minted access token includes `iss` matching the discovery document and `aud` matching the requesting client.
    - **Observability required:** None beyond standard deploy monitoring.
    - **Rollback plan:** Revert the claim addition; safe.
    - **Dependencies on other tickets:** Blocks SEC-010 (the SDK can't validate claims that don't exist yet).
    - **Acceptance criteria:** Every newly-issued access token includes correct `iss` and `aud` claims.
    - **Definition of done:** Claims added; unit test passing; deployed.

    ### SEC-010 — `HIGH_PRIORITY`
    - **Status: ⚠️ PARTIALLY IMPLEMENTED (code + tests complete; new SDK version NOT published — no package-registry access in this engagement).** `verifyAccessToken` (`packages/authcore-sdk/src/verify.ts`) now validates `issuer`/`audience` via `jwtVerify`, mirroring `verifyIdToken`'s existing pattern exactly. `client.ts`'s wrapper method supplies both values identically to how it already does for `verifyIdToken`. Confirmed via grep that no app in this repo calls the lower-level function directly (not part of the package's public exports), so every consumer (`middleware.ts`'s `requireAuth`/`optionalAuth`, `createSession`, `getValidSession`) is covered transparently with zero call-site changes needed. Added test infrastructure to this previously-untested package (`vitest`, mirroring `packages/server`'s setup) and `verify-access-token.test.ts` (3/3 passing) — signs real RS256 tokens via `jose` directly, no server dependency needed; asserts matching-claims acceptance, cross-client `aud` rejection, and wrong-`iss` rejection. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-10's status note and `SECURITY-CONTROL-MATRIX.md` SDK-04. Do not treat this finding as closed until a new `@authcore/sdk` version is actually published with release notes calling out the behavior tightening (per the ticket's explicit backward-compatibility warning).
    - **Related findings:** OAUTH-10 / SDK-04 (MEDIUM)
    - **Title:** Add explicit `iss`/`aud` validation to the SDK's `verifyAccessToken`
    - **Security objective:** Provide defense-in-depth audience/issuer checking on the relying-party side, closing the cross-client token-confusion gap.
    - **Affected packages/files:** `packages/authcore-sdk/src/verify.ts` (`verifyAccessToken`).
    - **Current vulnerable behavior:** `verifyAccessToken` calls `jwtVerify` with `{ algorithms: ["RS256"] }` only — no `issuer`/`audience` options, unlike the sibling `verifyIdToken` function in the same file.
    - **Required target behavior:** `verifyAccessToken` validates `iss`/`aud` matching the pattern already used in `verifyIdToken`.
    - **Implementation boundaries:** This is a small, mechanical change mirroring existing code in the same file — do not redesign the verification flow.
    - **API or schema changes:** SDK consumers must supply/confirm their configured `audience` value is correct; this could surface latent misconfigurations in downstream integrations that were previously silently tolerated.
    - **Migration requirements:** None. Requires a new `@authcore/sdk` version publish.
    - **Backward-compatibility concerns:** A downstream SDK consumer with an incorrectly-configured `audience`/`clientId` would start failing verification post-upgrade — release notes for the new SDK version should call this out explicitly as a behavior tightening.
    - **Rollout order:** Depends on SEC-009 shipping first (server must emit the claims before the SDK can validate them).
    - **Tests required:** Unit test presenting a validly-signed access token for Client A to an SDK instance configured for Client B's audience; assert rejection.
    - **Observability required:** None beyond standard SDK release process.
    - **Rollback plan:** Publish a patch SDK version reverting the check if downstream breakage is severe; server-side claim emission (SEC-009) is independently safe to leave in place.
    - **Dependencies on other tickets:** Depends on SEC-009.
    - **Acceptance criteria:** The SDK rejects a validly-signed token whose `aud` doesn't match the configured client.
    - **Definition of done:** SDK change implemented; unit test passing; new SDK version published with clear release notes.

    ### SEC-011 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED.** `IssueTokenSet` now gates ID-token minting on `scope.includes("openid")` (`TokenSet.idToken` and `rotateRefreshToken`'s return type both changed to `string | undefined`); `token.controller.ts` needed no changes since `JSON.stringify` already drops `undefined` values, matching the ticket's "single conditional addition" boundary exactly. Required backward-compatibility audit found every client in this codebase configured with `openid` in `allowedScopes` and the hosted consent UI treating it as non-deselectable — no at-risk consumer found, so this shipped as a direct cutover rather than a phased deprecation warning, appropriate for this ticket's low-urgency `STANDARD_HARDENING` priority. Added a `console.warn` for transition-period visibility per the ticket's observability requirement (not expected to fire). Tests: `id-token-scope-gating.test.ts` (3/3 passing, full suite 93/93). No schema change, no data migration. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-07's status note and `SECURITY-CONTROL-MATRIX.md` IDTOK-01. This finding can be closed.
    - **Related findings:** OAUTH-07 (LOW)
    - **Title:** Gate ID-token issuance on the `openid` scope
    - **Security objective:** Avoid over-issuing OIDC identity claims to clients/scopes that never requested them.
    - **Affected packages/files:** `packages/server/src/token/token.service.ts` (`IssueTokenSet`).
    - **Current vulnerable behavior:** An ID token is built and returned unconditionally regardless of requested scope.
    - **Required target behavior:** ID token issuance is conditioned on `scope.includes("openid")`.
    - **Implementation boundaries:** Single conditional addition; no other token-issuance logic should change.
    - **API or schema changes:** Token response shape changes conditionally (no `id_token` field for non-`openid` requests) — technically a breaking change for any client currently relying on always receiving an ID token despite not requesting `openid` scope.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Audit existing client integrations for any that might depend on the current over-issuance behavior before enforcing; consider a deprecation-warning period (log a warning when a non-`openid` request is about to lose its `id_token`) before hard-enforcing if any such consumers are found.
    - **Rollout order:** Independent; low urgency.
    - **Tests required:** Token exchange with `scope=read write` only; assert no `id_token` field in the response.
    - **Observability required:** Log a metric/warning during a transition period for any request that would newly stop receiving an ID token, to catch affected integrations before hard cutover.
    - **Rollback plan:** Revert the conditional; safe.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** ID tokens are issued only for `openid`-scoped requests.
    - **Definition of done:** Conditional gating implemented; test passing; transition-warning period completed with no unexpected breakage; deployed.

    ### SEC-012 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED.** `token.controller.ts::issueToken` now sets `Cache-Control: no-store` + `Pragma: no-cache` as its first statement, before any code that can throw — covers both success and error responses without touching the shared `errorMiddleware`. Tests: `token-response-headers.test.ts` (2/2 passing, real HTTP requests via `supertest`); also fixed the SEC-008 test file's hand-rolled `res` mock to implement `res.set`. Full suite: 95/95 passing. No schema change, no data migration, no API breaking change. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-08's status note and `SECURITY-CONTROL-MATRIX.md` TOKEP-08. This finding can be closed.
    - **Related findings:** OAUTH-08 (LOW)
    - **Title:** Add `Cache-Control: no-store` to token endpoint responses
    - **Security objective:** Prevent token responses from being retained by caching intermediaries, per RFC 6749 §5.1.
    - **Affected packages/files:** `packages/server/src/oauth/controllers/token.controller.ts`.
    - **Current vulnerable behavior:** No `Cache-Control` header is set on any token response.
    - **Required target behavior:** Every token response includes `Cache-Control: no-store` and `Pragma: no-cache`.
    - **Implementation boundaries:** Single header addition; no other change.
    - **API or schema changes:** None (header-only).
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None.
    - **Rollout order:** Trivial, can ship any time, good candidate to bundle with SEC-008/009 in the same release.
    - **Tests required:** Assert response headers on a successful token exchange include the new headers.
    - **Observability required:** None.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** All `/oauth/token` responses include `Cache-Control: no-store`.
    - **Definition of done:** Header added; test passing; deployed.

    ### SEC-013 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED** — the smaller fix (ownership check under the existing session-based auth model), not the larger RFC 7009 client-credential migration, per the ticket's stated default. `tokenService.revokeToken` now accepts an optional `requestingUserId`; a non-owned token is treated identically to an unknown one (still 200, RFC 7009-compliant, no ownership/existence leak) rather than actually revoked. `revoke.controller.ts` passes `req.user!.id` through. `auth.controller.ts`'s cookie-sourced logout call was deliberately left unchanged (out of this ticket's scope; possession of the cookie already guarantees ownership) — the parameter is optional specifically to support that. Confirmed the SDK's `revokeSession()` always revokes its own session's tokens, so this is backward-compatible for every real consumer. Tests: `revoke-token-ownership.test.ts` (4/4, the real ownership logic) + `revoke-ownership.test.ts` (3/3, controller wiring) — 7 new tests, full suite 102/102 passing. No schema change, no data migration. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-11's status note and `SECURITY-CONTROL-MATRIX.md` REV-02. This finding can be closed.
    - **Related findings:** OAUTH-11 (LOW)
    - **Title:** Add ownership check to `/oauth/revoke`
    - **Security objective:** Prevent a caller from revoking a token that doesn't belong to their own account/client.
    - **Affected packages/files:** `packages/server/src/oauth/controllers/revoke.controller.ts`; `packages/server/src/token/token.service.ts` (`revokeToken`).
    - **Current vulnerable behavior:** `revokeToken` accepts a raw token string with no cross-check that it belongs to the authenticated caller.
    - **Required target behavior:** Revocation confirms the target token's `userId`/`oauthClientId` matches the authenticated caller before proceeding, OR the endpoint is migrated to standard RFC 7009 client-credential authentication (a larger change, decide with the team which is preferred).
    - **Implementation boundaries:** Default to the smaller fix (ownership check under the existing session-based auth model) unless a decision is made to pursue full RFC 7009 conformance as part of the Phase 3 roadmap work.
    - **API or schema changes:** None if the smaller fix is chosen.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Low — this narrows an overly-permissive check, unlikely to affect legitimate usage.
    - **Rollout order:** Independent, low urgency.
    - **Tests required:** Authenticate as user A, attempt to revoke a token known to belong to user B; assert rejection.
    - **Observability required:** None beyond standard logging.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A caller cannot revoke a token they don't own.
    - **Definition of done:** Check added; test passing; deployed.

    ### SEC-014 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED, migration applied (2026-07-20).** Product decision confirmed with the user before implementation: per-Application opt-in policy toggle (`OAuthClient.offlineAccessRequired`, `@default(false)` for every existing/new client — matches the ticket's recommended default exactly), not a global rule. `IssueTokenSet` gates refresh-token minting on this flag + `scope.includes("offline_access")` when set; both `rotateRefreshToken` call sites and `token.controller.ts`'s authorization_code branch pass the client's flag value through. Console UI exposure deliberately left out of scope per the ticket. The `offline_access_required` column migration was applied against the local dev database and confirmed present (all 5 existing clients defaulted to `false`, as designed — no observable behavior change for them). Tests: `refresh-token-offline-access-gating.test.ts` (4/4 passing, full suite now 292/292). See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-12's status note and `SECURITY-CONTROL-MATRIX.md` RTOK-13. This finding can be considered closed for this environment.
    - **Related findings:** OAUTH-12 (LOW)
    - **Title:** Gate refresh-token issuance on `offline_access` scope
    - **Security objective:** Avoid issuing long-lived refresh tokens for consent grants that never requested offline access.
    - **Affected packages/files:** `packages/server/src/token/token.service.ts` (`IssueTokenSet`).
    - **Current vulnerable behavior:** A refresh token is always created regardless of whether `offline_access` was requested/granted.
    - **Required target behavior:** Refresh-token issuance is conditioned on `offline_access` per configurable policy.
    - **Implementation boundaries:** Confirm with product/console team whether this should be a hard global rule or a per-Application policy toggle before implementing — this decision affects the schema (see below).
    - **API or schema changes:** If made a per-Application policy, requires a new boolean field on `Application` or `OAuthClient` plus console UI exposure (out of scope for this backend ticket, coordinate with console team).
    - **Migration requirements:** If a new policy field is added, existing clients need a sensible default (recommend defaulting to current behavior — always issue — to avoid breaking existing integrations, with new clients defaulting to the stricter behavior).
    - **Backward-compatibility concerns:** Significant if enforced globally and retroactively — existing clients relying on always-issued refresh tokens without `offline_access` in their consent would break. Strongly prefer opt-in/new-clients-only enforcement.
    - **Rollout order:** Lower priority given the backward-compatibility risk; sequence after the policy-model decision is made.
    - **Tests required:** Token exchange without `offline_access` in scope; assert no `refresh_token` in the response once the policy is active for a given client.
    - **Observability required:** Metric on how many existing token exchanges would be affected by strict enforcement, to inform the rollout decision.
    - **Rollback plan:** Revert to always-issue; safe.
    - **Dependencies on other tickets:** None, but coordinate timing with console-team UI work if a policy toggle is chosen.
    - **Acceptance criteria:** Refresh tokens are not issued for grants that didn't request `offline_access`, under whichever policy model is chosen.
    - **Definition of done:** Policy model decided and implemented; tests passing; deployed with an appropriate compatibility strategy.

    ### SEC-015 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED.** Both sub-changes shipped together as designed: (a) `keyService.getKeyByKid` now negatively caches an unknown `kid` in Redis for 30s, so a flood of repeated lookups for the same unknown `kid` hits Postgres exactly once per window instead of every request; (b) `GET .../jwks.json` now carries `rateLimitByIp("api")` (60/60s/IP, the most generous existing tier — chosen deliberately over introducing a new one). Added `jwksUnknownKidCacheHits`/`Misses` counters to the existing `metricsService` (exposed via `/metrics` and `/metrics/prometheus`) per the ticket's observability requirement; general JWKS request-rate observability was already covered by the existing global `metricsMiddleware`. Tests: `key-negative-caching.test.ts` (4/4) + `jwks-rate-limit.test.ts` (2/2) — 6 new tests, full suite 112/112 passing. A genuine live-infrastructure load test (the ticket's suggested verification) wasn't possible in this sandboxed environment; simulated-flood unit tests substitute. No schema change, no data migration. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-13 and `INFRASTRUCTURE-OPERATIONS-REVIEW.md` Finding ABUSE-01's status notes, and `SECURITY-CONTROL-MATRIX.md` JWKS-08/RL-02. Both findings can be closed.
    - **Related findings:** OAUTH-13 / ABUSE-01 (LOW/MEDIUM)
    - **Title:** Add negative caching and rate limiting to the JWKS endpoint's `kid` lookup path
    - **Security objective:** Prevent random-`kid`-flooding from generating unbounded database load.
    - **Affected packages/files:** `packages/server/src/keys/key.service.ts` (`getKeyByKid`); `packages/server/src/keys/keys.routes.ts` (`.well-known/jwks.json` route).
    - **Current vulnerable behavior:** Unknown `kid` values miss the Redis cache (no negative caching) and fall through to a Postgres query on every request; the JWKS route itself carries no rate limiting at all.
    - **Required target behavior:** Unknown-`kid` lookups are cached negatively in Redis with a short TTL; the JWKS route carries a generous rate-limit tier that won't interfere with legitimate JWKS-fetching clients (which typically cache aggressively per standard OIDC client behavior).
    - **Implementation boundaries:** Two independent sub-changes that can ship together or separately: (a) negative caching in `key.service.ts`, (b) rate-limit middleware addition to the route. Keep them as one ticket since they're both small and target the same root cause, but implement/test as two distinct code changes.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Rate-limit tier must be tuned generously enough not to break legitimate high-frequency JWKS fetchers (e.g. a resource server that doesn't cache as aggressively as recommended) — recommend starting generous and tightening based on observed traffic patterns.
    - **Rollout order:** Independent; moderate priority given the concrete DoS-adjacent risk.
    - **Tests required:** Load test flooding the JWKS endpoint with random-`kid`-bearing verification attempts; measure DB query rate before/after.
    - **Observability required:** Metric on JWKS request rate and negative-cache hit rate, to validate the fix is working as intended and to inform rate-limit tuning.
    - **Rollback plan:** Revert both changes independently if either causes unexpected issues.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A flood of random-`kid` requests does not produce a proportional flood of database queries; the JWKS route rejects excessive request volume without affecting normal clients.
    - **Definition of done:** Both changes implemented; load test passing; deployed with monitoring in place.

    ### SEC-016 — `OPERATIONAL`
    - **Status: ✅ IMPLEMENTED.** `console.log(query)` deleted outright from `authorize.validator.ts::validate` — no replacement logging added, per the ticket's own instruction not to introduce a new logging framework. Tests: `authorize-validator-no-query-log.test.ts` (3/3 passing — a source-level regression guard plus two behavioral spy-based tests, full suite 115/115). No schema change, no data migration. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-14's status note and `SECURITY-CONTROL-MATRIX.md` BRWS-06. This finding can be closed.
    - **Related findings:** OAUTH-14 (INFORMATIONAL)
    - **Title:** Remove unconditional `console.log(query)` from the authorize validator
    - **Security objective:** Stop writing full authorize-request query parameters (including PKCE `code_challenge`, `state`, `nonce`) to unstructured stdout logs on every request.
    - **Affected packages/files:** `packages/server/src/oauth/validators/authorize.validator.ts`.
    - **Current vulnerable behavior:** `console.log(query)` executes unconditionally on every `/oauth/authorize` request.
    - **Required target behavior:** The log line is removed, or replaced with a structured, leveled logger call that explicitly excludes full query-parameter dumps.
    - **Implementation boundaries:** One-line removal or replacement; do not use this ticket to introduce a new logging framework — use whatever structured logging convention (if any) already exists elsewhere in the codebase, or simply delete the line if none does.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None.
    - **Rollout order:** Trivial; can ship in any release, good candidate for a batch of small hygiene fixes.
    - **Tests required:** Log-output review post-change confirming no raw query dump on `/oauth/authorize`.
    - **Observability required:** N/A — this ticket reduces observability of a low-value/risky kind, not adds it.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** No unconditional full-query-parameter log line exists on the authorize path.
    - **Definition of done:** Line removed/replaced; deployed.

    ---

    ## 3. Signing-Key & Secret Protection

    ### SEC-017 — `RELEASE_BLOCKER`
    - **Status: ⚠️ PARTIALLY IMPLEMENTED — step 1 (dual-read code) deployed and step 2 (backfill script) run against this environment, step 3 (removing the fallback) still deliberately not done (2026-07-20).** `packMfaSecret`/`unpackMfaSecret` added to `packages/server/src/users/mfa.service.ts`, wired into `setupMfa`/`enableMfa`/`disableMfa`/`verifyTotp`; dual-read fallback in place per the migration plan below (step 1). The backfill script `packages/server/scripts/migrate-mfa-secrets.ts` was run against a reachable local PostgreSQL dev database: it found **zero** `User` rows with a non-null `mfaSecret` at all (this dev/seed database has no user with MFA ever enrolled), so it correctly reported "nothing to do" and exited cleanly. **Important limitation of this result:** because no legacy plaintext row existed to migrate, this run confirms the script *executes correctly against a real database* but does not exercise its actual encrypt-and-write code path — that logic is covered separately by `mfa-secret-encryption.test.ts` (13/13 passing), not by this live run. While running this, a real, unrelated bug was found and fixed: the script never terminated after finishing, because `mfa.service.ts` imports the shared Redis client at module scope (for its SEC-028 TOTP-replay cache) and the script's `finally` block only disconnected Prisma, not Redis — ioredis holds the Node event loop open indefinitely otherwise. Fixed by adding an explicit `redis.disconnect()` call to the script's `finally` block; confirmed the script now exits on its own. Step 3 (removing the plaintext-read fallback from `unpackMfaSecret`) remains correctly not done, since the ticket's own requirement is 100% migration confirmed **in every environment**, and this dev database — having no MFA-enrolled users — cannot demonstrate that for any environment that actually has legacy plaintext rows. Do not treat this finding as closed — see `AUTHENTICATION-SESSION-REVIEW.md` Finding MFA-01's status note.
    - **Related findings:** MFA-01 (HIGH, Phase 0)
    - **Title:** Encrypt `User.mfaSecret` at rest
    - **Security objective:** Prevent a database-read compromise from directly yielding usable TOTP secrets for every enrolled user.
    - **Affected packages/files:** `packages/server/src/users/mfa.service.ts` (`setupMfa`, and any other read/write site for this field); `packages/server/src/users/user.repository.ts`; `packages/server/prisma/schema.prisma` (comment correction); a new data-migration script.
    - **Current vulnerable behavior:** `mfaSecret` is written as a plain base32 string with no `encryptionService` call anywhere in the codebase, despite a stale schema comment claiming it is encrypted.
    - **Required target behavior:** `mfaSecret` is encrypted at rest using the existing `encryptionService` (AES-256-GCM), matching the pattern already used for `ApplicationOAuthProvider.providerClientSecretEnc` and `SigningKey.privateKey`; decrypted only transiently at the point of TOTP verification.
    - **Implementation boundaries:** Reuse the existing `encryptionService` exactly as-is — do not introduce a new encryption utility or a different algorithm. Update the misleading schema comment as part of this ticket, not as a separate cleanup task, since it's a one-line change in the same file being touched.
    - **API or schema changes:** The `mfaSecret` column's stored format changes from plaintext base32 to the existing `iv:authTag:ciphertext` format used elsewhere — no column type change needed (still a string), but existing values are not compatible with new code without migration.
    - **Migration requirements:** **This ticket requires a data migration and must be sequenced carefully to avoid locking existing MFA-enrolled users out:** (1) deploy code that can read BOTH plaintext (legacy) and encrypted (new) formats, distinguishing by presence of the `iv:authTag:` prefix structure; (2) run a background migration script that encrypts every existing plaintext `mfaSecret` in place; (3) once the migration is confirmed 100% complete, ship a follow-up (or feature-flagged) change that removes the plaintext-read fallback. Do not skip step (1) — a big-bang cutover risks TOTP verification failures for any user enrolled between deploy and migration-completion.
    - **Backward-compatibility concerns:** See migration requirements — the dual-read-format transition period is the primary compatibility risk and must be handled explicitly, not assumed away.
    - **Rollout order:** Should ship as close to SEC-001/SEC-006 as operationally possible given its RELEASE_BLOCKER status, but its migration complexity means it may reasonably take longer to fully complete (through step 3) than the other three Phase 0 tickets, which are single-deploy fixes.
    - **Tests required:** Unit test for the encryption round-trip; a migration-correctness test confirming existing (pre-migration) users can still complete MFA verification during the dual-format window; a regression test post-cutover confirming `User.mfaSecret` never contains a plain base32 value usable directly by a TOTP generator.
    - **Observability required:** Migration-progress metric (percentage of `mfaSecret` rows migrated) visible during rollout; alert if any TOTP verification failure spikes during the migration window (would indicate a bug in the dual-read logic).
    - **Rollback plan:** The dual-read-format code (step 1) is safe to roll back at any point before step 3 ships, since it still supports plaintext values. Once step 3 (removing the plaintext fallback) ships, rollback requires re-deploying the dual-read code, not reverting the encrypted data itself (which remains valid and encrypted either way).
    - **Dependencies on other tickets:** None, but shares the `encryptionService` dependency conceptually with SEC-018 (webhook secrets) — consider sequencing them close together since they exercise the same underlying utility and migration pattern, making it efficient to build the migration tooling once and reuse the approach.
    - **Acceptance criteria:** No plaintext TOTP secret exists in the database post-migration; existing users experience zero MFA-verification disruption during the transition.
    - **Definition of done:** Dual-read code deployed; migration script run and verified complete in production; plaintext fallback removed; all tests passing; schema comment corrected.

    ### SEC-018 — `HIGH_PRIORITY`
    - **Status: ⚠️ PARTIALLY IMPLEMENTED — step 1 (dual-read code) deployed and step 2 (backfill script) run against this environment, step 3 (removing the fallback) still deliberately not done (2026-07-20).** Identical shape to SEC-017. `packWebhookSecret`/`unpackWebhookSecret` added to `webhooks.service.ts`, wired into `webhooks.controller.ts::createSubscription` (encrypt before persist, raw secret still returned once in the response) and `webhooks.service.ts::deliverEventForClient` (decrypt transiently before HMAC signing); dual-read fallback in place; schema comment corrected. The backfill script `packages/server/scripts/migrate-webhook-secrets.ts` was run against the local dev database: zero `WebhookSubscription` rows exist at all (no webhook has ever been created in this environment), so — same limitation as SEC-017 — this confirms the script runs correctly against a real database but does not exercise its encrypt-and-write path; that's covered separately by `webhook-secret-encryption.test.ts` (7/7). Unlike SEC-017's script, this one exited cleanly on its own without needing a fix (its import chain doesn't pull in the Redis client). Tests: `webhook-secret-encryption.test.ts` (7) + `webhook-create-secret-encrypted.test.ts` (1) = 8/8 passing, full suite now 292/292. Step 3 remains correctly not done for the same reason as SEC-017 — this environment has no legacy row to prove the migration against. Do not treat this finding as closed — see `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` Finding CRYPTO-04's status note.
    - **Related findings:** CRYPTO-04 (HIGH)
    - **Title:** Encrypt `WebhookSubscription.secret` at rest
    - **Security objective:** Prevent a database-read compromise from directly yielding usable webhook-signing secrets for every developer's integration.
    - **Affected packages/files:** `packages/server/src/webhooks/webhooks.controller.ts` (secret generation), `webhooks.repository.ts` (persistence), `webhooks.service.ts` (signing — needs a decrypt step added at HMAC-computation time); a new data-migration script.
    - **Current vulnerable behavior:** `secret` is generated and stored as a plain `crypto.randomBytes(32).toString('hex')` value with no encryption.
    - **Required target behavior:** `secret` is encrypted at rest via the existing `encryptionService`, decrypted only transiently at signing time in `webhooks.service.ts`.
    - **Implementation boundaries:** Identical pattern to SEC-017 — reuse `encryptionService`, do not build a new mechanism.
    - **API or schema changes:** Same as SEC-017 — stored format changes, requiring the same dual-read migration strategy.
    - **Migration requirements:** Same dual-read-format migration pattern as SEC-017: deploy dual-read code, run a background migration to encrypt existing secrets in place, confirm completion, then remove the plaintext fallback. Webhook signing must continue to function correctly throughout the transition (a webhook whose secret hasn't been decrypted correctly would produce an invalid signature, breaking the receiver's verification — treat this as equally sensitive as the MFA migration in SEC-017).
    - **Backward-compatibility concerns:** Same class of risk as SEC-017 — the dual-read window must be handled explicitly.
    - **Rollout order:** Recommend sequencing shortly after or alongside SEC-017 to reuse the migration tooling/pattern built there.
    - **Tests required:** Encryption round-trip unit test; migration-correctness test confirming webhook delivery signatures remain valid and receiver-verifiable throughout the migration window; regression test confirming no plaintext secret remains post-cutover.
    - **Observability required:** Migration-progress metric; alert on webhook-delivery signature-verification-failure reports from developers during the migration window (would indicate a decrypt-path bug).
    - **Rollback plan:** Same pattern as SEC-017 — dual-read code is safely revertible before the plaintext fallback is removed.
    - **Dependencies on other tickets:** None hard, but see SEC-017's note on shared migration tooling.
    - **Acceptance criteria:** No plaintext webhook secret exists in the database post-migration; zero webhook-delivery disruption during the transition.
    - **Definition of done:** Same completion bar as SEC-017, applied to `WebhookSubscription.secret`.

    ### SEC-019 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED, migration applied and seed script re-run (2026-07-20).** New `SigningKey.isRevoked`/`revokedAt` columns (kept deliberately separate from `isActive`/`activeUntil`/`expiresAt`, which still govern only routine rotation), checked by `findValidForVerification` independent of the natural expiry window. `keyService.revokeKey` rejects unknown/already-revoked keys and clears the key's specific Redis verification-cache entry so revocation takes effect immediately rather than waiting out the up-to-1-hour positive cache. New admin action `POST /internal-admin/signing-keys/:kid/revoke`, gated behind a new dedicated `authcore.signing_keys.revoke` permission (granted to `SUPER_ADMIN`/`SECURITY_ADMIN`, not `PLATFORM_ADMIN`), always logging a new `SIGNING_KEY_REVOKED` `AdminAuditLog` event. The schema migration was applied against the local dev database and both new columns confirmed present; `prisma/seed.ts` was re-run and the `authcore.signing_keys.revoke` permission confirmed present afterward (it did not exist before the re-run). Tests: `key-emergency-revocation.test.ts` (5) + `signing-key-revoke-route.test.ts` (2) = 7/7 passing, full suite now 292/292. See `OAUTH-OIDC-SECURITY-REVIEW.md` Finding OAUTH-09's status note and `SECURITY-CONTROL-MATRIX.md` ATOK-10/JWKS-07. This finding can be considered closed for this environment.
    - **Related findings:** OAUTH-09 (MEDIUM)
    - **Title:** Add an emergency hard-revocation path for a specific signing key
    - **Security objective:** Enable immediate invalidation of a specific compromised signing key, independent of the routine 10/20-day rotation grace period.
    - **Affected packages/files:** `packages/server/src/keys/key.repository.ts` (`findValidForVerification`), `key.service.ts`, and a new admin-facing endpoint/action under `internal-admin/`.
    - **Current vulnerable behavior:** `findValidForVerification` filters only on `expiresAt`, never `isActive` — a rotated-out key remains trusted for verification for the full grace period even after being marked inactive.
    - **Required target behavior:** A new `isRevoked` (or equivalent) flag, distinct from the routine `isActive`/`expiresAt` rotation fields, that `findValidForVerification` also checks — set only via a new, explicitly-audited emergency-revocation admin action, never by routine rotation.
    - **Implementation boundaries:** Do not conflate this with routine rotation's `isActive` flag — the whole point is that emergency revocation must be independently triggerable and immediately effective, whereas routine rotation intentionally preserves a grace period. Keep the two mechanisms clearly separate in code and naming.
    - **API or schema changes:** New boolean column on `SigningKey` (e.g. `isRevoked Boolean @default(false)`) — additive, low-risk schema change.
    - **Migration requirements:** Standard additive-column migration; no backfill needed (default `false` for all existing rows is correct).
    - **Backward-compatibility concerns:** None — purely additive capability.
    - **Rollout order:** Independent; moderate priority given it's a containment capability for a not-yet-occurred incident, not a fix for an active exploitation path.
    - **Tests required:** Simulate emergency revocation of an active `kid`; confirm tokens signed with it immediately fail verification, independent of `expiresAt`.
    - **Observability required:** This action MUST be logged to `AdminAuditLog` with high severity given its blast radius (immediately invalidates every outstanding token signed by that key) — build this logging in as part of the ticket, not as an afterthought.
    - **Rollback plan:** The schema addition is safe to leave in place even if the feature is disabled; the admin action itself should require confirmation given its irreversible, high-blast-radius nature (no "rollback" of already-rejected tokens is meaningful — this is a one-way door by design).
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** An admin can immediately and verifiably invalidate a specific signing key ahead of its natural rotation schedule.
    - **Definition of done:** Schema migration deployed; emergency-revocation action implemented and gated behind appropriate `AdminRole` permission; audit logging in place; test passing.

    ### SEC-020 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED.** `key.service.ts::getKeyForSigning`'s explicit-`kid` branch now verifies the resolved key's `oauthClientId` matches the requested client, rejecting a mismatch with the identical `404 key_not_found` used for an unknown `kid` (no distinct error that could leak cross-client key existence). Confirmed via repo-wide grep that `getKeyForSigning` has zero callers anywhere in the codebase today — implemented as defense-in-depth regardless, per the ticket. Tests: `get-key-for-signing-ownership.test.ts` (3/3 passing, full suite 133/133). No schema change, no data migration. See `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` Finding CRYPTO-08's status note and `SECURITY-CONTROL-MATRIX.md` CRYPTO-M18. This finding can be closed.
    - **Related findings:** CRYPTO-08 (LOW)
    - **Title:** Add `oauthClientId` ownership check to `findByKidWithDecryptedKey`/`getKeyForSigning`'s explicit-`kid` path
    - **Security objective:** Defense-in-depth — prevent a hypothetical future caller from retrieving a different client's decrypted private signing key via an explicit `kid` parameter.
    - **Affected packages/files:** `packages/server/src/keys/key.repository.ts` (`findByKidWithDecryptedKey`), `key.service.ts` (`getKeyForSigning`).
    - **Current vulnerable behavior:** The explicit-`kid` lookup path doesn't filter by `oauthClientId`, unlike the standard signing-key-selection path.
    - **Required target behavior:** `findByKidWithDecryptedKey` (or its caller) verifies the resolved key's `oauthClientId` matches the expected client before returning it, regardless of caller-trust assumptions.
    - **Implementation boundaries:** Small, additive defense-in-depth check; no redesign needed.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None expected — no legitimate caller should currently be passing a mismatched `kid`/`oauthClientId` pair.
    - **Rollout order:** Independent, low urgency (no confirmed exploitable caller was found during the audit).
    - **Tests required:** Call `getKeyForSigning(clientA_id, clientB_kid)` directly; assert rejection.
    - **Observability required:** None beyond standard logging.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** The explicit-`kid` lookup path cannot return a key belonging to a different client than requested.
    - **Definition of done:** Check added; test passing; deployed.

    ---

    ## 4. Account Recovery & Authentication Bypasses

    ### SEC-021 — `RELEASE_BLOCKER` — ✅ **IMPLEMENTED**
    - **Related findings:** API-01 (HIGH, Phase 0)
    - **Implementation status:** 21a fully implemented (`express.urlencoded` scoped to only `/oauth/token`/`/oauth/revoke`, confirmed as the sole legitimate consumers by tracing `packages/authcore-sdk`). 21b implemented in two layers: a server-side Origin/Referer verification middleware (`middleware/csrf-origin.middleware.ts`, OWASP's "Verifying Origin With Standard Headers" pattern), plus (2026-07-20) a genuine double-submit-cookie CSRF token mechanism (`middleware/csrf-token.middleware.ts`, `verifyCsrfToken`, mounted immediately after `verifyOrigin`) completing the ticket's "complete coverage" bar across all four frontends. Since the four frontends run on separate origins from the API, the token cookie can't be read via `document.cookie` cross-origin — the token is instead carried on an `x-csrf-token` response header (CORS `exposedHeaders`), unreadable by a foreign-origin attacker page since CORS never grants it a match, achieving the same "attacker can't learn the token" property double-submit-cookie normally gets from same-origin cookie readability. All four frontends capture the header and echo it back on mutating requests: `apps/accounts`/`apps/authcore-console`/`apps/admin` via their shared `use-api.ts` axios instance; `apps/oauth` (no shared instance, bare `axios` per page) via a new `lib/csrf.ts` registered globally from the root layout, plus a bootstrap `GET /health` call since this app has no auth-context that naturally primes the token before a user's first mutating action. 19/19 tests passing (`csrf-origin.test.ts` 8, `webhook-csrf.test.ts` 4, `csrf-token.test.ts` 7). `tsc --noEmit` clean across `packages/server` and all four frontend apps. See `docs/security/INFRASTRUCTURE-OPERATIONS-REVIEW.md`'s Finding API-01 for the full record — now marked fully remediated, pending only an actual production deploy.
    - **Title:** Add CSRF protection to state-changing, cookie-authenticated endpoints
    - **Security objective:** Prevent cross-site request forgery against any endpoint currently reachable via a bare HTML form (confirmed exploitable: webhook creation) or a JavaScript-driven request.
    - **Affected packages/files:** `packages/server/src/index.ts` (new CSRF middleware registration); every state-changing route currently gated only by cookie authentication (broad — see implementation boundaries for a phased approach); potentially all four frontend apps (`apps/accounts`, `apps/authcore-console`, `apps/oauth`, `apps/admin`) to attach the new token/header to mutating requests.
    - **Current vulnerable behavior:** No CSRF mechanism exists anywhere; `express.urlencoded` is mounted globally alongside `express.json()`, so plain HTML forms are accepted with no content-type barrier; `POST /clients/:id/webhooks` was confirmed as a concrete, zero-JavaScript exploitable instance during the audit-validation pass.
    - **Required target behavior:** State-changing requests require either a valid CSRF token (double-submit cookie or synchronizer token pattern) or a custom header that a plain HTML form cannot set, verified server-side before the request is processed.
    - **Implementation boundaries:** **Split into two independently-shippable sub-changes given the scope:** (21a) restrict `express.urlencoded`/non-JSON body parsing to only the specific routes that genuinely need it (closing the confirmed bare-HTML-form vector immediately, a small and fast change), and (21b) add a full CSRF-token mechanism for JS-driven cross-origin requests across all four frontends (larger, requires frontend coordination). Ship 21a first as the fastest meaningful risk reduction, then 21b for complete coverage.
    - **API or schema changes:** 21b requires all four frontends to attach a new token/header to every mutating request — a coordinated, non-trivial frontend change across the whole product surface.
    - **Migration requirements:** None to data.
    - **Backward-compatibility concerns:** 21a: confirm no legitimate route actually requires form-urlencoded/multipart bodies before restricting — audit every route's expected content-type first. 21b: any third-party integration making direct mutating API calls (rather than through the first-party frontends) would need to be updated to include the new CSRF defense mechanism, or such calls need to be identified as exempt (e.g. Bearer-token-authenticated API calls that don't rely on cookies are typically not CSRF-vulnerable and can reasonably be exempted from the token requirement, applying it only to cookie-authenticated requests).
    - **Rollout order:** 21a should ship as fast as possible given it's the confirmed, demonstrated exploit path (target: same release wave as SEC-006). 21b can follow as a coordinated multi-app release shortly after.
    - **Tests required:** Adversarial tests #8 and #9 from `SECURITY-TEST-PLAN.md`; the concrete webhook-creation CSRF reproduction from `AUDIT-VALIDATION.md` re-run and confirmed to fail post-fix.
    - **Observability required:** Log CSRF-check failures distinctly, with alerting on any spike (could indicate either active attack attempts or a frontend bug in token attachment during rollout).
    - **Rollback plan:** 21a: revert the content-type restriction if a legitimate route is found to need form data unexpectedly (fix forward by explicitly allowlisting that route instead of reverting broadly). 21b: CSRF-token enforcement can be feature-flagged for a staged rollout, allowing quick disable if frontend integration issues surface.
    - **Dependencies on other tickets:** None technically, but should be coordinated with SEC-006 given both target the same general class of unauthenticated/forgeable-request risk.
    - **Acceptance criteria:** The confirmed webhook-creation CSRF PoC fails; no state-changing, cookie-authenticated endpoint is reachable via a bare cross-site HTML form or an unauthorized cross-origin fetch.
    - **Definition of done:** 21a and 21b both deployed; all four frontends updated and verified; tests passing.

    ### SEC-022 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED.** `passwordValidator.validate(newPassword, [user.email, user.username ?? ""])` now called from both `changePassword` and `resetPassword` (`user.service.ts`), identical to `startSignup`'s existing call; `resetPassword` now fetches the full `User` row via `userRepository.findById` to build the context array (it previously only had `reset.userId` in scope). Validator internals (including the separate, already-tracked HIBP endpoint bug — Finding AUTH-02 / Ticket SEC-023) deliberately untouched, per the ticket's own scope boundary. Tests: `password-strength-change-reset.test.ts` (5/5 passing, full suite 138/138) — covers the ticket's required known-banned-pattern rejection for both flows, the strong-password happy path (HIBP network call mocked to fail closed, keeping the test independent of SEC-023), and a null-username edge case. No schema change, no data migration. See `AUTHENTICATION-SESSION-REVIEW.md` Finding AUTH-01's status note and `SECURITY-CONTROL-MATRIX.md` PWD-07. This finding can be closed.
    - **Related findings:** AUTH-01 (MEDIUM)
    - **Title:** Apply password-strength/breach screening to password change and reset, not just signup
    - **Security objective:** Prevent a weak or known-breached password from being set via change/reset flows, closing the gap relative to signup.
    - **Affected packages/files:** `packages/server/src/users/user.service.ts` (`changePassword`, `resetPassword`).
    - **Current vulnerable behavior:** `passwordValidator.validate` is called only from `startSignup`; neither `changePassword` nor `resetPassword` calls it before hashing the new password.
    - **Required target behavior:** Both functions call `passwordValidator.validate(newPassword, [user.email, user.username])` before proceeding, consistent with signup.
    - **Implementation boundaries:** Reuse the existing validator exactly as-is; do not change its internal logic as part of this ticket (see SEC-023 for the separate HIBP-endpoint bug fix).
    - **API or schema changes:** None. The change/reset endpoints' error responses gain a new possible rejection reason (weak/breached password) that callers should already be prepared to handle given signup already returns it.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** A user attempting to reset/change into a password that would have been rejected at signup will now be rejected here too — this is the intended behavior change.
    - **Rollout order:** Independent; straightforward.
    - **Tests required:** Attempt to change/reset a password to a known-banned-pattern value; confirm rejection.
    - **Observability required:** None beyond existing error-response logging.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None, though see SEC-023 for a closely related fix in the same validator chain.
    - **Acceptance criteria:** Weak/breached passwords are rejected by change and reset flows, not just signup.
    - **Definition of done:** Validator calls added; test passing; deployed.

    ### SEC-023 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED.** `checkPwned` (`password.service.ts`) now fetches `https://api.pwnedpasswords.com/range/${prefix}` instead of the previous nonexistent `https://pwnedpassword.com${prefix}` host — the k-anonymity request pattern itself was already correct, per the ticket's scope boundary. Both fail-open paths (non-2xx response, caught fetch exception) now `console.error` before returning `{isPwned:false}`, per the ticket's observability requirement, so a future regression is visible rather than silent. Tests: `hibp-endpoint.test.ts` (5/5 passing, full suite 143/143) — the ticket's required breach-detection scenario (mocked HIBP-shaped response, no live network/corpus dependency), URL-correctness assertion, and both fail-open-and-logged paths. Breach screening is now genuinely functional for the first time across signup, change, and reset (Ticket SEC-022) — a real, appropriate behavior change per the ticket's own backward-compatibility callout. No schema change, no data migration. See `AUTHENTICATION-SESSION-REVIEW.md` Finding AUTH-02's status note and `SECURITY-CONTROL-MATRIX.md` PWD-08. This finding can be closed.
    - **Related findings:** AUTH-02 (LOW)
    - **Title:** Fix the malformed HIBP breach-check endpoint URL
    - **Security objective:** Make the breach-screening feature actually functional instead of silently failing open on every call.
    - **Affected packages/files:** `packages/server/src/password/password.service.ts` (`checkPwned`).
    - **Current vulnerable behavior:** Fetches `https://pwnedpassword.com${prefix}` — an incorrect host/path; every call fails, is caught, and silently returns `{isPwned:false, count:0}`.
    - **Required target behavior:** Fetches the correct HIBP k-anonymity range API (`https://api.pwnedpasswords.com/range/{prefix}`), correctly reporting breach status.
    - **Implementation boundaries:** URL fix only; do not change the k-anonymity request pattern itself (already correctly structured, just pointed at the wrong host).
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Once fixed, this control will start actually rejecting breached passwords at signup (and, once SEC-022 ships, at change/reset) that were previously silently accepted — a real behavior change users may notice, appropriately.
    - **Rollout order:** Should ship alongside or immediately after SEC-022, since SEC-022 extends this validator's reach and this ticket fixes a latent bug within it — testing them together is efficient.
    - **Tests required:** Call `checkPwned` with a password known to appear in the HIBP corpus; confirm `isPwned:true`.
    - **Observability required:** Consider adding a log/alert on the fail-open catch path so a future regression (e.g. HIBP API changes/outage) is visible rather than silently degrading again.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None hard, but naturally pairs with SEC-022.
    - **Acceptance criteria:** `checkPwned` correctly identifies a known-breached password.
    - **Definition of done:** URL corrected; test passing; fail-open path now logs/alerts; deployed.

    ### SEC-024 — `HIGH_PRIORITY`
    - **Status: ✅ IMPLEMENTED, migration applied (2026-07-20).** `changePassword`/`resetPassword` (`user.service.ts`) both now call a new shared `revokeAllSecurityContext` helper, reusing the existing `sessionService.revokeAllUserSessions`/`tokenService.revokeAllUserTokens` primitives exactly as required (both changed to return their affected-row counts instead of `void`). Every session/token is revoked unconditionally, including the requester's own current one. New `logSecurityRevocationCascade` audit event (`SECURITY_REVOCATION_CASCADE`, new `AuditAction` enum value — shared with, and later reused by, Ticket SEC-051's consolidated revocation primitive) records exact counts. The migration adding this enum value was applied against the local dev database and confirmed present via direct query. Tests: `password-revocation-cascade.test.ts` (3/3) + updates to the sibling SEC-022 test file, full suite now 292/292 passing. See `AUTHENTICATION-SESSION-REVIEW.md` Finding AUTH-03's status note and `SECURITY-CONTROL-MATRIX.md` PWD-14/RESET-11. This finding can be considered closed for this environment.
    - **Related findings:** AUTH-03 (HIGH)
    - **Title:** Revoke sessions and refresh tokens on password change and reset
    - **Security objective:** Ensure a user's own remediation action (changing or resetting their password) actually terminates any attacker-held session/token.
    - **Affected packages/files:** `packages/server/src/users/user.service.ts` (`changePassword`, `resetPassword`); `packages/server/src/session/session.service.ts`; `packages/server/src/token/token.service.ts`.
    - **Current vulnerable behavior:** Neither function calls any session/token revocation logic.
    - **Required target behavior:** Both functions, on success, revoke all of the affected user's `UserSession` rows, `RefreshToken` rows, and blacklist outstanding `AccessToken`s — and, per the related SESSION-01 finding, the global `SsoSession` too (coordinate with SEC-041 if that ships separately, or include it here if sequencing makes more sense combined).
    - **Implementation boundaries:** Reuse whatever revocation primitives already exist in `token.service.ts` (`revokeAllUserTokens` and similar, confirmed to exist per the audit) rather than writing new revocation logic from scratch.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** A user's *other* active sessions/devices will now be logged out whenever they change or reset their password — this is standard, expected security behavior, but should be called out in release notes / user-facing copy ("for your security, other devices have been signed out") to avoid support confusion.
    - **Rollout order:** High priority; pairs naturally with SEC-042 (SsoSession revocation on logout) since both touch the same underlying revocation-completeness gap.
    - **Tests required:** Establish a session/refresh token, change or reset the password, then attempt to use the pre-existing session/refresh token; assert rejection.
    - **Observability required:** Audit log entry for the cascading revocation itself (how many sessions/tokens were revoked as a side effect), useful for support/debugging.
    - **Rollback plan:** Revert the revocation calls; safe, no destructive data change (revocation only sets `revokedAt`, doesn't delete rows).
    - **Dependencies on other tickets:** Should be coordinated with SEC-042 (SsoSession revocation) for a complete fix, though each can ship independently if needed.
    - **Acceptance criteria:** A pre-existing session/refresh token is rejected immediately after its owner changes or resets their password.
    - **Definition of done:** Revocation calls added to both functions; test passing; user-facing copy updated if applicable; deployed.

    ### SEC-025 — `HIGH_PRIORITY`
    - **Status: ⚠️ PARTIALLY IMPLEMENTED — device/IP-consistency signal migration applied and verified (2026-07-20); CAPTCHA deliberately still deferred per the ticket's own explicit decision.** New `User.failedLoginIps String[]` column tracks source IPs of failed attempts; `validateCredentials` requires 3× the attempts (15 vs. 5) before locking once 2+ distinct IPs are involved in the current failure run. `logAccountLocked` gained optional metadata (`pattern`/`distinctIpCount`/`failedAttempts`); two new `metricsService` counters (`accountLockoutsSingleSource`/`accountLockoutsDistributed`) give the same distinction as a live metric. The `failed_login_ips` column migration was applied against the local dev database and confirmed present via direct query. Tests: `lockout-ip-consistency.test.ts` (4/4 passing, full suite now 292/292). CAPTCHA (ticket option (a)) remains explicitly out of scope, per the ticket's own text resolving that decision in advance ("treat CAPTCHA as a separate follow-up ticket contingent on product sign-off") — no CAPTCHA follow-up ticket has been created yet, and this remains the one part of this ticket still genuinely open, not blocked on infrastructure. See `AUTHENTICATION-SESSION-REVIEW.md` Finding AUTH-05's status note and `SECURITY-CONTROL-MATRIX.md` PWD-15. Do not treat this finding as closed until the CAPTCHA decision is separately actioned (or explicitly declined by product).
    - **Related findings:** AUTH-05 (MEDIUM)
    - **Title:** Mitigate account-lockout as a targeted denial-of-service vector
    - **Security objective:** Prevent an attacker who knows only a victim's email from reliably locking that victim out of their own account indefinitely.
    - **Affected packages/files:** `packages/server/src/users/user.service.ts` (`validateCredentials`, `lockAccount`); `packages/server/src/users/user.repository.ts`.
    - **Current vulnerable behavior:** Lockout triggers after 5 failed attempts, keyed purely by account, with no independent throttle beyond the general IP-based rate limiter (10 req/60s) — an attacker can trivially stay under that limit while still reaching 5 attempts, or distribute across IPs entirely.
    - **Required target behavior:** At minimum one of: (a) a CAPTCHA/progressive-delay challenge inserted after 2-3 failed attempts, before the hard lockout at 5; (b) a device/IP-consistency signal factored into the lockout decision so a distributed attacker doesn't get the same leverage as the legitimate user's typical single device; (c) both.
    - **Implementation boundaries:** This ticket requires a product decision (CAPTCHA introduces a new third-party dependency and UX friction) — implement the device/IP-consistency signal (b) first as a code-only change with no new dependency, and treat CAPTCHA (a) as a separate follow-up ticket contingent on product sign-off.
    - **API or schema changes:** Login failure responses may need to carry additional state (e.g. a progressive-delay hint) — coordinate with frontend if UX changes are part of the fix.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Any change to lockout timing/thresholds should be tested against legitimate-user forgetful-password scenarios to avoid making the false-positive experience worse while fixing the abuse case.
    - **Rollout order:** High priority given the demonstrated DoS pattern, but the CAPTCHA sub-decision may extend timeline — ship the device/IP-consistency improvement first as an immediate partial mitigation.
    - **Tests required:** From a source with no prior relationship to a test account, submit repeated wrong passwords for that account's email from multiple simulated IPs; confirm the improved signal meaningfully raises the bar versus current behavior.
    - **Observability required:** Metric on lockout-trigger rate and distinguishing legitimate-user vs. suspected-attack patterns, to validate the fix's real-world effectiveness post-deploy.
    - **Rollback plan:** Revert to the prior lockout logic; low risk.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A distributed-IP attacker attempting to lock out a specific victim account faces a materially higher bar than 5 simple requests.
    - **Definition of done:** Device/IP-consistency signal implemented and tested; CAPTCHA decision made and either implemented or explicitly deferred with product sign-off; deployed.

    ### SEC-026 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED.** `validateCredentials`'s "user not found" branch (`user.service.ts`) now runs `bcrypt.compare` against a fixed, precomputed dummy hash (cost factor matching `SALT_ROUNDS`, never a real credential) before throwing — equalizing latency with the "wrong password" branch. Single, small addition, no broader login-flow refactor, no response-shape change. The separate, still-open `requestPasswordReset` timing tell (this document's item #18) was **not** touched — different function, out of this ticket's scope. Tests: `login-timing-side-channel.test.ts` (2/2 passing, full suite 152/152) — a genuine statistical timing measurement over real unmocked bcrypt operations, explicitly flagged in the test file's own header as using a different methodology than the rest of this repo's suite, per the ticket's own note. No schema change, no data migration. See `AUTHENTICATION-SESSION-REVIEW.md` Finding AUTH-06's status note and `SECURITY-CONTROL-MATRIX.md` PWD-05. This finding can be closed.
    - **Related findings:** AUTH-06 (LOW)
    - **Title:** Close the login timing side-channel between "user not found" and "wrong password"
    - **Security objective:** Prevent email-existence enumeration via response-timing analysis.
    - **Affected packages/files:** `packages/server/src/users/user.service.ts` (`validateCredentials`).
    - **Current vulnerable behavior:** The not-found branch returns immediately without a `bcrypt.compare` call; the wrong-password branch runs a real comparison, creating a measurable latency difference.
    - **Required target behavior:** Both branches incur comparable latency, e.g. via a dummy `bcrypt.compare` against a fixed placeholder hash on the not-found path.
    - **Implementation boundaries:** Single, small addition; no broader refactor of the login flow.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None (adds latency uniformly, doesn't change any response content).
    - **Rollout order:** Low urgency, independent.
    - **Tests required:** Statistical timing-measurement test comparing response latency for "known non-existent email" vs. "known email, wrong password" over many trials; confirm the gap narrows post-fix. (Note: this requires a different test methodology than the repo's other functional tests — flag this explicitly when building test infrastructure.)
    - **Observability required:** None.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Response-timing difference between the two failure branches is not statistically distinguishable at a practical measurement precision.
    - **Definition of done:** Dummy-hash comparison added; timing test passing; deployed.

    ### SEC-027 — `STANDARD_HARDENING`
    - **Status: ✅ IMPLEMENTED.** `GET /verify-email` and `POST /me/send-verification` (`users.routes.ts`) both now carry `"sensitive"`-tier rate limiting (`rateLimitByIp`/`rateLimitByUser` respectively), matching this file's existing pattern for its other token-consuming/email-sending routes — mechanical middleware addition only, no new tier. Tests: `email-verification-rate-limit.test.ts` (4/4 passing, full suite 156/156) — exercises the real route wiring, confirming both a within-limit pass-through and a rejected-request 429. No schema change, no data migration. See `AUTHENTICATION-SESSION-REVIEW.md` Finding EMAIL-01's status note and `SECURITY-CONTROL-MATRIX.md` EMAILV-05. This finding can be closed.
    - **Related findings:** EMAIL-01 (LOW)
    - **Title:** Add rate limiting to `/verify-email` and `/me/send-verification`
    - **Security objective:** Prevent unbounded verification-email resend volume and align these routes with the rest of the file's rate-limiting pattern.
    - **Affected packages/files:** `packages/server/src/users/users.routes.ts`.
    - **Current vulnerable behavior:** Neither route carries any `rateLimitByIp`/`rateLimitByUser` middleware.
    - **Required target behavior:** Both routes carry an appropriate tier (recommend `sensitive` for `/me/send-verification` given it's authenticated and triggers external email sends; `auth` or `sensitive` for the public `/verify-email` given its token isn't brute-forceable but the route should still follow the file's established pattern).
    - **Implementation boundaries:** Mechanical addition of existing middleware; no new rate-limit tier needed.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None expected at reasonable tier thresholds.
    - **Rollout order:** Trivial, low urgency.
    - **Tests required:** Call each route in a tight loop; confirm throttling activates.
    - **Observability required:** Rate-limit-exceeded events already flow through the existing `logRateLimitExceeded` audit path.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Both routes reject excessive request volume.
    - **Definition of done:** Middleware added; test passing; deployed.

    ### SEC-028 — `HIGH_PRIORITY`
    - **Related findings:** MFA-02 (MEDIUM)
    - **Title:** Prevent TOTP same-timestep replay
    - **Security objective:** Ensure a captured valid TOTP code cannot be reused within its acceptance window.
    - **Affected packages/files:** `packages/server/src/users/mfa.service.ts` (`verifyTotp` and all three call sites: enable, disable, login-verify).
    - **Current vulnerable behavior:** `verifyTotp` is a stateless call to `speakeasy.totp.verify` with no tracking of previously-consumed timesteps.
    - **Required target behavior:** The last successfully-verified timestep (or a short-TTL used-code cache) is tracked per user, and an exact-repeat code within the same window is rejected.
    - **Implementation boundaries:** Recommend a Redis-backed short-TTL "used code" cache keyed by `userId` (or `userId:timestep`) given Redis is already used pervasively for similar ephemeral state elsewhere in the codebase — avoid adding a new persistent DB column for this if Redis is an acceptable store (confirm with the team given Redis-outage fail-mode implications already documented elsewhere in this audit).
    - **API or schema changes:** None if Redis-backed.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None — legitimate single-use verification is unaffected; only exact-repeat submissions change behavior.
    - **Rollout order:** Independent; pairs naturally with SEC-029 (MFA backup-code atomicity) as both are MFA-verification hardening.
    - **Tests required:** Successfully verify a TOTP code, then immediately resubmit the identical code; assert rejection on the second attempt.
    - **Observability required:** Log same-timestep-replay rejections distinctly — a spike could indicate an active credential-interception attempt.
    - **Rollback plan:** Revert the tracking logic; safe.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A valid TOTP code cannot be successfully verified twice within its acceptance window.
    - **Definition of done:** Tracking implemented; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented exactly as scoped: a Redis-backed short-TTL
    (90s, matching the ±1-step acceptance window) used-code cache in `mfa.service.ts`, keyed
    `mfa:used-totp:${userId}:${totpCode}`, checked via an atomic `SET key value NX EX ttl`
    immediately after `speakeasy.totp.verify()` succeeds, at all three call sites (`enableMfa`,
    `disableMfa`, `verifyTotp`). No schema/migration changes, as anticipated. Replay rejections
    are logged distinctly via `console.warn("[totp-replay-rejected] ...")`; a Redis error during
    the check is logged separately via `console.error("[totp-replay-check-failed] ...")` and
    fails open (verification is still governed by the underlying TOTP secret check) — this
    fail-mode was an explicit product decision confirmed with the user, deliberately the
    opposite default from `rate-limit.middleware.ts`'s fail-closed choice (Finding RESIL-01),
    since MFA availability should not hinge on this secondary defense-in-depth layer. Test:
    `packages/server/src/users/__tests__/totp-replay-prevention.test.ts` (5/5 passing, includes
    the ticket's own required test plus fail-open coverage). Full suite: 34 files / 161 tests
    passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding MFA-02, checklist item, TOTP-05-equivalent row),
    `SECURITY-CONTROL-MATRIX.md` (TOTP-05). No unresolved risk or pending operational work — this
    finding can be considered fully closed.

    ### SEC-029 — `HIGH_PRIORITY`
    - **Related findings:** MFA-03 (MEDIUM, part of the recurring TOCTOU defect class alongside SEC-007 and SEC-030-adjacent password-reset fix already covered under SEC-024's family — noted here as its own independently reviewable fix per resource type)
    - **Title:** Make MFA backup-code consumption atomic
    - **Security objective:** Eliminate the read-then-write race allowing a single recovery code to authenticate twice under concurrent submission.
    - **Affected packages/files:** `packages/server/src/users/mfa.service.ts` (`verifyBackupCode`).
    - **Current vulnerable behavior:** Fetches all unused codes, `bcrypt.compare`s in a loop, then performs a separate, unconditional `update({ data: { used: true } })`.
    - **Required target behavior:** Same atomic-consumption pattern as SEC-007: a conditional `updateMany({ where: { id, used: false }, data: { used: true } })` checked for affected-row count, applied after the `bcrypt.compare` match is found.
    - **Implementation boundaries:** Mirror SEC-007's approach exactly for consistency across the codebase's now-three instances of this defect class (authorization codes, password-reset tokens, MFA backup codes) — consider extracting a small shared "atomic single-use credential consumption" utility if the team judges the duplication costly enough to warrant it, but this is not required for correctness.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None.
    - **Rollout order:** Independent; natural release-mate with SEC-007 and the AUTH-04 fix (tracked under SEC-024's password-reset-token family — see note below) given the shared implementation pattern.
    - **Tests required:** Fire two concurrent backup-code-verification requests with the same valid code; assert exactly one succeeds.
    - **Observability required:** None beyond standard logging.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None hard; recommend implementing alongside SEC-007 for shared-pattern efficiency.
    - **Acceptance criteria:** A single recovery code cannot authenticate twice under concurrent submission.
    - **Definition of done:** Atomic consumption implemented; concurrent-request test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented exactly as scoped: `verifyBackupCode`'s
    match-and-consume write is now `prisma.mfaBackupCode.updateMany({ where: { id: stored.id,
    used: false }, data: { used: true } })`, with `result.count === 0` treated as "no match" (a
    concurrent request already consumed this code) — the identical pattern used by SEC-007
    (authorization codes) and SEC-024's family (password-reset tokens), the codebase's now-fully-
    closed third instance of this TOCTOU class. No shared utility was extracted, per the ticket's
    own "not required for correctness" note — the duplication across three call sites was judged
    not worth the abstraction. No API/schema changes, no migration. Test:
    `packages/server/src/users/__tests__/backup-code-atomic-consumption.test.ts` (4/4 passing),
    including the ticket's own required concurrent-request test. Full suite: 35 files / 165 tests
    passing; `tsc --noEmit` clean; build succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md`
    (Finding MFA-03), `SECURITY-CONTROL-MATRIX.md` (TOTP-09). No unresolved risk or pending
    operational work — this finding can be considered fully closed.

    ### SEC-030 — `HIGH_PRIORITY`
    - **Related findings:** AUTH-04 (MEDIUM) — the third instance of the recurring TOCTOU defect class
    - **Title:** Make password-reset token consumption atomic
    - **Security objective:** Eliminate the read-then-write race allowing a single password-reset token to be redeemed twice under concurrent requests.
    - **Affected packages/files:** `packages/server/src/users/user.service.ts` (`resetPassword`).
    - **Current vulnerable behavior:** Reads the `PasswordReset` row, checks `used`, then performs separate `Promise.all` update calls with no conditional guard tying the write to the still-unused state observed at read time.
    - **Required target behavior:** Same atomic-consumption pattern as SEC-007/SEC-029.
    - **Implementation boundaries:** Mirror SEC-007's approach exactly.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None.
    - **Rollout order:** Independent; natural release-mate with SEC-007 and SEC-029.
    - **Tests required:** Fire two concurrent `POST /reset-password` requests with the same valid token; assert exactly one succeeds.
    - **Observability required:** None beyond standard logging.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None hard; recommend implementing alongside SEC-007 and SEC-029.
    - **Acceptance criteria:** A single password-reset token cannot be redeemed twice under concurrent requests.
    - **Definition of done:** Atomic consumption implemented; concurrent-request test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented exactly as scoped: `resetPassword`'s used-flip is
    now `prisma.passwordReset.updateMany({ where: { tokenHash, used: false }, data: { used: true }
    })`, with `consumed.count === 0` treated as `invalid_token` — and, unlike the original
    `Promise.all`, the password hash write only happens after this atomic check confirms the
    request is the sole winner, so a losing concurrent request no longer even writes a password.
    Same pattern as SEC-007 and SEC-029, the codebase's third and final instance of this TOCTOU
    class, now fully closed. No API/schema changes, no migration. Test:
    `packages/server/src/users/__tests__/password-reset-token-atomic-consumption.test.ts` (3/3
    passing), including the ticket's own required concurrent-request test. Two pre-existing test
    files (`password-strength-change-reset.test.ts` / SEC-022, `password-revocation-cascade.test.ts`
    / SEC-024) were updated to mock the new `passwordReset.updateMany` call. Full suite: 36 files /
    168 tests passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding AUTH-04, checklist item 16), `SECURITY-CONTROL-MATRIX.md`
    (RESET-04). No unresolved risk or pending operational work — this finding can be considered
    fully closed.

    ### SEC-031 — `STANDARD_HARDENING`
    - **Related findings:** MFA-04 (LOW)
    - **Title:** Block removal of the final MFA method when an Application's policy requires it
    - **Security objective:** Enforce required-MFA policy proactively at disable-time rather than reactively at next login.
    - **Affected packages/files:** `packages/server/src/users/mfa.service.ts` (`disableMfa`); `packages/server/src/security/security-policy.service.ts` (read-only consultation).
    - **Current vulnerable behavior:** `disableMfa` never consults any Application's `mfaPolicy` before permitting removal.
    - **Required target behavior:** `disableMfa` checks whether the user has any active OAuth relationship with an Application requiring MFA and blocks removal (or requires an alternative compliant method first) if so.
    - **Implementation boundaries:** Read-only consultation of the existing policy service; do not change the policy-evaluation logic itself.
    - **API or schema changes:** `disableMfa`'s error response gains a new possible rejection reason.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** A user who previously could disable MFA despite a required policy (relying on the next-login re-prompt) will now be blocked outright — arguably a UX improvement (fails clearly, not confusingly later), but worth a release note.
    - **Rollout order:** Low urgency, independent.
    - **Tests required:** Enable MFA, establish a relationship with an Application configured `mfaPolicy: REQUIRED`, attempt to disable MFA; assert rejection.
    - **Observability required:** None beyond standard error logging.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A user cannot disable their only MFA method while subject to a required-MFA policy.
    - **Definition of done:** Check added; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented as scoped: a new, purely additive
    `securityPolicyService.hasActiveRequiredMfaDependency(userId)` export (`evaluate()`'s existing
    logic untouched) checks for an active, unexpired `UserConsent` tied to an Application with
    `mfaEnabled: true` and `mfaPolicy: "REQUIRED"`, short-circuiting to false if the user already
    has a passkey (an accepted alternative, mirroring `evaluate()`'s own `passkeySatisfiesMfa`
    rule). `mfa.service.ts`'s `disableMfa` consults it only after the existing TOTP-possession and
    replay checks succeed, rejecting with `409 mfa_required_by_policy` — a new rejection reason
    added on top of the existing possession requirement, per the ticket's own note on the API
    change. No schema/migration changes. Tests:
    `packages/server/src/oauth/services/__tests__/security-policy-mfa-dependency.test.ts` (3/3) and
    `packages/server/src/users/__tests__/mfa-disable-policy-gate.test.ts` (5/5), including the
    ticket's own required test. Two pre-existing test files
    (`mfa-secret-encryption.test.ts`/SEC-017, `totp-replay-prevention.test.ts`/SEC-028) were
    updated to mock the new `passkeyRepository`/`prisma.userConsent` dependencies. Full suite:
    38 files / 176 tests passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding MFA-04, checklist item 14),
    `SECURITY-CONTROL-MATRIX.md` (TOTP-12). No unresolved risk or pending operational work — this
    finding can be considered fully closed.

    ### SEC-032 — `STANDARD_HARDENING`
    - **Related findings:** MFA-06 (LOW)
    - **Title:** Add rate limiting to MFA setup, enable, and backup-verify endpoints
    - **Security objective:** Bound TOTP/backup-code guessing attempts on these three currently-unthrottled routes.
    - **Affected packages/files:** `packages/server/src/users/users.routes.ts`.
    - **Current vulnerable behavior:** `/me/mfa/setup`, `/me/mfa/enable`, `/me/mfa/verify-backup` carry no rate-limit middleware, unlike the closely related `/verify-mfa` and `/me/mfa/disable`.
    - **Required target behavior:** All three routes carry the `sensitive` tier (or equivalent), consistent with the file's established pattern.
    - **Implementation boundaries:** Mechanical middleware addition.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None expected.
    - **Rollout order:** Trivial, low urgency, good candidate to bundle with SEC-027.
    - **Tests required:** Attempt repeated rapid submissions against each route; confirm throttling.
    - **Observability required:** Existing rate-limit audit logging covers this automatically.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** All three routes reject excessive request volume.
    - **Definition of done:** Middleware added; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented exactly as scoped: `rateLimitByUser("sensitive")`
    added to `/me/mfa/setup`, `/me/mfa/enable`, and `/me/mfa/verify-backup` in
    `packages/server/src/users/users.routes.ts`, matching the tier already used for
    `/me/mfa/disable`. Mechanical middleware addition, no controller/service changes. Test:
    `packages/server/src/users/__tests__/mfa-routes-rate-limit.test.ts` (6/6 passing) — for each
    route, confirms both a within-limit request reaching the controller and a limiter-rejected
    request returning 429 without the controller being invoked. Full suite: 39 files / 182 tests
    passing; `tsc --noEmit` clean; build succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md`
    (Finding MFA-06, checklist item 8), `SECURITY-CONTROL-MATRIX.md` (TOTP-06). No unresolved risk
    or pending operational work — this finding can be considered fully closed.

    ### SEC-033 — `HIGH_PRIORITY`
    - **Related findings:** PASSKEY-01 (MEDIUM)
    - **Title:** Set `userVerification: "required"` for passkey registration and authentication
    - **Security objective:** Ensure passkey login, which is explicitly treated as a full MFA-equivalent bypass, actually requires biometric/PIN verification, not merely authenticator presence.
    - **Affected packages/files:** `packages/server/src/passkeys/passkey.service.ts` (`generateRegistrationOptions`, `generateAuthenticationOptions`).
    - **Current vulnerable behavior:** Both call sites set `userVerification: "preferred"`.
    - **Required target behavior:** Both set `userVerification: "required"`.
    - **Implementation boundaries:** Single-value configuration change; no ceremony-handling logic changes needed since `@simplewebauthn/server` already enforces whatever policy is requested.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Any authenticator/browser combination that cannot satisfy `"required"` user verification will now fail passkey ceremonies that previously succeeded under `"preferred"` — this is a real compatibility risk for a small subset of older or unusual authenticators; recommend a brief compatibility-monitoring period post-deploy.
    - **Rollout order:** High priority given it directly affects an MFA-equivalent security guarantee, but should ship with monitoring given the compatibility risk noted above.
    - **Tests required:** Attempt a passkey ceremony with an authenticator/configuration that only satisfies user presence, not verification; confirm rejection post-fix.
    - **Observability required:** Monitor passkey ceremony failure rate closely for a period after deploy to catch any unexpected authenticator-compatibility fallout.
    - **Rollback plan:** Revert to `"preferred"` if compatibility issues prove significant; safe, immediate.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A passkey ceremony that only satisfies user presence (not verification) is rejected.
    - **Definition of done:** Configuration changed; test passing; compatibility-monitoring period completed with no unacceptable regression; deployed.
    - **Status: PARTIALLY IMPLEMENTED — CODE COMPLETE, MONITORING PENDING (2026-07-19).**
    Implemented exactly as scoped: both `authenticatorSelection.userVerification` (registration)
    and the top-level `userVerification` (authentication) in
    `packages/server/src/passkeys/passkey.service.ts` changed from `"preferred"` to `"required"`.
    Pure single-value configuration change, no ceremony-handling logic touched. Notably, while
    building the required test, reading `@simplewebauthn/server` v13.3.2's own source showed
    `verifyRegistrationResponse`/`verifyAuthenticationResponse` already default
    `requireUserVerification` to `true`, and neither of AuthCore's calls override it — so the
    server was already rejecting any ceremony lacking the UV flag regardless of this setting; the
    actual gap closed here is the client-side advisory hint, which now makes the browser/
    authenticator proactively refuse to proceed without verification rather than relying on
    device-default behavior. This doesn't change what the fix required, just adds honest context
    on what was/wasn't already enforced. Test:
    `packages/server/src/passkeys/__tests__/passkey-user-verification.test.ts` (4/4 passing),
    including the ticket's own required test (a ceremony satisfying only presence is rejected).
    Full suite: 40 files / 186 tests passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding PASSKEY-01, checklist item 9),
    `SECURITY-CONTROL-MATRIX.md` (PKEY-10). **Not fully closed:** the ticket's own definition of
    done requires a compatibility-monitoring period post-deploy (authenticators/browsers that
    cannot satisfy `"required"` will now fail ceremonies that previously succeeded) — that
    operational monitoring has not occurred and is outside this session's scope.

    ### SEC-034 — `STANDARD_HARDENING`
    - **Related findings:** PASSKEY-02 (LOW)
    - **Title:** Invalidate the passkey registration challenge on failed verification, not only on success
    - **Security objective:** Enforce strict single-use semantics for WebAuthn challenges regardless of ceremony outcome.
    - **Affected packages/files:** `packages/server/src/passkeys/passkey.service.ts` (`verifyRegistration`).
    - **Current vulnerable behavior:** The Redis challenge deletion (`redis.del`) occurs only after a successful `verifyRegistrationResponse` call, not in a `finally` block — a thrown verification error leaves the challenge live and retryable until its TTL expires.
    - **Required target behavior:** The challenge is deleted regardless of verification outcome, mirroring the already-correct pattern used in the login path (`verifyLogin`).
    - **Implementation boundaries:** Move the deletion into a `finally` block (or delete immediately upon retrieval, matching the login path exactly).
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None — this only affects the failed-attempt retry window, which no legitimate flow depends on.
    - **Rollout order:** Trivial, low urgency.
    - **Tests required:** Trigger a failed registration-verification attempt, then confirm the same challenge cannot be reused for a second attempt.
    - **Observability required:** None.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** A failed registration attempt invalidates its challenge immediately.
    - **Definition of done:** `finally` block (or equivalent) added; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented via the ticket's own suggested alternative:
    `redis.del` moved to run immediately upon retrieval, before `verifyRegistrationResponse` is
    called — mirroring `verifyLogin`'s already-correct pattern exactly, rather than wrapping the
    existing call order in a `finally` block. Behaviorally equivalent to the `finally` approach
    (the challenge is now gone regardless of outcome) and keeps registration structurally
    consistent with login. Test:
    `packages/server/src/passkeys/__tests__/passkey-registration-challenge-single-use.test.ts`
    (3/3 passing, against a real in-memory Redis simulation), including the ticket's own required
    test (a failed verification invalidates the challenge; a second attempt is rejected), plus a
    thrown-error case and a happy-path regression check. Full suite: 41 files / 189 tests passing;
    `tsc --noEmit` clean; build succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md` (Finding
    PASSKEY-02, checklist item 6), `SECURITY-CONTROL-MATRIX.md` (PKEY-07). No unresolved risk or
    pending operational work — this finding can be considered fully closed.

    ### SEC-035 — `HIGH_PRIORITY`
    - **Related findings:** PASSKEY-03 (MEDIUM)
    - **Title:** Require step-up reauthentication for passkey removal
    - **Security objective:** Prevent an attacker with a stolen (but not otherwise-compromised) session from stripping a victim's passkey-based authentication.
    - **Affected packages/files:** `packages/server/src/passkeys/passkey.controller.ts` (`remove`).
    - **Current vulnerable behavior:** Removal is gated only by `authenticate` + rate limiting, unlike registration, which additionally requires `securityVerificationService.consumeVerification`.
    - **Required target behavior:** Removal requires the same step-up verification as registration.
    - **Implementation boundaries:** Reuse the existing `securityVerificationService.consumeVerification(userId, "passkey_remove")` pattern exactly as used for registration (with an appropriately distinct action-name argument).
    - **API or schema changes:** The removal endpoint now requires a prior step-up-verification call, same UX pattern as registration — frontend (`apps/accounts`, `apps/authcore-console`) must be updated to trigger this flow before allowing removal.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** Frontend coordination required — removal will start failing with a `403 verification_required` for any client not yet updated to complete the step-up flow first.
    - **Rollout order:** High priority; requires frontend coordination, so sequence the backend change to ship no earlier than frontend readiness (or feature-flag it).
    - **Tests required:** With a valid session but without completing the email-OTP step-up, attempt to remove a passkey; assert rejection.
    - **Observability required:** None beyond standard logging.
    - **Rollback plan:** Feature-flag the requirement if frontend rollout lags; safe to disable independently of the backend capability existing.
    - **Dependencies on other tickets:** Frontend coordination is a soft dependency, not a ticket in this backlog (frontend work tracked separately).
    - **Acceptance criteria:** Passkey removal cannot succeed without completing the step-up verification.
    - **Definition of done:** Backend check added; frontend updated and coordinated; test passing; deployed.
    - **Status: PARTIALLY IMPLEMENTED — BACKEND COMPLETE, FRONTEND COORDINATION PENDING
    (2026-07-19).** Backend implemented exactly as scoped: `passkeyController.remove` now calls
    `securityVerificationService.consumeVerification(userId, "passkey_remove")` before the
    ownership check/delete, reusing the exact pattern already used for registration. A new
    `"passkey_remove"` action was added to `SecurityAction` (`security-verification.service.ts`),
    its `ACTION_LABELS`, and the `actionSchema` zod enum (`security-verification.controller.ts`) —
    the existing `/me/security-verification/request` and `/confirm` endpoints work for it with no
    further backend changes. Test:
    `packages/server/src/passkeys/__tests__/passkey-remove-step-up.test.ts` (4/4 passing) against
    the real route, including the ticket's own required test. Full suite: 42 files / 193 tests
    passing; `tsc --noEmit` clean; build succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md`
    (Finding PASSKEY-03, checklist item 19), `SECURITY-CONTROL-MATRIX.md` (PKEY-20).

    **Update (2026-07-20): frontend coordination complete.**
    `apps/accounts/src/components/dashboard/settings/security-tab.tsx` and
    `apps/authcore-console/src/components/console-settings-modal.tsx` both now trigger
    `/me/security-verification/request` + `/confirm` with `action: "passkey_remove"` before calling
    delete, mirroring each app's existing `passkey_register` step-up UX exactly (an inline OTP-entry
    panel on remove-button click, replacing the passkey list). `tsc --noEmit` clean on both apps;
    the backend test (`passkey-remove-step-up.test.ts`, 4/4) still passes unaffected. This finding
    can now be considered fully closed pending only an actual coordinated production deploy of
    backend + both frontends together — no remaining implementation gap.

    ### SEC-036 — `OPERATIONAL`
    - **Related findings:** PASSKEY-04 (INFORMATIONAL)
    - **Title:** Explicitly declare the supported WebAuthn algorithm allowlist
    - **Security objective:** Make the accepted passkey algorithm set an auditable, intentional code-level choice rather than an inherited library default.
    - **Affected packages/files:** `packages/server/src/passkeys/passkey.service.ts` (`generateRegistrationOptions` call).
    - **Current vulnerable behavior:** No `supportedAlgorithmIDs` parameter is passed; the code relies entirely on `@simplewebauthn/server`'s library default.
    - **Required target behavior:** `supportedAlgorithmIDs` is explicitly declared in code (matching the library's current sensible defaults, e.g. ES256/EdDSA/RS256, unless the team decides otherwise).
    - **Implementation boundaries:** Single parameter addition; no behavior change intended (the goal is explicitness, not a policy change).
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None if the declared list matches the current library default exactly.
    - **Rollout order:** Trivial, no urgency.
    - **Tests required:** None required beyond confirming existing passkey registration still succeeds post-change.
    - **Observability required:** None.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** The accepted algorithm set is explicit in code.
    - **Definition of done:** Parameter added; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented exactly as scoped: `supportedAlgorithmIDs: [-8,
    -7, -257]` (EdDSA, ES256, RS256) added to the `generateRegistrationOptions` call in
    `packages/server/src/passkeys/passkey.service.ts`, matching `@simplewebauthn/server`'s own
    current default exactly (confirmed by reading `defaultSupportedAlgorithmIDs` in the installed
    v13.3.2 source) — pure code-explicitness change, no behavior change. Test:
    `packages/server/src/passkeys/__tests__/passkey-algorithm-allowlist.test.ts` (1/1 passing,
    beyond what the ticket itself required). Full suite: 43 files / 194 tests passing; `tsc
    --noEmit` clean; build succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md` (Finding
    PASSKEY-04, checklist item 13), `SECURITY-CONTROL-MATRIX.md` (PKEY-14). No unresolved risk or
    pending operational work — this finding can be considered fully closed.

    ### SEC-037 — `OPERATIONAL`
    - **Related findings:** PASSKEY-05 (INFORMATIONAL)
    - **Title:** Add audit logging to the failed passkey-registration path
    - **Security objective:** Close the asymmetry where failed logins are audit-logged but failed registrations are not.
    - **Affected packages/files:** `packages/server/src/passkeys/passkey.controller.ts` (`registerVerify`).
    - **Current vulnerable behavior:** Only successful registration is logged (`logPasskeyRegistered`); a thrown verification error propagates via `next(err)` with no corresponding audit call.
    - **Required target behavior:** A `catch` block logs a failed-registration audit event, mirroring the login path's `logPasskeyFailed` pattern.
    - **Implementation boundaries:** Mirror the existing login-failure logging pattern exactly.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None.
    - **Rollout order:** Trivial, no urgency, good bundling candidate with other small hygiene tickets (SEC-016, SEC-036).
    - **Tests required:** Trigger a failed passkey registration; confirm an audit event is recorded.
    - **Observability required:** This ticket *is* the observability improvement.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Failed passkey registration attempts are audit-logged.
    - **Definition of done:** Logging added; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented exactly as scoped: `registerVerify` now wraps
    only the `passkeyService.verifyRegistration` call in its own `try/catch`, mirroring
    `loginVerify`'s exact scoping (`catch (err) { await auditService.logPasskeyFailed(...); throw
    err; }`) — a request-validation error never reaching `verifyRegistration` does not emit a
    spurious failure event. Test:
    `packages/server/src/passkeys/__tests__/passkey-registration-failure-audit.test.ts` (3/3
    passing, against the real route), including the ticket's own required test. Full suite:
    44 files / 197 tests passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding PASSKEY-05, checklist item 25),
    `SECURITY-CONTROL-MATRIX.md` (PKEY-24). No unresolved risk or pending operational work — this
    finding can be considered fully closed.

    ### SEC-038 — `STANDARD_HARDENING`
    - **Related findings:** SOCIAL-01 (MEDIUM, downgraded from HIGH per `AUDIT-VALIDATION.md`)
    - **Title:** Require verified email for GitHub account-linking, matching the existing Google gate
    - **Security objective:** Close the defense-in-depth gap where GitHub linking trusts an unconfirmed public-profile email while Google correctly gates on `email_verified`.
    - **Affected packages/files:** `packages/server/src/users/github-auth.service.ts` (`exchangeCodeWithCredentials`, `findOrCreateUser`).
    - **Current vulnerable behavior:** `exchangeCodeWithCredentials` prefers `profile.email` (GitHub's public-profile field, unconfirmed verification status) whenever non-null, only falling back to the explicitly-verified `/user/emails` list when empty.
    - **Required target behavior:** The linking email is always resolved exclusively via the `/user/emails` endpoint's `e.primary && e.verified` filter; `profile.email` is never used for account-matching purposes (it may remain useful for display).
    - **Implementation boundaries:** Remove the `profile.email`-first branch for linking purposes specifically; do not remove `profile.email` usage elsewhere (e.g. display) if any exists.
    - **API or schema changes:** None.
    - **Migration requirements:** None. Consider whether any existing account was linked via the now-closed gap and whether a one-time audit of existing GitHub-linked accounts is warranted (a lower-priority follow-up, not a blocker for this ticket).
    - **Backward-compatibility concerns:** A small number of users whose GitHub account has a public `profile.email` but no separately-confirmed verified primary email in `/user/emails` (an edge case) would newly fail to link — acceptable given the security rationale, but worth a support-team heads-up.
    - **Rollout order:** Independent, moderate priority given its now-MEDIUM (not HIGH) severity.
    - **Tests required:** Using a test GitHub account, attempt to set its public profile email to an address matching an existing AuthCore account not otherwise linked to it, then attempt GitHub sign-in; confirm the accounts do not auto-link.
    - **Observability required:** None beyond standard logging.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** GitHub account linking never trusts an email that hasn't been confirmed verified via `/user/emails`.
    - **Definition of done:** Linking logic updated; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Implemented exactly as scoped:
    `exchangeCodeWithCredentials` in `packages/server/src/users/github-auth.service.ts` no longer
    reads `profile.email` for linking purposes at all — the linking email is now always resolved
    via `/user/emails`' `e.primary && e.verified` filter, matching `google-auth.service.ts`'s
    `email_verified` gate. `profile.email` remains on the returned `profile` object (unused
    elsewhere in this codebase, but left available for display per the ticket's own boundary).
    `findOrCreateUser`'s own linking logic was untouched — the fix is entirely in which email
    reaches it. Test:
    `packages/server/src/users/__tests__/github-linking-email-verified.test.ts` (4/4 passing),
    including the ticket's own required scenario (a spoofed `profile.email` matching an unrelated
    existing account never gets used; the genuinely verified email resolves and is what
    `findOrCreateUser` acts on). Full suite: 45 files / 201 tests passing; `tsc --noEmit` clean;
    build succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md` (Finding SOCIAL-01, checklist
    item 13, test-gaps note), `SECURITY-CONTROL-MATRIX.md` (SOC-12). One item from the ticket's own
    "Migration requirements" note was explicitly deferred as a lower-priority follow-up, not a
    blocker: a one-time audit of whether any existing account was linked via the now-closed gap.

    ### SEC-039 — `STANDARD_HARDENING`
    - **Related findings:** SOC-04/SOC-05 (matrix rows, LOW — not full findings; see `SECURITY-CONTROL-MATRIX.md`)
    - **Title:** Add nonce and PKCE to outbound social-provider authorization requests where supported
    - **Security objective:** Add defense-in-depth against authorization-code interception on the outbound leg of first-party social login, beyond the existing confidential server-to-server exchange.
    - **Affected packages/files:** `packages/server/src/users/google-auth.service.ts`, `github-auth.service.ts` (`buildAuthUrl`).
    - **Current vulnerable behavior:** No `nonce` (Google) or `code_challenge`/`code_verifier` (either provider) parameters are sent on the outbound authorization request.
    - **Required target behavior:** Add `nonce` for Google (an OIDC provider where it's meaningful) and PKCE for both providers where their APIs support it.
    - **Implementation boundaries:** This is genuinely lower priority than most of this backlog — the existing confidential client-secret-based exchange already substantially mitigates the risk this would additionally guard against. Implement only after higher-priority tickets in this backlog are complete.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None expected.
    - **Rollout order:** Lowest priority in this section; can be deferred without meaningfully changing the platform's risk posture.
    - **Tests required:** Confirm nonce/PKCE parameters are present and validated on the relevant provider flows.
    - **Observability required:** None.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Outbound provider authorization requests include nonce/PKCE where the provider supports it.
    - **Definition of done:** Parameters added; tests passing; deployed.
    - **Status: CLOSED (2026-07-19), with one explicit scope note.** Implemented for AuthCore's own
    first-party dashboard login flow (`getAuthUrl`/`consumeState`/`exchangeCode` in both
    `google-auth.service.ts` and `github-auth.service.ts`, plus the corresponding wiring in
    `auth.controller.ts`'s callback handlers): a PKCE `code_verifier`/`code_challenge` (S256) pair
    is generated per login attempt and stored alongside the existing state token; `buildAuthUrl`
    sends `code_challenge`/`code_challenge_method=S256` for both providers, plus a `nonce` for
    Google; the verifier is threaded back through `consumeState` and included as `code_verifier` in
    the token-exchange request when present. `exchangeCodeWithCredentials` treats `codeVerifier` as
    optional, so `federated-identity.service.ts`'s separate BYO-provider flow (which manages its
    own, differently-shaped state) is unaffected and continues to work exactly as before — PKCE/
    nonce were **not** extended to that flow, since it wasn't in this ticket's stated affected-files
    list and doing so would require touching `federated-identity.service.ts` and its own state
    shape, a larger change than this low-priority ticket's scope. The Google `nonce` is generated
    and sent outbound but is **not validated** against the returned ID token, because this codebase
    deliberately never decodes the ID token at all (it resolves identity via the userinfo REST call
    instead — see Findings SOC-07/SOC-08, a separate, still-open gap); real nonce *validation* is
    blocked on that separate work, not on anything in this ticket's scope. Test:
    `packages/server/src/users/__tests__/social-login-pkce-nonce.test.ts` (5/5 passing) — confirms
    both providers' outbound URLs carry `code_challenge`/`code_challenge_method`, Google's carries
    `nonce`, the generated verifier round-trips correctly through `consumeState` and reaches the
    token-exchange request body, and that omitting a verifier (the BYO-provider path) is still
    handled correctly. Full suite: 46 files / 206 tests passing; `tsc --noEmit` clean; build
    succeeds. Docs updated: `SECURITY-CONTROL-MATRIX.md` (SOC-04 marked PARTIAL — generation only,
    not validation; SOC-05 marked VERIFIED for the scope actually covered).

    ---

    ## 5. Refresh-Token Replay Containment

    ### SEC-040 — `HIGH_PRIORITY`
    - **Related findings:** OAUTH-03 (HIGH)
    - **Title:** Harden or deprecate the per-client refresh-rotation opt-out
    - **Security objective:** Close the gap where a self-service, client-owner-triggerable configuration flag permanently disables refresh-token reuse detection for that client.
    - **Affected packages/files:** `packages/server/src/token/token.service.ts` (`IssueTokenSet`); `packages/server/src/clients/client.controller.ts` (`updateClientSchema`).
    - **Current vulnerable behavior:** `refreshRotationEnabled=false`, settable self-service by any client owner (confirmed during audit validation, not admin-gated), causes the identical raw refresh token to be returned indefinitely with no reuse detection.
    - **Required target behavior:** Team decision required between: (a) remove the self-service opt-out entirely, requiring an internal-admin action (with justification/audit trail) to disable rotation for legacy-compatibility cases; (b) keep it self-service but add compensating controls (shorter absolute lifetime, IP/device-consistency checks) specifically for non-rotating clients; (c) deprecate the feature entirely with a migration path for any existing clients using it.
    - **Implementation boundaries:** This ticket should start with a data-scoping investigation (how many existing clients have this flag set to `false`?) to inform which of the three options is least disruptive, before committing to an implementation approach.
    - **API or schema changes:** Depends on chosen option — (a) moves the field from the self-service `updateClientSchema` to an admin-only endpoint; (c) requires a deprecation/migration plan.
    - **Migration requirements:** Depends on chosen option; any existing clients with the flag set need an explicit transition plan regardless of which option is chosen.
    - **Backward-compatibility concerns:** This is the central concern of the whole ticket — whichever option is chosen must not silently break existing non-rotating-client integrations without notice.
    - **Rollout order:** High priority given the confirmed self-service escalation path, but the data-scoping investigation should precede implementation.
    - **Tests required:** Depends on chosen option; at minimum, confirm the self-service path (if removed) is no longer reachable by a non-admin client owner.
    - **Observability required:** Audit log entry whenever this flag is changed, regardless of chosen option (currently likely unlogged — confirm and add if missing).
    - **Rollback plan:** Depends on chosen option; if (a) is chosen, reverting is straightforward (restore self-service access); if (c), rollback is more involved given a migration would have occurred.
    - **Dependencies on other tickets:** None hard, but the data-scoping investigation should inform SEC-047 (absolute refresh-token lifetime) sequencing if option (b) is chosen, since they'd share implementation surface.
    - **Acceptance criteria:** Disabling refresh-token rotation for a client is no longer a low-friction, unaudited, self-service action with no compensating controls.
    - **Definition of done:** Data-scoping investigation complete; option selected with team sign-off; implementation deployed; audit logging confirmed in place.
    - **Status: CLOSED (2026-07-19; last deferred item resolved 2026-07-20).** Team sign-off obtained (via
    `AskUserQuestion`) for option (a): remove the self-service opt-out entirely, require an
    internal-admin action with justification and an audit trail. `refreshRotationEnabled` removed
    from `updateClientSchema` (`client.controller.ts`) — no longer reachable via the self-service
    `PUT /clients/:id` route at all. New endpoint `POST /internal-admin/oauth-clients/:id/refresh-rotation`
    added (`internal-admin/applications.controller.ts` + `.service.ts`, route in
    `internal-admin.routes.ts`), reusing the existing `authcore.oauth_clients.update` permission,
    requiring a non-empty `reason` (400 otherwise), and always logging a new
    `OAUTH_CLIENT_REFRESH_ROTATION_UPDATED` `AdminAuditLog` event via
    `adminAuditService.logAdminEvent` — satisfying the ticket's own "Observability required" line.
    New `AdminAuditEvent` enum value + hand-authored migration
    (`prisma/migrations/20260803000000_add_refresh_rotation_updated_audit_event/`, applied against
    the local dev database 2026-07-20 and confirmed present via direct query). Existing clients'
    stored `refreshRotationEnabled` value is untouched by this change; only the write path changed,
    so no data migration was required.
    Tests: `internal-admin/__tests__/oauth-client-refresh-rotation-route.test.ts` (3/3) and
    `clients/__tests__/client-refresh-rotation-not-self-service.test.ts` (2/2), satisfying the
    ticket's stated minimum ("confirm the self-service path is no longer reachable by a non-admin
    client owner"). Full suite now 292/292 passing; `tsc --noEmit` clean; build succeeds. Docs
    updated: `OAUTH-OIDC-SECURITY-REVIEW.md` (Finding OAUTH-03, checklist item 70),
    `SECURITY-CONTROL-MATRIX.md` (RTOK-07). **Update (2026-07-20): the previously-deferred
    "data-scoping investigation" has now been run** against the local dev database's real
    `oauth_clients` rows: all 5 existing clients have `refreshRotationEnabled = true` — zero
    clients in this environment currently rely on the disabled-rotation behavior. This doesn't
    retroactively change which option was chosen (the team decision was made directly, not
    data-informed, and remains correct regardless), but it does close the one item this ticket's
    status note previously flagged as deferred. The equivalent query should be re-run against any
    other real deployment target before assuming the same holds there.

    ### SEC-041 — `HIGH_PRIORITY`
    - **Related findings:** OAUTH-04 (MEDIUM)
    - **Title:** Make the JSON/API refresh-token rotation path transactional
    - **Security objective:** Eliminate the concurrent-request race on the third-party-facing refresh-token rotation path, matching the already-correct cookie-based path's guarantees.
    - **Affected packages/files:** `packages/server/src/token/token.service.ts` (`rotateRefreshToken`).
    - **Current vulnerable behavior:** Revoke-old and issue-new are two separate, non-transactional Prisma calls with no Redis lock, unlike `rotateCookieRefreshToken`, which correctly uses `prisma.$transaction` plus a Redis lock and grace-period cache.
    - **Required target behavior:** Apply the same `$transaction` + Redis-lock pattern already implemented and proven in `rotateCookieRefreshToken` to `rotateRefreshToken`.
    - **Implementation boundaries:** This should be close to a direct port of the existing, already-correct pattern from the sibling function — avoid inventing a new locking strategy.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None expected — this only affects concurrent-request race behavior, not normal single-request flows.
    - **Rollout order:** High priority; independent of other tickets in this section.
    - **Tests required:** Fire two concurrent refresh-grant requests with the same valid refresh token; assert deterministic single-winner behavior and no orphaned/duplicate token-family members.
    - **Observability required:** None beyond existing token-service logging.
    - **Rollback plan:** Revert to the prior non-transactional logic; safe.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Concurrent refresh requests on the JSON/API path produce a deterministic single winner with no orphaned family members.
    - **Definition of done:** Transactional pattern applied; concurrent-request test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Ported the identical `$transaction` + Redis-lock +
    grace-cache pattern from `rotateCookieRefreshToken` into `rotateRefreshToken`, per the
    ticket's own "close to a direct port... avoid inventing a new locking strategy" instruction —
    same key prefixes/TTLs, same fast-path grace check, same `SET ... NX` lock with poll-and-retry.
    The `refreshRotationEnabled:false` branch (no revoke/create, nothing to race) is untouched and
    runs outside the lock. Beyond the ticket's literal ask, porting this surfaced and fixed a
    latent bug: the prior code minted new tokens via `IssueTokenSet`, which always assigns a
    brand-new random `family`, silently breaking family-based reuse-revocation on every JSON-path
    rotation — the inline issuance now correctly carries `family: stored.family` forward, matching
    the cookie path's own correct behavior. No API/schema changes, no migration. Test:
    `packages/server/src/token/__tests__/refresh-token-rotation-atomic.test.ts` (5/5 passing,
    against a real in-memory Redis + Prisma simulation), including the ticket's own required
    concurrent-request test, family preservation, single-request behavior, genuine reuse detection
    once the grace window passes, and the non-rotating-client branch being unaffected. Full suite:
    49 files / 216 tests passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `OAUTH-OIDC-SECURITY-REVIEW.md` (Finding OAUTH-04), `SECURITY-CONTROL-MATRIX.md` (RTOK-05). No
    unresolved risk or pending operational work — this finding can be considered fully closed.

    ### SEC-042 — `STANDARD_HARDENING`
    - **Related findings:** RTOK-08 (matrix row, MEDIUM)
    - **Title:** Add a true absolute-lifetime ceiling for refresh tokens, independent of rotation activity
    - **Security objective:** Prevent a continuously-rotated refresh token from extending a session indefinitely with no hard ceiling.
    - **Affected packages/files:** `packages/server/prisma/schema.prisma` (`RefreshToken` model), `packages/server/src/token/token.service.ts` (rotation logic).
    - **Current vulnerable behavior:** Only a single `expiresAt` field exists, reset to `now + refreshExpiresIn` on every rotation — no independent absolute ceiling.
    - **Required target behavior:** A new `absoluteExpiresAt` (or equivalent) field, set once at initial issuance and never extended by rotation, checked alongside the existing rolling `expiresAt`.
    - **Implementation boundaries:** Additive schema field; rotation logic gains one additional check (`absoluteExpiresAt < now` → reject) without otherwise changing rotation behavior.
    - **API or schema changes:** New nullable-then-required column on `RefreshToken`.
    - **Migration requirements:** Existing refresh tokens need a sensible default for the new field on migration (recommend backfilling with `createdAt + <chosen absolute lifetime>` for existing rows, or treating existing rows as exempt/grandfathered until they next rotate, at which point the new field is set).
    - **Backward-compatibility concerns:** Long-lived existing sessions will eventually hit the new ceiling and require re-authentication — this is the intended behavior change; communicate the chosen absolute-lifetime value to the team/product before implementation, since it's a product/UX decision as much as a security one.
    - **Rollout order:** Independent; moderate priority.
    - **Tests required:** Confirm a refresh token that has been continuously rotated past the chosen absolute-lifetime window is rejected even though its rolling `expiresAt` would otherwise still be valid.
    - **Observability required:** Metric on sessions hitting the new absolute ceiling, to validate the chosen lifetime value is reasonable in practice.
    - **Rollback plan:** The schema addition is safe to leave in place; the enforcement check can be disabled independently if the chosen lifetime proves too aggressive.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** No refresh token can remain valid past its absolute-lifetime ceiling regardless of rotation frequency.
    - **Definition of done:** Schema migration deployed; enforcement logic added; test passing; absolute-lifetime value confirmed with product; deployed.
    - **Status: CLOSED (2026-07-19).** Absolute-lifetime value confirmed with the user (product
    decision, via `AskUserQuestion`) as **30 days**, matching the "Recommended" option presented.
    Schema: new `RefreshToken.absoluteExpiresAt` (`DateTime`, required) in
    `packages/server/prisma/schema.prisma`; hand-authored migration
    `prisma/migrations/20260804000000_add_refresh_token_absolute_expiry/` adds the column
    nullable, backfills existing rows as `createdAt + 30 days` (a grandfathering choice — each
    existing session gets its own full 30-day window from when it was first issued), then sets
    `NOT NULL`.

    **Update (2026-07-20): migration applied against a real database, and a real bug found and
    fixed in the process.** A local PostgreSQL dev instance became reachable this session. Running
    `prisma migrate deploy` surfaced a genuine bug in this migration's hand-authored SQL: the
    backfill `UPDATE` referenced a column named `"created_at"`, but `RefreshToken.createdAt` has no
    `@map` in the schema, so its real column name is the unquoted-camelCase `"createdAt"` (Postgres
    is case-sensitive for quoted identifiers) — the migration failed outright with `column
    "created_at" does not exist` after the `ALTER TABLE ADD COLUMN` step had already run. This is
    exactly the class of error the "migration not applied" caveat on every ticket in this backlog
    was quietly hiding: the SQL had never actually been executed against a real database before.
    Fixed by correcting the column reference to `"createdAt"` in the migration file itself, manually
    completing the backfill and `NOT NULL` constraint to match the corrected SQL, and marking the
    migration resolved via `prisma migrate resolve --applied` so the tracked migration history
    matches what's actually in the database. Verified afterward: `absolute_expires_at` has zero
    `NULL` rows. Enforcement:
    `absoluteExpiresAt` is set once at initial issuance (`IssueTokenSet`,
    `IssueDirectLoginTokenSet`) and carried forward *unchanged* at every rotation site
    (`rotateRefreshToken`'s and `rotateCookieRefreshToken`'s inline token creation, both already
    transactional per SEC-041) — never recomputed on rotation, unlike the rolling `expiresAt`. Both
    rotation paths now reject with `401 invalid_grant` if `absoluteExpiresAt < now`, checked
    alongside the existing `expiresAt` check. Observability: new `metricsService` counter
    `refreshTokenAbsoluteCeilingHits`, incremented on every rejection, per the ticket's own
    requirement to validate the chosen lifetime value is reasonable in practice. Tests:
    `packages/server/src/token/__tests__/refresh-token-absolute-lifetime.test.ts` (4/4 passing) —
    the ticket's own required test for both rotation paths (a token past its `absoluteExpiresAt` is
    rejected even though `expiresAt` is still valid), confirmation the field carries forward
    unchanged across a normal rotation, and confirmation a freshly-issued token gets an
    `absoluteExpiresAt` ~30 days out. Full suite now 292/292 passing; `tsc --noEmit` clean; build
    succeeds. Docs updated: `SECURITY-CONTROL-MATRIX.md` (RTOK-08). This finding can be considered
    closed for this environment — the migration is applied, verified, and its SQL bug is fixed in
    the migration file itself, so any other environment applying it fresh will get the corrected
    version, not the one that failed here.

    ### SEC-043 — `STANDARD_HARDENING`
    - **Related findings:** RTOK-14 (matrix row, MEDIUM)
    - **Title:** Restrict JSON-body refresh-token issuance to confidential/server clients
    - **Security objective:** Prevent public/browser-based clients from receiving a refresh token directly in a JSON response body rather than via the intended httpOnly-cookie flow.
    - **Affected packages/files:** `packages/server/src/oauth/controllers/token.controller.ts`.
    - **Current vulnerable behavior:** The `/oauth/token` JSON response includes the raw `refresh_token` for any caller, including public clients, with no check forcing them onto the cookie-based flow.
    - **Required target behavior:** Public clients (per `clientType`) do not receive a `refresh_token` in the JSON response body; they are directed to the cookie-based silent-refresh mechanism instead.
    - **Implementation boundaries:** This ticket depends on SEC-008's `tokenEndpointAuthMethod`/`clientType` enforcement work being in place first, since it needs a reliable signal for "is this a public client" — coordinate sequencing.
    - **API or schema changes:** Breaking change for any existing public client currently relying on receiving a refresh token in the JSON body — requires a compatibility assessment before enforcing.
    - **Migration requirements:** Audit existing public-client integrations for reliance on this behavior before rollout; consider a deprecation-warning period.
    - **Backward-compatibility concerns:** Significant — this is the most compatibility-sensitive ticket in this section; do not fast-track without confirming no existing public-client integration breaks silently.
    - **Rollout order:** Should follow SEC-008; lower urgency than the transactional/atomicity fixes in this section given its primarily architectural (not directly-exploited) nature.
    - **Tests required:** Confirm a public client's token exchange no longer includes `refresh_token` in the JSON body post-enforcement, while confidential clients are unaffected.
    - **Observability required:** Metric/warning during a transition period for any public client that would newly lose its JSON-body refresh token, to catch affected integrations before hard cutover.
    - **Rollback plan:** Revert the restriction; safe.
    - **Dependencies on other tickets:** Depends on SEC-008.
    - **Acceptance criteria:** Public clients do not receive refresh tokens in JSON response bodies.
    - **Definition of done:** Compatibility assessment complete; restriction implemented; test passing; transition period completed with no unexpected breakage; deployed.
    - **Status: CLOSED (2026-07-19), rollout approach confirmed with the user.** Given this ticket's
    own explicit compatibility-risk framing ("most compatibility-sensitive ticket in this
    section"), the choice between hard enforcement now (with a warning/metric) vs. a warn-only
    deferred-enforcement period was put to the user via `AskUserQuestion`; **hard enforcement now**
    was selected, reasoning that this sandboxed engagement has no live traffic/real public-client
    integrations to silently break, and the ticket's own real transition-period monitoring is
    inherently a production/deploy-time concern regardless of which option was chosen here.
    Dependency on SEC-008 (`tokenEndpointAuthMethod`/`clientType` enforcement) was already
    satisfied — SEC-008 was completed earlier in this engagement. Implemented in
    `packages/server/src/oauth/controllers/token.controller.ts`: a new
    `suppressRefreshTokenForPublicClients` helper strips `refresh_token` from the JSON response for
    `clientType: PUBLIC` clients, applied at both grant-type response sites
    (`authorization_code` and `refresh_token`), scoped strictly to the wire response per the
    ticket's own implementation boundary — `token.service.ts`'s underlying token
    minting/storage is untouched. Every suppression is logged (`console.warn`) and counted via a
    new `metricsService.incrementPublicClientRefreshTokenSuppressed()` counter, satisfying the
    ticket's own required transition-period observability. Confidential clients are completely
    unaffected. Test:
    `packages/server/src/oauth/controllers/__tests__/public-client-refresh-token-suppression.test.ts`
    (5/5 passing), including the ticket's own required test for both grant types plus confirmation
    confidential clients are unaffected and the metric doesn't double-count. Full suite: 51 files /
    225 tests passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `SECURITY-CONTROL-MATRIX.md` (RTOK-14). No schema/migration involved. Unresolved: the ticket's
    own "compatibility assessment" (auditing real existing public-client integrations for reliance
    on this behavior) was not performed — genuinely requires production traffic data outside this
    session's scope; the new metric is in place specifically so this can be monitored post-deploy.

    ---

    ## 6. Session & Cookie Hardening

    ### SEC-044 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-01 (HIGH)
    - **Title:** Revoke the global `SsoSession` on logout
    - **Security objective:** Ensure "logout" actually terminates the browser's ability to be silently re-authenticated via the SSO account picker.
    - **Affected packages/files:** `packages/server/src/sso/sso.service.ts` (new revoke method needed); `packages/server/src/users/auth.controller.ts` (`logout`).
    - **Current vulnerable behavior:** `sso.service.ts` has no revoke/remove method at all; `logout()` never references it.
    - **Required target behavior:** `logout()` revokes the caller's `SsoSession` (or removes just their specific account from the browser's recognized-accounts list, per product decision on granularity), in addition to the already-correct per-app session/refresh-token revocation.
    - **Implementation boundaries:** Add a new `revokeBrowserSession` (or similarly-named) method to `sso.service.ts` following the file's existing patterns; wire it into `logout()`.
    - **API or schema changes:** None (internal service method addition).
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** A user who logs out will no longer see themselves in the account picker on that browser afterward — this is the intended, expected behavior change.
    - **Rollout order:** High priority; recommend shipping alongside SEC-024 (password-change/reset revocation) given both are part of the same "does logout/remediation actually revoke everything" gap.
    - **Tests required:** Log in, record the `authcore_sso_session` cookie value, call logout, then attempt `/oauth/authorize` → account picker with the same cookie; assert the account is no longer listed/selectable without re-authentication.
    - **Observability required:** Audit log entry for SSO-session revocation on logout.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None hard; natural release-mate with SEC-024.
    - **Acceptance criteria:** A logged-out account no longer appears in the SSO account picker on that browser without re-authentication.
    - **Definition of done:** Revoke method implemented and wired into logout; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** The ticket's own "product decision on granularity" (revoke
    the whole browser vs. just the one account) was resolved directly from the existing schema
    rather than needing a fresh decision: `SsoSession` already has `@@unique([browserToken,
    userId])`, one row per account per browser — so `ssoService.revokeAccount(req, userId)` (new
    method in `packages/server/src/sso/sso.service.ts`) deletes only the caller's own row via
    `prisma.ssoSession.deleteMany`, leaving any other account sharing that same browser's picker
    untouched. Wired into `auth.controller.ts`'s `logout()` after the existing per-app
    session/refresh-token revocation. New `AuditAction` enum value `SSO_SESSION_REVOKED` (hand-
    authored migration `prisma/migrations/20260805000000_add_sso_session_revoked_audit_event/`,
    applied against the local dev database 2026-07-20 and confirmed present via direct query) + new
    `auditService.logSsoSessionRevoked`, logged only when a row was actually removed, satisfying the
    ticket's own observability requirement. Tests:
    `packages/server/src/sso/__tests__/sso-session-revoke-on-logout.test.ts` (4/4, real in-memory
    Prisma simulation) including the ticket's own required end-to-end scenario, and
    `packages/server/src/users/__tests__/logout-sso-revocation.test.ts` (2/2) confirming the
    `logout()` wiring itself. Full suite now 292/292 passing; `tsc --noEmit` clean; build
    succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md` (Finding SESSION-01, two checklist
    rows, test-gaps note), `SECURITY-CONTROL-MATRIX.md` (SSO-04, LOGOUT-04). Two broader
    suggestions from the finding's own "Recommended remediation" (wiring into a future "sign out
    everywhere" action — none exists yet to wire into; degrading SSO trust level for
    *non-revoked* accounts after any logout event) were left out as beyond this ticket's stated
    scope. No unresolved risk within this ticket's own scope — can be considered fully closed.

    ### SEC-045 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-02 (HIGH) — part 1 of 2 (quick mitigation)
    - **Title:** Stop trusting the client-supplied `x-app-type` header for cookie/session selection
    - **Security objective:** Remove the spoofable server-side selector that lets a script on one app's origin direct the server to authenticate a request against a different app's cookie.
    - **Affected packages/files:** `packages/server/src/lib/app-type.ts` (`resolveAppType`).
    - **Current vulnerable behavior:** `resolveAppType` prioritizes the client-supplied `x-app-type` header over Origin-based inference.
    - **Required target behavior:** App context is derived from a server-verified source — recommend deriving strictly from the validated `Origin`/`Referer` header cross-checked against the CORS allowlist (already validated by the CORS middleware itself, so this is available and trustworthy), with `x-app-type` removed as an input entirely, or at minimum demoted to a non-authoritative hint that can never override origin-based inference.
    - **Implementation boundaries:** This is the fast, code-only mitigation described in the finding's remediation as the "alternatively" option — implement this first as the near-term fix; SEC-046 (per-app subdomain separation) is the complete, longer-term fix for the same finding.
    - **API or schema changes:** Any legitimate first-party caller currently relying on `x-app-type` to disambiguate (e.g. a server-to-server call with no meaningful `Origin` header) needs an alternative signal — audit for this before removing the header entirely.
    - **Migration requirements:** None to data.
    - **Backward-compatibility concerns:** Confirm no legitimate internal caller depends on `x-app-type` overriding origin-based inference before shipping.
    - **Rollout order:** High priority, should ship promptly as a quick mitigation while SEC-046's larger architectural fix is planned.
    - **Tests required:** From an authenticated accounts-app session, issue a fetch to the API with `x-app-type: admin` and confirm the request is now resolved using Origin-based inference, not the header, regardless of header content.
    - **Observability required:** Log any request where `x-app-type` and origin-based inference would have disagreed pre-fix, during a transition/monitoring period, to catch any legitimate use case this change breaks.
    - **Rollback plan:** Revert to header-priority resolution; safe, immediate.
    - **Dependencies on other tickets:** None; complements SEC-046.
    - **Acceptance criteria:** A spoofed `x-app-type` header cannot cause the server to authenticate a request against a different app's cookie than the one implied by the request's actual origin.
    - **Definition of done:** Resolution logic changed; compatibility audit complete; test passing; deployed.
    - **Status: CLOSED (2026-07-19) — this ticket's own scope only; SEC-046 (the root-cause fix)
    remains open.** `resolveAppType()` in `packages/server/src/lib/app-type.ts` rewritten to
    derive app context strictly from the request's `Origin` (falling back to `Referer`), matched
    exactly against `env.ACCOUNTS_URL`/`CONSOLE_URL`/`ADMIN_URL` via `new URL(...).origin` — the
    same origins the CORS middleware in `index.ts` already validates, so this reuses an existing
    trust boundary rather than adding a new one. `x-app-type` is demoted exactly as the ticket's
    "at minimum" option describes: read only for transition-period observability
    (`console.warn` on disagreement with origin-based resolution), never able to override the
    outcome. Compatibility audit: grepped the full codebase — `x-app-type` is read only by
    `app-type.ts`, sent by all three cookie-based frontends
    (`apps/accounts|authcore-console|admin/src/hooks/use-api.ts`) as a header on ordinary
    cross-origin `withCredentials: true` requests, which the browser always attaches a genuine
    Origin header to regardless — no legitimate caller depends on the header overriding
    origin-based inference. Test:
    `packages/server/src/lib/__tests__/app-type-origin-authoritative.test.ts` (8/8 passing),
    including the ticket's own required test. Full suite: 54 files / 239 tests passing; `tsc
    --noEmit` clean; build succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md` (Finding
    SESSION-02 status note — marked PARTIALLY MITIGATED, not fully resolved, since SEC-046's
    shared-cookie-jar root-cause fix is unrelated and still open — plus 3 affected checklist
    rows, test-gaps note), `SECURITY-CONTROL-MATRIX.md` (XAPP-02). **Do not consider Finding
    SESSION-02 fully closed** — this ticket closes only the header-spoofing symptom, not the
    underlying no-Domain/Path shared-cookie-jar architecture; that is SEC-046's job.

    ### SEC-046 — `STANDARD_HARDENING`
    - **Related findings:** SESSION-02 (HIGH) — part 2 of 2 (complete architectural fix)
    - **Title:** Give each frontend app its own distinct API-facing origin/subdomain with Domain-scoped cookies
    - **Security objective:** Achieve real browser-enforced cookie isolation between apps, addressing the finding's true root cause (no Domain/Path scoping) rather than only its header-selection symptom (addressed by SEC-045).
    - **Affected packages/files:** `packages/server/src/index.ts` (CORS config), every `res.cookie(...)` call site across `auth.middleware.ts`, `users/auth.controller.ts`, `passkeys/passkey.controller.ts`, `sso/sso.service.ts`; DNS/deployment configuration (out of this backend ticket's direct scope but a hard dependency).
    - **Current vulnerable behavior:** No cookie sets `domain`/`path`; all four apps' cookies live in one shared, host-scoped jar.
    - **Required target behavior:** Either (a) each app is served from its own distinct subdomain with cookies scoped via `Domain` to that specific subdomain (requiring the API itself to also be split per-app or to set per-subdomain cookies based on genuinely-separate request origins), or (b) a single API origin continues to exist but cookies are scoped with distinct, non-overlapping `Path` values per app at minimum (a weaker but lower-effort partial mitigation if full subdomain separation is judged too costly).
    - **Implementation boundaries:** This is the largest, most architecturally significant ticket in this backlog — **it requires a dedicated design/RFC step before implementation begins**, given it touches DNS, deployment topology, and every cookie-setting code path across the API. Do not begin code changes until that design is reviewed and approved.
    - **API or schema changes:** Potentially significant — depends entirely on the chosen architecture (full per-app-subdomain split vs. path-based partial mitigation).
    - **Migration requirements:** Any users with active sessions at cutover would need their cookies re-issued under the new scheme — plan for a transition period where both old and new cookie shapes are accepted, aging out naturally as sessions expire/rotate.
    - **Backward-compatibility concerns:** Significant — this is a cross-cutting infrastructure and cookie-architecture change affecting all four frontends simultaneously; requires careful coordinated rollout planning, likely its own dedicated project rather than a single sprint ticket.
    - **Rollout order:** Lowest-urgency ticket in this section given SEC-045 already substantially mitigates the practical exploitability; this ticket represents the complete fix and should be scheduled as a planned architectural project, not rushed.
    - **Tests required:** Full regression suite across all four apps' authentication flows post-migration; specific test confirming cookies for one app are never sent on requests to another app's origin (verifiable once genuine per-app origins exist).
    - **Observability required:** Cutover-monitoring dashboard tracking authentication success/failure rates across all four apps during the migration window.
    - **Rollback plan:** Given the scope, rollback planning must be part of the design/RFC step itself — this is not a simple single-commit revert.
    - **Dependencies on other tickets:** Should follow SEC-045 (immediate mitigation) by a comfortable margin, allowing time for the design/RFC process.
    - **Acceptance criteria:** Cookies for one app are never sent by the browser on requests to another app's origin.
    - **Definition of done:** Design/RFC approved; migration executed with a verified transition period; all four apps confirmed functioning correctly post-cutover; old cookie shape fully retired.
    - **Status: PARTIALLY IMPLEMENTED — option (b) closed for the admin app specifically; option
    (a) not pursued (2026-07-19).** Per the ticket's own explicit gate ("do not begin code changes
    until [a design] is reviewed and approved"), the architecture choice was confirmed with the
    user before writing any code: option (b), Path-scoped cookies on the single shared API origin
    — not option (a), full per-app subdomain separation, since that needs real DNS/deployment
    provisioning this sandboxed engagement has no access to and the ticket itself frames it as
    requiring its own dedicated design/RFC and coordinated rollout project.

    Implementation: `admin_access_token`/`admin_refresh_token` — the highest-privilege pair, and
    the specific escalation path this finding's "Impact" describes — now carry
    `Path=/internal-admin` via a new `appCookiePath(appType)` helper in
    `packages/server/src/lib/app-type.ts`, applied consistently at every cookie-setting site
    (`auth.controller.ts`'s `login`/`verifyMfa`/`logout`, `auth.middleware.ts`'s token-refresh
    path, `passkey.controller.ts`'s `loginVerify`). Getting this right without breaking the admin
    app's own login/session-check/logout — which, like every app, calls the shared `/users/login`,
    `/users/me`, `/users/logout`, `/users/verify-mfa` endpoints — required a second design check
    with the user (confirmed before proceeding, since it meant touching a frontend file, not
    purely `packages/server`): new route aliases
    `/internal-admin/auth/{login,verify-mfa,logout,me}`
    (`packages/server/src/internal-admin/admin-auth.routes.ts`, delegating to the identical
    controllers, no logic duplication) mounted in `index.ts` *before* `internalAdminRoutes` so
    `/login`/`/verify-mfa` don't first have to pass that router's blanket `authenticate +
    requireInternalAdmin` gate — plus updating `apps/admin/src/context/auth-context.tsx` to call
    these new paths instead of the shared `/users/*` ones. `session_token` (the shared
    dashboard/SSO session cookie, deliberately common across every app) is untouched.
    console/accounts cookies remain `Path=/`, unchanged — the ticket's own accepted "at minimum"
    scope, not full pairwise isolation between every app pair.

    Tests: `packages/server/src/lib/__tests__/app-cookie-path.test.ts` (3/3),
    `packages/server/src/users/__tests__/login-cookie-path-scoping.test.ts` (4/4, inspecting real
    `Set-Cookie` response headers), `packages/server/src/internal-admin/__tests__/admin-auth-routes.test.ts`
    (4/4). Full suite: 57 files / 250 tests passing; `tsc --noEmit` clean on both
    `packages/server` and `apps/admin`; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding SESSION-02 status, 4 checklist rows, test-gaps
    note), `SECURITY-CONTROL-MATRIX.md` (new row XAPP-03).

    **Not fully closed, by design:** this is explicitly a partial-mitigation implementation of the
    ticket's option (b), not the full option (a) architectural fix the ticket frames as the
    complete solution. No DNS/deployment/migration work was performed or is possible in this
    sandboxed session. console/accounts isolation from each other was not addressed (lower
    severity, not this finding's primary concern). If full subdomain separation is ever pursued,
    it remains its own dedicated design/RFC project exactly as this ticket originally specified.

    **Investigated (2026-07-20) and confirmed not a small follow-up:** extending admin's
    Path-scoping pattern to isolate `console` from `accounts` was scoped as a possible next step,
    but a full trace of each app's authenticated API surface found it isn't the same shape of
    problem. `apps/accounts` calls only `/users` and `/sessions`; `apps/authcore-console` calls
    `/users`, `/sessions`, `/clients`, *and* `/applications` through the same cookie-bearing axios
    instance — none of which are console-exclusive namespaces the way `/internal-admin/*` already
    was for the admin app (that's specifically why option (b) was tractable there: "every other
    admin dashboard action already lives under `/internal-admin/*` anyway," per this file's own
    code comment in `app-type.ts`). Path-scoping console's cookie without also aliasing all four of
    those route families under a new `/console/*` prefix (and the equivalent for `/accounts/*`)
    would simply break console's client/application/session management features — a partial
    implementation here would be actively worse than the current unscoped state, not a smaller
    version of the same fix. Doing this properly means the same route-namespacing project the
    ticket already anticipated needing its own design/RFC, not a mechanical extension of the
    existing helper. Left undone; still tracked as the same open gap this status note already
    described.

    ### SEC-047 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-03 (HIGH) — split into three independently reviewable tickets by affected entity, per instruction to split large findings
    - **Title:** Cascade session/token revocation on Application deactivation
    - **Security objective:** Ensure deactivating an Application immediately invalidates all sessions/tokens associated with it, not merely blocking new issuance.
    - **Affected packages/files:** `packages/server/src/applications/application.service.ts` (deactivation logic); `packages/server/src/session/session.service.ts`; `packages/server/src/token/token.service.ts`.
    - **Current vulnerable behavior:** Deactivating an Application only flips `isActive:false`; no automatic session/token revocation occurs, and `authenticate`/`oauth-auth.middleware.ts` never re-check this flag on existing requests.
    - **Required target behavior:** Application deactivation automatically triggers revocation of all associated `UserSession`, `RefreshToken`, and blacklisting of outstanding `AccessToken`s scoped to that Application.
    - **Implementation boundaries:** Reuse existing bulk-revocation primitives (`revokeAllUserTokensForClient`/similar, confirmed to already exist in `token.service.ts`) rather than writing new revocation logic; this ticket is about wiring, not building new capability.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None — deactivation should always have meant this; this closes a gap between intent and behavior.
    - **Rollout order:** High priority; can ship independently of SEC-048/SEC-049 (the OAuthClient and User variants) though all three share implementation patterns and could reasonably be batched into one release.
    - **Tests required:** Issue a session/token, then deactivate the owning Application, then immediately attempt to use the previously-issued session/token; assert rejection.
    - **Observability required:** Audit log entry for the cascading revocation, including count of sessions/tokens affected.
    - **Rollback plan:** Revert the cascading-revocation call; safe, no destructive change (revocation only sets `revokedAt`).
    - **Dependencies on other tickets:** None hard; natural release-mate with SEC-048/SEC-049.
    - **Acceptance criteria:** A session/token issued under a now-deactivated Application is immediately rejected.
    - **Definition of done:** Cascading revocation wired into deactivation; test passing; audit logging in place; deployed.
    - **Status: CLOSED (2026-07-19).** Investigation found the ticket's premise was only partially
    accurate: the **developer-initiated** `applications/application.controller.ts::deactivate`
    already correctly cascaded via `tokenService.revokeAllTokensForClient` per client (fixed
    earlier in this remediation effort, predating this ticket). The actual gap was narrower —
    specifically the **admin-initiated** `internal-admin/applications.controller.ts::disable`,
    which only flipped `isActive:false` with no revocation at all. Fixed by: (1) giving
    `revokeAllTokensForClient` a return type of `{ accessTokensBlacklisted, refreshTokensRevoked }`
    (small additive change to the existing primitive, not new logic, per the ticket's own
    boundary); (2) a new `tokenService.revokeAllTokensForApplication(applicationId)` aggregating it
    across every `OAuthClient` under an Application; (3) wiring that into admin `disable()`, with
    the resulting counts folded into the existing `APPLICATION_DISABLED` audit event's metadata
    (no new audit-event type needed — this is enrichment of an existing event, not a distinct
    action) and returned in the response body. `UserSession`/`session_service.ts` — named in the
    ticket's own affected-files list — was investigated and confirmed genuinely not applicable to
    Application-scoped revocation: it's the AuthCore dashboard-login session, never created as
    part of a third-party Application's OAuth flow (confirmed via a full grep of every
    `sessionService.createSession` call site). Tests:
    `packages/server/src/token/__tests__/application-deactivation-revocation.test.ts` (3/3, real
    in-memory Redis + Prisma simulation, including the ticket's own required test) and
    `packages/server/src/internal-admin/__tests__/application-disable-cascade.test.ts` (3/3, route
    wiring + audit metadata). Full suite: 59 files / 256 tests passing; `tsc --noEmit` clean; build
    succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md` (Finding SESSION-03 status),
    `SECURITY-CONTROL-MATRIX.md` (DISABLE-02, RTOK-12). No unresolved risk within this ticket's
    own Application-only scope — SEC-048 (OAuth Client) and SEC-049 (User) remain separately open
    as their own tickets, exactly as this finding was split.

    ### SEC-048 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-03 (HIGH) — Application variant is SEC-047; this is the OAuthClient variant
    - **Title:** Cascade token revocation on OAuth Client disablement
    - **Security objective:** Ensure disabling an OAuth Client immediately invalidates all tokens issued to it.
    - **Affected packages/files:** `packages/server/src/clients/client.service.ts` (disablement logic); `packages/server/src/token/token.service.ts`.
    - **Current vulnerable behavior:** Same class of gap as SEC-047, scoped to `OAuthClient.enabled` instead of `Application.isActive`.
    - **Required target behavior:** Same as SEC-047, scoped to the disabled client.
    - **Implementation boundaries:** Same as SEC-047; reuse existing revocation primitives.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None.
    - **Rollout order:** High priority; natural release-mate with SEC-047 and SEC-049.
    - **Tests required:** Same pattern as SEC-047, scoped to client disablement.
    - **Observability required:** Same as SEC-047.
    - **Rollback plan:** Same as SEC-047.
    - **Dependencies on other tickets:** None hard; natural release-mate with SEC-047.
    - **Acceptance criteria:** A token issued under a now-disabled OAuth Client is immediately rejected.
    - **Definition of done:** Same completion bar as SEC-047, scoped to `OAuthClient`.
    - **Status: CLOSED (2026-07-19).** Unlike SEC-047, this gap existed on **both** paths that
    disable an `OAuthClient`: the developer-facing generic `PUT /clients/:id` (`enabled: false` is
    just one optional field on a general update endpoint, no cascade regardless) and the
    admin-facing `internal-admin/applications.controller.ts::disableOAuthClient` (which also had
    **no audit logging at all**, a pre-existing gap closed as a side effect). Both now call
    `tokenService.revokeAllTokensForClient` (already returns counts, from SEC-047). The developer
    path detects a genuine `enabled: true → false` transition using the client's pre-update state,
    so ordinary updates and resubmissions against an already-disabled client never spuriously
    re-trigger revocation; counts fold into the existing `APPLICATION_UPDATED` audit event
    (`logApplicationUpdated` gained an optional `metadata` param) and the response body. The admin
    path logs a new `OAUTH_CLIENT_DISABLED` `AdminAuditEvent` (hand-authored migration
    `prisma/migrations/20260806000000_add_oauth_client_disabled_audit_event/`, applied against the
    local dev database 2026-07-20 and confirmed present via direct query) with the counts. Tests:
    `packages/server/src/clients/__tests__/client-disable-revocation.test.ts` (4/4) and
    `packages/server/src/internal-admin/__tests__/oauth-client-disable-cascade.test.ts` (3/3). Full
    suite now 292/292 passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding SESSION-03 status update), `SECURITY-CONTROL-MATRIX.md`
    (DISABLE-04, RTOK-12 now fully VERIFIED across both SEC-047+SEC-048). No unresolved risk within
    this ticket's own OAuthClient-only scope — SEC-049 (User) remains separately open.

    ### SEC-049 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-03 (HIGH) — User-suspension variant
    - **Title:** Cascade session/token revocation on User suspension
    - **Security objective:** Ensure suspending a user immediately invalidates their existing sessions/tokens, not merely blocking new logins.
    - **Affected packages/files:** `packages/server/src/internal-admin/users.service.ts` (`suspend`); `packages/server/src/session/session.service.ts`; `packages/server/src/token/token.service.ts`.
    - **Current vulnerable behavior:** `suspend()` only flips `isActive:false`; the separate, non-automatic `revokeSessions` admin action must be invoked manually.
    - **Required target behavior:** `suspend()` automatically triggers the same revocation logic currently only available via the separate manual action.
    - **Implementation boundaries:** Call the existing `revokeSessions`-equivalent logic directly from within `suspend()`, rather than requiring the admin to separately invoke it.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None — this is a strict improvement; the manual action can remain available for other use cases (e.g. revoking sessions without a full suspension) if still needed.
    - **Rollout order:** High priority; natural release-mate with SEC-047/SEC-048.
    - **Tests required:** Suspend a user with an active session, then immediately attempt to use that session; assert rejection.
    - **Observability required:** Audit log entry confirming the automatic revocation occurred as part of the suspension action.
    - **Rollback plan:** Revert to manual-only revocation; safe.
    - **Dependencies on other tickets:** None hard; natural release-mate with SEC-047/SEC-048.
    - **Acceptance criteria:** A suspended user's pre-existing session/token is immediately rejected without requiring a separate manual admin action.
    - **Definition of done:** Automatic revocation wired into `suspend()`; test passing; deployed.
    - **Status: CLOSED (2026-07-19), scoped per the ticket's own implementation boundary.**
    `internal-admin/users.service.ts`'s `suspend()` now automatically calls
    `sessionService.revokeAllUserSessions(userId)` — exactly the logic the pre-existing manual-only
    `revokeSessions` action already used, per this ticket's explicit "call the existing
    revokeSessions-equivalent logic directly... rather than requiring the admin to separately
    invoke it" instruction. Return shape changed to `{ user, sessionsRevoked }`; the controller
    folds the count into the `USER_SUSPENDED` audit event's metadata and the response body,
    satisfying the "audit log entry confirming the automatic revocation occurred" requirement. The
    manual `revokeSessions` action remains available unchanged.

    **Original scope note (superseded — see update below):** matching the pre-existing manual
    action's own scope, this initially did **not** cascade access/refresh token revocation — only
    `UserSession` — flagged as a residual gap for a follow-up decision, not silently left
    unaddressed.

    **Update (2026-07-19, via Ticket SEC-051): that residual gap is now closed.** SEC-051
    established a shared `securityRevocationService.revokeAllForUser` primitive and explicitly
    suggested retrofitting this call site; `suspend()` now uses it, so a suspended user's
    access/refresh tokens are revoked immediately alongside their sessions, achieving full parity
    with SEC-047/SEC-048. Tests:
    `packages/server/src/internal-admin/__tests__/user-suspend-revocation.test.ts` (4/4, updated
    for SEC-051, real in-memory Prisma + Redis simulation, including the ticket's own required
    test) and `packages/server/src/internal-admin/__tests__/user-suspend-route.test.ts` (2/2,
    updated, route + audit-log wiring including token counts). Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding SESSION-03 status update, now covering all three
    split tickets with no residual gaps), `SECURITY-CONTROL-MATRIX.md` (RTOK-11, DISABLE-06 now
    fully VERIFIED). No unresolved risk.

    ### SEC-050 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-04 (MEDIUM)
    - **Title:** Hash `UserSession.sessionToken` at rest
    - **Security objective:** Prevent a database-read compromise from directly yielding usable session cookie values.
    - **Affected packages/files:** `packages/server/src/session/session.service.ts` (`createSession`), `session.repository.ts` (all lookup/create/revoke queries); a new data-migration script.
    - **Current vulnerable behavior:** The raw `crypto.randomBytes(32)` session token is written directly to the `session_token` column with no hashing, unlike `SsoSession.browserToken` (correctly SHA-256 hashed).
    - **Required target behavior:** Only a SHA-256 hash of the session token is stored; lookups hash the incoming cookie value before querying, matching the `SsoSession` pattern exactly.
    - **Implementation boundaries:** Directly mirror the existing, already-correct `SsoSession` hashing pattern — no new cryptographic approach needed.
    - **API or schema changes:** Column semantics change (still a string column, but now holds a hash, not the raw token) — no type change needed but a data-format change.
    - **Migration requirements:** **Requires careful sequencing to avoid logging out every active user:** existing sessions have their raw token stored, not a hash — a naive migration (hash all existing values in place) would make every currently-issued cookie unrecognizable, since the cookie itself still holds the raw value which would no longer match the now-hashed stored value. Recommended approach: (1) deploy code that hashes new sessions going forward while still being able to look up legacy (unhashed) rows by raw value as a fallback; (2) allow legacy sessions to age out naturally via their existing 7-day expiry rather than force-migrating them; (3) once confirmed no legacy-format rows remain (7+ days post-deploy), remove the raw-value lookup fallback.
    - **Backward-compatibility concerns:** See migration requirements — this is the primary risk in this ticket and must not be rushed.
    - **Rollout order:** High priority given the direct database-read-compromise exposure, but the migration's natural-aging-out design means full completion takes about a week from initial deploy.
    - **Tests required:** Confirm new sessions are stored hashed; confirm existing (pre-migration) sessions continue to authenticate correctly during the transition window; confirm a direct DB query post-transition shows no raw session-token values remaining.
    - **Observability required:** Metric on the proportion of legacy (unhashed) vs. new (hashed) session rows during the transition window, to confirm natural expiry is proceeding as expected before removing the fallback.
    - **Rollback plan:** The dual-lookup fallback code is safe to leave in place indefinitely if needed; only remove it once confident no legacy rows remain.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** No raw, directly-usable session token exists in the database once the transition period completes.
    - **Definition of done:** Dual-lookup code deployed; transition period completed with zero user-facing disruption; raw-value fallback removed; verified via direct DB query.
    - **Status: CODE COMPLETE, OPERATIONAL ROLLOUT NOT STARTED (2026-07-19).** Implemented exactly
    per the ticket's recommended rollout, phase 1 only (phases 2/3 are inherently operational —
    see Unresolved). `packages/server/src/session/session.repository.ts` now hashes (SHA-256)
    every new session's token before writing it, directly mirroring `sso.service.ts`'s already-
    correct `SsoSession.browserToken` pattern — no new cryptographic approach, per the ticket's own
    boundary. A new `resolveByRawToken` helper centralizes lookup (hash first, raw-value fallback
    on miss) and every call site that previously queried `sessionToken` directly with a raw value
    now goes through it: `session.service.ts`'s `validateSession` (every authenticated request) and
    `getUserSessions`'s `isCurrent` comparison (a direct `===` against a raw value that would have
    silently broken permanently the moment hashing shipped — caught and fixed here as part of the
    same change, not a separate bug). `findByToken`/`revoke` (which operate on the row's own `id`,
    never a secret) were correctly left untouched. **No backfill migration** — deliberately, per the
    ticket's own migration-requirements reasoning; existing rows age out naturally over their
    remaining ~7-day lifetime. New `metricsService` counters
    `sessionTokenLookupsHashed`/`sessionTokenLookupsLegacy` satisfy the required transition-window
    observability. Tests: `packages/server/src/session/__tests__/session-token-hashing.test.ts`
    (6/6 passing, real in-memory Prisma simulation), including the ticket's own required legacy-
    session test and a direct-query check that stored values are hashes, never raw tokens. Full
    suite: 64 files / 275 tests passing; `tsc --noEmit` clean; build succeeds. Docs updated:
    `AUTHENTICATION-SESSION-REVIEW.md` (Finding SESSION-04), `SECURITY-CONTROL-MATRIX.md` (SESS-02).
    **Not fully closed:** this ticket's own "Definition of done" explicitly requires the ~7-day
    transition period to actually complete in production, the raw-value fallback to then be
    removed, and a final direct-DB verification — none of which can happen inside this sandboxed,
    no-live-DB engagement. Do not treat this as deployed/complete; only the code half is done.

    ### SEC-051 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-05 (MEDIUM)
    - **Title:** Extend "revoke all sessions" to also revoke refresh and access tokens
    - **Security objective:** Ensure the platform's primary self-service "I think I'm compromised" action actually terminates all forms of standing access, not only `UserSession` rows.
    - **Affected packages/files:** `packages/server/src/session/session.repository.ts` (`revokeAllUserSessions`); `packages/server/src/token/token.service.ts`.
    - **Current vulnerable behavior:** `revokeAllUserSessions` only touches `UserSession` rows; a stolen refresh token continues to silently mint fresh access tokens via silent refresh, entirely unaffected.
    - **Required target behavior:** The action also revokes all of the user's `RefreshToken` rows and blacklists outstanding `AccessToken`s, ideally sharing implementation with SEC-024/SEC-049's revocation logic.
    - **Implementation boundaries:** Reuse the same bulk-revocation primitives referenced throughout this section's tickets — this is a strong candidate to consolidate into one shared, well-tested "revoke everything for this user" internal function called from `revokeAllUserSessions`, `changePassword`/`resetPassword` (SEC-024), and `suspend()` (SEC-049), rather than four separate implementations of the same logic.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None — this is a strict correctness improvement matching the action's documented/expected behavior.
    - **Rollout order:** High priority; strongly recommend implementing the shared "revoke everything" primitive here first if SEC-024/SEC-049 haven't already established it, then having those tickets call into it.
    - **Tests required:** Issue a session and a refresh token, call revoke-all-sessions, then attempt a silent token refresh using the pre-existing refresh token; assert rejection.
    - **Observability required:** Audit log entry confirming full-scope revocation occurred.
    - **Rollback plan:** Revert to session-only revocation; safe.
    - **Dependencies on other tickets:** Strong implementation-sharing relationship with SEC-024 and SEC-049 — recommend sequencing this ticket first if the shared primitive doesn't yet exist, or building it collaboratively across all three.
    - **Acceptance criteria:** "Revoke all sessions" leaves no refresh or access token functional for the affected user.
    - **Definition of done:** Shared revocation primitive implemented (if not already); wired into this action; test passing; deployed.
    - **Status: CLOSED (2026-07-19).** Per the ticket's own strong recommendation, a new shared
    primitive — `packages/server/src/security/security-revocation.service.ts`'s
    `securityRevocationService.revokeAllForUser(userId, trigger, ip?, userAgent?)` — consolidates
    what were three independent implementations of the same session+token revocation logic:
    `user.service.ts`'s `changePassword`/`resetPassword` cascade (SEC-024, refactored into a thin
    delegating wrapper preserving its existing signature/call sites), `internal-admin/users.service.ts`'s
    `suspend()` (SEC-049, retrofitted — closing that ticket's own previously-flagged residual
    token-revocation gap as a direct consequence), and `session.controller.ts`'s self-service
    `revokeAllSessions` action (this finding's own direct target — previously the only one of the
    three that revoked sessions but never tokens at all). All three now share one
    `SECURITY_REVOCATION_CASCADE` audit event, distinguished by a `trigger` value
    (`"password_change"`, `"password_reset"`, `"admin_suspend"`, `"revoke_all_sessions"`) — no new
    `AuditAction` enum value needed. Tests:
    `packages/server/src/security/__tests__/revoke-all-sessions-tokens.test.ts` (2/2, real
    in-memory Redis + Prisma simulation), including the ticket's own required test (issue a session
    and refresh token, revoke all, confirm the refresh token is rejected on its next use via
    `tokenService.rotateRefreshToken`'s genuine reuse-detection path) and the unified audit event
    firing with accurate counts. `packages/server/src/session/__tests__/revoke-all-sessions-route.test.ts`
    (1/1) confirms the route wiring. SEC-049's own tests were updated to reflect `suspend()` now
    also revoking tokens. Full suite: 66 files / 278 tests passing; `tsc --noEmit` clean; build
    succeeds. Docs updated: `AUTHENTICATION-SESSION-REVIEW.md` (Finding SESSION-05 status, plus
    SESSION-03's SEC-049 status note updated to reflect the closed gap), `SECURITY-CONTROL-MATRIX.md`
    (SESS-10, RTOK-11, DISABLE-06 now fully VERIFIED). No unresolved risk — this finding, and the
    SEC-047/048/049 trio's last remaining gap, can now be considered fully closed.

    ### SEC-052 — `HIGH_PRIORITY`
    - **Related findings:** SESSION-07 (merged with MFA-05 per `AUDIT-VALIDATION.md`, MEDIUM)
    - **Title:** Bind the legacy dashboard-login MFA-pending state to a server-issued opaque challenge token
    - **Security objective:** Close the session-continuity gap in the legacy `/verify-mfa` dashboard-login path, matching the already-correct `sessionId:userId`-scoped binding used by the `/oauth/security/*` surface.
    - **Affected packages/files:** `packages/server/src/users/auth.controller.ts` (`login`, `verifyMfa`).
    - **Current vulnerable behavior:** `mfa:pending:{userId}` is a bare-`userId`-keyed Redis entry with no session-continuity proof, unlike the OAuth-flow surface's `security-step:pending:{sessionId}:{userId}` pattern.
    - **Required target behavior:** Step 1 (password success) generates and returns a server-issued, single-use, unguessable challenge token (in addition to or instead of relying on `userId` alone); step 2 (`verifyMfa`) requires this token as an additional parameter, binding it to the specific login attempt.
    - **Implementation boundaries:** Mirror the existing, already-correct `/oauth/security/*` binding pattern as closely as possible for consistency across the codebase's two MFA-enforcement surfaces — ideally, unify both surfaces onto one shared binding mechanism as part of this ticket if scope allows, rather than building a second slightly-different correct implementation.
    - **API or schema changes:** The `login` response (when MFA is required) gains a new field (the challenge token); `verifyMfa`'s request body gains a new required field. This is a breaking change to the login flow's contract — frontend (`apps/accounts`, `apps/authcore-console`, `apps/oauth`) must be updated to pass this token through.
    - **Migration requirements:** None to data (Redis-only, ephemeral state).
    - **Backward-compatibility concerns:** Requires coordinated frontend deployment across all apps using the legacy dashboard-login MFA flow.
    - **Rollout order:** High priority; requires frontend coordination similar to SEC-035 — sequence accordingly.
    - **Tests required:** Complete step 1 as user A, then attempt step 2 for user A's `userId` from a different, unrelated client context supplying only a valid TOTP code with no challenge-token continuity; assert rejection post-fix.
    - **Observability required:** Log rejected step-2 attempts lacking valid challenge-token continuity distinctly, as a potential attack signal.
    - **Rollback plan:** Revert to `userId`-only binding; safe, though re-introduces the original gap — treat this as a last resort, not a routine rollback option.
    - **Dependencies on other tickets:** Frontend coordination is a soft dependency (tracked outside this backend-focused backlog).
    - **Acceptance criteria:** Completing step 2 of the legacy dashboard-login MFA flow requires proof of continuity with the specific step-1 attempt, not merely the correct `userId` and TOTP code.
    - **Definition of done:** Challenge-token mechanism implemented; frontend updated and coordinated; test passing; deployed.
    - **Status:** `IMPLEMENTED (pending deployment)`. `login()` now mints a `crypto.randomBytes(32)` opaque `challengeToken`, stores `mfa:pending:{challengeToken} -> {userId}` (5-min TTL) instead of the bare-`userId`-keyed entry, and returns `challengeToken` in the MFA-required response. `verifyMfa()` requires `challengeToken` in the request body, looks up the pending state by that token, and cross-checks the stored `userId` against the client-supplied one — mismatch and not-found both return the same generic `401 invalid_state` (no distinguishing signal in the response), but are logged distinctly server-side via a new `auditService.logMfaChallengeInvalid()` (reuses the existing `MFA_FAILED` action with `metadata: { reason: "invalid_challenge_token_continuity" }` — no new enum value/migration needed). Frontend updated across all three affected apps: `apps/accounts` and `apps/authcore-console` (both `context/auth-context.tsx` + `app/auth/login/page.tsx`), `apps/oauth` (`app/login/page.tsx` passes `challenge_token` via the `/mfa` redirect's query string; `app/mfa/page.tsx` reads it back and includes it in the `verify-mfa` call), and `apps/admin` (`context/auth-context.tsx` + `app/auth/login/page.tsx` — the admin app proxies through the same `authController.login`/`verifyMfa` via `/internal-admin/auth/*`, so it required the same fix). Test: `packages/server/src/users/__tests__/mfa-challenge-token-continuity.test.ts` (5 tests, covers the ticket's required scenario, a foreign-user-token reuse attempt, a missing-token rejection, and single-use-token enforcement) — all passing. Full server test suite (283 tests/67 files) and `tsc --noEmit` clean across `packages/server` and all four frontend apps post-change. Remaining before this can be marked fully closed: this ticket's own frontend-coordination requirement is code-complete but **not yet deployed** — per the ticket's own "Rollout order" note ("requires frontend coordination similar to SEC-035 — sequence accordingly"), backend and all four frontends must ship together, since old frontend builds calling `/verify-mfa` without `challengeToken` will get hard-rejected (400) post-deploy. No gradual-rollout/dual-read path exists for this change (unlike SEC-050's deliberately dual-lookup approach) because the pending-MFA state itself is 5-minute-TTL ephemeral Redis data, not a persisted record needing a transition window.
    - **Related findings:** SESSION-08 (LOW)
    - **Title:** Align `session_token` cookie `maxAge` with the actual server-side session expiry
    - **Security objective:** Remove the configuration-clarity gap between the cookie's 30-day client-side `maxAge` and the server-side `UserSession.expiresAt`'s 7-day window.
    - **Affected packages/files:** `packages/server/src/users/auth.controller.ts` (cookie-setting calls).
    - **Current vulnerable behavior:** `session_token` cookie carries `maxAge: 30 days` while the underlying session expires server-side after 7 days — not currently exploitable (server-side check is authoritative) but a maintainability/clarity risk.
    - **Required target behavior:** Cookie `maxAge` matches the server-side `SESSION_TTL` value (7 days), or the two values are explicitly documented as intentionally different if a future idle-timeout feature is planned to use the gap deliberately.
    - **Implementation boundaries:** Simple constant alignment; confirm with the team whether the 30-day value was intentional (e.g. planned future idle-timeout work) before changing it, per the original finding's suggestion.
    - **API or schema changes:** None.
    - **Migration requirements:** None.
    - **Backward-compatibility concerns:** None — tightening the cookie's client-side lifetime to match the already-authoritative server-side check has no functional effect on legitimate sessions.
    - **Rollout order:** Trivial, no urgency, good bundling candidate with other small hygiene tickets.
    - **Tests required:** None beyond a configuration-value assertion.
    - **Observability required:** None.
    - **Rollback plan:** Trivial revert.
    - **Dependencies on other tickets:** None.
    - **Acceptance criteria:** Cookie `maxAge` and server-side session expiry are consistent (or their intentional difference is documented).
    - **Definition of done:** Value aligned or documented; deployed.
    - **Status:** `IMPLEMENTED (pending deployment)`. All four `session_token` cookie-setting call sites — `auth.controller.ts`'s social-callback handler, `login()`, and `verifyMfa()`, plus `passkey.controller.ts`'s passkey-login handler (same cookie/mechanism, not separately listed in this ticket's affected-files but fixed alongside since it carried the identical mismatch) — now set `maxAge: 7 * 24 * 60 * 60 * 1000` matching `session.service.ts`'s `SESSION_TTL`. No intentional-difference case was found (no planned idle-timeout feature referencing the old 30-day value), so alignment was the correct choice over documentation. Test: `packages/server/src/users/__tests__/session-token-cookie-maxage.test.ts` (2 tests — plain-login and MFA-verified-login paths — asserting `Max-Age=604800` on the `Set-Cookie` header), both passing. Full server test suite (285 tests/68 files) and `tsc --noEmit` clean. Purely a client-side cookie-lifetime tightening; the server-side `expiresAt` check was already authoritative pre-fix, so this has no functional effect on legitimate sessions and carries no rollout risk — safe to deploy independently of any frontend change.

    ---

    ## 7. Abuse Protection

    *No Phase 0/1 findings map to this category — abuse-resistance tickets (rate-limit distribution, JWKS flooding beyond SEC-015, internal-admin rate limiting, etc.) belong to `SECURITY-HARDENING-ROADMAP.md`'s Phase 2 and are out of scope for this backlog. See the roadmap's Phase 2 section for the source findings (ABUSE-01 through ABUSE-04) to be ticketed in a follow-up backlog.*

    ## 8. Monitoring & Operational Controls

    *No Phase 0/1 findings map to this category — audit-logging-coverage, alerting, and CI/CD tickets (LOG-01, LOG-02, INFRA-06, etc.) belong to `SECURITY-HARDENING-ROADMAP.md`'s Phase 2 and are out of scope for this backlog. See the roadmap's Phase 2 section for the source findings to be ticketed in a follow-up backlog.*

    ---

    ## Dependency Graph

    ```mermaid
    graph TD
        subgraph "Phase 0 — Release Blockers"
            SEC001[SEC-001 TENANT-01]
            SEC006[SEC-006 OAUTH-01]
            SEC021[SEC-021 API-01]
            SEC017[SEC-017 MFA-01]
        end

        subgraph "Tenant Isolation"
            SEC002[SEC-002 rotate-secret ownership]
            SEC003[SEC-003 legacy admin migration]
            SEC004[SEC-004 consolidate audit gates]
            SEC005[SEC-005 API-key auth research]
        end

        subgraph "Token / Code Correctness"
            SEC007[SEC-007 atomic auth-code]
            SEC008[SEC-008 tokenEndpointAuthMethod]
            SEC009[SEC-009 access-token iss/aud]
            SEC010[SEC-010 SDK iss/aud]
            SEC011[SEC-011 ID-token scope gate]
            SEC012[SEC-012 no-store header]
            SEC013[SEC-013 revoke ownership]
            SEC014[SEC-014 offline_access gate]
            SEC015[SEC-015 JWKS caching+RL]
            SEC016[SEC-016 remove console.log]
        end

        subgraph "Signing-Key / Secret Protection"
            SEC018[SEC-018 encrypt webhook secret]
            SEC019[SEC-019 emergency key revoke]
            SEC020[SEC-020 kid ownership check]
        end

        subgraph "Account Recovery / Auth Bypasses"
            SEC022[SEC-022 password screening]
            SEC023[SEC-023 fix HIBP URL]
            SEC024[SEC-024 revoke on pwd change/reset]
            SEC025[SEC-025 lockout DoS mitigation]
            SEC026[SEC-026 timing side-channel]
            SEC027[SEC-027 rate-limit verify-email]
            SEC028[SEC-028 TOTP replay]
            SEC029[SEC-029 backup-code atomic]
            SEC030[SEC-030 reset-token atomic]
            SEC031[SEC-031 block last-MFA removal]
            SEC032[SEC-032 rate-limit MFA routes]
            SEC033[SEC-033 userVerification required]
            SEC034[SEC-034 passkey challenge finally]
            SEC035[SEC-035 passkey removal step-up]
            SEC036[SEC-036 algorithm allowlist]
            SEC037[SEC-037 passkey fail audit log]
            SEC038[SEC-038 GitHub verified email]
            SEC039[SEC-039 provider nonce/PKCE]
        end

        subgraph "Refresh-Token Replay Containment"
            SEC040[SEC-040 harden rotation opt-out]
            SEC041[SEC-041 transactional JSON rotation]
            SEC042[SEC-042 absolute refresh lifetime]
            SEC043[SEC-043 restrict JSON refresh to confidential]
        end

        subgraph "Session / Cookie Hardening"
            SEC044[SEC-044 revoke SsoSession on logout]
            SEC045[SEC-045 stop trusting x-app-type]
            SEC046[SEC-046 per-app subdomain cookies]
            SEC047[SEC-047 revoke on App deactivation]
            SEC048[SEC-048 revoke on Client disablement]
            SEC049[SEC-049 revoke on User suspension]
            SEC050[SEC-050 hash session token]
            SEC051[SEC-051 revoke-all covers tokens]
            SEC052[SEC-052 MFA challenge token]
            SEC053[SEC-053 align cookie maxAge]
        end

        %% Explicit dependencies
        SEC009 --> SEC010
        SEC008 --> SEC043
        SEC003 --> SEC004
        SEC024 -.shared primitive.-> SEC051
        SEC049 -.shared primitive.-> SEC051
        SEC044 -.same release wave.-> SEC024
        SEC040 -.data scoping informs.-> SEC042
        SEC045 -.precedes.-> SEC046
        SEC022 -.same validator chain.-> SEC023
        SEC007 -.same TOCTOU pattern.-> SEC029
        SEC007 -.same TOCTOU pattern.-> SEC030

        %% Phase 0 items ship first, independent of each other
        SEC001 -.no deps.-> SEC002
        SEC006 -.no deps, same release wave as.-> SEC021
        SEC017 -.longer migration tail.-> SEC018

        style SEC001 fill:#ff4444,color:#fff
        style SEC006 fill:#ff4444,color:#fff
        style SEC021 fill:#ff4444,color:#fff
        style SEC017 fill:#ff4444,color:#fff
    ```
