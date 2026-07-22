# AuthCore Multi-Tenancy & Authorization Review — Phase 4

> Companion to `OAUTH-OIDC-SECURITY-REVIEW.md`, `AUTHENTICATION-SESSION-REVIEW.md`, and `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`. This document covers authorization-domain separation (internal admin / workspace-developer / Application end-user), a route-by-route authorization inventory, and multi-tenancy (BOLA/IDOR) findings. No fixes were applied. Same test-coverage baseline as every prior phase: **zero automated tests exist anywhere in the repository** — every claim below is a static code trace.

---

## 1. Authorization-Domain Separation

AuthCore's three named domains map to genuinely distinct database models and middleware, with one caveat:

| Domain | Backing tables | Middleware | Verdict |
|---|---|---|---|
| 1. Internal AuthCore administrators | `AdminUserRole`, `AdminRole`, `AdminPermission`, `AdminRolePermission`, `AdminAuditLog` | `requireInternalAdmin` + `requirePermission("authcore.*")` (`admin-permission.middleware.ts`) | **VERIFIED structurally separate.** `permission.service.ts` contains an explicit code comment: admin RBAC is "completely separate from the developer-facing `User.role` field and from workspace/organization permissions." Confirmed by reading every route under `internal-admin.routes.ts` — all ~40 endpoints require `authenticate` + `requireInternalAdmin` + a specific `authcore.*` permission string resolved exclusively via `AdminUserRole` joins. No workspace role or Application-RBAC role can satisfy this check, and no `/internal-admin/*` route is reachable through an ordinary customer/developer session or OAuth access token. |
| 2. Workspace / developer collaboration | `Workspace` (single `ownerId` field — no membership table), `Application`, `OAuthClient` | `requireWorkspace`, `requireApplication`, `requireClient` | **VERIFIED separate from Domain 1; structurally simpler than the spec implies — see Finding TENANT-02.** |
| 3. Developer Application end-user authorization | `ApplicationRole`, `ApplicationPermission`, `ApplicationRolePermission`, `ApplicationUserRole`, `ApplicationGroup*` | `requireApplication` (route-level) + `loadOwnedRole`/`loadOwnedGroup`-style per-resource ownership checks | **VERIFIED separate from Domains 1 and 2.** Confirmed distinct schema blocks (`ApplicationRole` etc. vs. `AdminRole` etc. vs. `Workspace`). |

**One confirmed overlap, inside Domain 2 itself (not between domains 1 and 2 as literally asked, but adjacent and worth flagging — see Finding TENANT-02):** a legacy field, `User.role` (a `Role` enum defaulting to `USER`), is checked directly as `req.user!.role === "ADMIN"` in numerous places scattered across the workspace/developer domain's own code: `middleware/auth.middleware.ts` (`requireAdmin`), `middleware/oauth-auth.middleware.ts`, `middleware/application.middleware.ts`, `middleware/client.middleware.ts`, `applications/application.controller.ts` (four call sites), `clients/client.controller.ts` (two call sites), and `session/session.controller.ts`. This flag acts as a **global ownership-check bypass** — any `User` row with `role==="ADMIN"` can read/mutate *any* Application or OAuth Client, not just ones they own — and separately gates a parallel set of "legacy admin" routes (`GET /applications` [listAll], `GET /clients` [listAll], the admin-only half of `/audit/*`, and `GET /metrics`). `admin-permission.middleware.ts` itself contains a comment explicitly warning against this exact pattern ("Never perform permission checks like `if (user.role === 'ADMIN')`"), confirming the codebase's own authors treat it as deprecated technical debt that was never fully removed, not a sanctioned second admin path.

**Second confirmed overlap: two separate global-audit-visibility surfaces exist.** `/audit/*`'s admin-gated routes (`GET /`, `/today`, `/stats`, `/user/:userId`, `/client/:clientId`, `/correlation/:correlationId`) are gated by the legacy `requireAdmin` (`User.role==="ADMIN"`) inside the workspace/developer domain's own router file, while `/internal-admin/audit-logs` provides equivalent-in-concept cross-tenant audit visibility through the proper `AdminRole`/`requirePermission("authcore.audit_logs.read")` system. These are two different code paths, gated by two different mechanisms, that both grant platform-wide audit visibility — see Finding TENANT-03.

## 2. Route-by-Route Authorization Inventory

Exhaustive inventory of every route file under `packages/server/src`. **Auth mw legend:** `authenticate` = `middleware/auth.middleware.ts` (cookie session or Bearer/cookie access token); `oauth-authenticate` = `middleware/oauth-auth.middleware.ts`; `requireAdmin` = **legacy** `User.role==="ADMIN"` check; `requireInternalAdmin`/`requirePermission` = proper `AdminRole` system.

### `discovery.routes.ts` (mounted `/`)
| Method | Path | Auth | Permission | Tenant boundary | Ownership | Service enforcement | Tests | Status |
|---|---|---|---|---|---|---|---|---|
| GET | `/.well-known/openid-configuration` | none | none | n/a (global) | n/a | intentionally public | NONE | VERIFIED |

### `oauth/oauth.routes.ts` (mounted `/oauth`) — Domain 3
| Method | Path | Auth | Permission | Tenant boundary | Ownership | Status |
|---|---|---|---|---|---|---|
| GET | `/authorize` | none (`rateLimitByIp`) | n/a | derived from `client_id` in controller | n/a — public entry | VERIFIED (Phase 2 traced this controller in depth) |
| POST | `/callback`, `/consent`, `/deny` | none | n/a | Redis-session-derived | **n/a — Finding OAUTH-01 (CRITICAL, Phase 2)** | See `OAUTH-OIDC-SECURITY-REVIEW.md` |
| POST | `/token` | none (`rateLimitByIp("auth")`) | client credential in controller | client_id/secret | — | VERIFIED (Phase 2) |
| GET | `/userinfo`, `/effective-access` | `oauth-authenticate` | none | self (`req.user.id`) | n/a (self) | VERIFIED |
| POST | `/revoke` | `oauth-authenticate` | none | token owner | see Phase 2 Finding OAUTH-11 | PARTIAL |
| GET/POST | `/sso/*`, `/providers/:provider/*` | none (rate-limited) | n/a | Redis-session-derived (see `AUTHENTICATION-SESSION-REVIEW.md` §5) | n/a | VERIFIED |
| POST | `/security/*` | none — gated by Redis `security-step:pending` record instead | n/a | session-scoped | n/a | VERIFIED (intentional design) |
| POST/GET/DELETE | `/account/*` (security-verification, MFA, passkeys) | `oauth-authenticate` | none | self | n/a (self) | VERIFIED |

