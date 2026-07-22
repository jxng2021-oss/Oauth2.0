# AuthCore Authentication & Session Security Review

> **§§1–11 below are the Phase 2 deliverable.** They cover session types, cookies, global SSO, logout, application/client/user disablement enforcement, and the pending-MFA state machine. Password/TOTP/passkey/social-login *authentication-method* internals (hashing algorithms, WebAuthn ceremony correctness, account-linking rules, etc.) were explicitly out of scope for Phase 2 per `instructions.md` and are covered in the **Phase 3 Addendum** appended after the original Phase 2 "Tests Run and Test Gaps" section below. No fixes were applied in either phase.
>
> Same test-coverage baseline throughout: **zero automated tests exist anywhere in the repository.**

---

## 1. Session Type Inventory

| Session type | Cookie name(s) | Backing store | Notes |
|---|---|---|---|
| AuthCore global SSO | `authcore_sso_session` | `SsoSession` (Postgres, hashed) | Not an authentication session — gates only the account-picker (`/oauth/sso/*`), never `authenticate`. |
| Accounts / Console / Admin / OAuth-app session (per-app) | `{app}_access_token`, `{app}_refresh_token`, `session_token` | `UserSession` (Postgres, **unhashed**) + short-lived JWT cookies | `{app}` resolved from `x-app-type` header or Origin-port inference; `session_token` name is identical across all four apps (not namespaced). |
| Hosted OAuth transaction | Redis key `oauth:session:{sessionId}` | Redis only, 10-min TTL | Pre-consent state; see `OAUTH-OIDC-SECURITY-REVIEW.md` §1-2. |
| Refresh-token session | `{app}_refresh_token` cookie / JSON body | `RefreshToken` (Postgres, hashed) | See `OAUTH-OIDC-SECURITY-REVIEW.md` §6. |
| SDK-managed developer (relying-party) session | Configurable, `authcore_access_token` default | Encrypted httpOnly cookie (SDK `session.ts`) | Not backed by AuthCore's own DB — the relying party's own session, populated from AuthCore-issued tokens. |
| Internal admin session | `admin_access_token`, `admin_refresh_token`, `session_token` | Same `UserSession`/JWT mechanism as regular users, `requireInternalAdmin`/`requirePermission` layered on top | No cryptographically distinct admin credential exists — see §6. |
| Pending MFA challenge | None (no cookie) | Redis key `mfa:pending:{userId}`, 5-min TTL | See §7. |
| Password-reset flow | None (no cookie, no session artifact) | `PasswordReset` row (Postgres, hashed token) | See §8. |

## 2. Cookie Inventory (exact, as coded)

All `res.cookie(...)` call sites found across `packages/server/src` (repo-wide grep confirmed no other locations set cookies):

| Cookie | Set in | httpOnly | secure | sameSite | domain | path | maxAge |
|---|---|---|---|---|---|---|---|
| `{app}_access_token` | `middleware/auth.middleware.ts`, `users/auth.controller.ts` (login, verifyMfa, establishSocialLoginSession), `passkeys/passkey.controller.ts` | `true` | `NODE_ENV==='production'` | `"none"` (prod) / `"lax"` (dev) | **not set** | **not set** | 15 min |
| `{app}_refresh_token` | same call sites as above | `true` | same pattern | same | not set | not set | 7 days |
| `session_token` | `users/auth.controller.ts` (login, verifyMfa, establishSocialLoginSession), `passkeys/passkey.controller.ts` | `true` | `isProd` | same | not set | not set | 30 days |
| `authcore_sso_session` | `sso/sso.service.ts` | `true` | `isProd` | same | not set | not set | 30 days |

**No cookie anywhere sets a `Domain` attribute** (repo-wide `grep "domain:"` in `packages/server/src` returns zero matches) — every cookie is host-only, scoped to whichever hostname the single Express API responds on. No cookie restricts `path` either.

## 3. Session Identifier Entropy and At-Rest Protection

| Identifier | Generation | Entropy | Hashed at rest? |
|---|---|---|---|
| `UserSession.sessionToken` | `crypto.randomBytes(32).toString("hex")` (`session/session.service.ts`) | 256 bits | **No — VERIFIED plaintext.** `session.repository.ts` writes the raw hex value directly to the `session_token` column. |
| `SsoSession.browserToken` | `crypto.randomBytes(32).toString("hex")` (`sso/sso.service.ts`) | 256 bits | **Yes.** SHA-256 hash stored; schema comment explicitly documents "never the raw value." |
| `RefreshToken` value | `crypto.randomBytes(64).toString("hex")` (`token/token.service.ts`) | 512 bits | Yes (`tokenHash`, per Phase 1 schema evidence). |
| Access/ID token | JWT, RS256-signed | N/A (not a random secret) | N/A — verified by signature, not stored. |

See Finding SESSION-04 for the `UserSession.sessionToken` plaintext-storage gap.

## 4. Timeouts, Rotation, and Fixation

| Control | Status | Evidence |
|---|---|---|
| Absolute session expiry checked per-request | **VERIFIED** | `session.service.ts`: `SESSION_TTL = 7 days`, set once at creation as `expiresAt`; `validateSession()` and `authenticate` middleware both re-check `expiresAt > now` on every request. |
| Idle/sliding timeout | **MISSING** | Only `lastActiveAt` is bumped on activity; `expiresAt` itself is never extended — there is no idle-based expiry logic, only the fixed 7-day absolute window. |
| Cookie `maxAge` vs. DB `expiresAt` consistency | **WEAK — see Finding SESSION-08** | `session_token` cookie carries `maxAge: 30 days` while the underlying `UserSession.expiresAt` is fixed at `now + 7 days` at creation and never extended. The browser will keep presenting the cookie for up to 23 days after the session has already been rejected server-side — functionally safe (server-side check always wins) but a clear configuration mismatch worth correcting. |
| Session fixation resistance (pre-auth → post-auth same identifier) | **VERIFIED — not applicable, no such vector exists** | No anonymous/pre-auth session cookie is ever set; `session_token` is only created inside `login`, `verifyMfa`, `establishSocialLoginSession`, and passkey login, each minting a genuinely fresh `sessionToken` via `createSession()`. There is nothing for an attacker to pre-seed and have "promoted." |
| Rotation after privilege elevation (MFA completion) | **VERIFIED — correct, no fixation bug** | `login()` step 1 (password-only, MFA required) sets **zero cookies**; only a Redis `mfa:pending:{userId}` key is created and a JSON response returned. `verifyMfa()` (step 2) mints an entirely new `sessionToken` and fresh access/refresh JWTs only on TOTP success. There is no pre-MFA cookie for an attacker to capture and have silently upgraded. |
| Concurrent-session limit | **MISSING** | `createSession()` is called unconditionally on every login/MFA/social/passkey success with no check of existing session count and no cap anywhere in `session.repository.ts`/`session.service.ts`. Not necessarily a defect (many IdPs allow unlimited concurrent sessions by design), but no policy or ceiling exists either way. |
| Session-listing/revocation IDOR protection | **VERIFIED** | `session.controller.ts` `revokeSession()`: `if (session.userId !== req.user!.id && req.user!.role !== "ADMIN") throw 403`. Ownership is checked before revocation. Note: despite the route param being named `sessionToken`, the list/delete flow actually operates on the DB row's `id` (UUID), not the raw session cookie value — internally consistent, and means the raw `session_token` is never exposed back to the client via this API. |

## 5. Global AuthCore SSO

| Control | Status | Evidence |
|---|---|---|
| Separate from ordinary auth session | **VERIFIED** | `SsoSession` is a distinct table/cookie from `UserSession`/`session_token`; never referenced by `authenticate`/`oauth-auth.middleware.ts`. Its sole purpose is powering the hosted authorize flow's "recently signed in on this browser" account picker. |
| Account-selection binding | **VERIFIED — correctly constrained** | `sso.controller.ts` `selectAccount()`: `ssoService.isRecognized(req, user_id)` looks up `SsoSession.findUnique({ where: { browserToken_userId: { browserToken: hash(cookie), userId } } })` and requires `expiresAt > now`. A client-supplied `user_id` **cannot** be arbitrary — it must correspond to an actual prior `recordLogin()` for that specific hashed browser cookie. This is a genuinely sound control and stands in direct contrast to the `/oauth/consent` gap in `OAUTH-01`. |
| Revoked on logout | **VERIFIED (SEC-044) — see Finding SESSION-01** | `sso.service.ts` gained `revokeAccount(req, userId)`, deleting the caller's own `(browserToken, userId)` row; `authController.logout()` now calls it and logs a distinct `SSO_SESSION_REVOKED` audit event. |

## 6. Cross-Application Session Boundaries (Accounts / Console / Admin / OAuth)

| Control | Status | Evidence |
|---|---|---|
| Cookie namespacing mechanism | **VERIFIED for admin, PARTIAL for console/accounts (SEC-045 + SEC-046) — see Finding SESSION-02** | Access/refresh cookies are namespaced by app *name* (`{app}_access_token`), where `app` is resolved by `resolveAppType()` (`lib/app-type.ts`) strictly from the server-verified Origin/Referer against the CORS-allowlisted app URLs (`x-app-type` demoted to a non-authoritative, logged-only hint, SEC-045); the admin cookie pair is additionally `Path=/internal-admin`-scoped (SEC-046), giving it real browser-enforced isolation. console/accounts cookies remain `Path=/`, the ticket's accepted partial-mitigation scope. |
| Browser-enforced isolation (Domain/Path/partitioning) between apps | **PARTIAL (SEC-046) — admin only** | The admin app's cookies now carry `Path=/internal-admin`, so the browser only ever attaches them to `/internal-admin/*` requests — real isolation for the highest-privilege app. console/accounts cookies still carry no `Domain`/`Path` and remain in the one shared, host-scoped jar between just those two (lower-severity residual gap, not this ticket's primary target). |
| `SameSite` in production | `"none"` | Required for the current cross-origin frontend↔API architecture (each Next.js app is a different origin/port from the API); the admin cookie's new `Path` scoping (SEC-046) now meaningfully bounds which requests a script on another origin's page can even reach it on, on top of `x-app-type` no longer being a server-side selector (SEC-045). console/accounts still share the same practical exposure to each other. |
| Practical implication | **MITIGATED for the admin-escalation path (SEC-045 + SEC-046).** Before the fix: any script issuing `fetch(apiOrigin, { credentials: "include", headers: { "x-app-type": "admin" } })` — e.g. from an XSS on *any* of the four AuthCore-operated CORS-allowlisted frontends — caused the browser to attach the admin cookie (no Path scoping existed) and the server to specifically validate and honor it, regardless of which frontend actually served the malicious script, as long as the victim was separately logged into the admin app in the same browser. Now: `resolveAppType()` derives app context strictly from Origin (SEC-045), *and* the admin cookie's `Path=/internal-admin` (SEC-046) means the browser itself will not even attach it to a request outside that prefix in the first place — the exact scenario this finding describes (an XSS on the lowest-privilege surface reaching admin-level actions) is closed. `httpOnly: true` still prevents the script from *reading* any cookie value directly. console↔accounts cross-contamination remains (both still `Path=/`) — lower severity, not the finding's primary stated concern, and not addressed by either ticket. See Finding SESSION-02's status note. |

## 7. Pending MFA / Passkey / Email-Verification State