Note: `oauth-auth.middleware.ts` defines its own `requireAdmin` (`role!=="ADMIN"` check) but it is **never imported/used anywhere in `oauth.routes.ts`** — dead code; no admin route is reachable via an OAuth access token.

### `users/users.routes.ts` (mounted `/users`) — underlies all three domains via account self-service
| Method | Path | Auth | Ownership | Status |
|---|---|---|---|---|
| POST | `/signup/*`, `/login`, `/verify-mfa`, `/forgot-password`, `/reset-password` | none (rate-limited) | n/a | VERIFIED |
| GET | `/auth/google*`, `/auth/github*` | none | n/a | VERIFIED (Phase 3) |
| POST | `/logout` | `authenticate` | self | VERIFIED |
| GET/PUT | `/me`, POST `/me/change-password`, `/me/send-verification` | `authenticate` | self | VERIFIED |
| GET | `/verify-email` | none (token-based) | n/a | VERIFIED (Phase 3) |
| GET/POST | `/me/security-verification/*`, `/me/mfa/*` | `authenticate` | self | VERIFIED |
| GET | `/me/consents` | `authenticate` | self | VERIFIED |
| DELETE | `/me/consents/:clientId` | `authenticate` | **UNVERIFIED** — controller not confirmed to scope deletion strictly to `req.user.id`'s own consent row | PARTIAL |

### `passkeys/passkey.routes.ts` (mounted `/users`)
| Method | Path | Auth | Ownership | Status |
|---|---|---|---|---|
| GET/POST | `/me/passkeys*` | `authenticate` | self (Phase 3 confirmed `req.user!.id` only, no client-supplied userId) | VERIFIED |
| DELETE | `/me/passkeys/:id` | `authenticate` | Phase 3 confirmed: `passkey.userId !== req.user!.id → 404` | VERIFIED (corrects this doc's own earlier-pass UNVERIFIED note — Phase 3's dedicated passkey trace confirmed the check) |
| POST | `/login/passkey/*` | none (rate-limited) | n/a — public discoverable-credential login | VERIFIED |

### `session/session.routes.ts` (mounted `/sessions`)
All routes `authenticate`-gated with explicit ownership checks confirmed in Phase 2 (`session.userId !== req.user!.id && req.user!.role !== "ADMIN"` → 403). **Note the ownership bypass uses the legacy `User.role` flag**, not `AdminRole` — consistent with §1's finding. VERIFIED overall, WEAK on the specific admin-bypass mechanism.

### `workspaces/workspaces.routes.ts` (mounted `/workspaces`) — Domain 2
| Method | Path | Auth | Ownership | Status |
|---|---|---|---|---|
| POST | `/` | `authenticate` + rate limit | creates for `req.user!.id` | VERIFIED |
| GET | `/mine` | `authenticate` | `listMine(req.user!.id)` | VERIFIED |
| GET/PUT | `/:id` | `authenticate` + rate limit | `workspaceService.requireOwned(id, req.user!.id)` — throws 403 if `workspace.ownerId !== ownerId` | VERIFIED |

### `applications/applications.routes.ts` (mounted `/applications`) — Domain 2
| Method | Path | Auth | Ownership | Status |
|---|---|---|---|---|
| GET | `/:id/sessions`,`/signing-keys`,`/api-keys`,`/webhooks`,`/security-stats` | `authenticate` + `requireApplication` | `application.ownerId === req.user!.id \|\| role==="ADMIN"` | VERIFIED |
| POST | `/` | `authenticate` + `requireWorkspace` + rate limit | workspace-derived | VERIFIED |
| GET | `/mine` | `authenticate` + `requireWorkspace` | workspace-derived | VERIFIED |
| GET/PUT/DELETE/`/purge`/`/activate` | `/:id` | `authenticate` only (no route-level middleware) | **inline controller check** `isOwner \|\| isAdmin` for GET/DELETE/purge/activate; PUT's underlying service-layer ownership check was **not confirmed** (service not read) | VERIFIED for read/delete/activate; **PARTIAL for update** |
| GET/POST | **`/:id/oauth-clients`** | `authenticate` + `requireApplication` | `application.ownerId === req.user!.id \|\| role==="ADMIN"` — **remediated, Ticket SEC-001 / Finding TENANT-01** | VERIFIED |
| GET/PUT/DELETE | **`/:id/oauth-providers/:provider`** | `authenticate` + `requireApplication` | `application.ownerId === req.user!.id \|\| role==="ADMIN"` — **remediated, Ticket SEC-001 / Finding TENANT-01** | VERIFIED |
| GET | `/` (listAll) | `authenticate` + legacy `requireAdmin` | global | WEAK (legacy flag, §1) |

### `applications/application-users.routes.ts` (mounted `/applications/:id/users`)
Router-level `authenticate, requireApplication`. All sub-routes (`GET /`, `GET/POST/DELETE /:userId`, suspend/unsuspend, `/roles/:roleId`) additionally use compound-key (`userId_applicationId`) lookups or explicit `applicationId` filters. **VERIFIED throughout.**

### `identity/{permission,role,group}.routes.ts` (mounted `/applications/:id/{permissions,roles,groups}`)
All three routers apply `authenticate, requireApplication` at the top; every sub-resource controller additionally re-verifies `resource.applicationId === applicationId` before use/mutate (`loadOwnedRole`, `loadOwnedGroup`, inline checks in `permission.controller.ts`). **VERIFIED throughout**, including deletion being blocked (not cascaded) while a Role/Group is still referenced by users/groups (`409 role_in_use`).

### `clients/clients.routes.ts` (mounted `/clients`) — Domain 2
| Method | Path | Auth | Ownership | Status |
|---|---|---|---|---|
| GET | `/:id` | `authenticate` | inline `isOwner \|\| isAdmin` | VERIFIED |
| PUT | `/:id` | `authenticate` + rate limit | `clientRepository.isOwner(...)`, no admin bypass here | VERIFIED |
| POST | `/:id/rotate-secret` | `authenticate` + `rateLimitByUser("sensitive")` | Controller itself performs no ownership check, but `clientService.rotateSecret` calls `clientRepository.isOwner(clientId, userId)` and rejects with 403 before touching the secret — confirmed via Ticket SEC-002 (7/7 tests passing, see `client-service-rotate-secret.test.ts` and `rotate-secret-route.test.ts`) | **VERIFIED** |
| DELETE | `/:id` | `authenticate` | `isOwner \|\| isAdmin` | VERIFIED |
| GET | `/` (listAll) | `authenticate` + legacy `requireAdmin` | global | WEAK (legacy flag) |

### `keys/keys.routes.ts`, `webhooks/webhooks.routes.ts`, `api-keys/api-keys.routes.ts`, `clients/client-sessions.routes.ts` (all mounted `/clients/:id/*`)
All four routers apply `authenticate, requireClient` at the router level (`client.application.ownerId === req.user!.id \|\| role==="ADMIN"`), and the webhooks/api-keys controllers **additionally** re-verify `existing.ownerId === req.user!.id && existing.oauthClientId === oauthClientId` on update/delete — genuine belt-and-suspenders. `keys.routes.ts`'s JWKS route (`GET /.well-known/jwks.json`) is intentionally public (no auth, confirms client existence only). `client-sessions.routes.ts`'s `POST /:sessionId/revoke` scopes by `oauthClientId` but whether the underlying service re-confirms the target session actually belongs to that client was **not confirmed** — flagged PARTIAL. **Otherwise VERIFIED throughout.**

### `audit/audit.routes.ts` (mounted `/audit`)
| Method | Path | Auth | Ownership | Status |
|---|---|---|---|---|
| GET | `/mine`, `/usage-summary` | `authenticate` + `requireWorkspace` | workspace-derived, confirmed non-widenable by query param | VERIFIED |
| GET | `/mine/client/:clientId` | `authenticate` **only** | `getMyClientEvents` → `prisma.oAuthClient.findFirst({ where: { id, application: { ownerId } } })` returns null (404) if not owned — **actually VERIFIED on closer inspection (audit-domain agent traced the controller directly), correcting the route-inventory agent's PARTIAL flag** | VERIFIED |
| GET | `/`,`/today`,`/stats`,`/user/:userId`,`/client/:clientId`,`/correlation/:correlationId` | `authenticate` + legacy `requireAdmin` | global | WEAK (legacy flag, §1 Finding TENANT-03) |

### `health/health.routes.ts`, `metrics/metrics.routes.ts`, `plans/plans.routes.ts`
`/health*`: no auth (intentional). `GET /metrics`: `authenticate` + legacy `requireAdmin` (WEAK). `GET /metrics/prometheus`: **no auth at all**. `GET /plans`: `authenticate` only, no admin/permission check — acceptable, read-only global pricing catalogue with no per-tenant data.

### `internal-admin/internal-admin.routes.ts` (mounted `/internal-admin`) — Domain 1
Router-level `authenticate, requireInternalAdmin`; every one of ~40 sub-routes additionally requires a specific `authcore.*` permission string resolved via `AdminUserRole`. **VERIFIED throughout** — see §1 for the domain-separation evidence. Full per-route permission list confirmed 1:1 (users, applications, oauth-clients, workspaces, audit-logs, security-events, sessions, signing-keys, api-keys, emails, administrators, plans).

## 3. Multi-Tenancy Checklist Results