| Control | Status | Evidence |
|---|---|---|
| Representation of "authenticated but MFA not complete" | **VERIFIED — Redis-only, no cookie, no partial session** | `login()` step 1 sets `redis.setex('mfa:pending:${userId}', 300, {...})` and returns JSON `{ mfaRequired, userId, hasPasskey }` with **zero cookies set**. |
| Partial state cannot reach protected resources | **VERIFIED** | `authenticate` middleware hard-requires a `session_token` cookie (`throw 401 missing_session` if absent); since none exists before MFA completes, there is no path from the pending state into any `authenticate`-gated route. |
| Binding of the MFA-completion step to the specific login attempt | **WEAK — see Finding SESSION-07** | `mfa:pending:{userId}` is keyed by **bare `userId`** with no accompanying secret/challenge/session-continuity token. `verifyMfa()` trusts any caller who supplies the correct `userId` + a valid TOTP code — there is no proof that the caller of step 2 is the same browser/actor that passed step 1 (correct password). If `userId` becomes known to a party who does *not* know the password but who can supply/guess a valid TOTP code some other way (e.g., a compromised authenticator app, a MFA-code-sharing social-engineering attack, or a narrow TOTP-brute-force window if rate limiting on `/verify-mfa` is weak — rate-limit coverage on this specific route was **not directly confirmed** in this pass), MFA could theoretically be completed without ever having supplied the correct password. This composes with the fact that `userId` is not a secret (see Finding OAUTH-01's discussion of `userId` discoverability). |
| Password-reset session artifact | **VERIFIED — none exists** | `resetPassword()` only validates the `PasswordReset` token (SHA-256 hashed, single-use, `expiresAt`-bound) and updates `passwordHash`; no cookie, `UserSession` row, or JWT is created or read anywhere in this function. There is no additional hijackable session artifact introduced mid-reset. |

## 8. Application / OAuth Client / User Disablement Enforcement

This is the most significant systemic pattern found in this review area: **disablement and suspension are checked only at the moment new credentials are issued (login, token issuance), never at request-verification time for already-issued credentials.**

| Entity | Where checked | Where NOT checked | Verdict |
|---|---|---|---|
| `Application.isActive` | `authorize.validator.ts`, `token.controller.ts` (both branches) | `middleware/auth.middleware.ts`, `middleware/oauth-auth.middleware.ts` — confirmed absent by direct grep of both files | **DECLARED_NOT_ENFORCED at request time** — see Finding SESSION-03 |
| `OAuthClient.enabled` | Same two call sites as above | Same two middleware files | **DECLARED_NOT_ENFORCED at request time** — see Finding SESSION-03 |
| `User.isActive` / `lockedUntil` | `user.service.ts` `validateCredentials()` — i.e. login time only | `auth.middleware.ts`, `oauth-auth.middleware.ts` — confirmed absent | **MISSING at request time** — see Finding SESSION-03 |
| Admin `suspend()` action | Flips `User.isActive = false` only (`internal-admin/users.service.ts`) | Does not itself call any session/token revocation | A separate, non-automatic `revokeSessions` admin action exists but must be invoked deliberately alongside suspension — it is not coupled to it. |

Practical consequence: disabling an Application or OAuth Client, or suspending a user, blocks all *new* logins and *new* token issuance immediately — but every access token (≤15 min), refresh token (≤7 days, or indefinite for `refreshRotationEnabled=false` clients per `OAUTH-03`), and `UserSession`/`session_token` (≤7 days) issued *before* the disablement action continues to work completely normally until its own independent, unrelated expiry (or until an admin takes the *separate*, non-automatic step of also revoking sessions/tokens).

## 9. "Revoke All Sessions" Scope

| Control | Status | Evidence |
|---|---|---|
| `DELETE /sessions/revoke-all-sessions` scope | **PARTIAL — see Finding SESSION-05** | `session.repository.ts` `revokeAllUserSessions()`: `prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })` — touches **only `UserSession` rows**. No call to refresh-token or access-token revocation/blacklist logic exists in this path. |
| Practical consequence | Existing `{app}_access_token`/`{app}_refresh_token` JWT cookies for that user remain fully valid and continue to work via silent refresh (`auth.middleware.ts`'s `refreshAccessToken()` never consults `UserSession` at all) until each token's own independent JWT expiry — "revoke all sessions" does not actually revoke the refresh-token session. | |

## 10. Logout

| Control | Status | Evidence |
|---|---|---|
| Server-side session revocation on logout | **VERIFIED** | `auth.controller.ts` `logout()`: calls `tokenService.revokeToken(refresh_token, "REFRESH")` and `sessionService.revokeSessionByToken(session_token)` (sets `revokedAt` on the `UserSession` row), then clears all three app-scoped cookies. |
| Global SSO revocation on logout | **VERIFIED (SEC-044) — see Finding SESSION-01** | `logout()` now calls `ssoService.revokeAccount()`, deleting the caller's own `SsoSession` row for this browser; the account no longer appears in `ssoService.listAccounts()`/passes `isRecognized()` on that browser without re-authenticating. |
| `post_logout_redirect_uri` / OIDC RP-initiated logout | **NOT IMPLEMENTED** | Repo-wide grep for `post_logout_redirect_uri`/`end_session` in `packages/server/src` returns no matches. `logout()` returns a plain JSON response and never redirects, so there is no open-redirect surface via this mechanism — but there is also no standards-based RP-initiated logout endpoint at all, meaning a relying party cannot request AuthCore terminate the user's broader session as part of its own logout flow. |

## 11. Internal Admin Session

| Control | Status | Evidence |
|---|---|---|
| Distinct authentication mechanism? | **VERIFIED — no, it is the same mechanism** | `internal-admin.routes.ts`: `internalAdminRoutes.use(authenticate, requireInternalAdmin)` — `authenticate` is imported from the exact same `middleware/auth.middleware.ts` used by every other user-facing route. `requireInternalAdmin`/`requirePermission` (from `admin-permission.middleware.ts`) are purely an *authorization* layer checked via `AdminUserRole`/permission-service lookups, on top of the identical session-verification code path. |
| Distinct credential? | **MISSING (architecturally, by design choice)** | The admin session is gated by the `admin_access_token`/`admin_refresh_token` cookie pair (via the same `resolveAppType`/`appCookieNames` namespacing mechanism as every other app), not by a cryptographically separate credential type — this is the same underlying mechanism discussed as weak in §6/Finding SESSION-02, and it applies with full force to the highest-privilege domain in the system. |

---

## Findings

### Finding SESSION-01
```
Finding ID: SESSION-01
Title: Global AuthCore SSO session is never revoked on logout
Severity: HIGH
Confidence: High
Affected assets: SsoSession records, authcore_sso_session cookie
Affected components: packages/server/src/sso/sso.service.ts, packages/server/src/users/auth.controller.ts (logout)
Attack prerequisites: A user who has logged out believing their session is fully terminated, on a device later accessed by another party (shared/public computer, stolen device, or a subsequent XSS/local-access scenario).
Attack scenario: sso.service.ts exposes only getBrowserToken, listAccounts, isRecognized, and recordLogin — no revocation method exists anywhere in the file, and logout() never references ssoService. After "logout," the authcore_sso_session cookie and its backing SsoSession row remain valid for up to 30 days. Anyone who can drive a browser still holding that cookie (the original user returning, or another party with device/browser access) can initiate a fresh /oauth/authorize flow, be recognized via ssoService.isRecognized, and select the "logged out" account from the picker — silently re-establishing a full session without re-entering credentials, MFA, or a passkey.
Technical evidence: sso.service.ts (entire file, 4 exported methods, no revoke/remove/logout method); auth.controller.ts logout() function body contains no reference to ssoService.
Validation-pass update (Phase 5): independently re-confirmed, and the risk is slightly worse than originally stated — recordLogin upserts and resets SsoSession.expiresAt to now+30 days on every use (a sliding window, not a fixed one), so the session persists indefinitely for as long as the browser periodically re-authenticates via SSO, not merely for a flat 30 days from last logout. Also independently confirmed that no other action (including a password change/reset, per Finding AUTH-03) invalidates this session either.
Current controls: The per-app UserSession and RefreshToken are correctly revoked on logout (§10) — this finding is specifically about the separate, longer-lived SSO layer.
Why controls are insufficient: Users reasonably expect "logout" to mean the browser can no longer silently re-authenticate them; the current implementation only achieves per-app logout, not global logout, despite AuthCore explicitly branding this as "global SSO."
Impact: On any shared or later-compromised device, a user's account remains silently re-authenticatable for up to 30 days after they explicitly logged out — undermines the basic security guarantee of a logout action.
Likelihood: High — this triggers on ordinary use (any shared device, any device later lost/stolen/accessed) and requires no attacker sophistication.
Recommended remediation: Add an SsoSession revocation call to logout() (and to any account-level "sign out everywhere" action), and consider whether the picker's "is recognized" check should also degrade the SSO session's remaining trust level after any explicit logout event on that browser.
Verification test: Log in, record the authcore_sso_session cookie value, call logout, then attempt /oauth/authorize -> account picker with the same cookie; assert the account is no longer listed/selectable without re-authentication.
Related standards: OpenID Connect Session Management / RP-Initiated Logout (single-logout expectations); OWASP ASVS 5 V3 (Session Termination).

Status: RESOLVED (2026-07-19, Ticket SEC-044). New `ssoService.revokeAccount(req, userId)` in
`packages/server/src/sso/sso.service.ts` deletes the specific `(browserToken, userId)`
`SsoSession` row for the caller, using `prisma.ssoSession.deleteMany`. Granularity was resolved
directly from the schema, not a fresh product decision: `SsoSession` already carries
`@@unique([browserToken, userId])` — one row per account added to a browser, not one row per
browser — so removing only the logging-out user's own row (leaving any other account sharing
that same browser's picker untouched) is the behavior the data model was already designed for,
not an arbitrary choice between "revoke everything" and "revoke one." Wired into
`auth.controller.ts`'s `logout()`, after the existing per-app session/refresh-token revocation.
A distinct `SSO_SESSION_REVOKED` audit event (new `AuditAction` enum value, hand-authored
migration, applied against a local dev database 2026-07-20 and confirmed present via direct
query) is logged only when a row was actually removed, via a new
`auditService.logSsoSessionRevoked`.

Tests: `packages/server/src/sso/__tests__/sso-session-revoke-on-logout.test.ts` (4 tests,
against a real in-memory `prisma.ssoSession` simulation) — confirms only the caller's own row is
removed while another account sharing the same browser is untouched, no-op behavior when there's
no cookie or no matching row, and the ticket's own required end-to-end scenario (record a login,
revoke, confirm `listAccounts` on that same cookie no longer includes the account).
`packages/server/src/users/__tests__/logout-sso-revocation.test.ts` (2 tests) — confirms `POST
/users/logout` calls `ssoService.revokeAccount` with the authenticated user's id and logs
`SSO_SESSION_REVOKED` only when a row was actually removed.

Unresolved: The finding's own "Recommended remediation" also floats two broader considerations
beyond this ticket's literal scope — (1) wiring the same revocation into any future "sign out
everywhere" account-level action (no such action currently exists in this codebase to wire it
into), and (2) whether the picker's `isRecognized` check should degrade SSO trust level after
any explicit logout even for accounts *not* revoked. Neither was implemented here; the ticket's
own "Affected packages/files" scoped this strictly to `sso.service.ts` + `logout()`.
```

### Finding SESSION-02
```
Finding ID: SESSION-02
Title: All apps' cookies share one browser-level cookie jar (no Domain/Path scoping); a client-controlled x-app-type header lets the server be steered into authenticating a request against a different app's already-attached cookie
Severity: HIGH
Confidence: High (architecture confirmed via code; exploitation requires a separate XSS precondition not itself found in this phase)
Affected assets: All four apps' session/access/refresh cookies, most critically the admin_* pair
Affected components: packages/server/src/lib/app-type.ts (resolveAppType), all res.cookie(...) call sites (§2), packages/server/src/index.ts (CORS config)
Attack prerequisites: An XSS (or any script-injection primitive) reachable on any one of the four CORS-allowlisted AuthCore frontend origins, plus a victim who is separately logged into a higher-privilege app (most critically admin) in the same browser.
Attack scenario (corrected during the Phase 5 audit-validation pass — see docs/security/AUDIT-VALIDATION.md for the correction record): the original write-up described the browser as attaching admin cookies specifically *because of* the x-app-type header. An independent re-trace found this mechanism description imprecise and has corrected it here: no res.cookie(...) call anywhere in the codebase sets an explicit domain or path option, so every app's cookies (console_*, accounts_*, admin_*, session_token) are host-only, path=/ cookies scoped to the single shared API host — they already form ONE cookie jar per browser, and the browser attaches ALL of them on every credentialed request to that host regardless of which frontend origin initiated the request and regardless of any header content. x-app-type does not cause the browser to attach cookies that wouldn't otherwise be sent — it is a SERVER-SIDE selector: resolveAppType() reads this client-supplied header to decide which of the several already-attached cookies (e.g. admin_access_token vs accounts_access_token) the authenticate middleware should read and validate as the request's bearer credential. A script running under XSS on the accounts app's origin, issuing a credentialed fetch to the API with header x-app-type: admin, will have the browser attach every app's cookies as it always does — and the header then causes the server to specifically validate and honor the admin_access_token among them, authenticating the request as the admin session if the victim happens to be logged into the admin app in the same browser. The net exploitability and impact are unchanged from the original description; only the causal mechanism (browser cookie-jar behavior vs. server-side header-driven selection) needed correcting.
Technical evidence: lib/app-type.ts resolveAppType() prioritizing req.headers["x-app-type"]; §2's cookie table showing no Domain/Path on any cookie (re-confirmed: zero res.cookie(...) call sites across auth.controller.ts, passkey.controller.ts, auth.middleware.ts, and sso.service.ts set domain or path); index.ts CORS allowlist covering all four app origins with credentials: true.
Current controls: httpOnly prevents the script from reading cookie values directly; CORS still requires the request to originate from one of the four allowlisted origins (limits this to AuthCore's own surfaces, not arbitrary third-party sites); the browser's SOP still prevents reading the response body cross-origin (though for many XSS "confused deputy" actions, response content isn't even needed).
Why controls are insufficient: httpOnly stops read access but not send access — cookies are attached to the request regardless of which script initiated it, which httpOnly does not prevent. CORS + SameSite=none only guarantees the request *originated* from one of AuthCore's own apps, which is exactly the set of apps sharing this one cookie jar — it does not provide isolation *between* those apps, and the header-based server-side selection provides no security boundary since the header is entirely attacker-controlled.
Impact: A single XSS anywhere in the lowest-privilege surface (e.g. accounts) can be leveraged into admin-level actions against the API if the same browser also holds an admin session — collapsing the intended privilege separation between end-user and internal-admin surfaces into a single shared trust boundary.
Likelihood: Medium — contingent on an XSS existing somewhere in the four apps (not confirmed in this or any prior phase) and on session co-location in the same browser (plausible for internal staff who also use the product as end users, or via social engineering).
Recommended remediation: Give each app its own distinct API-facing origin/subdomain and use Domain-scoped, per-subdomain host-only cookies so the browser itself enforces separation (the real fix — this addresses the root cause, cookie-jar sharing, not just the header-selection symptom); alternatively or additionally, stop trusting the client-supplied x-app-type header for cookie selection and derive app context from a server-verified source.
Verification test: From an authenticated accounts-app session, issue a fetch to the API with x-app-type: admin and confirm whether an admin-cookie-bearing request succeeds against an /internal-admin/* route despite the request having originated from the accounts app's script context.
Related standards: OWASP ASVS 5 V3 (Session Management — cookie scoping); instructions.md Part 5 (cross-application cookie collision, subdomain takeover implications).

Status: PARTIALLY MITIGATED (2026-07-19, Ticket SEC-045 — "part 1 of 2" per the ticket's own
framing; SEC-046, per-app subdomain separation with Domain-scoped cookies, is the real root-cause
fix and remains open). `resolveAppType()` in `packages/server/src/lib/app-type.ts` no longer
trusts `x-app-type` for cookie/session selection at all — app context is now derived strictly
from the request's `Origin` (falling back to `Referer`) cross-checked via exact match against
`env.ACCOUNTS_URL`/`CONSOLE_URL`/`ADMIN_URL` (the same URLs the CORS middleware in `index.ts`
already validates the Origin header against, so this reuses an existing trust boundary rather
than introducing a new one), defaulting to `"accounts"` for any unrecognized origin. The
`x-app-type` header is still read, but purely for transition-period observability — a mismatch
between the header and origin-based resolution is logged via `console.warn`, satisfying the
ticket's own required monitoring, without ever letting the header override the outcome.

Compatibility audit: grepped the whole codebase for `x-app-type` — it is read only by
`app-type.ts` itself, and sent by all three cookie-based dashboard frontends
(`apps/accounts`, `apps/authcore-console`, `apps/admin`, each in `src/hooks/use-api.ts`) as a
header on ordinary credentialed `axios` requests to the API. Every such request is a
cross-origin, `withCredentials: true` fetch (the frontends run on different ports than the API),
which forces the browser to always attach a genuine, unspoofable `Origin` header — so no
legitimate caller depends on the header overriding origin-based inference; the header was purely
redundant with (and, per this finding, dangerously overriding) what Origin already provided.

Tests: `packages/server/src/lib/__tests__/app-type-origin-authoritative.test.ts` (8 tests) —
the ticket's own required test (an accounts-origin request carrying `x-app-type: admin` resolves
as `"accounts"`, not `"admin"`), the header also unable to *downgrade* a higher-context origin,
correct origin-based resolution for all three apps, Referer fallback, safe default for an
unrecognized/attacker-controlled origin (header still ignored), and the mismatch-warning
observability requirement (fires on disagreement, silent on agreement).

Unresolved (as of SEC-045): This finding's own root cause — every app's cookies sharing one
browser-level cookie jar with no `Domain`/`Path` scoping (§2's cookie table, `index.ts` CORS
config) — was unchanged by SEC-045 alone; SEC-045 closed only the *header-spoofing* symptom, not
the underlying shared-jar architecture. See the update immediately below.

Update (2026-07-19, Ticket SEC-046, "part 2 of 2"): Per the ticket's own explicit gate ("do not
begin code changes until [a design] is reviewed and approved"), the architecture choice was
confirmed with the user before any code changed: option (b), Path-scoped cookies on the single
shared API origin, rather than option (a) full per-app subdomain separation (which needs real
DNS/deployment provisioning this sandboxed engagement has no access to, and which the ticket
itself frames as requiring its own dedicated design/RFC and rollout project). `admin_access_token`/
`admin_refresh_token` (the highest-privilege pair, and the specific escalation path this finding's
own "Impact" describes) now carry an explicit `Path=/internal-admin` — the browser will only ever
attach them to requests under that path prefix, closing the practical exploit even though the
underlying shared cookie jar still technically exists. `console`/`accounts` cookies remain
`Path=/`, unchanged — the ticket's own accepted "at minimum" partial-mitigation scope, not full
pairwise isolation between every app.

Getting this right (without breaking the admin app's own login/session-check/logout, which — like
every app — calls the shared `/users/login`, `/users/me`, `/users/logout`,`/users/verify-mfa`
endpoints, not something already admin-exclusive) required more than a pure backend change: new
route aliases `/internal-admin/auth/{login,verify-mfa,logout,me}`
(`packages/server/src/internal-admin/admin-auth.routes.ts`, delegating to the identical
`authController`/`profileController` handlers, no logic duplication) mounted *before*
`internalAdminRoutes` in `index.ts` so `/login`/`/verify-mfa` are reachable without first
satisfying that router's blanket `authenticate + requireInternalAdmin` gate — and a corresponding
update to `apps/admin/src/context/auth-context.tsx` to call these new paths instead of the shared
`/users/*` ones. This was confirmed with the user as in-scope before making it, since it touches a
frontend file, not purely `packages/server`. Every `res.cookie`/`res.clearCookie` call site
setting the per-app access/refresh cookies (`auth.controller.ts`'s `login`/`verifyMfa`/`logout`,
`auth.middleware.ts`'s token-refresh path, `passkey.controller.ts`'s `loginVerify`) now derives
its `path` from a new `appCookiePath(appType)` helper in `lib/app-type.ts`, so the Set and Clear
paths always agree. `session_token` (the shared dashboard/SSO session cookie, deliberately common
across every app by design) is untouched — stays `Path=/`.

Tests: `packages/server/src/lib/__tests__/app-cookie-path.test.ts` (3 tests, the mapping itself),
`packages/server/src/users/__tests__/login-cookie-path-scoping.test.ts` (4 tests, inspecting real
`Set-Cookie` response headers — admin login gets `Path=/internal-admin`, console/accounts logins
keep `Path=/`, logout clears using the matching path), and
`packages/server/src/internal-admin/__tests__/admin-auth-routes.test.ts` (4 tests, confirming the
new alias routes delegate correctly and that `/login`/`/verify-mfa` are reachable without the
admin-gate middleware running first).

Unresolved: Finding SESSION-02's absolute root cause (one shared cookie jar, zero `Domain`
scoping) is still architecturally present — this is deliberately the "at minimum" partial
mitigation the ticket itself accepted as sufficient given real subdomain separation needs
DNS/deployment work outside this session's reach; console↔accounts isolation was not addressed
(lower severity, not the finding's primary stated concern). Full closure would still require
option (a) (or path-scoping console/accounts too, if that's ever judged worthwhile) as a
follow-up. This finding can now be considered adequately mitigated for its highest-severity
concern (the admin escalation path), not fully architecturally closed.
```

### Finding SESSION-03
```
Finding ID: SESSION-03
Title: Disabling an Application/OAuth Client or suspending a User does not revoke already-issued sessions or tokens
Severity: HIGH
Confidence: High
Affected assets: UserSession, AccessToken, RefreshToken for any disabled Application/Client or suspended User
Affected components: packages/server/src/middleware/auth.middleware.ts, oauth-auth.middleware.ts (absence of checks), internal-admin/users.service.ts (suspend)
Attack prerequisites: None from an external attacker's perspective — this is a containment/incident-response gap, most relevant when an operator (developer or internal admin) takes a disablement/suspension action in response to a suspected compromise or abuse.
Attack scenario: An operator disables a compromised OAuth Client, disables an Application under active abuse, or suspends a user account believed to be compromised or malicious — expecting this to immediately cut off access. In reality, Application.isActive and OAuthClient.enabled are checked only at /authorize and /oauth/token (new-issuance time); User.isActive/lockedUntil are checked only at login. None of these are re-checked in authenticate or oauth-auth.middleware.ts. Every access token (up to 15 minutes), refresh token (up to 7 days, or indefinitely for non-rotating clients per OAUTH-03), and UserSession/session_token (up to 7 days) issued before the action continues to function exactly as before until its own unrelated natural expiry.
Technical evidence: Confirmed by direct grep of both middleware files for isActive/enabled/lockedUntil — zero matches in either. Checks exist only in authorize.validator.ts, token.controller.ts (both), and user.service.ts validateCredentials().
Current controls: A separate, non-automatic revokeSessions admin action exists and can be invoked manually alongside a suspension.
Why controls are insufficient: The disablement/suspension action itself does not trigger revocation, so an operator must remember to take a second, separate action every time — a strong candidate for being missed during an actual incident, which is exactly when this containment matters most.
Impact: An operator's primary "stop this compromised entity now" lever does not work as expected for anything already issued — directly undermines incident response and abuse containment for the exact domains (Application, Client, User) this control is meant to protect.
Likelihood: High in the sense that this gap is present in every disablement/suspension path, not a rare edge case; actual exploitation likelihood depends on an attacker having already obtained a live credential before the operator's remediation action, which is the precise scenario disablement is meant to defend against.
Recommended remediation: Couple Application deactivation, OAuth Client disablement, and User suspension to automatic cascading revocation of all associated UserSession, AccessToken (blacklist), and RefreshToken records, and/or add real-time isActive/enabled/lockedUntil checks to authenticate and oauth-auth.middleware.ts (accepting the added DB lookup cost) so already-issued credentials stop working immediately regardless of whether cascading revocation ran.
Verification test: Issue a session/token, then disable the Application/Client or suspend the user via the admin API, then immediately attempt to use the previously-issued session/token; assert rejection.
Related standards: instructions.md Part 4/7 (token issuance cannot occur after disablement — this finding extends that requirement to already-issued credentials); OWASP ASVS 5 V3 (session invalidation on account state change).

Status: PARTIALLY RESOLVED (2026-07-19). This finding covers three separate entities
(Application, OAuth Client, User), split per the backlog into three independently reviewable
tickets: SEC-047 (Application — this update), SEC-048 (OAuth Client), SEC-049 (User). Only the
Application piece is addressed here; OAuth Client and User suspension remain exactly as
described above until their own tickets land.

Investigation first found this finding's premise was only partially accurate: the
**developer-initiated** deactivation path (`applications/application.controller.ts::deactivate`)
already correctly cascades into `tokenService.revokeAllTokensForClient` per `OAuthClient` — this
was apparently fixed earlier in this remediation effort (predating this specific ticket) and was
not itself broken. The actual gap was narrower and specific to the **internal-admin-initiated**
path: `internal-admin/applications.controller.ts`'s `disable()` action only ever called
`setActive(false)`, with no revocation at all — exactly matching this finding's description, just
for that one entry point rather than every Application-deactivation path.

Fix: `tokenService.revokeAllTokensForClient` now returns revocation counts (a small additive
change to an existing primitive, not new revocation logic, per the ticket's own boundary); a new
`tokenService.revokeAllTokensForApplication(applicationId)` aggregates it across every
`OAuthClient` under an Application. `internal-admin/applications.controller.ts`'s `disable()` now
calls this before logging, so the existing `APPLICATION_DISABLED` audit event's metadata always
reflects the actual counts revoked (no new audit-event type needed — this is enrichment of the
existing "what happened when this Application was disabled" event, not a conceptually distinct
action).

`UserSession`/`session_token` was investigated and confirmed **not applicable** to
Application-scoped revocation — it is the AuthCore dashboard-login session (accounts/console/
admin), never created as part of a third-party Application's OAuth flow
(`sessionService.createSession` is only ever called from `auth.controller.ts`'s dashboard-login
paths and `passkey.controller.ts`'s dashboard passkey login — confirmed via a full grep of every
call site). There is nothing Application-scoped in `UserSession` to revoke; the finding's
inclusion of `session.service.ts` in its affected-components list does not apply to the
Application entity specifically (it may be relevant to the User-suspension variant, SEC-049).

Tests: `packages/server/src/token/__tests__/application-deactivation-revocation.test.ts` (3
tests, against a real in-memory Redis + Prisma simulation) — the ticket's own required test
(issue an access token, confirm it verifies, revoke via the Application-level cascade, confirm
immediate rejection), count aggregation across multiple clients, and confirmation a different
Application's tokens are unaffected.
`packages/server/src/internal-admin/__tests__/application-disable-cascade.test.ts` (3 tests) —
confirms the admin route wiring and that revocation counts land in both the audit-log metadata
and the response body.

Update (2026-07-19, Ticket SEC-048, OAuth Client variant): Unlike SEC-047's Application-level
finding, both existing paths that disable an `OAuthClient` had the gap — the developer-facing
generic `PUT /clients/:id` (`enabled: false` is just one optional field on a general update
endpoint, with no cascading revocation regardless) and the admin-facing
`internal-admin/applications.controller.ts::disableOAuthClient` (which additionally had **no
audit logging of any kind** before this fix). Both now cascade via
`tokenService.revokeAllTokensForClient` (already return revocation counts as of SEC-047).

The developer path detects a genuine `enabled: true → false` transition (using the client's
pre-update state, fetched before the write) so an ordinary update that happens to include
`enabled: true`, or a resubmission against an already-disabled client, never spuriously
re-triggers revocation; counts are folded into the existing `APPLICATION_UPDATED` audit event's
metadata (now accepting an optional `metadata` param) and the response body. The admin path now
logs a new, distinct `OAUTH_CLIENT_DISABLED` `AdminAuditEvent` (hand-authored migration, not
applied — no live DB) with the counts, closing the pre-existing "no audit trail at all" gap on
that specific action as a side effect of this ticket.

Tests: `packages/server/src/clients/__tests__/client-disable-revocation.test.ts` (4 tests) — the
true→false transition triggering revocation, an ordinary `enabled: true` update not triggering
it, an already-disabled client not re-triggering it, and an update with no `enabled` field at
all not triggering it. `packages/server/src/internal-admin/__tests__/oauth-client-disable-cascade.test.ts`
(3 tests) — the admin route's revocation call, audit-log metadata, and permission gating.

Update (2026-07-19, Ticket SEC-049, User-suspension variant): `internal-admin/users.service.ts`'s
`suspend()` now automatically calls `sessionService.revokeAllUserSessions(userId)` — the exact
same logic the pre-existing, manual-only `revokeSessions` admin action already used — so an
operator suspending a user no longer has to remember a separate step to actually cut off that
user's existing sessions. `suspend()`'s return shape changed from a bare `User` row to `{ user,
sessionsRevoked }`; the controller folds `sessionsRevoked` into the `USER_SUSPENDED` audit
event's metadata and the response body, satisfying the ticket's own "audit log entry confirming
the automatic revocation occurred" requirement. The separate manual `revokeSessions` action
remains available unchanged, per the ticket's own note that it can stay useful independent of a
full suspension.

Scope note (original, SEC-049 only): per this ticket's own "Implementation boundaries" ("call the
existing revokeSessions-equivalent logic... rather than requiring the admin to separately invoke
it"), the automatic revocation initially matched exactly what the pre-existing manual action
already did — **UserSession only**, with access/refresh tokens flagged as a deliberate residual
gap for a follow-up decision.

**Update (2026-07-19, Ticket SEC-051): that residual gap is now closed.** SEC-051 established a
shared `securityRevocationService.revokeAllForUser` primitive and explicitly suggested
retrofitting this call site; `suspend()` now uses it, so a suspended user's access/refresh tokens
are revoked immediately alongside their sessions, matching SEC-047/SEC-048's Application/
OAuthClient variants and this finding's own original attack-scenario text. See Finding
SESSION-05's status note for the shared-primitive detail.

Tests: `packages/server/src/internal-admin/__tests__/user-suspend-revocation.test.ts` (4 tests,
against a real in-memory Prisma + Redis simulation, updated for SEC-051) — the ticket's own
required test (suspend a user with an active session, confirm it's immediately rejected via
`sessionService.validateSession`), the returned session **and token** revocation counts, a
suspension with no active sessions, and isolation from another user's sessions.
`packages/server/src/internal-admin/__tests__/user-suspend-route.test.ts` (2 tests, updated) —
the route wiring and audit-log/response metadata now including token counts.

Unresolved: none for the User-suspension variant. The finding's own alternative/additional
suggestion of real-time `isActive`/`enabled`/`lockedUntil` re-checks in
`authenticate`/`oauth-auth.middleware.ts` was not pursued for any of the three SEC-047/048/049
tickets — cascading revocation was the chosen remediation path throughout.
```

### Finding SESSION-04
```
Finding ID: SESSION-04
Title: UserSession.sessionToken is stored in plaintext, unlike every other session-adjacent secret in the schema
Severity: MEDIUM
Confidence: High
Affected assets: UserSession records for every user
Affected components: packages/server/src/session/session.repository.ts, session.service.ts
Attack prerequisites: Read access to the Postgres database (backup leak, misconfigured access, SQL injection, or any other database-read compromise per THREAT-MODEL.md's "database read attacker").
Attack scenario: session.repository.ts writes the raw crypto.randomBytes(32) hex value directly to the session_token column with no hashing step, unlike SsoSession.browserToken (SHA-256 hashed, per an explicit schema comment) and every OAuth-domain secret (AuthorizationCode, AccessToken, RefreshToken, ApiKey, PasswordReset — all *Hash columns per Phase 1 schema evidence). A database-read compromise yields directly-usable session cookie values for every active session with no offline-cracking step required, unlike the hashed alternatives.
Technical evidence: session.repository.ts create path writes data.sessionToken verbatim (the raw value from session.service.ts's createSession()); schema.prisma sessionToken String @unique with no accompanying hash field, contrasted directly against the SsoSession model's browser_token column and its explicit "SHA256 hash... never the raw value" comment.
Current controls: None specific to this field; general database access controls (outside repo scope) are the only mitigation.
Why controls are insufficient: The rest of the codebase's own security model treats session/token secrets as requiring hash-at-rest protection — this one field is the exception, seemingly by oversight rather than design given the SSO session's explicit contrasting comment.
Impact: A database-read compromise immediately and directly compromises every active user session (bypassing password/MFA entirely) with no additional cracking effort, for this credential type specifically.
Likelihood: Tied to the broader "database read attacker" likelihood assessed in THREAT-MODEL.md — not independently likely, but this field removes a layer of defense-in-depth that every comparable secret in the schema already has.
Recommended remediation: Hash sessionToken at rest (e.g. SHA-256, matching the SsoSession pattern) and look up by hash; requires a migration and a corresponding change to session-lookup code paths.
Verification test: Confirm via direct DB query after remediation that the session_token column no longer contains values equal to any live cookie value.
Related standards: OWASP ASVS 5 V3 (Session Management — session token storage); instructions.md Part 6 (session-token hashing explicitly listed as an inspection item).

Status: RESOLVED (2026-07-19, Ticket SEC-050) — code-complete; the transition-window aging-out
itself is an operational timeline that cannot complete within this session. `session.repository.ts`
now hashes (SHA-256) every new session's token before writing it, directly mirroring
`sso.service.ts`'s already-correct `SsoSession.browserToken` pattern exactly, per the ticket's own
implementation boundary. A new `resolveByRawToken` helper centralizes lookup: hash the incoming
raw cookie value first (the fast path for every session created after this ships); on a miss,
fall back to a direct raw-value lookup so a **legacy** session (issued before this change, still
holding its raw value in the DB) keeps authenticating correctly until its own unrelated 7-day
expiry ages it out naturally. Every call site that previously queried the `sessionToken` column
directly with a raw value now goes through this same resolver:
`session.service.ts`'s `validateSession` (the hot path, every authenticated request) and
`getUserSessions`'s `isCurrent` comparison (previously a direct `===` against the raw cookie,
which would silently and permanently break — always `false` — the moment the column started
holding hashes instead of raw values; caught and fixed as part of this same change), plus
`session.repository.ts`'s `updateLastActive`/`revokeAllExcept`/`revokeByToken`. `findByToken` and
`revoke` were deliberately left untouched — both look up by the row's own `id` (a UUID never
exposed as a secret, used by the "revoke one session from the sessions-list UI" flow), not by the
`session_token` column, so hashing doesn't apply to them. **Deliberately no backfill migration**
— per the ticket's own explicit "Migration requirements" reasoning, existing rows are left in
their current raw form and age out naturally via their own 7-day expiry, avoiding a synchronized
big-bang migration.

Observability: new `metricsService` counters `sessionTokenLookupsHashed`/`sessionTokenLookupsLegacy`,
incremented inside `resolveByRawToken` on every lookup, satisfying the ticket's own "metric on
the proportion of legacy vs. new session rows during the transition window" requirement — once
`sessionTokenLookupsLegacy` reaches (and stays at) zero in production, that's the operational
signal the raw-value fallback can eventually be removed.

Tests: `packages/server/src/session/__tests__/session-token-hashing.test.ts` (6 tests, against a
real in-memory Prisma simulation) — a new session is stored hashed, never the raw value; a newly-
created session authenticates via the hash-fast-path and increments the "hashed" metric; the
ticket's own required test (a legacy raw-value row continues to authenticate correctly, hitting
the fallback and incrementing the "legacy" metric); a direct-query check that hashed rows never
contain a raw token value (a SHA-256 hex digest shape, not a 64-hex-char raw token — verified
distinctly from the raw inputs); `revokeByToken`/logout correctly resolving a legacy row; and the
`isCurrent` fix.

Unresolved: This ticket's own "Definition of done" explicitly spans a multi-day operational
timeline this session cannot complete — "dual-lookup code deployed; **transition period
completed with zero user-facing disruption**; raw-value fallback removed; verified via direct DB
query." Only the first item (dual-lookup code) is done here. The transition period itself
(existing sessions naturally aging out over ~7 days), removing the fallback once confirmed clear,
and the final direct-DB verification are operational steps requiring a real production deployment
and the passage of real time — genuinely impossible in this sandboxed, no-live-DB engagement.
Do not consider this finding fully closed until that operational rollout completes.
```

### Finding SESSION-05
```
Finding ID: SESSION-05
Title: "Revoke all sessions" only revokes UserSession rows, not refresh or access tokens
Severity: MEDIUM
Confidence: High
Affected assets: RefreshToken, AccessToken for the acting user
Affected components: packages/server/src/session/session.repository.ts (revokeAllUserSessions), session.controller.ts
Attack prerequisites: A user (or admin acting on a user's behalf) invokes "revoke all sessions" believing it fully terminates all access, e.g. after suspecting a device compromise.
Attack scenario: revokeAllUserSessions() only executes prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }) — no corresponding call to revoke RefreshToken rows or blacklist outstanding AccessTokens exists in this path. Because auth.middleware.ts's silent-refresh logic (refreshAccessToken()) never consults UserSession at all, an attacker holding a stolen refresh-token cookie from before the "revoke all sessions" action continues to silently mint fresh access tokens indefinitely (or until that refresh token's own unrelated expiry/rotation-driven invalidation), completely unaffected by the user's revocation action.
Technical evidence: session.repository.ts revokeAllUserSessions() body (single updateMany on UserSession only); auth.middleware.ts refreshAccessToken() logic contains no UserSession lookup.
Current controls: A user can separately manage individual sessions or (implicitly) wait out the refresh token's natural lifetime; there is no combined "kill everything" action exposed to the end user.
Why controls are insufficient: The action's name ("revoke all sessions") directly implies complete access termination, which it does not deliver — this is a correctness/trust gap in exactly the control a compromised user would reach for first.
Impact: A user attempting to lock out an attacker who has stolen their refresh token cannot do so via the documented/expected self-service mechanism.
Likelihood: High relevance whenever this feature is actually needed (i.e., exactly during an incident), though the underlying scenario (stolen refresh token) has its own independent likelihood.
Recommended remediation: Extend revokeAllUserSessions (or add a combined action) to also revoke all of the user's RefreshToken rows and blacklist their outstanding AccessTokens, mirroring the logic already correctly implemented in the refresh-token-reuse-detection path (OAUTH-OIDC-SECURITY-REVIEW.md §6, item 69).
Verification test: Issue a session and a refresh token, call revoke-all-sessions, then attempt a silent token refresh using the pre-existing refresh token; assert rejection.
Related standards: OWASP ASVS 5 V3 (comprehensive session/credential termination); OWASP Forgot Password/Account-Recovery cheat sheet (revocation completeness).

Status: RESOLVED (2026-07-19, Ticket SEC-051). Per the ticket's own strong suggestion, a new
shared primitive — `packages/server/src/security/security-revocation.service.ts`'s
`securityRevocationService.revokeAllForUser(userId, trigger, ip?, userAgent?)` — consolidates
what were three independent implementations of the same session+token revocation logic into one:
`user.service.ts`'s `changePassword`/`resetPassword` cascade (SEC-024, now a thin delegating
wrapper), `internal-admin/users.service.ts`'s `suspend()` (SEC-049, retrofitted here — this also
closes that ticket's own previously-flagged residual gap where suspension revoked sessions but
not tokens), and `session.controller.ts`'s self-service `revokeAllSessions` action (this
finding's own direct target, previously the only one of the three that revoked sessions but not
tokens at all). All three now call the same primitive with a distinct `trigger` value
(`"password_change"`, `"password_reset"`, `"admin_suspend"`, `"revoke_all_sessions"`) feeding one
shared `SECURITY_REVOCATION_CASCADE` audit event — no new `AuditAction` enum value needed, the
existing one already fits.

Tests: `packages/server/src/security/__tests__/revoke-all-sessions-tokens.test.ts` (2 tests,
against a real in-memory Redis + Prisma simulation) — the ticket's own required test (issue a
session and a refresh token, revoke all, confirm the pre-existing refresh token is rejected on
its next use, via `tokenService.rotateRefreshToken`'s genuine reuse-detection path) and the
unified audit event firing with accurate counts.
`packages/server/src/session/__tests__/revoke-all-sessions-route.test.ts` (1 test) — confirms the
self-service route now calls the shared primitive, not the old session-only call directly. Two
pre-existing SEC-049 test files were updated to reflect `suspend()` now also revoking tokens
(`packages/server/src/internal-admin/__tests__/user-suspend-revocation.test.ts` and
`user-suspend-route.test.ts`).

Unresolved: none.
```

### Finding SESSION-06
```
Finding ID: SESSION-06
Title: No concurrent-session limit
Severity: INFORMATIONAL
Confidence: High
Affected assets: UserSession
Affected components: packages/server/src/session/session.service.ts (createSession)
Attack prerequisites: N/A — informational.
Attack scenario: createSession() is invoked unconditionally on every successful login/MFA/social/passkey authentication with no check of how many sessions the user already has active. This is a common, often-intentional design choice for consumer identity providers (unlimited concurrent devices), not inherently a defect.
Technical evidence: No count/cap logic anywhere in session.service.ts or session.repository.ts.
Current controls: The session-listing/revocation UI (accounts app "sessions" page, per Phase 1 evidence) lets a user audit and manually prune sessions.
Why controls are insufficient: N/A — flagged as informational since this may be an intentional product decision rather than a gap; worth an explicit product decision rather than a silent default.
Impact: Marginally increases the value of a single stolen credential (no forced-logout-of-others-on-new-login behavior) but is standard practice for many IdPs.
Likelihood: N/A.
Recommended remediation: If unlimited concurrent sessions is not an intentional product decision, consider a configurable cap with oldest-session eviction, and/or a "new device sign-in" notification (audit-logging-dependent, see AUDIT/monitoring phase).
Verification test: N/A (policy decision, not a bug fix).
Related standards: instructions.md Part 5 (concurrent-session policy explicitly listed as a review item).
```

### Finding SESSION-07
```
Finding ID: SESSION-07
Title: MFA-pending challenge is keyed only by userId with no session-continuity proof binding it to the login attempt that passed the password check
Severity: MEDIUM
Confidence: Medium (mechanism confirmed; whether it is practically exploitable depends on unconfirmed rate-limit coverage of /verify-mfa)
Affected assets: MFA-protected accounts
Affected components: packages/server/src/users/auth.controller.ts (login, verifyMfa)
Attack prerequisites: Ability to reach POST /verify-mfa with a target userId and either a correct TOTP code (obtained by some independent means — compromised authenticator, social engineering, or brute force if rate limiting on this specific route is weak) OR sufficient attempts to guess a 6-digit TOTP code within its validity window if that route lacks adequate throttling.
Attack scenario: Step 1 (login with correct password) sets a Redis key mfa:pending:{userId} (5-minute TTL, keyed by bare userId, no accompanying secret) and returns { mfaRequired: true, userId, hasPasskey } — this response itself confirms userId and that the account has MFA enabled/a passkey, to anyone who has the correct password. Step 2 (verifyMfa) re-reads mfa:pending:{userId} and, if the caller supplies a matching TOTP code, completes authentication — there is no check that the caller of step 2 is the same actor/browser/session that passed step 1. If TOTP-guessing throttling on this specific route is inadequate (not confirmed either way in this pass), an attacker who already knows/guessed a userId (see OAUTH-01's discussion of userId as a non-secret, discoverable value) but not the password could attempt to reach the MFA-completion step directly — though note this path still requires the pending Redis key to exist, meaning *someone* must have completed step 1 with the correct password within the last 5 minutes, which substantially narrows real-world applicability compared to a pure userId-only bypass.
Technical evidence: auth.controller.ts login(): redis.setex('mfa:pending:${userId}', 300, {userId}); verifyMfa(): re-reads the same key and validates only the TOTP code against it, with no session/challenge-token cross-check.
Current controls: The 5-minute TTL and the requirement that step 1 (password) already succeeded narrow the window and prerequisite significantly. TOTP itself has a short validity window per code.
Why controls are insufficient: Best practice is to bind step 2 to a server-issued, single-use, unguessable challenge token returned from step 1 (rather than bare userId), so that completing MFA requires demonstrating continuity with the specific login attempt, not just knowledge of the account identifier and a valid code obtained by any means.
Impact: Narrows the intended "something you know (password) AND something you have (TOTP device)" two-factor guarantee toward "something you have (TOTP device), if you also know the userId and can time it within 5 minutes of the real user's password-only login" — the practical exploitability hinges heavily on the unconfirmed rate-limit coverage noted above.
Likelihood: Low-Medium given the multiple narrowing preconditions (password must have just succeeded from someone, 5-minute window, correct TOTP code or route-specific brute-force weakness).
Recommended remediation: Replace the bare-userId Redis key with a server-issued opaque challenge token returned from step 1 and required as an additional parameter in step 2, and confirm/strengthen rate limiting specifically on /verify-mfa.
Verification test: Complete step 1 as user A, then attempt step 2 for user A's userId from a different, unrelated client context supplying only a valid TOTP code with no challenge-token continuity; if this succeeds, the binding gap is confirmed exploitable in the current design (it does by inspection; a runtime test would confirm the practical rate-limit picture).
Related standards: NIST SP 800-63B-4 (multi-factor authenticator binding); OWASP ASVS 5 V2 (Authentication — MFA state binding).
Status: RESOLVED (SEC-052, pending deployment). login() now returns a server-issued, single-use, unguessable challengeToken (crypto.randomBytes(32)) and stores mfa:pending:{challengeToken} -> {userId} instead of the bare-userId-keyed entry. verifyMfa() requires challengeToken and cross-checks its stored userId against the client-supplied one, rejecting both "no such token" and "token belongs to a different user" with the same generic 401 invalid_state (to avoid leaking which case occurred), while logging the two cases distinctly server-side via a new auditService.logMfaChallengeInvalid(). Regression coverage: mfa-challenge-token-continuity.test.ts (5 tests, including this finding's own verification-test scenario). Frontend updated across apps/accounts, apps/authcore-console, apps/oauth, and apps/admin to capture and pass the token through — not yet deployed; backend and all four frontends must ship together since old frontend builds omitting challengeToken will be hard-rejected (400) once the backend change is live.
```

### Finding SESSION-08
```
Finding ID: SESSION-08
Title: session_token cookie maxAge (30 days) exceeds the backing UserSession's server-side expiry (7 days)
Severity: LOW
Confidence: High
Affected assets: session_token cookie / UserSession
Affected components: packages/server/src/users/auth.controller.ts (cookie-setting calls), session/session.service.ts (SESSION_TTL)
Attack prerequisites: None — configuration mismatch, not an attacker-triggered condition.
Attack scenario: The session_token cookie is issued with maxAge: 30 days, but the corresponding UserSession.expiresAt is fixed at creation time to now + 7 days and never extended. The browser will continue presenting the cookie for up to 23 days after the server has already begun rejecting it (expiresAt check in validateSession()/authenticate), so the practical security behavior is correct (server-side check always wins) but the mismatch signals unclear intent and could mask a future regression if the server-side check were ever accidentally weakened, relaxed, or bypassed elsewhere.
Technical evidence: auth.controller.ts res.cookie("session_token", ..., { maxAge: 30*24*60*60*1000, ... }) vs. session.service.ts SESSION_TTL = 7*24*60*60 used for UserSession.expiresAt.
Current controls: Server-side expiresAt check is authoritative and correctly enforced (§4).
Why controls are insufficient: N/A — not currently exploitable, purely a configuration-hygiene issue.
Impact: Low — no direct exploitability given the server-side check holds; purely a maintainability/clarity concern.
Likelihood: N/A.
Recommended remediation: Align the cookie maxAge with the actual UserSession.expiresAt window (7 days), or intentionally document why they differ if the mismatch is deliberate (e.g. planned idle-timeout work).
Verification test: N/A — configuration review only.
Related standards: N/A (hygiene, not a named standard requirement).
Status: RESOLVED (SEC-053, pending deployment). No intentional-difference rationale was found, so the cookie's maxAge was aligned to 7 days (SESSION_TTL) at all session_token-setting call sites, including passkey.controller.ts's passkey-login handler which carried the same mismatch. session-token-cookie-maxage.test.ts asserts Max-Age=604800 on the Set-Cookie header for both the plain-login and MFA-verified-login paths.
```

---

## Tests Run and Test Gaps

**Tests run:** None — same repo-wide absence of test infrastructure documented in `OAUTH-OIDC-SECURITY-REVIEW.md`.

**Test gaps specific to this domain:**
- Logout completeness across all session artifacts (per-app session, SSO session, refresh token) — RESOLVED (SEC-044) for the SSO-session artifact. sso-session-revoke-on-logout.test.ts and logout-sso-revocation.test.ts cover it; the per-app session/refresh-token revocation was already covered prior to this ticket.
- Cross-app cookie/header trust boundary (SESSION-02) — RESOLVED for the admin-escalation path (SEC-045 + SEC-046). app-type-origin-authoritative.test.ts covers the spoofed-header scenario; app-cookie-path.test.ts, login-cookie-path-scoping.test.ts, and admin-auth-routes.test.ts cover the Path-scoping fix and its route-alias dependency. console↔accounts isolation remains untested/unfixed (lower severity, not addressed by either ticket) — a true end-to-end test against genuine per-app origins is still recommended if/when full subdomain separation (option (a)) ever lands.
- Disablement/suspension cascading revocation (SESSION-03) — no test exists for any of the three entities (Application, OAuthClient, User).
- `session_token` plaintext-vs-hash regression test (SESSION-04) — trivial to add once remediated, useful to prevent regression.
- "Revoke all sessions" completeness (SESSION-05) — no test exists.
- MFA-pending challenge binding (SESSION-07) — RESOLVED (SEC-052, pending deployment). mfa-challenge-token-continuity.test.ts covers the finding's required test scenario plus foreign-token reuse, missing-token rejection, and single-use enforcement.

**Race conditions needing dedicated tests (session domain):** none independent of the OAuth-domain races already listed in `OAUTH-OIDC-SECURITY-REVIEW.md` — the session domain's issues in this phase are primarily binding/scope gaps rather than concurrency races, with the possible exception of concurrent `revoke-all-sessions` vs. an in-flight silent-refresh request, which was not separately traced and is flagged as an open question for Phase 4.

**Conformance tests recommended for later phases:** OIDC Session Management / RP-Initiated Logout conformance is not applicable until such an endpoint exists (currently `NOT_APPLICABLE` per `OAUTH-OIDC-SECURITY-REVIEW.md` §10).

---
---

# Phase 3 Addendum — Credentials, Recovery, MFA, Passkeys, and Social Login

> This addendum covers password authentication and recovery, email verification, TOTP/MFA, passkeys/WebAuthn, and social identity brokering — the authentication-method internals explicitly deferred from §§1–11 above. Cryptographic algorithm/key-management details (hashing parameters, encryption-at-rest correctness) are cross-referenced to `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` rather than duplicated. Same test-coverage baseline: **zero automated tests exist anywhere in the repository** — every claim below is a static code trace.

## 12. Password Authentication and Recovery

Primary files: `packages/server/src/users/user.service.ts`, `src/password/password.service.ts`, `src/users/auth.controller.ts`, `src/users/profile.controller.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Password hashing algorithm/cost | **VERIFIED** | `bcrypt`, `SALT_ROUNDS = 12`. Full cross-reference in `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` §1 row 1. |
| 2 | Unique salts | **VERIFIED** | bcrypt generates a random salt per call automatically. |
| 3 | Pepper | **MISSING** | No server-side secret concatenated/HMAC'd before hashing anywhere in `user.service.ts`. |
| 4 | Rehash-on-login upgrade strategy | **MISSING** | `validateCredentials` only calls `bcrypt.compare`; no cost-factor check or re-hash path exists. |
| 5 | Constant-behavior account lookup / enumeration resistance | **VERIFIED — Finding AUTH-06 remediated via Ticket SEC-026** | "User not found" now runs a dummy `bcrypt.compare` against a fixed placeholder hash before throwing, matching the "wrong password" branch's latency profile. 2 tests passing (statistical timing methodology). |
| 6 | Breached-password screening | **VERIFIED — Finding AUTH-01 remediated via Ticket SEC-022, Finding AUTH-02 remediated via Ticket SEC-023** | `passwordValidator.validate` is called from `startSignup`, `changePassword`, and `resetPassword` (5 tests). `checkPwned` now fetches the correct `api.pwnedpasswords.com/range/{prefix}` endpoint and actually functions, with both fail-open paths now logged (5 tests). Breach screening is genuinely active for the first time across all three password-setting flows. |
| 7 | Minimum length | **VERIFIED, inconsistently duplicated** | zod schemas enforce `min(8)`; `PasswordValidator.checkPatterns` separately enforces `minLength = 10` — the effective minimum is 10, redundant but not a bug. |
| 8 | Maximum length / bcrypt truncation handling | **MISSING** | No `.max()` on any password zod schema; bcrypt silently truncates at 72 bytes with no documentation or handling of this in the codebase — also a latent DoS vector (hashing very large inputs is not blocked before reaching `bcrypt.hash`). |
| 9 | Composition rules | **MISSING (intentionally — a length/entropy/banned-word model is used instead)** | `PasswordValidator` checks length, banned-word/user-info substring matches, sequence/repeat patterns, and a Shannon-entropy estimate — not a mandatory-character-class rule. This is a defensible design choice per NIST 800-63B guidance against composition rules, not a gap. |
| 10 | Unicode normalization | **MISSING** | No `.normalize()` call anywhere in the password path. |
| 11 | Password-change reauthentication | **VERIFIED** | `changePassword` requires and verifies `currentPassword` via `bcrypt.compare` before proceeding. |
| 12 | Password-change session revocation | **VERIFIED — Finding AUTH-03 remediated via Ticket SEC-024** | `changePassword`/`resetPassword` both now call `revokeAllSecurityContext`, cascading into `sessionService.revokeAllUserSessions` + `tokenService.revokeAllUserTokens`, audit-logged with counts. 3 tests passing; enum migration not yet applied to a live database. |
| 13 | Reset-token generation/entropy | **VERIFIED** | `crypto.randomBytes(32)` — 256 bits. |
| 14 | Reset-token hashed storage | **VERIFIED** | SHA-256 hash only; raw token never persisted. |
| 15 | Reset-token expiry | **VERIFIED** | 1-hour TTL, checked at redemption. |
| 16 | Reset single-use / atomic consumption | **VERIFIED (SEC-030) — see Finding AUTH-04** | `resetPassword` now consumes the token via a conditional `updateMany({ where: { tokenHash, used: false } })`, checked for affected-row count before the password hash is ever written. |
| 17 | Reset bound to the correct user | **VERIFIED** | The token is looked up purely by its own hash and always redeemed against `reset.userId`; no email parameter is accepted at redemption to cross-check or confuse. |
| 18 | Reset email enumeration resistance | **VERIFIED (response uniform); timing not fully verified** | `requestPasswordReset` returns an identical generic message for both existing and non-existent emails in production, and always emits an audit-log call regardless — but the non-existent-email branch does no `PasswordReset` row creation or email send, so it necessarily completes faster, a residual timing tell similar to item 5. |
| 19 | Open-redirect risk in reset flow | **UNVERIFIED** | No redirect-with-user-supplied-URL logic found in the reset code paths reviewed in `packages/server`; the frontend reset-confirmation page (`apps/accounts`) was not re-examined in this pass — flagged UNVERIFIED, not cleared. |
| 20 | Rate limiting on forgot-password/reset-password | **VERIFIED** | `"sensitive"` tier (5 req/15min per IP, 15-min block) on both `/forgot-password` and `/reset-password`. |
| 21 | Suspicious reset/change alerting (audit logging) | **VERIFIED** | `logPasswordResetRequested` (unconditional, even for unknown emails), `logPasswordResetCompleted`, and `logPasswordChanged` are all called at the appropriate points. |
| 22 | Account lockout — threshold, duration, abuse resistance | **PARTIALLY REMEDIATED — Finding AUTH-05, Ticket SEC-025 (device/IP-consistency signal); CAPTCHA deliberately deferred per the ticket's own decision** | 5 failed attempts from a single source IP still lock at the normal threshold; a distributed pattern (2+ distinct IPs) now requires 15 (3×) before locking, materially raising the bar for an attacker spraying guesses across sources. 4 tests passing; migration not yet applied to a live database. |

## 13. Email Verification

Primary file: `packages/server/src/email/verification.controller.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Code/link entropy | **VERIFIED** | `crypto.randomBytes(32)` — 256 bits. |
| 2 | Hashed storage | **VERIFIED** | SHA-256 hash stored in `VerificationToken.token`; raw value only ever leaves via the sent email. |
| 3 | Expiration | **VERIFIED** | 1-hour TTL. |
| 4 | Resend behavior | **VERIFIED — old tokens invalidated, not left coexisting** | `deleteMany({ where: { userId, used: false } })` runs before issuing a new token; only one valid token exists per user at a time. |
| 5 | Attempt limits on the verify endpoint | **VERIFIED — Finding EMAIL-01 remediated via Ticket SEC-027** | `GET /verify-email` and `POST /me/send-verification` now both carry `"sensitive"`-tier rate limiting, matching the rest of this file's pattern. 4 tests passing. |
| 6 | User/email binding | **PARTIAL** | `VerificationToken` is bound to `userId` only, not to a specific email string (no `email` column). This gap is currently unreachable in practice because no self-service email-change endpoint exists anywhere in `packages/server` (confirmed by a full-directory search) — the only email mutations found are two admin-only actions, one of which (`requireEmailVerification`) explicitly resets `emailVerified: false` and issues a fresh token, which would render this binding gap moot even if a change flow existed. |
| 7 | Invalidation after email change | **N/A** | No email-change feature exists to invalidate against (see item 6). |
| 8 | Replay protection | **VERIFIED** | `used` flag checked and set atomically within a transaction alongside the `emailVerified` update. |
| 9 | Safe logging | **VERIFIED** | No raw token/code values found in any log call; only recipient-address logging on send. |
| 10 | Email verification incorrectly treated as MFA/step-up | **VERIFIED — correctly NOT treated as such** | No code path uses `User.emailVerified` to satisfy any MFA/assurance gate. A separate, unrelated mechanism (`security-verification.service.ts`, a distinct 6-digit email-OTP step-up gate required before MFA/passkey enrollment actions) exists but is architecturally independent of the account's general email-verified status. |

## 14. TOTP / MFA

Primary file: `packages/server/src/users/mfa.service.ts`; step-up binding in `security-step.controller.ts`/`consent-flow.service.ts`; policy in `security-policy.service.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Secure secret generation | **VERIFIED** | `speakeasy.generateSecret({ length: 20 })` — CSPRNG-backed, 160 bits. |
| 2 | Encryption at rest | **MISSING — see Finding MFA-01, the highest-severity finding in this addendum** | Exhaustive grep of every `encryptionService.encrypt`/`.decrypt` call site in `src` found only two consumers: the OAuth-provider client secret and the signing-key private key. `mfaSecret` is never passed to `encryptionService` — `userRepository.update(userId, { mfaSecret: secret.base32.toLocaleUpperCase() })` writes it as plain base32 text. The Prisma schema carries a directly contradictory comment (`mfaSecret String? // Encrypted TOTP secret`) despite no code path performing that encryption. |
| 3 | Authenticated encryption / AAD binding | **N/A given item 2** | No encryption occurs at all for this field. |
| 4 | One-time secret exposure (not re-fetchable post-enrollment) | **VERIFIED for enabled accounts; WEAK for re-triggered setup** | `getMfaStatus` never returns the secret once enrolled. However, `setupMfa` can be called repeatedly by an already-authenticated caller (gated only by the separate email-OTP step-up, not by "is MFA already enabled") — each call overwrites `mfaSecret` and returns a fresh raw secret+QR, though this doesn't expose an *already-enabled* secret, just allows re-initiating setup. |
| 5 | Enrollment not complete until possession proven | **VERIFIED** | Two-phase `setupMfa`/`enableMfa` split; `mfaEnabled` is only set `true` inside `enableMfa` after a valid `speakeasy.totp.verify` call succeeds. |
| 6 | Clock-drift window | **VERIFIED, documented value** | `window: 1` (±1 step = ±30s) applied consistently at enable, disable, and login-verify call sites — roughly a 90-second total acceptance window. |
| 7 | Same-timestep replay protection | **IMPLEMENTED (SEC-028) — see Finding MFA-02** | Redis-backed short-TTL used-code cache (`isFreshTotpCode`, 90s TTL) rejects an exact-repeat code within the window at all three call sites; fails open on Redis errors specifically (user-confirmed decision), not on the underlying TOTP check. |
| 8 | Rate limiting on MFA endpoints | **VERIFIED (SEC-032) — see Finding MFA-06** | `/verify-mfa` (login-time): `"auth"` tier, 10/60s. `/me/mfa/disable`, `/me/mfa/setup`, `/me/mfa/enable`, `/me/mfa/verify-backup`: all `"sensitive"` tier, 5/15min. |
| 9 | Recovery-code entropy | **WEAK** | `crypto.randomBytes(5)` — 40 bits per code, considerably lower than the 256-bit entropy used for other secrets in the platform, though still large enough to resist online brute-forcing given `BACKUP_CODE_COUNT = 10` total codes and no bulk-guessing endpoint exposing many attempts per unit time (subject to item 8's rate-limiting gap on `/me/mfa/verify-backup`, which does compound this weakness somewhat). |
| 10 | Recovery-code hashed storage | **VERIFIED, stronger than schema documents** | `bcrypt.hash(code, 10)` — the schema comment incorrectly claims "SHA256 of backup code," a documentation defect only (the actual implementation, bcrypt, is the stronger choice). |
| 11 | Single-use recovery codes / atomicity | **WEAK — see Finding MFA-03** | `verifyBackupCode` fetches all unused codes, `bcrypt.compare`s in a loop, then performs a separate `used: true` update with no conditional guard — the same check-then-write TOCTOU pattern found elsewhere in this codebase. |
| 12 | Regeneration invalidates previous codes | **VERIFIED** | `deleteMany({ where: { userId } })` runs before creating a new set. |
| 13 | Removal requires reauthentication | **PARTIAL** | `disableMfa` requires a valid current TOTP code (proof of second-factor possession) but not a fresh password re-entry — a defensible alternative to password re-auth, though it means a session hijacked *after* TOTP was last entered but before this action could still disable MFA without the attacker ever having seen the password. |
| 14 | Required-policy final-method removal protection | **IMPLEMENTED (SEC-031) — see Finding MFA-04** | `disableMfa` now consults `securityPolicyService.hasActiveRequiredMfaDependency` before allowing removal — blocked with `409 mfa_required_by_policy` if the user has an active, unexpired consent with an Application whose `mfaPolicy` is `REQUIRED`, unless an enrolled passkey already covers it. |
| 15 | MFA reset security (admin/support-initiated) | **VERIFIED absent — no such feature exists** | A full search of every file under `src/internal-admin` found no MFA-reset action of any kind — only unrelated `forcePasswordReset` and `requireEmailVerification` admin actions exist. There is nothing to audit for reset-specific security since the capability doesn't exist. |
| 16 | Support-admin bypass risk | **VERIFIED absent** | No impersonation or "disable MFA for user" admin capability was found anywhere in `internal-admin`. |
| 17 | Global-credential vs. Application-level policy separation | **VERIFIED** | `User.mfaEnabled` tracks individual TOTP enrollment (global, one per user); whether MFA is *required* is decided per-Application via `Application.mfaEnabled`/`Application.mfaPolicy`, evaluated in `security-policy.service.ts`. |
| 18 | Application-level optional/required behavior | **VERIFIED** | `security-policy.service.ts` correctly wraps the MFA-requirement decision around `application.mfaEnabled` and `application.mfaPolicy`, evaluated per pending authorization transaction. |
| 19 | MFA result bound to the specific authorization session | **VERIFIED for the OAuth-flow surface; WEAK for the legacy dashboard-login surface — see Finding MFA-05 (extends Phase 2's SESSION-07)** | `/oauth/security/*` correctly scopes pending/satisfied MFA state to a `sessionId:userId` composite Redis key, so a completed step for one OAuth transaction cannot satisfy a different pending transaction. The legacy `/verify-mfa` dashboard-login path, by contrast, keys its pending-MFA Redis entry (`mfa:pending:{userId}`) by bare `userId` only — a genuinely weaker, session-agnostic binding, already flagged from the session-mechanics angle as `SESSION-07` in §7/Findings above; this addendum confirms the same gap from the authentication-method angle and notes it as an inconsistency between the two parallel MFA surfaces rather than a new independent bug. |
| 20 | Audit logging | **VERIFIED, comprehensive** | `MFA_SETUP`, `MFA_ENABLED`, `MFA_DISABLED`, `MFA_VERIFIED`, `MFA_FAILED` all logged via `auditService.logMfaEvent` from every relevant controller. |

## 15. Passkeys / WebAuthn

Primary files: `packages/server/src/passkeys/passkey.service.ts`, `passkey.controller.ts`, `passkey.repository.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | RP ID | **VERIFIED, fixed and server-derived** | `env.PASSKEY_RP_ID ?? new URL(env.AUTH_SERVER_URL).hostname` — never derived from request headers. |
| 2 | Exact allowed origins | **VERIFIED, hardcoded-from-env array, not a reflected header** | `EXPECTED_ORIGINS = [env.ACCOUNTS_URL, env.CONSOLE_URL, env.OAUTH_URL]` passed directly as `expectedOrigin` to both verify calls; `req.headers.origin` is never read/reflected. |
| 3 | Environment separation / no dev origins in production | **PARTIAL — code has no guard, purely an operational/config responsibility** | The env schema defaults `ACCOUNTS_URL`/`CONSOLE_URL`/`OAUTH_URL` to `localhost` values with no code-level check rejecting localhost/dev values when `NODE_ENV==="production"`. Whether production configuration actually overrides these is UNVERIFIED (outside repo scope), but there is no defensive guard in the code itself either way. |
| 4 | Challenge randomness | **VERIFIED** | Via `@simplewebauthn/server`'s `generateRegistrationOptions`/`generateAuthenticationOptions`. |
| 5 | Challenge expiration | **VERIFIED** | 5-minute Redis TTL for both registration and login challenges. |
| 6 | Challenge single-use / atomic consumption | **VERIFIED (SEC-034) — see Finding PASSKEY-02** | Both login and registration now delete the Redis challenge immediately upon retrieval, before verification — strictly single-use regardless of outcome for both flows. |
| 7 | User binding at registration (no cross-user attachment) | **VERIFIED** | `req.user!.id` (from `authenticate` middleware) is the sole source of the owning user ID at every step — the registration-verify zod schema accepts no `userId` field from the client at all, and the challenge itself is Redis-keyed by `userId`, preventing cross-user collision. |
| 8 | Authorization-session binding at authentication | **VERIFIED** | Login resolves the user strictly via `passkeyRepository.findByCredentialId(response.id)` — a server-side lookup driven by the credential the authenticator actually signed with, never a client-supplied user/email field. |
| 9 | User-verification requirement | **VERIFIED (SEC-033) — see Finding PASSKEY-01** | `userVerification: "required"` now set at both registration and login, consistent with passkey login being treated as a full MFA-equivalent bypass (item 20 below). Compatibility-monitoring period per the ticket's own definition-of-done is still outstanding operational work. |
| 10 | Discoverable/resident credential behavior | **VERIFIED, deliberate** | `residentKey: "required"`, consistent with the implemented usernameless login flow (no `allowCredentials` passed). |
| 11 | Credential-ID uniqueness | **VERIFIED at the schema level; WEAK error handling** | `credentialId String @unique`. A duplicate-registration attempt would hit this DB constraint, but the create call is not wrapped in try/catch anywhere in the passkey module — a Prisma unique-constraint violation would propagate to the generic error middleware as an undifferentiated 500 rather than a clean "already registered" 4xx. |
| 12 | Public-key-only storage | **VERIFIED** | `publicKey` field stores only the authenticator's public COSE key; no private key material is ever received or stored, consistent with WebAuthn's design. |
| 13 | Supported algorithm allowlist | **VERIFIED (SEC-036) — see Finding PASSKEY-04** | `supportedAlgorithmIDs: [-8, -7, -257]` (EdDSA, ES256, RS256) now declared explicitly, matching the library's own prior default exactly. |
| 14 | Attestation policy | **VERIFIED** | `attestationType: "none"` — standard for consumer passkey flows; no attestation trust-chain validation exists, which is expected and consistent with this setting. |
| 15 | Signature verification / sign-counter handling | **VERIFIED — delegated correctly to the library, multi-device-safe** | Signature verification and counter-regression checking are both handled internally by `@simplewebauthn/server`, called with the stored public key and stored counter as the baseline; the counter is always updated post-verification to whatever `newCounter` the library reports. No custom counter logic was added by AuthCore that might hard-fail legitimate multi-device passkeys (which commonly report a static counter of 0) — reliance on library-internal handling for this is standard practice, not a gap. |
| 16 | Backup-eligibility / backup-state flags | **VERIFIED — stored and surfaced, not used as a trust decision** | `deviceType`/`backedUp` are persisted and shown in the passkey-list UI response but never gate any authorization logic — correct treatment per WebAuthn guidance (informational, not a security control). |
| 17 | Transport handling | **VERIFIED — hint only** | `transports` stored as metadata and passed back into the verification call purely as a client/authenticator hint, never used for a trust decision. |
| 18 | Registration requires reauthentication | **VERIFIED** | A separate email-OTP step-up (`securityVerificationService.consumeVerification(userId, "passkey_register")`) is required before registration options are even generated — a plain valid session is insufficient. |
| 19 | Removal requires reauthentication | **VERIFIED — see Finding PASSKEY-03** | Passkey deletion requires `securityVerificationService.consumeVerification(userId, "passkey_remove")`, the same step-up pattern as registration. `apps/accounts` and `apps/authcore-console` both now trigger the request/confirm email-OTP flow before calling delete, mirroring their existing `passkey_register` UX. |
| 20 | Passkey satisfies MFA requirement | **VERIFIED — explicit design decision** | An in-code comment and the surrounding logic confirm passkey login is deliberately treated as a full two-factor-equivalent (device possession + biometric/PIN), skipping any separate password+TOTP step entirely. This composes directly with item 9's `"preferred"` (not `"required"`) user-verification setting — see Finding PASSKEY-01. |
| 21 | Social login followed by passkey step-up | **UNVERIFIED** | No specific code path combining a social-login result with a subsequent mandatory passkey step-up was located in the passkey module; whether this composition is handled elsewhere (e.g. at the Application security-policy layer alongside MFA) was not directly traced in this pass. |
| 22 | Race-condition resistance | **VERIFIED for registration collision (challenge keyed per-user); WEAK for the registration-challenge-retry window** | See item 6 — the retry-on-failure window is the primary race-adjacent gap identified. |
| 23 | Cross-user credential attachment prevention | **VERIFIED** | See item 7 — no client-supplied user identifier is ever accepted for registration. |
| 24 | Safe error handling (no internal detail leakage) | **VERIFIED** | `AppError` responses return only generic developer-authored messages; non-`AppError` exceptions return a generic "Something went wrong" in production, with full detail only server-side logged (`console.error`), never sent to the client outside development mode. |
| 25 | Audit events | **VERIFIED (SEC-037) — see Finding PASSKEY-05** | Registration success, registration failure, removal, login success (both branches), and login failure are all audit-logged, symmetric with the login path's coverage. |

## 16. Social Login and Identity Brokering

Primary files: `packages/server/src/users/google-auth.service.ts`, `github-auth.service.ts`, `src/oauth/services/federated-identity.service.ts`, `src/clients/client-oauth-provider.service.ts`.

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Per-Application provider credential isolation | **VERIFIED** | Each Application's BYO provider client secret (`ApplicationOAuthProvider.providerClientSecretEnc`) is individually AES-256-GCM encrypted/decrypted via `encryptionService`, scoped by `applicationId`+`provider`. |
| 2 | No fallback to AuthCore's own first-party provider credentials | **VERIFIED absent** | The federated (BYO) flow always calls `getDecryptedCredentials(applicationId, provider)` and throws `oauth_provider_not_configured` if none exists — it never falls back to `env.GOOGLE_CLIENT_ID`/`GITHUB_CLIENT_ID`. The first-party path is architecturally separate code, never invoked from the federation service. |
| 3 | State generation/validation/single-use | **VERIFIED across all three flows** | Google, GitHub, and BYO-federated flows each generate a `crypto.randomBytes(24)` state, store it in Redis with a TTL (300s first-party, 600s federated), and delete it immediately upon use in `consumeState`/`completeCallback` — single-use confirmed for all three. |
| 4 | Nonce generation/validation | **MISSING for Google (an OIDC provider where it applies); N/A for GitHub** | No `nonce` parameter is ever generated, sent, or checked anywhere in `google-auth.service.ts` — notably, this is a smaller gap than it may first appear because the code does **not** validate the Google ID token at all (item 7) and instead re-fetches identity via Google's userinfo REST endpoint using the access token, sidestepping ID-token replay concerns that a nonce would otherwise guard against, though at the cost of the issuer/audience checks a nonce-validated ID token flow would also provide (see item 7). GitHub is OAuth-only with no ID token/nonce concept, correctly not implemented. |
| 5 | PKCE with upstream providers | **MISSING** | No `code_challenge`/`code_verifier` parameters anywhere in the outbound authorization requests to Google, GitHub, or BYO providers. Mitigated significantly by the fact that both providers require a confidential `client_secret` for the server-to-server token exchange step — an intercepted authorization code alone is not redeemable without that secret, unlike a pure-PKCE-reliant public-client flow. |
| 6 | Callback-to-transaction binding | **VERIFIED** | The federated callback derives `sessionId`/`applicationId` exclusively from the server-side state record resolved via the random, single-use `state` token — never from attacker-controlled query parameters. A code intended for one Application's flow cannot be replayed to complete a different Application's flow. |
| 7 | Issuer validation (Google ID token) | **MISSING** | The Google ID token is captured in the token-exchange response but never decoded or verified — identity is instead sourced from a separate authenticated call to Google's userinfo REST endpoint. Since the ID token itself is discarded, there is no `iss` check performed at all (not merely weak — structurally absent, though functionally substituted by the fact that the userinfo call itself only succeeds against a token Google issued in direct response to AuthCore's own server-to-server exchange). |
| 8 | Audience validation | **MISSING, same reasoning as item 7** | No explicit `aud` claim check exists; the closest functional equivalent is that Google will only issue a usable access token if AuthCore's registered `client_id`/`client_secret` were used in the exchange. |
| 9 | Provider access/refresh-token storage | **VERIFIED — not persisted** | No schema field exists for storing end-user provider access/refresh tokens; the access token is used once (to call userinfo) and discarded — never written to Prisma. |
| 10 | Provider-token logging | **VERIFIED — not logged**, with a minor caveat | No log call references the actual token value in either provider-service file; the one related log line (`console.error("Google token exchange failed:", tokenRes.status, await tokenRes.text())`) logs the **error response body** on failure only, not a successful token — low-severity residual exposure if Google's error body ever echoes request data. |
| 11 | Claim normalization | **VERIFIED** | `email`, `given_name`/`family_name`, `picture` mapped straightforwardly from provider responses onto the local `User` model with no unsafe transformation logic identified. |
| 12 | Email-verification semantics — Google | **VERIFIED** | `if (!profile.email_verified) throw 403 email_not_verified` — a hard gate that runs before any account lookup/linking occurs. |
| 13 | Email-verification semantics — GitHub / **unverified-email account-linking risk** | **VERIFIED (SEC-038) — see Finding SOCIAL-01** | `exchangeCodeWithCredentials` now resolves the linking email exclusively via `/user/emails`' `e.primary && e.verified` filter — `profile.email` (GitHub's public-profile field) is never used for account-matching, matching the Google path's `email_verified` gate. |
| 14 | Automatic account-linking cannot produce takeover | **PARTIAL — sound for Google, gap for GitHub per item 13** | |
| 15 | Explicit link/unlink actions with reauthentication | **N/A — feature does not exist** | A full-repository search found no self-service link/unlink endpoint; `googleId`/`githubId` are only ever set during sign-in's automatic matching, never cleared by any code path. Account linking is therefore always implicit (during login), never an explicit user-initiated action with its own consent screen. |
| 16 | Unlinking cannot leave an account unrecoverable | **N/A, same reasoning as item 15** | No unlink path exists to strand an account; new social-only accounts are provisioned with an unusable random `passwordHash` and rely entirely on the linked identity, but there is no way to remove that identity via this codebase's current feature set. |
| 17 | Malicious/malformed upstream provider response handling | **WEAK** | Provider HTTP responses are consumed via blind `as Type` casts with no runtime schema validation (no zod or equivalent) — a 200 response with an unexpected shape would likely surface as a downstream Prisma error rather than a silent insecure state, but no defensive validation guards this assumption. |
| 18 | SSRF via metadata/discovery URLs for BYO providers | **VERIFIED absent — no such capability exists** | The strongest negative result in this section: `SUPPORTED_OAUTH_PROVIDERS` is a hardcoded `["google", "github"]` enum; every authorization/token/userinfo endpoint URL for both providers is a hardcoded string literal in the corresponding service file. The `ApplicationOAuthProvider` schema has no discovery/issuer/authorization-URL field of any kind — a developer can only supply a `providerClientId`/`providerClientSecret` pair for one of the two fixed providers, never an arbitrary endpoint URL. There is no SSRF surface in this feature as currently implemented, unlike a true generic-issuer OIDC federation feature would present. |

---

## Phase 3 Findings

### Finding AUTH-01
```
Finding ID: AUTH-01
Title: Password strength/breach screening is only applied at signup, not at password change or reset
Severity: MEDIUM
Confidence: High
Affected assets: User.passwordHash for any account changing or resetting its password
Affected components: packages/server/src/users/user.service.ts (changePassword, resetPassword)
Attack prerequisites: None beyond normal access to the change-password or reset-password flow (an authenticated session for change; a valid reset token for reset).
Attack scenario: passwordValidator.validate (banned-word/pattern/entropy/breach checks) is invoked only from startSignup. Both changePassword and resetPassword call bcrypt.hash(newPassword, SALT_ROUNDS) directly with no call to passwordValidator.validate first. A user (or an attacker who has obtained a valid reset token through some other means) can set a password that would have been rejected at signup — including a password appearing in known-breach corpora, one matching a banned-word list, or one containing the account's own email/username as a substring.
Technical evidence: user.service.ts changePassword() and resetPassword() bodies contain no passwordValidator.validate call; startSignup() does (line ~73).
Current controls: Signup-time screening exists and is correctly wired.
Why controls are insufficient: The two flows most likely to be used to set a weak/compromised password on purpose or under duress (a full reset, or a routine change) receive no screening at all — the control's coverage inversely matches where it would matter most for an account already at risk (e.g., a reset flow following a suspected compromise).
Impact: Enables weak or previously-breached passwords to be set on existing accounts via change/reset, undermining the intent of the signup-time control entirely for the account's ongoing lifecycle.
Likelihood: High — this triggers on ordinary use of two very common flows, not an edge case.
Recommended remediation: Call passwordValidator.validate(newPassword, [user.email, user.username]) from both changePassword and resetPassword before hashing, consistent with startSignup.
Verification test: Attempt to change/reset a password to a known-banned-pattern or breach-listed value; confirm rejection once remediated (currently succeeds).
Related standards: NIST SP 800-63B-4 §5.1.1.2 (compromised-password screening); instructions.md Part 4 (breached-password screening strategy).
```

STATUS: REMEDIATED (Ticket SEC-022, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: both `changePassword` and `resetPassword` (`user.service.ts`) now call `passwordValidator.validate(newPassword, [user.email, user.username ?? ""])` — identical to `startSignup`'s existing call — before hashing the new password, rejecting with the same `400 weak_password` error shape used at signup. `resetPassword` previously had no full `User` row in scope at all (only `reset.userId`); it now fetches the user via `userRepository.findById` to build the same `[email, username]` context array `startSignup`/`changePassword` use for the banned-user-info substring check. `username` is nullable on `User`, handled with `?? ""` (the validator's own `hasUserInfo` check already treats falsy context entries as a no-op, so this is a type-safety formality, not a behavior change).

Explicitly out of scope, per the ticket's own instruction: the validator's internal logic (`checkPatterns`/`hasSequences`/entropy/`checkPwned`) was not touched — in particular, `checkPwned`'s malformed HIBP endpoint URL (`https://pwnedpassword.com${prefix}`, missing `/range/` and the `api.` subdomain) is a separate, already-documented bug tracked by Finding AUTH-02 / Ticket SEC-023, left untouched here.

Tests added: `packages/server/src/users/__tests__/password-strength-change-reset.test.ts` (5 tests) — the ticket's own required scenario (a known-banned-pattern password, e.g. containing "password", is rejected by both `changePassword` and `resetPassword`, and no `userRepository.update`/`passwordReset.update` call happens as a side effect of the rejected attempt); a genuinely strong password is still accepted by both flows (with the HIBP network call mocked to fail closed, keeping the test hermetic and independent of Finding AUTH-02's separate bug); and a user with a `null` username is still handled correctly. Full suite: 138/138 passing.

No schema change, no data migration, no live-database dependency. This finding can be closed in full.
```

### Finding AUTH-02
```
Finding ID: AUTH-02
Title: HIBP breach-check calls a malformed endpoint URL and fails open silently
Severity: LOW
Confidence: High
Affected assets: Password strength/breach screening (wherever it is actually invoked, i.e. signup per AUTH-01)
Affected components: packages/server/src/password/password.service.ts (checkPwned)
Attack prerequisites: None — this is a latent bug affecting every signup, not attacker-triggered.
Attack scenario: checkPwned fetches https://pwnedpassword.com${prefix} — this is not the correct Have I Been Pwned API host/path (the real endpoint is api.pwnedpasswords.com/range/{prefix}). Every call to this function fails (likely DNS resolution failure or 404), is caught, and the catch block returns {isPwned:false, count:0} — meaning the breach-screening feature has been silently non-functional (fail-open) for every password that has passed through it, even at signup where it is correctly wired in per AUTH-01's evidence.
Technical evidence: password.service.ts checkPwned(): fetch(`https://pwnedpassword.com${prefix}`) — incorrect host, missing /range/ path segment; catch block at the end returns a false-negative default.
Current controls: The catch itself is reasonable defensive design (don't block signup if the external HIBP service is unreachable) — the bug is the URL being wrong, not the fail-open catch pattern in isolation.
Why controls are insufficient: A silently-broken control that always reports "not breached" is worse than having no control and an honest error, because it creates false confidence that breach screening is active.
Impact: Every account created through this platform has effectively never had its password checked against known-breach corpora, despite the code appearing to implement this control.
Likelihood: N/A (this is a deterministic bug affecting 100% of calls, not a probabilistic attacker scenario).
Recommended remediation: Fix the endpoint URL to the correct HIBP k-anonymity range API (https://api.pwnedpasswords.com/range/{prefix}), and consider alerting/logging when the fail-open catch path is hit so a future regression is visible rather than silent.
Verification test: Call checkPwned with a password known to appear in the HIBP corpus (e.g. "password123") and confirm isPwned:true is returned once the URL is fixed (currently always returns false).
Related standards: NIST SP 800-63B-4 §5.1.1.2.
```

STATUS: REMEDIATED (Ticket SEC-023, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `checkPwned` (`password.service.ts`) now fetches `https://api.pwnedpasswords.com/range/${prefix}` — the correct HIBP k-anonymity range API — instead of the previous nonexistent `https://pwnedpassword.com${prefix}` host. No other logic changed: the k-anonymity request pattern (5-char SHA-1 prefix sent, full suffix compared locally against the response) was already correctly structured, per the ticket's own note that this was purely a URL bug, not a design flaw. The breach-screening control is now genuinely functional for the first time — every password that reaches this check (signup via `startSignup`, and change/reset via Ticket SEC-022) is actually compared against the real HIBP corpus, not silently accepted regardless of breach status.

Observability added (per the ticket's explicit requirement): both fail-open paths — a non-2xx HIBP response and a caught `fetch` exception (network failure, timeout/abort) — now call `console.error` before returning `{isPwned:false, count:0}`, so a future regression (an HIBP API change, a sustained outage, or another URL typo) is visible in logs rather than silently degrading this control back to a no-op, exactly the failure mode this finding itself describes. The fail-open behavior itself is intentionally unchanged — a breach-check outage must never block signup/change/reset outright — only its visibility changed.

Tests added: `packages/server/src/password/__tests__/hibp-endpoint.test.ts` (5 tests) — asserts the corrected URL is what `fetch` is actually called with; the ticket's own required scenario, correctly identifying a breached password (`isPwned:true`, with the right occurrence count) from a HIBP-shaped mocked response, without depending on a live corpus entry or real network access in CI; confirms the fail-open behavior is preserved and now logged for both a non-2xx HIBP response and a network failure; and confirms a genuinely non-breached password's absent suffix is correctly reported as not breached. Full suite: 143/143 passing.

Backward-compatibility note (per the ticket's own explicit callout): this is now a real, user-visible behavior change, not merely a latent fix — previously-accepted breached passwords at signup (and, since Ticket SEC-022 shipped in the same batch, at change/reset) will now be correctly rejected. This is the intended and appropriate outcome, not a regression.

No schema change, no data migration, no live-database dependency. This finding can be closed in full.
```

### Finding AUTH-03
```
Finding ID: AUTH-03
Title: Password change and password reset do not revoke existing sessions or refresh tokens
Severity: HIGH
Confidence: High
Affected assets: UserSession, RefreshToken, AccessToken for the affected account
Affected components: packages/server/src/users/user.service.ts (changePassword, resetPassword)
Attack prerequisites: An attacker already holds a live session/refresh token for the victim's account (e.g. via a prior credential compromise that the victim is now trying to remediate by changing their password).
Attack scenario: Both changePassword and resetPassword conclude at the passwordHash update with no call into sessionService or tokenService to revoke the account's other active sessions/refresh tokens. A user who changes their password specifically because they suspect their account is compromised — or who completes a password reset for exactly that reason — does not thereby evict an attacker who is already holding a valid session or refresh token; that credential continues to work completely unaffected by the very remediation action the user just took.
Technical evidence: user.service.ts changePassword() and resetPassword() function bodies, traced end-to-end — neither contains any sessionService/tokenService call. (Phase 2's SESSION-05 finding identified the analogous gap in "revoke all sessions" not touching refresh tokens; this finding is the password-domain counterpart and is broader, since it means these two lifecycle events don't even attempt session/token cleanup, versus SESSION-05's action which touches sessions but not tokens.)
Current controls: A user could separately and manually navigate to "revoke all sessions" after changing their password, but this is not automatic, not prompted, and — per Phase 2's SESSION-05 — would not even fully succeed at revoking refresh tokens if they did.
Why controls are insufficient: The two flows most directly motivated by "I think someone else has access to my account" are exactly the ones that fail to cut off that access.
Impact: Directly undermines the primary self-service incident-response action available to an end user — the platform's password-change/reset UX implies remediation that the backend does not actually deliver.
Likelihood: High relevance whenever this scenario is needed (i.e., exactly during a real account-compromise incident), the highest-value moment for this control to work correctly.
Recommended remediation: Add automatic revocation of all UserSession rows, RefreshToken rows, and AccessToken blacklisting for the account at the end of both changePassword and resetPassword, mirroring — and ideally sharing code with — the eventual remediation of SESSION-05.
Verification test: Establish a session/refresh token, change or reset the password, then attempt to use the pre-existing session/refresh token; assert rejection once remediated (currently succeeds).
Related standards: NIST SP 800-63B-4 (credential-change session invalidation); OWASP Forgot Password Cheat Sheet; instructions.md Part 4 ("password changes revoke appropriate sessions").
```

STATUS: REMEDIATED (Ticket SEC-024, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: both `changePassword` and `resetPassword` (`user.service.ts`) now call a new shared helper, `revokeAllSecurityContext(userId, trigger, ip?, userAgent?)`, immediately after the password hash update succeeds. It reuses the existing bulk revocation primitives exactly as the ticket required — `sessionService.revokeAllUserSessions(userId)` and `tokenService.revokeAllUserTokens(userId)` — rather than writing new revocation logic. `changePassword` gained new optional `ip`/`userAgent` parameters (it previously had none) to thread request context through to the new audit event; `profile.controller.ts` was updated to pass `req.ip`/`req.get("User-Agent")`.

Scope decision — every session/token is revoked unconditionally, including the one making the request: the ticket's own backward-compatibility note says "other active sessions/devices," but building an "except the current session/token" variant would have meant writing new partial-revocation logic that neither `sessionService.revokeAllUserSessions` nor `tokenService.revokeAllUserTokens` support today — directly conflicting with the ticket's explicit "reuse whatever revocation primitives already exist... rather than writing new revocation logic from scratch." Revoking everything unconditionally is the more conservative, more secure reading of "actually terminate any attacker-held session/token," at the cost of also logging out the device that just performed the change/reset — the caller is expected to establish a fresh session afterward, the same as after any other forced logout. This is flagged here explicitly as a deliberate scope decision, not an oversight, in case product wants to later refine it into a "preserve current session" UX improvement.

`SsoSession` revocation (referenced in this finding's own "Related standards" and the ticket's optional broader scope) was **not** included — no revocation primitive exists for `SsoSession` today (confirmed: `sso.service.ts` only has `findMany`/`findUnique`/`upsert`), and building one from scratch would again conflict with the ticket's "reuse existing primitives" boundary. This is coordinated separately with Ticket SEC-042, exactly as the ticket's own text anticipates ("each can ship independently if needed"). Similarly, the **separate**, still-open Finding SESSION-05 (`DELETE /sessions/revoke-all-sessions`, the dedicated self-service endpoint, only revoking `UserSession` rows and not tokens) was **not** touched by this ticket — its affected file (`session.controller.ts`) is outside SEC-024's explicit file scope (`user.service.ts`, `session.service.ts`, `token.service.ts`), even though it shares the same underlying fix pattern and would be a natural, cheap follow-up.

Observability added (per the ticket's explicit requirement): a new `logSecurityRevocationCascade` audit event (`SECURITY_REVOCATION_CASCADE` action, new `AuditAction` enum value) records the actual counts — sessions revoked, refresh tokens revoked, access tokens blacklisted — for every cascade, distinguishing the `password_change` vs `password_reset` trigger. `sessionService.revokeAllUserSessions` and `tokenService.revokeAllUserTokens` were both changed to return their affected-row counts instead of `void` (additive; confirmed via repo-wide grep that every existing caller of both already discarded the return value, so this is non-breaking — `revokeAllUserTokens` in particular had zero callers anywhere before this ticket).

Tests added: `packages/server/src/users/__tests__/password-revocation-cascade.test.ts` (3 tests) — wiring tests confirming both flows call both revocation primitives with the correct `userId` and log the cascade with accurate counts, and — the ticket's own required scenario — an end-to-end test establishing a real session (via a genuine in-memory `prisma.userSession` simulation, not a bare mocked return value), changing the password, and confirming the pre-existing session is rejected by the real, unmocked `sessionService.validateSession`. The existing `password-strength-change-reset.test.ts` (Ticket SEC-022) was updated to mock the new revocation dependencies it now transitively exercises. Full suite: 146/146 passing, stable across repeated runs.

Update (2026-07-20): the migration adding the `SECURITY_REVOCATION_CASCADE` audit-action enum value has now been applied against a real (local dev) database and confirmed present via direct query. This finding can be considered closed for that environment; the same migration should be applied and verified against any other real deployment target.
```

### Finding AUTH-04
```
Finding ID: AUTH-04
Title: Password-reset token consumption is non-atomic — the same TOCTOU pattern found in authorization codes and MFA backup codes
Severity: MEDIUM
Confidence: High
Affected assets: PasswordReset tokens
Affected components: packages/server/src/users/user.service.ts (resetPassword)
Attack prerequisites: Two concurrent requests presenting the same valid, unexpired reset token.
Attack scenario: resetPassword() reads the PasswordReset row, checks reset.used, and only afterward performs a separate Promise.all([userRepository.update(...), prisma.passwordReset.update({ data: { used: true } })]) with no conditional WHERE used:false guard and no wrapping transaction around the read-check-write sequence as a whole. Two concurrent requests with the same token could both pass the used check before either write commits.
Technical evidence: user.service.ts resetPassword(): const reset = await prisma.passwordReset.findUnique(...) (read) → if (reset.used) throw (check) → later, separate update calls (write) — the same structural pattern already flagged as OAUTH-02 (authorization codes) in OAUTH-OIDC-SECURITY-REVIEW.md and MFA-03 (backup codes) in this same addendum.
Current controls: None beyond the eventual (non-atomic) used flag.
Why controls are insufficient: The check-then-write gap is real regardless of how narrow the practical exploitation window is.
Impact: Possible double-redemption of a single reset token under concurrent requests — e.g. two different new passwords both appearing to "succeed," or the same token being used to reset the password twice in quick succession, undermining the single-use guarantee.
Likelihood: Medium — mechanical race, not probabilistic; trivially reproducible with two parallel requests in a test harness, same as the other two TOCTOU findings in this audit.
Recommended remediation: Make consumption atomic — a single conditional UPDATE ... WHERE tokenHash = ? AND used = false, treating zero affected rows as "already used," or wrap the sequence in a Prisma transaction.
Verification test: Fire two concurrent POST /reset-password requests with the same valid token; assert exactly one succeeds.
Related standards: instructions.md Part 4 ("reset-token consumption is atomic").

Status: RESOLVED (2026-07-19, Ticket SEC-030). `resetPassword` now performs the used-flip via
`prisma.passwordReset.updateMany({ where: { tokenHash, used: false }, data: { used: true } })`
and checks `consumed.count === 0` (throwing the same `invalid_token` error as an already-used or
expired token) before writing the new password hash — the password hash is only written once
this request is confirmed the sole winner, closing both the "token redeemed twice" gap and the
subtler "two different concurrent passwords both silently succeed" gap the original Promise.all
had. This is the codebase's third and final instance of this TOCTOU class, mirroring SEC-007
(authorization codes) and SEC-029 (MFA backup codes) exactly. No API/schema change, no migration.

Tests: packages/server/src/users/__tests__/password-reset-token-atomic-consumption.test.ts
(3 tests) — drives an in-memory prisma.passwordReset mock whose updateMany genuinely evaluates
the `used: false` conditional against mutable stored state, covering: the ticket's own required
concurrent-request test (exactly one of two simultaneous resets with the same token succeeds,
the loser rejects with invalid_token), that the write is conditional rather than unconditional,
and a token already consumed before the call starts being rejected up front. The pre-existing
password-strength-change-reset.test.ts (SEC-022) and password-revocation-cascade.test.ts
(SEC-024) suites were updated to mock the new `passwordReset.updateMany` call.

Unresolved: none.
```

### Finding AUTH-05
```
Finding ID: AUTH-05
Title: Account lockout can be triggered by any party who knows only a victim's email address, enabling targeted denial-of-service
Severity: MEDIUM
Confidence: High
Affected assets: Any user account
Affected components: packages/server/src/users/user.service.ts (validateCredentials, lockAccount)
Attack prerequisites: Knowledge of a victim's email address only — no other credential or access required.
Attack scenario: MAX_FAILED_ATTEMPTS = 5 triggers a 30-minute lockout, keyed purely by the account (email/user.id), with no per-source-IP or per-requester-identity component to the lockout decision itself. The only friction is the general rateLimitByIp("auth") tier on /login (10 requests/60s per IP) — which slows a single-IP attacker but does not prevent 5 wrong-password POSTs spread across a short window, and does nothing at all to prevent an attacker from repeating this every 30 minutes indefinitely (or from distributing the 5 attempts across multiple IPs to avoid even the IP-based throttling).
Technical evidence: user.service.ts: MAX_FAILED_ATTEMPTS = 5, LOCK_DURATION_MINUTES = 30; user.repository.ts lockAccount() sets lockedUntil keyed by userId with no IP/device component; rate-limit.middleware.ts authLimiter is IP-keyed only, entirely independent of the account-lockout counter.
Current controls: IP-based rate limiting on /login provides partial, easily-bypassed friction.
Why controls are insufficient: Account lockout that is both (a) triggerable by anyone who knows only an email address and (b) has no independent throttle of its own (distinct from the general request-rate limiter) is a textbook account-lockout DoS pattern — the very feature meant to protect the account becomes a tool to deny its legitimate owner access.
Impact: An attacker can keep a targeted victim locked out of their own account indefinitely (a fresh 5-attempt lockout every 30 minutes, achievable well within the general rate limit or by rotating IPs), which is especially damaging if timed to coincide with a moment the victim needs access (e.g., during an OAuth consent flow for a time-sensitive action).
Likelihood: Medium-High — requires no special access, only the victim's email, which is very often not a secret.
Recommended remediation: Consider CAPTCHA/progressive-delay challenges after repeated failures instead of a hard account-wide lock, and/or combine the lockout decision with a device/IP-consistency signal so an attacker distributing attempts across many sources doesn't get the same leverage as the legitimate user's single device.
Verification test: From a source with no prior relationship to a test account, submit 5 wrong passwords for that account's email; confirm the legitimate account owner is now locked out from a separate, legitimate device/session for 30 minutes.
Related standards: instructions.md Part 4 ("account lockout cannot be abused for denial of service"); OWASP ASVS 5 V2 (Authentication — lockout policy).
```

STATUS: PARTIALLY REMEDIATED (Ticket SEC-025, docs/security/SECURITY-REMEDIATION-BACKLOG.md) — device/IP-consistency signal implemented, per the ticket's own explicit product decision to defer CAPTCHA to a separate follow-up ticket rather than implement it here.

What changed: `User` gained a new `failedLoginIps String[]` column, tracking the source IP of each failed login attempt. `validateCredentials` (`user.service.ts`) now computes the number of *distinct* IPs behind the current run of failures and uses that to pick the effective lockout threshold: `MAX_FAILED_ATTEMPTS` (5, unchanged) when all failures share a single IP — matching a legitimate user mistyping their own password from their usual device — versus `DISTRIBUTED_ATTEMPT_THRESHOLD` (15, 3×) once two or more distinct IPs are involved, which is the signature of an attacker spraying guesses across sources specifically to stay under the per-IP rate limiter while still reaching the account-level lockout. `userRepository.incrementFailedLogins` now accepts and records the source IP; `resetFailedLogin`/`lockAccount` both clear `failedLoginIps` alongside the existing fields they already reset.

Why this counts as raising the bar materially, not just changing a number: a distributed attacker who previously needed exactly 5 requests (trivially achievable, one per IP, well under any single IP's rate limit) now needs 15 — three times the volume, and needs to sustain that across enough distinct IPs to keep triggering the "distributed" classification, a meaningfully higher operational cost. A legitimate user's forgetful-password attempts are essentially unaffected, since they almost never span multiple IPs within a short window.

CAPTCHA (the ticket's option (a)) was deliberately **not** implemented — the ticket itself resolves this ambiguity explicitly ("implement the device/IP-consistency signal (b) first as a code-only change with no new dependency, and treat CAPTCHA (a) as a separate follow-up ticket contingent on product sign-off"), so this is not an open question left by this implementation, it is the ticket's own stated scope.

Observability added (per the ticket's explicit requirement): `logAccountLocked` (`audit.service.ts`) now accepts optional `metadata`, and every lockout logs `{pattern, distinctIpCount, failedAttempts}`, letting an operator distinguish legitimate-user lockouts from suspected-attack ones directly in the audit trail. Two new live counters on `metricsService` — `accountLockoutsSingleSource`/`accountLockoutsDistributed` — give the same distinction as a real-time metric (exposed via the existing `/metrics`/`/metrics/prometheus` endpoints), so a rising distributed-lockout rate is visible without querying the audit log.

Tests added: `packages/server/src/users/__tests__/lockout-ip-consistency.test.ts` (4 tests) — the ticket's own required scenario (repeated wrong passwords from multiple simulated IPs materially raise the bar versus the single-source baseline): a single-IP baseline still locks at attempt 5 (unchanged); the same 5 attempts spread across 5 distinct IPs do **not** lock the account; the distributed pattern does eventually lock once the 3× threshold (15) is reached; and a mixed pattern (mostly one IP, one stray different IP) is still correctly classified as distributed once a second distinct IP appears at all — not requiring a majority. Full suite: 150/150 passing.

Update (2026-07-20): the `failed_login_ips` column migration has now been applied against a real (local dev) database and confirmed present via direct query. This finding's migration-blocker component can be considered closed for that environment. Why it's still not marked fully closed operationally: the CAPTCHA follow-up ticket remains, by design, not yet created/scoped — a future ticket, contingent on product sign-off, per the original ticket's own text.
```

### Finding AUTH-06
```
Finding ID: AUTH-06
Title: Login timing side-channel allows email-existence enumeration despite identical response bodies
Severity: LOW
Confidence: Medium (timing difference confirmed structurally; magnitude not measured at runtime)
Affected assets: User account existence (email enumeration)
Affected components: packages/server/src/users/user.service.ts (validateCredentials)
Attack prerequisites: Ability to send login requests and measure response timing (a standard network-timing-attack capability).
Attack scenario: The "user not found" branch returns immediately (401 invalid_credentials) without ever calling bcrypt.compare, while the "user exists, wrong password" branch runs a real ~12-round bcrypt comparison (tens of milliseconds) before returning the identical 401 invalid_credentials response. Although the response bodies/codes are enumeration-resistant by design, the measurable latency difference between the two branches is a classic timing side-channel that could be used to enumerate valid account emails at scale, particularly over a low-jitter connection or with statistical averaging across repeated requests.
Technical evidence: user.service.ts validateCredentials(): the not-found branch throws before any bcrypt.compare call; the wrong-password branch calls bcrypt.compare(password, user.passwordHash) before throwing the same error.
Current controls: Identical response bodies/status codes mask this at the application-protocol level; only timing reveals the difference.
Why controls are insufficient: True enumeration resistance requires equalizing timing as well as response content — a common recommended mitigation is performing a dummy hash comparison (against a fixed/dummy hash) on the not-found path so both branches take comparable time.
Impact: Enables account-email enumeration, a building block for subsequent targeted attacks (credential stuffing, password spraying, or the account-lockout DoS in AUTH-05).
Likelihood: Low-Medium — requires a timing-attack-capable adversary and is a lower-severity primitive on its own, but compounds with other findings in this document.
Recommended remediation: Perform a dummy bcrypt.compare against a fixed placeholder hash on the not-found path so both branches incur comparable latency.
Verification test: Measure and statistically compare response latency for "known non-existent email" vs. "known email, wrong password" over many trials; confirm the gap narrows once remediated.
Related standards: OWASP ASVS 5 V2 (Authentication — timing-attack resistance); instructions.md Part 4 ("constant-behavior account lookup where practical").
```

STATUS: REMEDIATED (Ticket SEC-026, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `validateCredentials`'s "user not found" branch (`user.service.ts`) now runs `bcrypt.compare(password, DUMMY_PASSWORD_HASH)` — a fixed, precomputed placeholder hash (cost factor 12, matching `SALT_ROUNDS`, never a hash of any real credential) — before throwing the same `invalid_credentials` error it already threw. This makes the not-found branch incur genuinely comparable bcrypt cost to the wrong-password branch, rather than returning near-instantly. Single, small addition exactly as scoped — no broader refactor of the login flow, no response-shape change.

Scope note: this ticket covers only `validateCredentials` (the login path), exactly as scoped. The **separate, still-open** residual timing tell noted in this document's item #18 (`requestPasswordReset`'s non-existent-email branch completing faster since it skips `PasswordReset` row creation and email send) is a **different function** and was **not** touched by this ticket — it remains open.

Tests added: `packages/server/src/users/__tests__/login-timing-side-channel.test.ts` (2 tests) — explicitly flagged in its own header comment as using a different methodology than the rest of this repo's tests (a genuine statistical timing measurement over real, unmocked bcrypt operations, not a pure functional assertion), per the ticket's own explicit call-out. Confirms the not-found branch's mean latency is (a) definitively non-trivial (>20ms, ruling out the pre-fix near-instant-return regression) and (b) within a generous ratio bound of the wrong-password branch's mean latency, chosen to stay robust against machine-load noise while still reliably failing on the pre-fix ~100-1000× gap. A second test confirms the dummy comparison never uses a real user's password hash. Full suite: 152/152 passing, stable across repeated runs.

No schema change, no data migration, no live-database dependency. This finding can be closed in full.
```

### Finding EMAIL-01
```
Finding ID: EMAIL-01
Title: No rate limiting on email-verification endpoints, including the authenticated resend action
Severity: LOW
Confidence: High
Affected assets: Recipient email addresses (spam/bombing potential), server email-sending capacity
Affected components: packages/server/src/users/users.routes.ts (/verify-email, /me/send-verification)
Attack prerequisites: For /verify-email: none (public GET endpoint). For /me/send-verification: a valid authenticated session (any account).
Attack scenario: Neither route carries any rateLimitByIp/rateLimitByUser middleware, unlike nearly every other sensitive route in the same file. /verify-email's lack of throttling is low-risk given the 256-bit token isn't brute-forceable, but /me/send-verification being unthrottled means any authenticated user can trigger unlimited verification emails to their own registered address (a self-directed email-bombing vector against their own inbox, or more relevantly, if the email field were ever changeable — see item 6/7 in §13 — a vector against a target address).
Technical evidence: users.routes.ts route definitions for these two paths carry no rate-limit middleware, contrasted with the sensitive tier applied to /forgot-password, /reset-password, and /me/mfa/disable in the same file.
Current controls: None specific; general infrastructure-level throttling (if any) is outside repository scope.
Why controls are insufficient: The absence is total, not merely weak.
Impact: Low direct severity given no email-change feature currently exists to weaponize this against a third party, but represents unnecessary resend-volume/spam exposure and inconsistent policy versus comparable routes in the same file.
Likelihood: Low-Medium.
Recommended remediation: Add rateLimitByUser (or IP-based for the public verify endpoint) consistent with the pattern already used elsewhere in this route file.
Verification test: Call /me/send-verification in a tight loop and confirm throttling kicks in once remediated.
Related standards: instructions.md Part 9 (abuse resistance — signup/verification abuse).
```

STATUS: REMEDIATED (Ticket SEC-027, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: both `GET /verify-email` and `POST /me/send-verification` (`users.routes.ts`) now carry `rateLimitByIp("sensitive")`/`rateLimitByUser("sensitive")` respectively — the same tier already used by this file's other token-consuming/email-sending routes (`/signup/verify`, `/forgot-password`, `/reset-password`), for consistency. Mechanical middleware addition only, no new tier, no controller/logic changes.

Tests added: `packages/server/src/users/__tests__/email-verification-rate-limit.test.ts` (4 tests) — exercises the real route wiring for both endpoints, confirming a request within the limit reaches the controller and a request the limiter rejects returns `429` without ever reaching it. Full suite: 156/156 passing.

No schema change, no data migration, no live-database dependency. This finding can be closed in full.
```

### Finding MFA-01
```
Finding ID: MFA-01
Title: TOTP secrets (User.mfaSecret) are stored in plaintext, contradicting the schema's own documentation and the platform's established encryption pattern
Severity: HIGH
Confidence: High
Affected assets: Every enrolled user's TOTP secret
Affected components: packages/server/src/users/mfa.service.ts (setupMfa)
Attack prerequisites: Database read access (per THREAT-MODEL.md's "database read attacker").
Attack scenario: An exhaustive grep of every encryptionService.encrypt/.decrypt call site in the codebase found exactly two consumers — the OAuth-provider client secret (ApplicationOAuthProvider.providerClientSecretEnc) and the signing-key private key (SigningKey.privateKey). setupMfa writes the generated TOTP secret directly: userRepository.update(userId, { mfaSecret: secret.base32.toLocaleUpperCase() }) — no encryption step of any kind. A database-read compromise yields every enrolled user's TOTP secret in immediately-usable form, letting the attacker generate valid TOTP codes for any account without needing to crack anything (unlike the platform's hashed secrets, which at least require offline cracking effort). Combined with a compromised or guessed password (or, per the login timing/lockout findings in this same addendum, a targeted attack on a specific account), this directly enables full authentication bypass of the MFA control specifically for every account in the database at once, not just one account at a time.
Technical evidence: mfa.service.ts setupMfa(): await userRepository.update(userId, { mfaSecret: secret.base32.toLocaleUpperCase() }) with no encryptionService call anywhere in this file; contrasted directly against prisma/schema.prisma's own comment on the field: mfaSecret String? // Encrypted TOTP secret — the schema documents a guarantee the code does not implement.
Current controls: None — this is the one MFA-adjacent secret in the schema that receives no cryptographic protection at rest, despite the exact same encryptionService utility already being available and used for two structurally similar "must remain recoverable at use time" secrets.
Why controls are insufficient: The control (encryptionService) exists, is proven to work correctly (per CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md's verification of its AES-256-GCM correctness), and is already applied to comparable fields — this specific field was simply never wired into it.
Impact: A single database-read compromise defeats the MFA control platform-wide, not merely for one targeted account — this is one of the most consequential findings in this phase, directly undermining the primary second factor the platform offers, and should be weighed heavily alongside signing-key and encryption-key compromise as a top-tier risk in any prioritization exercise.
Likelihood: Tied to the broader database-read-attacker likelihood assessed in THREAT-MODEL.md — not independently likely to occur, but the impact ceiling this specific gap adds to that scenario is severe and platform-wide rather than per-account.
Recommended remediation: Encrypt User.mfaSecret at rest using the existing encryptionService, matching the pattern already used for ApplicationOAuthProvider.providerClientSecretEnc and SigningKey.privateKey; this should be treated as a priority item given the severity and the fact that the fix pattern already exists elsewhere in the codebase.
Verification test: Confirm via direct DB query after remediation that User.mfaSecret no longer contains a plain base32 value usable directly by a TOTP generator; add a regression test asserting the stored value fails to produce valid codes without going through the decryption path.
Related standards: instructions.md Part 4 ("secrets are encrypted at rest", "encryption provides authenticity, not only confidentiality"); NIST SP 800-63B-4 (authenticator secret protection); OWASP ASVS 5 V6 (Cryptography at Rest).

STATUS: CODE-LEVEL REMEDIATION COMPLETE, NOT YET FULLY CLOSED (Ticket SEC-017, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: packages/server/src/users/mfa.service.ts now encrypts User.mfaSecret at rest using the existing encryptionService (AES-256-GCM), matching the pattern already used for ApplicationOAuthProvider.providerClientSecretEnc and SigningKey.privateKey. Two new helpers, packMfaSecret and unpackMfaSecret, implement the same `iv:authTag:ciphertext` colon-joined storage convention as client-oauth-provider.service.ts. setupMfa now calls packMfaSecret before persisting; enableMfa, disableMfa, and verifyTotp all call unpackMfaSecret before passing the secret to speakeasy.totp.verify. The prisma/schema.prisma comment on mfaSecret was corrected to describe the actual encrypted format instead of the previously-false claim.

Migration strategy (dual-read, not a hard cutover): unpackMfaSecret accepts both the new encrypted format (exactly two colons) and a legacy plaintext base32 value (never contains a colon), returning the legacy value as-is. This is deliberate: a hard cutover would have broken TOTP verification for every user who enrolled before the fix shipped, since no live migration has been run against this environment's data (no production/staging database is reachable from this engagement). A standalone, idempotent backfill script, packages/server/scripts/migrate-mfa-secrets.ts, was added to perform that migration — it queries every User row with a non-null mfaSecret, classifies each as already-encrypted or legacy via isEncryptedMfaSecret, re-encrypts the legacy rows via packMfaSecret, logs progress without ever logging a raw secret value, and is safe to re-run (already-encrypted rows are skipped) and safe to run against a live system (unpackMfaSecret's dual-read means a row is verifiable correctly regardless of which format it's in at read time).

Tests added: packages/server/src/users/__tests__/mfa-secret-encryption.test.ts (13 tests, 13/13 passing) — pure pack/unpack round-trip correctness (fresh IV per call, tamper detection via GCM auth-tag failure), confirmation that setupMfa never persists the raw secret, full enableMfa/verifyTotp/disableMfa round-trips against freshly-encrypted secrets using real speakeasy-generated TOTP codes, and — the specific regression this ticket must not break — migration-correctness tests proving enableMfa/verifyTotp/disableMfa all still succeed against a user row holding a legacy plaintext secret (simulating a pre-migration row).

Update (2026-07-20): scripts/migrate-mfa-secrets.ts has now been run against a real (local dev) PostgreSQL database — it found zero User rows with a non-null mfaSecret at all (no user has ever enrolled MFA in this dev/seed database), so it correctly reported "nothing to do" and exited cleanly. While running it, an unrelated real bug was found and fixed: the script never terminated on its own, because mfa.service.ts imports the shared Redis client at module scope (for its SEC-028 TOTP-replay cache) and the script's finally block only disconnected Prisma, not Redis, leaving the Node event loop open indefinitely — fixed by adding an explicit redis.disconnect() call.

Why this finding is still NOT marked fully REMEDIATED: the code fix, at-rest format, and test coverage are complete and verified, and the backfill script itself is now confirmed to run correctly against a real database — but because this specific database had no legacy plaintext row to migrate, this run does not demonstrate the script's actual encrypt-and-write path against real data, nor does it say anything about whether any *other* environment (with real MFA-enrolled users) has been migrated. Until an operator runs it to completion in every environment that actually has legacy rows and confirms zero remain, (a) any already-compromised database dump taken before migration in such an environment still contains plaintext secrets for not-yet-migrated users, and (b) the plaintext-fallback branch in unpackMfaSecret must remain in the code, which is itself a residual (much smaller) exposure surface compared to a hard cutover. This finding should be re-verified and only then marked fully REMEDIATED once the backfill has been run and confirmed in each real environment that has MFA-enrolled users.
```

### Finding MFA-02
```
Finding ID: MFA-02
Title: TOTP same-timestep replay is not prevented
Severity: MEDIUM
Confidence: High
Affected assets: TOTP-protected accounts
Affected components: packages/server/src/users/mfa.service.ts (verifyTotp and all three call sites: enable, disable, login-verify)
Attack prerequisites: Ability to capture a valid TOTP code as it is submitted (e.g. via shoulder-surfing, a MITM'd request before TLS termination at an untrusted proxy, or a compromised intermediate system) within its ~90-second acceptance window.
Attack scenario: verifyTotp calls speakeasy.totp.verify(...) and returns a boolean with no tracking anywhere of which timestep was last successfully consumed for a given user. A captured valid code can be resubmitted multiple times within its acceptance window (window: 1, roughly a 90-second total span) and will validate successfully every time, since nothing persists "this specific code/timestep has already been used."
Technical evidence: mfa.service.ts verifyTotp() body — a stateless call to speakeasy.totp.verify with no accompanying Redis/DB check-and-mark-consumed logic; confirmed absent at all three call sites (enable, disable, login-verify).
Current controls: The short (~90s) acceptance window limits the exploitation timeframe, but does not eliminate the replay within that window.
Why controls are insufficient: Same-timestep replay prevention is a standard, well-known TOTP hardening measure (track the last successfully-used timestep per user, reject exact repeats) that requires only a small amount of additional state.
Impact: Allows a captured TOTP code to be used more than once within its validity window — most relevant if a code is intercepted or observed in a context where the legitimate user's own submission and an attacker's replay could both occur within the same ~90 seconds.
Likelihood: Medium — requires code interception, which is a real but not trivial precondition; the acceptance window is short, limiting the practical attack surface.
Recommended remediation: Track the last successfully-verified timestep (or a short-TTL used-code cache) per user and reject exact repeats within the window.
Verification test: Successfully verify a TOTP code, then immediately resubmit the identical code; assert rejection once remediated (currently succeeds).
Related standards: RFC 6238 §5.2 (replay-attack guidance); NIST SP 800-63B-4 (OTP replay resistance).

Status: PARTIALLY IMPLEMENTED (2026-07-19). Ticket SEC-028 added a Redis-backed short-TTL
(90s) used-code cache in packages/server/src/users/mfa.service.ts, checked via an atomic
`SET key value NX EX ttl` (isFreshTotpCode) immediately after speakeasy.totp.verify() succeeds,
at all three call sites (enableMfa, disableMfa, verifyTotp). A code that is exactly repeated for
the same user within the window is now rejected — enableMfa/disableMfa throw the same generic
`invalid_totp` error as a wrong code (no distinguishing response, so an attacker cannot tell
"wrong code" from "right code, already used"); verifyTotp returns false. Same-timestep-replay
rejections are logged distinctly via `console.warn("[totp-replay-rejected] ...")` per the
ticket's explicit request, separately from a Redis-availability failure logged via
`console.error("[totp-replay-check-failed] ...")` — this is a `console.*` log, not a persisted
AuditAction/AdminAuditEvent row, since the ticket scoped this change to mfa.service.ts only and
neither `enableMfa`/`disableMfa`/`verifyTotp`'s callers currently thread `ip`/`userAgent` through
to this layer.

Fail-mode is an explicit, user-confirmed product decision for this ticket specifically: a Redis
error while checking/recording the replay cache is caught and logged, but does not block
verification — the underlying TOTP secret check has already passed by that point, so a Redis
outage degrades this one defense-in-depth layer rather than locking out every MFA-enabled
account. This is the *opposite* default from `rate-limit.middleware.ts` (Finding RESIL-01, fails
CLOSED on any Redis error) — a deliberate, ticket-specific tradeoff, not a codebase-wide policy
change.

Tests: packages/server/src/users/__tests__/totp-replay-prevention.test.ts (5 tests) — covers the
ticket's own required test (verify a code, then immediately resubmit the identical code, assert
rejection) across all three call sites, a distinct code in the same window being unaffected, and
the fail-open-on-Redis-error behavior (including that an *invalid* code is still rejected during
a Redis outage). The pre-existing packages/server/src/users/__tests__/mfa-secret-encryption.test.ts
(SEC-017) was updated to mock `../../lib/redis.js` (a bare "always fresh" stub) since mfa.service.ts
now imports it.

Unresolved: none for this finding's own scope. The pre-existing inconsistency where `disableMfa`
omits `.toUpperCase()`/an explicit `algorithm` param (unlike `enableMfa`/`verifyTotp`) remains
untouched — out of scope for SEC-028.
```

### Finding MFA-03
```
Finding ID: MFA-03
Title: MFA backup-code consumption is non-atomic — the same TOCTOU pattern found elsewhere in the codebase
Severity: MEDIUM
Confidence: High
Affected assets: MfaBackupCode records
Affected components: packages/server/src/users/mfa.service.ts (verifyBackupCode)
Attack prerequisites: Two concurrent requests submitting the same still-valid, unused backup code.
Attack scenario: verifyBackupCode fetches all unused backup codes for the user, bcrypt.compares the submitted code against each in a loop, and — on a match — performs a separate prisma.mfaBackupCode.update({ data: { used: true } }) with no conditional guard tying the write to the still-unused state observed at read time. Two concurrent requests presenting the same valid backup code could both pass the comparison loop before either write commits, both being treated as successful authentication.
Technical evidence: mfa.service.ts verifyBackupCode(): read-all-unused → loop bcrypt.compare → separate update({ where: { id: stored.id }, data: { used: true } }) with no updateMany({ where: { id, used: false } }) conditional pattern or transaction wrapper — structurally identical to the authorization-code (OAUTH-02) and password-reset-token (AUTH-04) TOCTOU findings elsewhere in this audit.
Current controls: None beyond the eventual (non-atomic) used flag.
Why controls are insufficient: Same reasoning as the other two TOCTOU findings in this audit — read-then-write is not a substitute for an atomic conditional write.
Impact: A single recovery code could authenticate twice under concurrent submission, undermining its single-use guarantee — of particular note here because a recovery code is meant to be a last-resort credential precisely when other factors are unavailable, making its single-use property especially important.
Likelihood: Medium — mechanical race, reproducible with two parallel requests.
Recommended remediation: Use a conditional atomic update (updateMany with a used:false guard, checking the affected-row count) instead of read-then-write.
Verification test: Fire two concurrent backup-code-verification requests with the same valid code; assert exactly one succeeds.
Related standards: instructions.md Part 4 ("each recovery code is single-use").

Status: RESOLVED (2026-07-19, Ticket SEC-029). `verifyBackupCode` now performs the match's write
via `prisma.mfaBackupCode.updateMany({ where: { id: stored.id, used: false }, data: { used: true
} })` and checks `result.count === 0` to detect a concurrent winner, mirroring SEC-007's
authorization-code fix and the SEC-024-family password-reset-token fix exactly — the codebase's
third and final instance of this TOCTOU class is now closed. No API/schema change, no migration.

Tests: packages/server/src/users/__tests__/backup-code-atomic-consumption.test.ts (4 tests) —
drives an in-memory prisma.mfaBackupCode mock whose updateMany genuinely evaluates the `used:
false` conditional against mutable stored state (not a bare stubbed return), covering: the
ticket's own required concurrent-request test (exactly one of two simultaneous verifications of
the same code succeeds), that the write is conditional rather than unconditional, a code already
consumed before the call starts, and a non-matching code never attempting a write.

Unresolved: none.
```

### Finding MFA-04
```
Finding ID: MFA-04
Title: No protection against a user removing their only MFA method while under an Application's required-MFA policy
Severity: LOW
Confidence: High
Affected assets: Accounts subject to an Application's mfaPolicy: REQUIRED
Affected components: packages/server/src/users/mfa.service.ts (disableMfa)
Attack prerequisites: A user with MFA enabled, interacting with at least one Application that requires it.
Attack scenario: disableMfa validates only that the caller can prove current possession of a valid TOTP code — it never consults security-policy.service.ts or any Application's mfaPolicy before permitting removal. A user can freely disable their only MFA method even while a policy-requiring Application is in their active OAuth relationship history; the practical consequence observed in the code is a re-prompt to enroll again on the next authorization attempt to that Application (not a permanent account lockout), so this is a policy-consistency gap rather than an account-access-loss bug.
Technical evidence: mfa.service.ts disableMfa() body — no call to security-policy.service.ts or any Application/mfaPolicy lookup.
Current controls: The re-enrollment prompt on next login to a policy-requiring Application provides a soft backstop, but only at that next login, not proactively at disable-time.
Why controls are insufficient: A proactive check at disable-time (rather than a reactive re-prompt at next login) is the more standard and safer pattern, particularly to avoid a window where the account is genuinely non-compliant with a stated policy between disable and the next login attempt.
Impact: Low — no account lockout results, but there is a window of policy non-compliance and no server-side enforcement preventing it.
Likelihood: Low-Medium, depends on how many Applications actually set mfaPolicy: REQUIRED.
Recommended remediation: Have disableMfa check whether the user has any active OAuth relationship with an Application requiring MFA and block removal (or require an alternative compliant method first) if so.
Verification test: Enable MFA, establish a relationship with an Application configured mfaPolicy: REQUIRED, then attempt to disable MFA; assert rejection once remediated (currently succeeds).
Related standards: instructions.md Part 4 ("required-policy users cannot remove their final compliant method without replacement").

Status: RESOLVED (2026-07-19, Ticket SEC-031). Added
`securityPolicyService.hasActiveRequiredMfaDependency(userId)` (a new, purely additive export in
`packages/server/src/oauth/services/security-policy.service.ts` — `evaluate()`'s own logic was
not touched, per the ticket's implementation boundary) which queries for an active, unexpired
`UserConsent` joined to an `Application` with `mfaEnabled: true` and `mfaPolicy: "REQUIRED"`,
short-circuiting to `false` if the user already has an enrolled passkey (mirroring `evaluate()`'s
own `passkeySatisfiesMfa` rule — a passkey is an accepted alternative compliant method).
`mfa.service.ts`'s `disableMfa` calls this only *after* the existing TOTP-possession and
same-timestep-replay checks succeed, so it can only add a new rejection reason on top of the
existing possession requirement, never weaken it — a rejection returns `409 mfa_required_by_policy`
with a message pointing at enrolling an alternative method first.

Tests: `packages/server/src/oauth/services/__tests__/security-policy-mfa-dependency.test.ts`
(3 tests, unit coverage for the new helper — required-policy dependency blocks, an existing
passkey short-circuits it, no matching consent doesn't block) and
`packages/server/src/users/__tests__/mfa-disable-policy-gate.test.ts` (5 tests, end-to-end
through `disableMfa` against a `prisma.userConsent.findFirst` mock that genuinely evaluates the
where-clause) — including the ticket's own required test (enable MFA, establish a REQUIRED-mfa
Application relationship, attempt to disable, assert rejection), a passkey permitting removal
despite the dependency, an expired consent not counting, and confirming an invalid TOTP code is
still rejected as `invalid_totp` without ever reaching the policy check.

Unresolved: none. Per the ticket's own backward-compatibility note, a user who previously could
disable MFA despite a required policy (relying on the next-login re-prompt) is now blocked
outright — an intentional UX tightening, not a regression.
```

### Finding MFA-05
```
Finding ID: MFA-05
Title: Legacy dashboard-login MFA-pending state is keyed only by userId, unlike the properly session-scoped OAuth-flow MFA surface
Severity: MEDIUM (cross-referenced with SESSION-07 in this same document's Phase 2 §7/Findings)
Confidence: Medium
Affected assets: Accounts authenticating via the legacy dashboard-login path
Affected components: packages/server/src/users/auth.controller.ts (login, verifyMfa)
Attack prerequisites: Same as SESSION-07 — see that finding for the full attack narrative.
Attack scenario: This addendum confirms, from the authentication-method angle, the session-mechanics gap already documented as SESSION-07: the /oauth/security/* surface correctly scopes pending/satisfied MFA state to a sessionId:userId composite key, while the legacy /verify-mfa dashboard-login path uses only mfa:pending:{userId} — a bare-userId key with no session-continuity proof. This is recorded here as a confirmed inconsistency between AuthCore's two parallel MFA-enforcement surfaces (one used mid-OAuth-flow, one used for direct dashboard login), not merely a session-layer quirk.
Technical evidence: See SESSION-07 for full evidence; this addendum adds the authentication-method-level framing that the two surfaces enforce genuinely different binding guarantees for the same underlying second factor.
Current controls: See SESSION-07.
Why controls are insufficient: See SESSION-07 — restated here to ensure it is captured from the authentication-security review angle as well, not only the session-security angle, since remediation should unify both surfaces to the stronger pattern already implemented for the OAuth-flow case.
Impact: See SESSION-07.
Likelihood: See SESSION-07.
Recommended remediation: Unify the legacy dashboard-login MFA-pending mechanism with the session-scoped pattern already correctly implemented for the OAuth-flow surface, rather than maintaining two different binding strengths for the same control.
Verification test: See SESSION-07's verification test.
Status: RESOLVED (SEC-052, pending deployment). See SESSION-07 for the full remediation description — a single shared challenge-token mechanism now covers both the legacy dashboard-login and OAuth-flow MFA surfaces' continuity requirement.
Related standards: NIST SP 800-63B-4; OWASP ASVS 5 V2.
```

### Finding MFA-06
```
Finding ID: MFA-06
Title: MFA setup, enable, and backup-code-verification endpoints have no rate limiting
Severity: LOW
Confidence: High
Affected assets: TOTP secrets and backup codes during enrollment/verification
Affected components: packages/server/src/users/users.routes.ts (/me/mfa/setup, /me/mfa/enable, /me/mfa/verify-backup)
Attack prerequisites: A valid authenticated session (any account) for /me/mfa/setup and /me/mfa/enable; same for /me/mfa/verify-backup.
Attack scenario: Unlike /verify-mfa (login-time, "auth" tier: 10/60s) and /me/mfa/disable ("sensitive" tier: 5/15min), these three routes carry no rate-limit middleware at all. /me/mfa/enable being unthrottled means an authenticated caller (e.g. an attacker with a hijacked session but without yet having enabled MFA on the victim's behalf) could attempt many TOTP guesses against a freshly-generated secret with no server-side throttle beyond the ~1-in-1,000,000 code space itself. /me/mfa/verify-backup being unthrottled somewhat compounds the already-lower 40-bit entropy of backup codes noted in this addendum's §14 item 9.
Technical evidence: users.routes.ts route definitions for these three paths carry no rateLimitByIp/rateLimitByUser wrapper, contrasted with the sensitive/auth tiers applied to comparable routes in the same file.
Current controls: None beyond the underlying code-space/entropy of the credential being guessed.
Why controls are insufficient: TOTP and backup-code guessing are exactly the abuse pattern rate limiting on these specific routes is meant to blunt; relying solely on code-space size is inconsistent with the platform's own pattern of adding explicit throttling elsewhere.
Impact: Low-to-Medium depending on the actual practical guessability given no throttle — increases brute-force feasibility for both TOTP-enable and backup-code verification beyond what the platform's own stated design intends (evidenced by throttling being present on the closely related /verify-mfa and /me/mfa/disable routes).
Likelihood: Low-Medium.
Recommended remediation: Add rateLimitByUser("sensitive") (or an equivalent tier) to all three routes, consistent with the pattern already used for the closely related MFA routes in the same file.
Verification test: Attempt repeated rapid TOTP/backup-code submissions against these three routes; confirm throttling kicks in once remediated.
Related standards: instructions.md Part 9 (MFA-code guessing, recovery-code guessing).

Status: RESOLVED (2026-07-19, Ticket SEC-032). All three routes now carry
`rateLimitByUser("sensitive")` in `packages/server/src/users/users.routes.ts`, the same tier
already used for `/me/mfa/disable`, closing the throttling gap for the full MFA setup/enable/
verify-backup surface.

Tests: packages/server/src/users/__tests__/mfa-routes-rate-limit.test.ts (6 tests) — for each of
the three routes, confirms a request within the limit reaches the controller and a request the
limiter rejects returns 429 without the controller ever being invoked.

Unresolved: none.
```

### Finding PASSKEY-01
```
Finding ID: PASSKEY-01
Title: userVerification is set to "preferred" rather than "required" while passkey login is treated as a full MFA-equivalent
Severity: MEDIUM
Confidence: High
Affected assets: Accounts using passkey login
Affected components: packages/server/src/passkeys/passkey.service.ts (generateRegistrationOptions, generateAuthenticationOptions)
Attack prerequisites: Possession of (or physical/remote access to) a registered authenticator that can complete a WebAuthn ceremony with only "user presence" satisfied, not full "user verification" (biometric/PIN) — the practical likelihood of this depends on the specific authenticator model/configuration involved, which varies by device.
Attack scenario: Both registration and authentication set userVerification: "preferred" rather than "required." Per the WebAuthn specification, "preferred" requests but does not mandate that the authenticator perform user verification (as opposed to merely user presence, e.g. a simple touch) — the RP accepts the ceremony either way. Because AuthCore's own code explicitly treats a successful passkey authentication as satisfying a full MFA-equivalent requirement (device possession + biometric/PIN, per the in-code comment documenting this design decision), a ceremony that completes with only user-presence confirmation would still be granted that elevated trust level, weakening the intended "something you have AND something you are/know" guarantee down to potentially just "something you have, briefly touched."
Technical evidence: passkey.service.ts: authenticatorSelection: { residentKey: "required", userVerification: "preferred" } (registration); userVerification: "preferred" (authentication options); passkey.controller.ts loginVerify's explicit comment and code confirming no separate TOTP/MFA step is invoked after a successful passkey login.
Current controls: Most modern platform authenticators (Touch ID, Windows Hello, Android biometric unlock) default to performing genuine user verification regardless of the RP's "preferred" request, which mitigates this significantly in common real-world configurations — but this is authenticator-dependent behavior, not something AuthCore's own policy guarantees or enforces.
Why controls are insufficient: Relying on authenticator-side defaults rather than RP-side policy for a control this consequential (a full MFA-equivalent bypass) is inconsistent with treating passkey login as equivalent-or-stronger than password+TOTP.
Impact: In a scenario involving an authenticator configured or capable of satisfying "preferred" with only user-presence, an attacker with physical access to that authenticator (without needing to defeat its biometric/PIN gate) could complete a login that AuthCore treats as fully MFA-satisfied.
Likelihood: Low-Medium, heavily dependent on the specific authenticator hardware/configuration in use, which is outside this codebase's control but is directly influenced by this policy setting.
Recommended remediation: Set userVerification: "required" for both registration and authentication, consistent with treating passkey login as an MFA-equivalent bypass.
Verification test: Attempt a passkey authentication ceremony with an authenticator/configuration that only satisfies user presence, not verification; confirm rejection once remediated.
Related standards: WebAuthn Level 3 §5.4.3 (userVerification); NIST SP 800-63B-4 (authenticator assurance — user verification requirement for AAL2/AAL3-equivalent claims).

Status: RESOLVED (2026-07-19, Ticket SEC-033). Both call sites in
`packages/server/src/passkeys/passkey.service.ts` now request `userVerification: "required"` —
`generateRegistrationOptionsFor`'s `authenticatorSelection` and `generateLoginOptions`'s top-level
option. Pure configuration change, no ceremony-handling logic touched, matching the ticket's
stated implementation boundary.

Note on server-side enforcement: while reading `@simplewebauthn/server` (v13.3.2, the version
installed in this repo) to build the required test, both `verifyRegistrationResponse` and
`verifyAuthenticationResponse` default their own `requireUserVerification` option to `true`, and
neither of AuthCore's calls override it — meaning the server was already rejecting any ceremony
lacking the UV flag, independent of the `"preferred"`/`"required"` advisory hint this ticket
changes. The gap this finding actually closes is client-side: `"preferred"` let the browser/
authenticator skip proactively prompting for PIN/biometric (relying on device-default behavior
per the original finding's "Current controls" note), where an unverified attempt would still
reach the server and only then be rejected; `"required"` makes the client itself refuse to
proceed without verification, a more predictable and defense-in-depth-correct posture consistent
with treating passkey login as an MFA-equivalent bypass. This does not change the severity
assessment or the fact that the fix was necessary — it's additional context on what was and
wasn't already enforced at the server layer.

Tests: packages/server/src/passkeys/__tests__/passkey-user-verification.test.ts (4 tests) —
confirms both options-generation call sites now request `userVerification: "required"`, and
covers the ticket's own required test (a ceremony that only satisfies presence, not
verification, is rejected) by driving `@simplewebauthn/server`'s mocked verify functions to the
same `verified: false` outcome they produce for a `uv: false` response, exercising
`passkeyService`'s own error-handling path (`verification_failed`) — constructing a genuine
signed WebAuthn assertion was judged out of scope for a unit test.

Unresolved: Per the ticket's own compatibility-risk note, any authenticator/browser combination
that cannot satisfy `"required"` user verification will now fail ceremonies that previously
succeeded under `"preferred"` — a real compatibility risk for a small subset of older or unusual
authenticators. The ticket's own definition of done calls for "a compatibility-monitoring period
completed with no unacceptable regression" before this can be considered fully deployed; that
monitoring is operational work outside this session's scope and has not occurred.
```

### Finding PASSKEY-02
```
Finding ID: PASSKEY-02
Title: Passkey registration challenge is not invalidated on a failed verification attempt, allowing retry within the TTL
Severity: LOW
Confidence: High
Affected assets: Passkey registration challenges
Affected components: packages/server/src/passkeys/passkey.service.ts (verifyRegistration)
Attack prerequisites: A failed (not successful) registration-verification attempt within the 5-minute challenge TTL.
Attack scenario: The Redis registration challenge is deleted only after a successful verifyRegistrationResponse call — the redis.del(...) line is not reached if verification throws, and is not wrapped in a finally block. A thrown verification error therefore leaves the challenge live and retryable by the same user until the 5-minute TTL naturally expires, rather than being invalidated immediately on the first (failed) attempt.
Technical evidence: passkey.service.ts verifyRegistration(): await verifyRegistrationResponse(...) followed by redis.del(...) as a subsequent statement, not inside a finally block.
Current controls: The 5-minute TTL still bounds the exposure window regardless of outcome.
Why controls are insufficient: Single-use semantics for a WebAuthn challenge should hold regardless of verification outcome, not only on success — this is a defense-in-depth gap rather than a directly demonstrated exploit path, since a failed verification attempt by definition didn't produce a usable credential.
Impact: Low — this narrows the intended "challenge is consumed exactly once" guarantee to "challenge is consumed exactly once per successful attempt," allowing multiple verification attempts against the same challenge within its TTL, which is a minor deviation from strict single-use semantics without an immediately obvious exploitation path given registration is already gated by an authenticated session and a step-up email-OTP check.
Likelihood: Low.
Recommended remediation: Move the redis.del(...) call into a finally block (or delete the challenge immediately upon retrieval, mirroring the login path's already-correct pattern) so it is invalidated regardless of verification outcome.
Verification test: Trigger a failed registration-verification attempt, then confirm the same challenge can no longer be reused for a second attempt once remediated (currently it can, within the TTL).
Related standards: WebAuthn Level 3 §13.4.1 (challenge single-use guidance); instructions.md Part 4 ("challenges are single-use and short-lived").

Status: RESOLVED (2026-07-19, Ticket SEC-034). `verifyRegistration` now deletes the Redis
registration challenge immediately upon retrieval, before calling `verifyRegistrationResponse` —
matching `verifyLogin`'s already-correct pattern exactly, per the ticket's own recommended
approach. The challenge is now invalidated regardless of outcome (a thrown error, an explicit
`verified: false`, or a genuine success all delete it exactly once).

Tests: packages/server/src/passkeys/__tests__/passkey-registration-challenge-single-use.test.ts
(3 tests, against a real in-memory Redis simulation whose get/setex/del actually mutate a shared
store, not bare stubbed return values) — covers the ticket's own required test (a failed
verification invalidates the challenge; a second attempt with the same challenge is rejected as
`invalid_state`), that a thrown verification error also invalidates it (not just an explicit
`verified: false`), and that the happy path still deletes the challenge exactly once with no
regression.

Unresolved: none.
```

### Finding PASSKEY-03
```
Finding ID: PASSKEY-03
Title: Passkey removal has no step-up reauthentication requirement, unlike registration
Severity: MEDIUM
Confidence: High
Affected assets: Registered passkeys for any account
Affected components: packages/server/src/passkeys/passkey.controller.ts (remove)
Attack prerequisites: A hijacked/stolen valid session for the target account (session theft is already a named attacker capability in THREAT-MODEL.md).
Attack scenario: Registering a new passkey requires a fresh email-OTP step-up (securityVerificationService.consumeVerification) in addition to a valid session. Removing an existing passkey requires only authenticate + rate limiting — no equivalent step-up. An attacker who has stolen a session token/cookie (without ever needing to compromise the account's actual authentication factors) can remove the legitimate owner's passkeys, potentially as a precursor to downgrading the account to a weaker authentication method or locking the real owner out of their strongest credential.
Technical evidence: passkey.controller.ts remove() — gated by authenticate + rateLimitByUser("sensitive") only, contrasted directly with registerVerify()'s additional securityVerificationService.consumeVerification call.
Current controls: Ownership (IDOR) is correctly checked, and rate limiting applies — but neither substitutes for a reauthentication requirement.
Why controls are insufficient: A stolen session is sufficient to remove a security credential without ever proving the caller is the legitimate account owner beyond the (already-compromised) session token.
Impact: Enables an attacker with a stolen session to strip the account's passkey-based authentication, a meaningful step toward broader account takeover or persistent denial-of-service against the legitimate owner's preferred/strongest credential.
Likelihood: Medium, contingent on session theft (a realistic and already-modeled attacker capability), not requiring any additional sophistication once that precondition is met.
Recommended remediation: Require the same securityVerificationService.consumeVerification step-up for passkey removal that is already required for registration.
Verification test: With a valid session but without completing the email-OTP step-up, attempt to remove a passkey; assert rejection once remediated (currently succeeds).
Related standards: instructions.md Part 4 ("removal requires recent authentication"); OWASP ASVS 5 V2 (Authentication — sensitive-action reauthentication).

Status: RESOLVED (2026-07-20, Ticket SEC-035). `passkeyController.remove` now calls
`securityVerificationService.consumeVerification(req.user!.id, "passkey_remove")` before
performing the ownership check/delete, exactly mirroring `registerOptions`'s existing pattern
with a distinct action name (a new `"passkey_remove"` value added to the `SecurityAction` union
in `security-verification.service.ts`, its `ACTION_LABELS` map, and the `actionSchema` zod enum
in `security-verification.controller.ts` — the existing `/me/security-verification/request` and
`/me/security-verification/confirm` endpoints work for this new action with no further backend
changes, since they're already parameterized by `action`).

Tests: packages/server/src/passkeys/__tests__/passkey-remove-step-up.test.ts (4 tests) — run
against the real `DELETE /users/me/passkeys/:id` route with only `securityVerificationService`'s
Redis dependency mocked (its own `consumeVerification` logic runs for real), covering the
ticket's own required test (a valid session without a completed step-up is rejected with `403
verification_required`), a successful removal once verified, single-use consumption (a second
attempt needs to verify again), and that a `passkey_register` step-up does not also satisfy
`passkey_remove` (the two actions are independent).

Frontend (2026-07-20): `apps/accounts/src/components/dashboard/settings/security-tab.tsx` and
`apps/authcore-console/src/components/console-settings-modal.tsx` both now trigger
`/me/security-verification/request` + `/confirm` with `action: "passkey_remove"` before calling
delete, mirroring each file's existing `passkey_register` step-up UI exactly (a new
inline OTP-entry panel replacing the passkey list on remove-button click). `tsc --noEmit` clean
on both apps.

Unresolved: None within this finding's scope — code-complete on both backend and the two
required frontends. Standard "not yet deployed" caveat applies (this sandboxed engagement cannot
perform a production deploy), but there is no remaining implementation gap.
```

### Finding PASSKEY-04
```
Finding ID: PASSKEY-04
Title: No explicit WebAuthn algorithm allowlist declared in code
Severity: INFORMATIONAL
Confidence: High
Affected assets: Passkey credential algorithm selection
Affected components: packages/server/src/passkeys/passkey.service.ts (generateRegistrationOptions call)
Attack prerequisites: N/A — hardening observation.
Attack scenario: N/A — no supportedAlgorithmIDs parameter is passed to generateRegistrationOptions, so algorithm selection relies entirely on @simplewebauthn/server's library default (reasonable current defaults such as ES256/EdDSA/RS256), rather than an explicit, auditable allowlist declared in AuthCore's own code. This is not a demonstrated weakness — the library default is itself reasonable — but it means a future library upgrade that changes its default algorithm set would silently change AuthCore's effective policy with no code-level signal.
Technical evidence: passkey.service.ts generateRegistrationOptions(...) call — no supportedAlgorithmIDs key present.
Current controls: Library defaults are currently reasonable.
Why controls are insufficient: N/A — flagged for auditability/explicitness, not because current behavior is unsafe.
Impact: None currently identified; purely a maintainability/auditability observation.
Likelihood: N/A.
Recommended remediation: Explicitly declare supportedAlgorithmIDs in code to make the accepted algorithm set an auditable, intentional choice rather than an inherited library default.
Verification test: N/A.
Related standards: instructions.md Part 4 ("algorithm allowlist is explicit", "unsupported algorithms are rejected").

Status: RESOLVED (2026-07-19, Ticket SEC-036). `generateRegistrationOptionsFor` now passes an
explicit `supportedAlgorithmIDs: [-8, -7, -257]` (EdDSA, ES256, RS256), matching
`@simplewebauthn/server`'s own current default exactly (confirmed by reading
`defaultSupportedAlgorithmIDs` in the installed v13.3.2 source) — a code-explicitness change
only, no behavior change, per the ticket's own implementation boundary. A future library upgrade
that changes its own default will no longer silently change AuthCore's effective policy.

Tests: packages/server/src/passkeys/__tests__/passkey-algorithm-allowlist.test.ts (1 test) —
confirms the declared allowlist is passed through to the library call, beyond what the ticket
itself required ("no tests required beyond confirming existing passkey registration still
succeeds," which the unchanged full suite also covers).

Unresolved: none.
```

### Finding PASSKEY-05
```
Finding ID: PASSKEY-05
Title: Failed passkey registration attempts are not audit-logged, unlike failed login attempts
Severity: INFORMATIONAL
Confidence: High
Affected assets: Audit trail completeness for passkey registration
Affected components: packages/server/src/passkeys/passkey.controller.ts (registerVerify)
Attack prerequisites: N/A.
Attack scenario: N/A — registerVerify logs only on successful registration (auditService.logPasskeyRegistered); if passkeyService.verifyRegistration throws, the error propagates via next(err) with no corresponding audit call, unlike the login path's loginVerify, which does log failures via logPasskeyFailed.
Technical evidence: passkey.controller.ts registerVerify() — auditService.logPasskeyRegistered call only on the success path, no catch block logging failures; contrasted with loginVerify()'s catch (err) { await auditService.logPasskeyFailed(...); throw err; }.
Current controls: Success-path logging exists; the gap is specific to the failure path for this one action.
Why controls are insufficient: N/A — asymmetric coverage, not a broken control.
Impact: Minor reduction in audit-trail completeness for detecting repeated failed registration attempts (e.g. a potential probing/abuse pattern), which the equivalent login-failure logging would otherwise support detecting.
Likelihood: N/A.
Recommended remediation: Add a catch block to registerVerify logging a failed-registration audit event, mirroring loginVerify's pattern.
Verification test: Trigger a failed passkey registration; confirm an audit event is recorded once remediated.
Related standards: instructions.md Part 10 (audit events for passkey registration/use/removal).

Status: RESOLVED (2026-07-19, Ticket SEC-037). `registerVerify` now wraps only the
`passkeyService.verifyRegistration` call in its own `try/catch` — mirroring `loginVerify`'s exact
scoping, so a thrown verification error logs `logPasskeyFailed(userId, ip, userAgent)` before
rethrowing, while a request-validation error (malformed body, never reaching verification) does
not spuriously emit a failure event.

Tests: packages/server/src/passkeys/__tests__/passkey-registration-failure-audit.test.ts
(3 tests, run against the real `POST /users/me/passkeys/register/verify` route) — the ticket's
own required test (a failed registration records a failure audit event), a successful
registration logging only the success event, and a validation error not reaching
`verifyRegistration` at all logging neither.

Unresolved: none.
```

### Finding SOCIAL-01
```
Finding ID: SOCIAL-01
Title: GitHub social login can automatically link to an existing AuthCore account using an unverified public-profile email, unlike the equivalent Google path
Severity: MEDIUM (downgraded from HIGH during the Phase-5 audit-validation pass — see docs/security/AUDIT-VALIDATION.md)
Confidence: Medium (the code-level gap is confirmed with high confidence; real-world exploitability depends on GitHub's own platform guarantees about the public-profile email field)
Affected assets: Any AuthCore account whose email matches a value an attacker can cause to appear in a GitHub account's public profile-email field
Affected components: packages/server/src/users/github-auth.service.ts (exchangeCodeWithCredentials, findOrCreateUser)
Attack prerequisites: The ability to get a target email string into a GitHub account's public profile email field, and for a matching AuthCore account (password-based or otherwise) to already exist with that same email.
Attack scenario: google-auth.service.ts's findOrCreateUser contains an explicit gate — if (!profile.email_verified) throw new AppError(403, "email_not_verified", ...) — executed before any account lookup or linking. github-auth.service.ts's findOrCreateUser has no equivalent conditional at all; it performs the identical automatic email-match-and-link (prisma.user.update({ where: { id: byEmail.id }, data: { githubId, emailVerified: true } })) unconditionally whenever an existing user with a matching email is found. The email value reaching this function comes from exchangeCodeWithCredentials, which prefers profile.email (GitHub's public-profile field) whenever it is non-null, only falling back to the explicitly-verified-filtered /user/emails list when the public field is empty.
Technical evidence: google-auth.service.ts's explicit if (!profile.email_verified) throw ... gate, contrasted directly against the complete absence of any such conditional anywhere in github-auth.service.ts's equivalent code path; exchangeCodeWithCredentials's let email = profile.email (unconditional) branch preceding the verified-emails-list fallback.
Current controls: The /user/emails fallback path (used only when profile.email is empty) does correctly filter e.primary && e.verified — so the gap is specifically the profile.email-populated branch, not the entire GitHub integration.
Why controls are insufficient: The exact protective pattern needed here already exists in the same codebase, one file away, for the equivalent Google case — this is a missing-parity gap rather than an unsolved design problem.
Validation-pass update (Phase 5): An independent re-review specifically researched GitHub's actual platform behavior for the `GET /user` `email` field (general knowledge, not code evidence — held with moderate-high but not absolute confidence). To the best of that knowledge, GitHub requires an email to already be verified before a user can select it as their public/primary email, and does not appear to expose a pathway for an unverified address to populate this field for an OAuth-authenticated request. This means the code-level gap is very likely a **defense-in-depth omission rather than a directly exploitable email-spoofing vector** in the common case — the missing gate matters because it relies on an unenforced third-party guarantee rather than an app-level check, not because GitHub is known to hand back unverified addresses today. A more durable residual risk independent of that guarantee is "dangling verified email" reuse (an attacker registers an email address a legitimate user once verified on GitHub years ago but has since lost control of) — this risk applies equally to the Google path's `email_verified` check, which carries the same class of caveat, and is not unique to GitHub. Severity is accordingly revised from HIGH to MEDIUM; the remediation recommendation is unchanged, since closing the gap is low-cost regardless of how likely current exploitation is.
Impact: If the underlying GitHub-platform assumption above ever fails to hold (a platform behavior change, an overlooked edge case, or a "dangling verified email" scenario), this is a direct account-takeover path requiring no interaction from or prior compromise of the victim — matching the "unverified email account linking" pattern instructions.md explicitly calls out as a named check item (Part 4) and a named attacker-model concern (Part 2, "malicious upstream identity provider response"). The code-level absence of the check is confirmed with high confidence; the field's real-world spoofability is the remaining open variable, now assessed as unlikely rather than merely unconfirmed.
Likelihood: Low-Medium, contingent on the GitHub-platform-behavior assumption discussed above.
Recommended remediation: Add the identical if (!profile.email_verified)-style gate to the GitHub path — specifically, never use profile.email for account-matching purposes; always resolve the linking email exclusively through the /user/emails endpoint's e.primary && e.verified filter, discarding the public-profile email field entirely for this purpose (it can remain useful for display, just not for identity/linking decisions). Independently, consider whether "dangling verified email" reuse (affecting both providers) warrants a re-verification step on account linking regardless of this specific fix.
Verification test: Using a test GitHub account, attempt to set its public profile email to an address matching an existing AuthCore account not otherwise associated with that GitHub account, then attempt GitHub sign-in; confirm the accounts do not link (or that a confirmation/verification gate is enforced) once remediated.
Related standards: instructions.md Part 4 ("unverified matching email does not link accounts"), Part 2 (attacker model — "malicious upstream identity provider response"); OWASP OAuth 2.0 security cheat sheet (account-linking guidance).

Status: RESOLVED (2026-07-19, Ticket SEC-038). `exchangeCodeWithCredentials` no longer reads
`profile.email` for linking purposes at all — the linking email is now resolved exclusively via
`/user/emails`' `e.primary && e.verified` filter, matching `google-auth.service.ts`'s
`email_verified` gate exactly. `profile.email` is discarded for account-matching (the `profile`
object is still returned, so it remains available for display purposes if ever needed, per the
ticket's own implementation boundary — no other display usage of it currently exists in this
codebase). The `findOrCreateUser` unconditional-link behavior itself was not touched — the fix is
entirely in *which* email reaches it.

Tests: packages/server/src/users/__tests__/github-linking-email-verified.test.ts (4 tests) —
covers the ticket's own required scenario (a spoofed/unconfirmed `profile.email` matching an
existing unrelated AuthCore account, while the genuinely verified `/user/emails` address is
different, resolves to the verified email and never touches the unrelated account), that
`findOrCreateUser` given the resolved email never looks up or links the spoofed address, that no
verified email at all still fails closed, and that the ordinary case (`profile.email` happens to
equal the genuinely verified address) still succeeds.

Unresolved: Per the ticket's own "Migration requirements" note, whether any existing account was
linked via the now-closed gap (i.e., linked using an unconfirmed `profile.email` rather than a
verified `/user/emails` address) was flagged as a lower-priority follow-up, not a blocker for
this ticket — that audit was not performed in this session.
```

---

## Phase 3 Tests Run and Test Gaps

**Tests run:** None — same repo-wide absence of test infrastructure documented in every prior-phase document in this audit.

**Test gaps specific to this addendum, matching the categories requested in `instructions.md`:**
- **Password-reset replay** (AUTH-04) — no test exists; needs a concurrent-request integration test.
- **TOTP timestep replay** (MFA-02) — RESOLVED (SEC-028). packages/server/src/users/__tests__/totp-replay-prevention.test.ts verifies the same code twice in immediate succession and asserts the second attempt is rejected, across all three call sites (enable/disable/login-verify).
- **Recovery-code reuse** (MFA-03) — no test exists; needs a concurrent-request integration test, structurally identical in design to the password-reset-replay test.
- **Encryption ciphertext swapping** (`CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` CRYPTO-01) — no test exists; cross-referenced here since it affects `SigningKey`/`ApplicationOAuthProvider`, both touched by this addendum's scope.
- **Old-key decryption** (`CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md` CRYPTO-02) — no test exists.
- **Passkey challenge replay** (PASSKEY-02) — no test exists; needs a test asserting a failed registration attempt invalidates its challenge.
- **Cross-user passkey registration** — no test exists, though the code-level control (§15 item 7) was verified sound by inspection; a regression test is still recommended to guard against future changes.
- **Social-login transaction swapping** — no test exists, though the code-level control (§16 item 6) was verified sound by inspection; same recommendation as above.
- **Account-linking takeover** (SOCIAL-01) — RESOLVED (SEC-038). packages/server/src/users/__tests__/github-linking-email-verified.test.ts covers the ticket's required scenario plus the fail-closed and ordinary-case paths.
- **Signing-key rollover** — already flagged as a test gap in `OAUTH-OIDC-SECURITY-REVIEW.md` and `CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md`; not re-derived here.

**Additional test gaps surfaced by this addendum, beyond the explicitly-requested list above:**
- Password change/reset session-revocation completeness (AUTH-03) — needs a test establishing a session, changing/resetting the password, then confirming the pre-existing session/token is rejected.
- MFA/passkey/email-verification endpoint rate-limit coverage (EMAIL-01, MFA-06) — needs load-style tests confirming throttling on the currently-unthrottled routes once remediated.
- Login timing side-channel (AUTH-06) — needs a statistical timing-measurement test, a different test methodology than the functional tests above; flagged separately since it requires timing infrastructure rather than a simple assert.

**Race conditions needing dedicated tests (this addendum's domain):** password-reset-token double-redemption (AUTH-04) and MFA-backup-code double-redemption (MFA-03) — both structurally identical in required test design to the authorization-code race already flagged in `OAUTH-OIDC-SECURITY-REVIEW.md` (OAUTH-02), and ideally should share a common concurrent-request test helper once a test infrastructure exists at all (see this and every prior phase's repeated finding that no test infrastructure currently exists in this repository).

**Conformance tests recommended for later phases:** None specific to this addendum beyond what prior phases already recommend; WebAuthn/FIDO2 conformance tooling (if pursued) should specifically target the `userVerification` policy gap (PASSKEY-01) once remediated.