| Scenario | Verdict | Evidence |
|---|---|---|
| Cross-workspace access to Applications/OAuthClients/ApiKeys/Webhooks/SigningKeys | **VERIFIED safe** | `requireWorkspace`/`requireApplication`/`requireClient` each independently re-derive and check ownership from the DB, not from client-supplied context. |
| Cross-Application access to OAuth clients / provider config | **VERIFIED safe — remediated, Ticket SEC-001 / Finding TENANT-01** | `requireApplication` now applied to `/:id/oauth-clients` and `/:id/oauth-providers/:provider`; see §2 and `applications-tenant-isolation.test.ts`. |
| Cross-client access to API keys / webhooks / signing keys | **VERIFIED safe** | Double-checked at both middleware and controller layers. |
| User-controlled tenant identifiers trusted on writes | **VERIFIED absent** | `req.workspaceId`/`applicationId`/`clientId` are always re-derived from an already-verified relationship, not taken raw from body/query. |
| Mass assignment | **VERIFIED absent** | Every checked update endpoint (`applicationService.update`, `clientController.update`, `workspaceService.update`) is gated by an explicit zod schema restricting fields before reaching Prisma; no raw `...req.body` spread into an `update()` call was found anywhere. |
| Role escalation (self-service) | **VERIFIED absent** | No endpoint lets an `ApplicationUser` or workspace actor assign themselves a role; all role-assignment paths are owner/admin-gated and cross-check `role.applicationId`. |
| Owner removal / last-owner-of-workspace | **NOT_APPLICABLE — no membership model exists** | `Workspace` has a single `ownerId` field, not a membership/roles table; there is no "remove member" or "demote owner" operation to protect against. See Finding TENANT-02. |
| Invitation abuse | **NOT_APPLICABLE — feature doesn't exist** | Exhaustive case-insensitive grep for `invite` across `src/` returned zero matches in `workspaces`/`identity`. |
| Stale authorization caches | **VERIFIED absent** | `identityResolutionService.getEffectiveAccess` computes roles/permissions live from Postgres on every call — no Redis caching of authorization decisions exists anywhere (Redis usage in this audit's scope is limited to JWKS public-key caching, correctly invalidated on rotation). |
| Archived-role / delete-while-referenced | **VERIFIED safe** | Deletion is blocked (`409 role_in_use`), not cascaded, while a Role/Group is still referenced; archiving is explicitly non-destructive and archived roles continue resolving correctly. |
| Internal admin routes reachable via customer tokens | **VERIFIED absent** | `requireInternalAdmin` performs an independent `AdminUserRole` DB check that no ordinary session/access token, however privileged in its own domain, can satisfy. |
| Management API keys with excessive scope | **UNVERIFIED — see Finding TENANT-06** | `ApiKey` management (create/list/revoke) is correctly scoped to one `oauthClientId`, but no code path consuming an `ApiKey` value as a bearer credential for request authentication was located anywhere in the codebase during this pass. |

---

## Findings

### Finding TENANT-01
```
Finding ID: TENANT-01
Title: Missing ownership checks on Application OAuth-client and OAuth-provider management routes allow cross-tenant takeover of another Application's social-login configuration
Severity: CRITICAL
Confidence: High
Affected assets: Every Application's OAuth Client list and social-login (Google/GitHub) provider credentials
Affected components: packages/server/src/applications/applications.routes.ts (GET/POST /:id/oauth-clients, GET/PUT/DELETE /:id/oauth-providers/:provider), src/applications/application.controller.ts (listOAuthClients, createOAuthClient, listOAuthProviders, upsertOAuthProvider, removeOAuthProvider)
Attack prerequisites: Any valid, authenticated AuthCore account (any developer/workspace member) — no special privilege, no prior relationship with the target Application.
Attack scenario: Every sibling `:id` route on this same router (GET/PUT/DELETE/purge/activate on `/applications/:id`) is protected either by the `requireApplication` middleware or by an explicit inline `isOwner || isAdmin` check in the controller. The five OAuth-client/OAuth-provider routes are the sole exceptions — they are mounted with only `authenticate` and their controller bodies perform no ownership check at all: `listOAuthClients` returns `clientRepository.findAllByApplication(applicationId)` directly; `createOAuthClient` calls `clientService.createForApplication(applicationId, body)` directly (and that service itself never checks ownership either); `listOAuthProviders`/`upsertOAuthProvider`/`removeOAuthProvider` fetch the target Application only to confirm it exists (404 if not), never comparing `ownerId` to the caller. An attacker with any AuthCore account can therefore: (1) enumerate any Application's OAuth clients by ID; (2) create a new, attacker-controlled OAuth Client under a victim's Application, receiving a client secret and the ability to register redirect URIs trusted as belonging to that Application; (3) overwrite the Google/GitHub OAuth provider client ID and secret configured for a victim Application's "Sign in with Google/GitHub" flow with attacker-controlled values, which also silently flips that Application's `signInMethods` to include the provider; (4) delete a victim Application's provider configuration outright.
Technical evidence: applications.routes.ts:37-42 — five routes wired with only `authenticate`, no `requireApplication`; application.controller.ts:284-400 — all five corresponding handlers, contrasted directly against the neighboring update/deactivate/activate handlers a few lines above in the same file, which do perform `const isOwner = application.ownerId === req.user!.id; if (!isOwner && !isAdmin) throw 403`.
Current controls: None on these five specific routes; the pattern used correctly elsewhere in the same file (`requireApplication` middleware, or the inline isOwner/isAdmin check) was simply never applied here.
Why controls are insufficient: This is a straightforward omission, not a partial control — the exact fix pattern already exists one function away in the same file.
Validation-pass update (Phase 5): an independent re-trace confirmed the finding and refined two details. First, the two read routes (listOAuthClients, listOAuthProviders) were re-confirmed to leak configuration metadata (clientId, providerClientId, redirect config) but NOT secret values — client.repository.ts's findAllByApplication and client-oauth-provider.service.ts's listForClient both explicitly exclude secret fields from their select/mapping — so the read side is an IDOR/information-disclosure issue, not direct secret exfiltration; the write side (below) is what carries CRITICAL severity. Second, the upsertOAuthProvider impact was traced precisely into federated-identity.service.ts's actual consumption of provider credentials during a real "Sign in with Google/GitHub" flow: the attacker-supplied provider credentials genuinely ARE used server-side to build the redirect and perform the token exchange for real end users of the victim Application, but the resulting AuthCore session is still created for the real end user via their real Google/GitHub profile response (findOrCreateUser resolves the real user's real email) — the attacker does not directly receive the victim's AuthCore session through this specific vector. The precise, confirmed harms of the provider-hijack vector are: (a) real end users are shown a Google/GitHub consent screen belonging to the attacker's own OAuth app (a phishing/impersonation surface, since the attacker's app can be named/branded to resemble the victim Application), (b) the attacker's own registered provider app receives a valid Google/GitHub access token scoped to that real end user, usable to call Google/GitHub APIs on that user's behalf depending on requested scopes — a genuine data-exposure vector — and (c) legitimate social login for the victim Application is fully hijacked or broken until the developer notices and reverts it. The createOAuthClient vector (attacker registers a fully attacker-controlled OAuth client, complete with attacker-chosen redirect URIs, trusted as belonging to the victim's real Application) independently and more directly supports the "account takeover" framing, since a real end user completing a real-looking authorization flow for the victim Application can be redirected to the attacker's redirect_uri with a valid code/token. The overall CRITICAL rating is confirmed and unchanged — driven decisively by createOAuthClient alone even before considering the provider-hijack vector — but "enables systematic account takeover of the victim Application's end users" is more precisely stated as "enables attacker-controlled-client account-takeover, plus (via the provider-hijack sub-vector) consent-screen impersonation, third-party token exfiltration to an attacker-controlled OAuth app, and denial of legitimate social login," not that the attacker directly obtains the victim's AuthCore session through the provider-credential path specifically.
Likelihood: High — requires only an ordinary account and knowledge/guessing of an Application ID (UUIDs, not sequential, but discoverable via any prior interaction with the target Application, similar to the userId-discoverability discussion in Finding OAUTH-01).
Recommended remediation: Add `requireApplication` middleware (or the equivalent inline `isOwner || isAdmin` check already used by sibling routes) to all five routes: GET/POST `/:id/oauth-clients` and GET/PUT/DELETE `/:id/oauth-providers/:provider`.
Verification test: As user A (owning Application A), attempt to call each of the five routes with Application B's ID (owned by user B); assert 403/404 rejection once remediated (currently all five succeed).
Related standards: OWASP ASVS 5 V4 (Access Control — broken object-level and function-level authorization); instructions.md Part 7 (cross-Application access, "search for unsafe patterns... when a tenant predicate or prior authorization check is required").
```

**STATUS: REMEDIATED (Ticket SEC-001, `docs/security/SECURITY-REMEDIATION-BACKLOG.md`).** `requireApplication` middleware was added to all five routes in `packages/server/src/applications/applications.routes.ts`. Verified by: (1) direct code re-read confirming the middleware is now present and matches the pattern used by every sibling `:id` route; (2) a new integration test suite, `packages/server/src/applications/__tests__/applications-tenant-isolation.test.ts` (14 tests, all passing), exercising the real route wiring and the real `requireApplication` middleware against a mocked repository/service layer — covering non-owner rejection, owner success, admin bypass, unauthenticated rejection, and a nonexistent-application 404 for each of the five routes, plus a regression check on an already-protected sibling route. A minimal Vitest+Supertest test harness was bootstrapped for `packages/server` as part of this fix (the repository previously had zero test infrastructure). Not yet added as part of this ticket: a dedicated `CROSS_TENANT_ACCESS_DENIED` audit-log category (a `console.warn` was added to `requireApplication` as an interim measure); full audit-category work is tracked in the Phase 2 backlog per `SECURITY-HARDENING-ROADMAP.md`.

### Finding TENANT-02
```
Finding ID: TENANT-02
Title: A legacy global-admin flag (User.role==="ADMIN") is scattered across the workspace/developer domain as an ownership-check bypass, inconsistent with the platform's own documented RBAC policy
Severity: LOW
Confidence: High
Affected assets: Every Application, OAuth Client, and session in the platform
Affected components: packages/server/src/middleware/{auth,oauth-auth,application,client}.middleware.ts, applications/application.controller.ts, clients/client.controller.ts, session/session.controller.ts, audit/audit.routes.ts, metrics/metrics.routes.ts
Attack prerequisites: A `User` row with `role==="ADMIN"` set — not attacker-controlled directly, but a latent risk surface if this field is ever set unexpectedly (e.g. a future bug, a migration default, or a support workflow that sets it without going through the proper `AdminRole` grant process).
Attack scenario: This is not a directly exploitable attacker-controlled bypass today — it requires the legacy flag to already be set on an account. It is flagged because the platform's own `admin-permission.middleware.ts` contains an explicit comment warning against exactly this pattern ("Never perform permission checks like `if (user.role === 'ADMIN')`"), yet the pattern persists in at least nine files across the codebase, functioning as an unaudited, un-scoped "super-owner" bypass for every Application/OAuthClient ownership check plus a handful of legacy-only global-listing routes (`GET /applications`, `GET /clients`, admin `/audit/*`, `GET /metrics`). Because this flag lives outside the `AdminRole`/`AdminPermission` system entirely, granting or auditing it doesn't go through the same review surface (`/internal-admin/administrators`) that the platform's actual admin-management UI provides.
Technical evidence: Confirmed call sites in `auth.middleware.ts` (`requireAdmin`), `oauth-auth.middleware.ts` (a second, unused `requireAdmin`), `application.middleware.ts:28`, `client.middleware.ts:26`, `application.controller.ts` (4 sites), `client.controller.ts` (2 sites), `session.controller.ts:48`, `audit.routes.ts:13`, `metrics.routes.ts:7`.
Current controls: The codebase's own comment in `admin-permission.middleware.ts` documents this as the anti-pattern to avoid, indicating awareness but incomplete remediation.
Why controls are insufficient: A documented anti-pattern that remains live in nine files is a maintainability and blast-radius risk — every one of these sites is a place a future change could inadvertently rely on or expand this bypass.
Impact: Low today given no direct attacker path to set the flag was found in this pass, but the blast radius if it were ever set inappropriately is platform-wide (every Application/OAuthClient, plus several global-listing endpoints).
Likelihood: Low (requires the flag to already be set through some other means not evaluated here).
Recommended remediation: Migrate all nine call sites to the `AdminRole`/`requirePermission` system and remove the legacy `User.role==="ADMIN"` checks entirely, consistent with the codebase's own stated intent.
Verification test: N/A until remediated — a regression test confirming no code path checks `User.role==="ADMIN"` (e.g. a repo-wide grep assertion in CI) would be an appropriate guard once fixed.
Related standards: instructions.md Part 7 ("Verify these domains are structurally separated").
```

STATUS: REMEDIATED (Ticket SEC-003, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: all 13 confirmed call sites (the original finding estimated nine; a complete grep-based sweep found four more: `clients.routes.ts:30`, plus the count above undercounted the four `application.controller.ts` sites and two `client.controller.ts` sites individually) were migrated off the legacy `User.role==="ADMIN"` field:
- The 4 route-level full gates (`audit.routes.ts`, `applications.routes.ts` admin `listAll`, `clients.routes.ts` admin `listAll`, `metrics.routes.ts`) now use the existing `requireInternalAdmin` middleware (`admin-permission.middleware.ts`), which checks `permissionService.isInternalAdmin` (`AdminUserRole` grant table) — same "any admin" gate shape as before, sourced correctly.
- The 9 inline `isOwner || isAdmin` ownership-bypass sites (`client.middleware.ts`, `application.middleware.ts`, `application.controller.ts` ×4, `client.controller.ts` ×2, `session.controller.ts`) now call `permissionService.isInternalAdmin(userId)` in place of the role check, short-circuited (`isOwner || (await ...)` / `&&`) so the common owner path never makes the extra lookup.
- Both `requireAdmin` middleware definitions (`auth.middleware.ts`'s live one and `oauth-auth.middleware.ts`'s confirmed-dead duplicate) were deleted outright.

This was implemented as a strict behavior-equivalence migration, not a policy change: every site keeps the exact same "any current admin bypasses this check" shape rather than being narrowed to per-action scoped permissions (e.g. `authcore.applications.update`) — introducing that granularity is a separate, deliberate policy decision explicitly out of this ticket's scope, and would be a reasonable follow-up given `instructions.md`'s stated preference for named per-action permissions.

Migration script: `packages/server/scripts/migrate-admin-roles.ts` (new, idempotent, safe to run live) grants every `User` row with legacy `role==="ADMIN"` a `SUPER_ADMIN` `AdminUserRole` (the only role guaranteeing zero access loss, since the legacy flag was an unconditional bypass everywhere), logging each grant to `AdminAuditLog` via `adminAuditService.logAdminEvent`. Unlike Ticket SEC-017's dual-read migration, there is no code-level fallback here (the legacy checks were deleted outright, matching `instructions.md`'s explicit ban on the pattern), so any account that still only has `role==="ADMIN"` and no `AdminUserRole` grant **loses all admin access** until an operator runs this script in each environment. **Update (2026-07-20):** a local PostgreSQL dev instance became reachable this session; the script was run against it and confirmed the sole legacy-flagged account (`prisma/seed.ts`'s seeded admin) already held the equivalent `SUPER_ADMIN` grant. This verifies the script runs correctly and this specific dev database carries no sequencing risk today — it is not evidence any other environment has had the script run, and the same sequencing risk applies there until it has.

Tests added: `packages/server/src/__tests__/no-legacy-admin-role-check.test.ts` (repo-wide grep-style regression asserting zero production `.ts` files reference the legacy check — satisfies this finding's own "Verification test" requirement and the ticket's acceptance criteria verbatim), `packages/server/src/middleware/__tests__/client-application-admin-migration.test.ts` (6 tests: `requireClient`/`requireApplication` owner/non-owner-admin/non-owner-non-admin, including short-circuit assertions), `packages/server/src/session/__tests__/session-admin-bypass.test.ts` (3 tests, same shape for `revokeSession`), plus additions to the existing `applications-tenant-isolation.test.ts` and `rotate-secret-route.test.ts` covering the `requireInternalAdmin`-gated `GET /applications` and `GET /clients` listAll routes and the `application.controller.ts::getOne` admin bypass. 14 new/extended tests, all passing (68/68 in the full suite).

Status update (2026-07-20): the data migration has now been executed and verified against a real (local dev) database — see the migration-script note above. This finding can be considered closed for that environment; deploying to any other environment still requires running `scripts/migrate-admin-roles.ts` there first, or any account holding only the legacy flag loses admin access.
```

### Finding TENANT-03
```
Finding ID: TENANT-03
Title: Two separate, differently-gated code paths both provide platform-wide cross-tenant audit-log visibility
Severity: LOW
Confidence: High
Affected assets: Every tenant's audit-log data
Affected components: packages/server/src/audit/audit.routes.ts (admin-gated routes), packages/server/src/internal-admin/internal-admin.routes.ts (audit-logs endpoint)
Attack prerequisites: A `User` row with the legacy `role==="ADMIN"` flag set (see TENANT-02) — same precondition, applied to a specific and sensitive data class (cross-tenant audit logs).
Attack scenario: `/audit/*`'s admin section (`GET /`, `/today`, `/stats`, `/user/:userId`, `/client/:clientId`, `/correlation/:correlationId`) is gated by the legacy `requireAdmin` inside the developer-domain router, entirely independent of `/internal-admin/audit-logs`, which is gated by the proper `AdminRole`/`requirePermission("authcore.audit_logs.read")` system. Both grant equivalent-in-concept platform-wide, cross-tenant audit-log read access, but through two different authorization mechanisms with different grant/audit trails.
Technical evidence: audit.routes.ts:13 (`auditRoutes.use(authenticate, requireAdmin)`) vs. internal-admin.routes.ts's `authcore.audit_logs.read`-gated route.
Current controls: Both paths do require some form of elevated privilege — this is not an unauthenticated exposure, just a duplicated/inconsistent one.
Why controls are insufficient: Having two independently-grantable paths to the same sensitive data class means an audit of "who can read cross-tenant audit logs" must check both the `AdminRole` grants and every `User.role==="ADMIN"` flag, doubling the surface for a security review to miss.
Impact: Low direct impact — this doesn't grant unauthorized access on its own, but it is a consistency/auditability gap for a sensitive data category.
Likelihood: N/A (structural observation, not a probabilistic attack).
Recommended remediation: Consolidate onto the `AdminRole`/`requirePermission` system exclusively, removing the legacy `requireAdmin`-gated `/audit/*` admin routes (or re-implement them as thin wrappers delegating to the same permission check as `/internal-admin/audit-logs`).

Verification test: N/A until remediated.
Related standards: instructions.md Part 7.
```

STATUS: REMEDIATED (Ticket SEC-004, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `/audit/*`'s entire admin section — `GET /`, `/today`, `/stats`, `/user/:userId`, `/client/:clientId`, `/correlation/:correlationId`, and the `requireInternalAdmin` gate that had covered them since Ticket SEC-003 — was removed outright from `audit.routes.ts`, along with the six corresponding controller methods in `audit.controller.ts` (`getLogs`, `getToday`, `getStats`, `getByUser`, `getByClient`, `getByCorrelationId`). `/internal-admin/audit-logs` (`requirePermission("authcore.audit_logs.read")`) is now the single, exclusive code path for platform-wide cross-tenant audit-log access — the ticket's "Required target behavior" verbatim.

Why removal, not a wrapper: the ticket allowed either approach conditional on confirming no first-party frontend depends on the old path. A full grep across every app in `apps/**` and `packages/authcore-sdk` found the admin section had zero consumers — the admin app (`apps/admin`) exclusively calls `/internal-admin/audit-logs` and `/internal-admin/admin-audit-logs`; console and accounts only call the workspace-scoped `/audit/mine`, `/audit/usage-summary`, and `/audit/mine/client/:clientId`, none of which were touched. Building a thin wrapper for a code path with no callers would have added unused code the ticket itself only listed as a fallback ("or re-implement them as thin wrappers"). The underlying `auditRepository` query/data layer (`findMany`, `findToday`, `countByAction`, `findByCorrelationId`) was left completely untouched, per the ticket's explicit "do not change the audit-log data model or query logic" boundary — `findMany` is still used by the surviving `/mine` route.

Tests added: `packages/server/src/audit/__tests__/audit-routes-consolidation.test.ts` (9 tests) — confirms each of the 6 removed routes now 404s, and that `/mine`, `/usage-summary`, and `/mine/client/:clientId` are unaffected. Full suite: 77/77 passing.

Residual risk: this is a breaking API change with no deprecation window for any consumer this engagement could not observe (e.g. a third party calling the endpoint directly, outside any codebase in this repository — the audit could only verify first-party frontends and the official SDK). No such consumer was found or is documented anywhere in this repo, and the endpoint was never part of any public API reference found in this codebase, so this risk is assessed as very low but not zero.
```

### Finding TENANT-04
```
Finding ID: TENANT-04
Title: Client-secret rotation endpoint's ownership enforcement could not be confirmed at the controller layer
Severity: MEDIUM
Confidence: Medium (controller-level gap confirmed; whether the service layer compensates is UNVERIFIED, not confirmed either way)
Affected assets: OAuthClient.clientSecretHash for any client
Affected components: packages/server/src/clients/client.controller.ts (rotateSecret), src/clients/client.service.ts (rotateSecret — not read in this pass)
Attack prerequisites: Ability to reach POST /clients/:id/rotate-secret with an arbitrary client ID.
Attack scenario: Unlike the sibling GET /:id, PUT /:id, and DELETE /:id handlers on the same router — each of which performs an explicit `clientRepository.isOwner(...)` or inline `isOwner || isAdmin` check before proceeding — `rotateSecret` was found to only confirm the client exists before delegating to `clientService.rotateSecret(clientId, req.user!.id)`. Whether that service function itself performs an ownership check using the passed `req.user!.id` was not confirmed in this pass (the service file was not read for this specific method). If it does not, any authenticated user could invalidate and regenerate the client secret for any OAuth Client in the platform — a straightforward, high-impact denial-of-service (existing integrations immediately break) and potentially a credential-theft vector if the response also returns the new secret to the caller.
Technical evidence: client.controller.ts rotateSecret() body performs only an existence check before calling clientService.rotateSecret(clientId, req.user!.id); contrasted with the sibling PUT /:id handler's explicit clientRepository.isOwner(...) check a few lines away in the same file.
Current controls: Rate limiting (rateLimitByIp("sensitive")) applies to this route, limiting the pace of abuse but not preventing a single successful unauthorized rotation.
Why controls are insufficient: Rate limiting doesn't substitute for an authorization check — a single request is enough to cause the impact described.
Impact: If the service layer doesn't enforce ownership, this is a direct, single-request denial-of-service against any OAuth Client's integration, and potentially a secret-disclosure vector to the attacker.
Likelihood: UNVERIFIED — depends entirely on the unread service-layer code; flagged as MEDIUM pending that confirmation rather than assumed HIGH, since the pattern elsewhere in this exact file (isOwner checks) suggests the developers are generally disciplined about this and the service layer may well perform the check that just wasn't visible from the controller.
Recommended remediation: Read/confirm src/clients/client.service.ts's rotateSecret() implementation in a follow-up pass; if it does not check ownership, add the same isOwner || isAdmin check used by the sibling PUT/DELETE handlers.
Verification test: As a non-owning authenticated user, call POST /clients/:id/rotate-secret for a client owned by someone else; assert 403 (currently UNCONFIRMED whether this succeeds or fails).
Related standards: instructions.md Part 7 ("client-secret rotation abuse").
```

STATUS: VERIFIED SAFE — NOT A VULNERABILITY (Ticket SEC-002, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

The follow-up read of `client.service.ts::rotateSecret` (lines 96-123) that this finding called for has now been done: the service function calls `clientRepository.isOwner(clientId, userId)` as its very first step and throws `AppError(403, "forbidden", ...)` before the client lookup, the `PUBLIC`-client check, or secret generation ever run. `clientRepository.isOwner` correctly checks `application.ownerId === userId` (`client.repository.ts:122-128`). No production code change was needed — this finding's speculative concern ("the pattern elsewhere in this file suggests the developers are generally disciplined about this") turned out to be correct for this route too.

What changed: no source change. Two new test files were added to convert this from "unverified" to "verified with evidence": `packages/server/src/clients/__tests__/client-service-rotate-secret.test.ts` (4 unit tests directly against `clientService.rotateSecret`, confirming a non-owner gets 403 before any repository read/write, an owner succeeds, ownership is checked before existence to avoid a non-owner probing for client-ID existence via a different error code, and the `PUBLIC`-client rejection still fires correctly after ownership is confirmed) and `packages/server/src/clients/__tests__/rotate-secret-route.test.ts` (3 integration tests against the real route wiring in `clients.routes.ts`, confirming unauthenticated → 401, non-owner → 403 with the secret never rotated and no audit log entry, and owner → 200 with `logOAuthClientSecretRotated` firing exactly once). All 7 tests pass.

Also corrected in this pass: the route table row above previously stated the route uses `rateLimitByIp("sensitive")`; the actual code (`clients.routes.ts:26`) uses `rateLimitByUser("sensitive")` — a minor evidence correction, not a security-relevant finding on its own.

Severity reassessment: this finding should be treated as CLOSED / non-issue rather than carried forward at MEDIUM severity, since the compensating control was confirmed present and is now under regression test coverage.
```

### Finding TENANT-05
```
Finding ID: TENANT-05
Title: API-key bearer-authentication enforcement path could not be located in the codebase
Severity: INFORMATIONAL (flagged as an open question, not a confirmed vulnerability)
Confidence: Low — absence of evidence, not evidence of absence
Affected assets: Any system relying on AuthCore API keys for authentication
Affected components: packages/server/src/api-keys/* (management only, confirmed), and an unconfirmed authentication-middleware location
Attack prerequisites: N/A — this is a coverage gap in the audit, not a described attack.
Attack scenario: N/A. ApiKey records (packages/server/src/api-keys) are correctly created, listed, and revoked with proper per-client scoping and ownership checks. However, an exhaustive search across src/middleware/* and a broader repo-wide grep for API-key-consuming authentication logic (e.g. an X-Api-Key header check, or a keyHash comparison in a request-authentication path) did not locate where — or whether — a presented API key is actually validated as a bearer credential for any protected request. This could mean: (a) the enforcement code exists in a file/pattern not covered by this pass's search terms, (b) API keys are a management-only feature not yet wired into any authentication path, or (c) API keys authenticate through a mechanism this audit didn't recognize as such (e.g. folded into the existing OAuth client-credential flow rather than a separate header).
Technical evidence: api-keys.controller.ts/service.ts/repository.ts confirmed to handle only creation/listing/revocation; no consuming authentication middleware located.
Current controls: N/A.
Why controls are insufficient: N/A — this is a research gap to close, not a confirmed weakness.
Impact: Unknown until resolved. If (b) is true, this is not a security issue (an unused feature has no attack surface). If the enforcement exists somewhere unfound, its scoping correctness (the original question — "API keys accepted for unintended Applications or environments") remains genuinely unverified.
Likelihood: N/A.
Recommended remediation: A follow-up pass should specifically grep the entire src/ tree (not just middleware/) for any code reading an API-key-style header/value and comparing it against ApiKey.keyHash, and confirm the scoping question once that code is located.
Verification test: N/A until the enforcement path is located.
Related standards: instructions.md Part 7 ("management API keys with excessive scope").
```

STATUS: RESOLVED — CONFIRMED MANAGEMENT-ONLY, NOT YET WIRED TO ANY AUTHENTICATION PATH (Ticket SEC-005, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

Investigation performed: a complete re-sweep of `packages/server/src/**` (not just `middleware/*`, per this finding's own recommended remediation), specifically for: (1) any code reading an `ApiKey`-style presented value (header, query param, or Authorization scheme) and comparing it against `ApiKey.keyHash`; (2) any call to a "find API key by hash" repository method; (3) any consumer of the `ApiKey.lastUsedAt` column (which would only ever be written by a verification path, since nothing else in the schema touches it).

Findings:
- `packages/server/src/middleware/*` — zero references to `ApiKey`, `keyHash`, `x-api-key`, or any bearer-style header parsing beyond the existing `Authorization: Bearer <access-token>` (JWT) and cookie-session paths in `auth.middleware.ts`/`oauth-auth.middleware.ts`. Confirmed by direct grep with zero matches.
- `packages/server/src/api-keys/api-keys.repository.ts` — exposes exactly four methods: `create`, `findByClient`, `findById`, `revoke`. **There is no `findByKeyHash` (or equivalent) method anywhere in the codebase** — meaning no code path exists anywhere that is even capable of looking up an `ApiKey` row from a presented raw key. This is definitive: verification requires a hash lookup, and that lookup does not exist.
- `ApiKey.lastUsedAt` (schema.prisma) is written nowhere in the codebase — the column is populated as `null` at creation and never updated. A real verification path would need to update this field on every authenticated request; its complete absence corroborates the repository-method finding.
- `apps/authcore-console`'s API-key creation UI (`applications/[id]/api-keys/new/page.tsx`) shows the raw key once, matching the "management" flow, but contains no usage instructions, no example request, no target endpoint — nothing suggesting to a developer what the key is *for*, consistent with the feature being incomplete/unused rather than a hidden but real authentication path this audit's search terms simply missed.

Conclusion: **option (a) from the ticket's required target behavior is confirmed** — API keys are a management-only feature (create/list/revoke, all correctly owner-and-client-scoped) with no consuming authentication path anywhere in this codebase today. This is not a security vulnerability: an unused feature has no attack surface, and the original TENANT-05 concern ("is scoping to the issuing OAuthClient/environment enforced correctly") is moot until a verification path is built, since there is currently nothing to scope.

No follow-up ticket filed per the ticket's "Definition of done" — a follow-up is only required "if a gap is found," and no gap was found; there is no enforcement code to have a gap in. If/when API-key bearer authentication is built as a real feature, it should be treated as new security-sensitive functionality requiring its own review (correct hash comparison, per-Application/per-environment scoping, `lastUsedAt` tracking for anomaly detection, and rate limiting), not an extension of this finding.
```
