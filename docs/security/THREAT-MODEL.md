# AuthCore Threat Model — Phase 1

> Companion to `docs/security/SECURITY-AUDIT.md`. This document covers the attacker model, trust-boundary/data-flow diagrams for the required flows, primary assets, preliminary attack paths, and open architectural questions. **No severities are assigned and no findings are confirmed** — everything here is a hypothesis to be verified in later phases (OAuth/OIDC review, cryptography review, authentication/session review, multi-tenancy review). Where a flow's implementation detail could not be confirmed from the Phase 1 exploration pass, it is marked **UNVERIFIED** and drawn with a dashed/uncertain step.

---

## 1. Primary Assets (from asset inventory)

Ranked informally by blast radius if compromised, not by likelihood:

1. **Signing keys** (`SigningKey.privateKey`) — compromise forges tokens for every Application using that key; platform-wide if a shared/default key exists.
2. **Encryption keys** (`KEY_ENCRYPTION_KEY`, `PROVIDER_CREDENTIALS_ENCRYPTION_KEY`, env-only, no KMS observed) — compromise decrypts every TOTP secret and BYO social-provider client secret at once.
3. **Database contents** (password hashes, token hashes, session tokens, PII) — a read-write attacker can mint sessions/tokens directly and bypass hashing entirely on write.
4. **Refresh tokens** — long-lived bearer credential; token-family field exists implying reuse-detection is intended, depth UNVERIFIED.
5. **Internal-admin credentials/session** — cross-tenant visibility and control over every workspace, Application, and user.
6. **OAuth client secrets / API keys** — impersonate a Developer Application or its backend integration.
7. **Webhook secrets** — forge events to a developer's receiver, or (if leaked the other direction) let a developer's compromised receiver be used to infer AuthCore internals.
8. **Session identifiers** (`UserSession.sessionToken`, `SsoSession.browserToken`) — direct account takeover if stolen.
9. **Audit logs** — integrity/confidentiality matters for incident response; also a potential secondary leak surface if secrets end up in `metadata`.

## 2. Trust-Boundary Diagram (system-level)

See `SECURITY-AUDIT.md` §4 for the annotated Mermaid diagram and boundary descriptions (Internet↔Edge, Edge↔API, DevApp↔API, API↔Social IdPs, API↔Data, Internal-admin sub-boundary, Workspace/Application tenant boundary, Outbound webhook boundary). Not duplicated here to avoid drift between the two documents — treat that diagram as canonical.

---

## 3. Required Flow Diagrams

Each diagram lists, immediately below it: attacker-controlled inputs, trust-boundary crossings, bearer credentials, replayable artifacts, tenant identifiers, cryptographic operations, security decisions, persistence, audit events, and failure paths — as required by the task. Fields marked UNVERIFIED reflect Phase 1 exploration limits, not confirmed absence.

### 3.1 Authorization Code with PKCE

```mermaid
sequenceDiagram
    participant U as End user (browser)
    participant DA as Developer App (SDK)
    participant OUI as apps/oauth
    participant API as packages/server
    participant DB as Postgres/Redis

    DA->>U: Redirect to /oauth/authorize?client_id&redirect_uri&code_challenge&state
    U->>API: GET /oauth/authorize (attacker-controlled query params)
    API->>API: Validate client, redirect_uri, PKCE method, scopes (depth UNVERIFIED)
    API->>OUI: Redirect to hosted login/consent UI
    U->>OUI: Authenticate (password/MFA/passkey/social)
    OUI->>API: POST /users/login, /verify-mfa, etc.
    API->>DB: Create/verify session
    OUI->>API: POST /oauth/consent
    API->>API: Bind code to user, client, redirect_uri, PKCE challenge, scopes (binding completeness UNVERIFIED)
    API->>DB: Store AuthorizationCode.codeHash
    API->>DA: Redirect with authorization code
    DA->>API: POST /oauth/token (code + code_verifier)
    API->>API: Verify code_verifier against code_challenge, consume code atomically (atomicity UNVERIFIED)
    API->>DB: Mark AuthorizationCode.used, issue tokens
    API->>DA: access_token, refresh_token, id_token
```

- **Attacker-controlled inputs:** `client_id`, `redirect_uri`, `state`, `code_challenge`/`method`, `scope`, `code_verifier`.
- **Trust-boundary crossings:** Internet→Edge (authorize request), Edge→API, API→OUI redirect, OUI→API (login/consent), API→DevApp (code delivery), DevApp→API (token exchange).
- **Bearer credentials:** none issued until token exchange; session cookie is bearer-equivalent for the duration of the hosted-UI interaction.
- **Replayable artifacts:** authorization code (single-use flag `used` present in schema; enforcement UNVERIFIED), `state` (CSRF-relevant, must be caller-validated).
- **Tenant identifiers:** `client_id` → resolves Application/OAuth Client.
- **Cryptographic operations:** PKCE `S256` challenge/verifier comparison; code hashing for storage.
- **Security decisions:** redirect_uri exact-match (matching strictness UNVERIFIED), PKCE method enforcement (`plain` rejection UNVERIFIED), scope validation against client (UNVERIFIED), client/Application enabled-state check (UNVERIFIED).
- **Persistence:** `AuthorizationCode` row (Postgres) and/or Redis ephemeral state per `authorization-code.service.ts`/`consent-flow.service.ts` — **which store is authoritative and whether both are kept consistent is UNVERIFIED**, flagged in audit §8 as a replay-risk area.
- **Audit events:** not yet confirmed which of code issuance/consumption/replay attempt are logged (`AuditLog` model exists; emission sites UNVERIFIED).
- **Failure paths:** invalid redirect_uri, disabled client, PKCE mismatch, expired/reused code — exact error responses and whether they leak state UNVERIFIED.

### 3.2 Confidential-Client Token Exchange

```mermaid
sequenceDiagram
    participant DA as Developer App backend (confidential client)
    participant API as packages/server
    participant DB as Postgres

    DA->>API: POST /oauth/token (grant_type=authorization_code, client_id, client_secret or Basic auth, code, code_verifier)
    API->>API: Determine required auth method from OAuthClient.tokenEndpointAuthMethod
    API->>DB: Look up client, verify secret against clientSecretHash
    API->>API: Reject if Basic + body both present (duplicate creds) — UNVERIFIED
    API->>DB: Consume authorization code, issue AccessToken/RefreshToken
    API->>DA: token response
```

- **Attacker-controlled inputs:** `client_secret` (guess/stolen), grant params, Basic-auth header.
- **Trust-boundary crossing:** DevApp backend→API (server-to-server, not browser-mediated — different threat profile than the browser leg).
- **Bearer credentials:** `client_secret` itself is a bearer credential for this call.
- **Replayable artifacts:** authorization code (shared with 3.1).
- **Cryptographic operations:** secret verification — **timing-safety UNVERIFIED** (schema stores `clientSecretHash`, implying a hash-compare rather than raw string compare, but the comparison function is not yet cited).
- **Security decisions:** auth-method enforcement per client config; public-vs-confidential handling.
- **Persistence:** token rows with `tokenHash`.
- **Audit events:** token issuance logging UNVERIFIED.
- **Failure paths:** wrong secret, wrong grant type, disabled client — standards-compliant error format UNVERIFIED.

### 3.3 Refresh-Token Rotation

```mermaid
sequenceDiagram
    participant DA as Developer App / browser (cookie mode)
    participant API as packages/server
    participant DB as Postgres

    DA->>API: POST /oauth/token (grant_type=refresh_token, refresh_token) OR cookie-based silent refresh
    API->>DB: Look up RefreshToken by tokenHash, check revokedAt, family
    alt valid & unused
        API->>DB: Revoke old RefreshToken, issue new RefreshToken (same family)
        API->>DA: new access_token, new refresh_token
    else already used / revoked (replay)
        API->>DB: Reuse-detection: revoke entire family? — UNVERIFIED
        API->>DA: error
    end
```

- **Attacker-controlled inputs:** refresh token value (if stolen).
- **Trust-boundary crossing:** DevApp/browser→API.
- **Bearer credentials:** refresh token itself.
- **Replayable artifacts:** old refresh token after rotation — whether replay triggers family-wide revocation (`family` field exists, behavior UNVERIFIED) is the central open question for this flow, and directly determines containment blast-radius of a stolen refresh token.
- **Cryptographic operations:** token hashing for lookup.
- **Security decisions:** rotation-atomicity (race between two concurrent refresh calls — UNVERIFIED), absolute/idle lifetime enforcement (UNVERIFIED).
- **Persistence:** `RefreshToken` rows.
- **Audit events:** rotation/replay logging UNVERIFIED.
- **Failure paths:** reused token, expired token, revoked family.

### 3.4 Password Login

```mermaid
sequenceDiagram
    participant U as End user
    participant OUI as apps/oauth or apps/accounts
    participant API as packages/server
    participant DB as Postgres/Redis

    U->>OUI: Submit email + password
    OUI->>API: POST /users/login
    API->>DB: Look up User by email
    API->>API: bcrypt compare against passwordHash
    alt success, MFA required
        API->>OUI: prompt for MFA
        OUI->>API: POST /users/verify-mfa
    end
    API->>DB: Create UserSession, set cookie
    API->>DB: increment/reset failedLoginAttempts, lockedUntil
    API->>OUI: 200 + session cookie
```

- **Attacker-controlled inputs:** email, password (credential stuffing/spraying relevant here).
- **Trust-boundary crossing:** Internet→Edge→API.
- **Bearer credentials:** resulting session cookie.
- **Replayable artifacts:** none directly (password itself is the replay concern if leaked elsewhere — credential stuffing).
- **Cryptographic operations:** password hash comparison (`bcrypt`, algorithm confirmed as a dependency; call-site confirmation and cost factor UNVERIFIED).
- **Security decisions:** account lockout (`failedLoginAttempts`/`lockedUntil` fields present — policy and DoS-via-lockout risk UNVERIFIED), user-enumeration resistance (whether login/forgot-password responses differ for existing vs. non-existing accounts UNVERIFIED), rate limiting (`auth` tier exists: 10/60s per `rate-limit.middleware.ts`).
- **Persistence:** `UserSession` row with `ipAddress`/`deviceInfo`.
- **Audit events:** login success/failure logging site UNVERIFIED.
- **Failure paths:** wrong password, locked account, MFA required but not completed.

### 3.5 Google/Social Login (first-party)

```mermaid
sequenceDiagram
    participant U as End user
    participant OUI as apps/oauth
    participant API as packages/server
    participant G as Google

    U->>OUI: Click "Sign in with Google"
    OUI->>API: GET /users/auth/google (or /oauth/providers/google/start for per-Application)
    API->>API: Generate state, store server-side (Redis, per federated-identity.service.ts)
    API->>G: Redirect with state, redirect_uri
    U->>G: Authenticate with Google
    G->>API: GET .../callback?code&state (attacker can forge this leg if state is not validated)
    API->>API: Validate state matches stored value (single-use — UNVERIFIED)
    API->>G: Exchange code for tokens (server-to-server)
    API->>API: Extract profile claims, decide link vs. create User
    API->>API: Account-linking decision by email — verified-email-only linking UNVERIFIED (critical: unverified-email auto-linking is a known account-takeover pattern per instructions.md Part 4)
    API->>API: Create UserSession
    API->>OUI: redirect back into the original AuthCore flow (must not resume a different session's flow — session-binding UNVERIFIED)
```

- **Attacker-controlled inputs:** `code`, `state` on callback; upstream profile claims (email, email_verified, name) if provider or per-Application issuer is attacker-influenced.
- **Trust-boundary crossing:** API↔Google (external IdP boundary); for per-Application BYO providers, the boundary is additionally developer-controlled (federated-identity.service.ts).
- **Bearer credentials:** Google's own access/ID token, briefly held server-side — logging/storage of these UNVERIFIED (instructions.md explicitly calls out "provider access tokens are not logged or unnecessarily stored" as a thing to verify, not yet done).
- **Replayable artifacts:** `state` parameter.
- **Cryptographic operations:** ID token verification (issuer/audience of Google's token) — UNVERIFIED.
- **Security decisions:** account-linking-by-email policy is the single highest-risk decision in this flow and is explicitly UNVERIFIED.
- **Persistence:** `User.googleId`/`githubId`, session.
- **Audit events:** social login / account-linking event logging UNVERIFIED.
- **Failure paths:** state mismatch, provider error, email collision with existing password-based account.

### 3.6 TOTP Enrollment and Verification

```mermaid
sequenceDiagram
    participant U as End user (authenticated)
    participant App as apps/accounts or apps/oauth (security step-up)
    participant API as packages/server

    U->>App: Start MFA setup
    App->>API: POST /users/me/mfa/setup
    API->>API: Generate TOTP secret (speakeasy)
    API->>API: Encrypt secret? — UNVERIFIED, User.mfaSecret field naming does not confirm
    API->>App: Return secret/QR (one-time exposure — re-exposure prevention UNVERIFIED)
    U->>App: Enter current TOTP code
    App->>API: POST /users/me/mfa/enable (code)
    API->>API: Verify code against secret before marking mfaEnabled=true
    API->>App: MFA enabled; issue recovery codes (MfaBackupCode.codeHash)
```

- **Attacker-controlled inputs:** submitted TOTP code (guessing attack surface).
- **Trust-boundary crossing:** requires prior authentication — this flow sits entirely inside the API↔Edge boundary, gated by session.
- **Bearer credentials:** session cookie (must be a *recent* authentication per instructions.md — "recent auth required" enforcement UNVERIFIED).
- **Replayable artifacts:** TOTP code within its 30s window — same-timestep replay prevention UNVERIFIED.
- **Cryptographic operations:** TOTP secret generation (`speakeasy`, CSPRNG-backed — UNVERIFIED which random source), encryption-at-rest UNVERIFIED.
- **Security decisions:** enrollment not complete until code confirmed (schema flow suggests this via separate `setup`/`enable` steps); recovery-code issuance timing.
- **Persistence:** `User.mfaSecret`, `MfaBackupCode` rows.
- **Audit events:** MFA enrollment/removal event UNVERIFIED.
- **Failure paths:** wrong code during enable, rate limiting on verify-mfa UNVERIFIED.

### 3.7 Passkey Registration and Authentication

```mermaid
sequenceDiagram
    participant U as End user
    participant App as apps/accounts / apps/oauth
    participant API as packages/server

    U->>App: Start passkey registration
    App->>API: POST /users/me/passkeys/register/options
    API->>API: Generate challenge (@simplewebauthn/server), store in Redis
    API->>App: PublicKeyCredentialCreationOptions
    App->>U: Browser WebAuthn ceremony (authenticator)
    U->>App: Attestation response
    App->>API: POST /users/me/passkeys/register/verify
    API->>API: Verify origin, RP ID, challenge match, single-use consumption
    API->>API: Store PasskeyCredential (credentialId, publicKey, counter)

    Note over U,API: Authentication (login) is symmetric via /users/login/passkey/options|verify
```

- **Attacker-controlled inputs:** attestation/assertion response, `origin` header on the ceremony.
- **Trust-boundary crossing:** browser↔API for challenge issuance/verification; registration additionally requires prior session (auth boundary).
- **Bearer credentials:** session cookie for registration; passkey assertion itself is the credential for authentication.
- **Replayable artifacts:** WebAuthn challenge — single-use/short-lived enforcement UNVERIFIED.
- **Cryptographic operations:** signature verification via `@simplewebauthn/server`; counter-based clone detection.
- **Security decisions:** RP ID/origin allowlist correctness per environment (dev origins leaking into prod is an explicit instructions.md concern) — UNVERIFIED; registration/removal requiring *recent* auth — UNVERIFIED.
- **Persistence:** `PasskeyCredential` row, keyed to `User`.
- **Audit events:** registration/use/removal logging UNVERIFIED.
- **Failure paths:** origin mismatch, challenge expired/reused, counter regression.

### 3.8 AuthCore Global SSO

```mermaid
sequenceDiagram
    participant U as End user
    participant OUI as apps/oauth
    participant API as packages/server

    U->>OUI: Arrives via a Developer App's /oauth/authorize redirect
    OUI->>API: Check for existing authcore_sso_session cookie
    alt SSO session exists
        API->>OUI: GET /oauth/sso/accounts (list linked accounts)
        U->>OUI: Choose account (choose-account/page.tsx)
        OUI->>API: POST /oauth/sso/select
        API->>API: Bind selected account to this authorization transaction
    else no session
        OUI->>U: Show login page
    end
    API->>OUI: Proceed to consent
```

- **Attacker-controlled inputs:** which account is selected (must be bound to the SSO session, not client-suppliable).
- **Trust-boundary crossing:** Internet→OUI→API; this is the mechanism that shares identity across multiple Developer Applications' authorize flows — highest-value target for cross-application session confusion.
- **Bearer credentials:** `authcore_sso_session` cookie (SHA-256-hashed `browserToken` per schema).
- **Replayable artifacts:** the SSO session itself if the cookie is stolen (session-fixation and XSS become platform-wide-SSO-compromise vectors, not single-app).
- **Cryptographic operations:** browserToken hashing.
- **Security decisions:** whether account selection can only choose from accounts genuinely linked to that browser's SSO session (vs. an arbitrary user ID) — UNVERIFIED, central to this flow's integrity.
- **Persistence:** `SsoSession` model.
- **Audit events:** UNVERIFIED.
- **Failure paths:** expired SSO session, no linked accounts.

### 3.9 Application Consent

```mermaid
sequenceDiagram
    participant U as End user
    participant OUI as apps/oauth (consent/page.tsx)
    participant API as packages/server

    OUI->>U: Display requested scopes, Application name/logo (developer-controlled branding — XSS-relevant)
    U->>OUI: Approve or deny
    alt approve
        OUI->>API: POST /oauth/consent
        API->>API: Record consent, bind to authorization transaction
        API->>OUI: redirect (res.data.redirect, consumed via router.push)
    else deny
        OUI->>API: POST /oauth/deny
        API->>OUI: redirect to client with error, no code issued
    end
```

- **Attacker-controlled inputs:** Application branding fields (name/logo/description) rendered in this UI — escaping/XSS handling UNVERIFIED, explicitly named as a check item in instructions.md Part 8.
- **Trust-boundary crossing:** browser↔API.
- **Bearer credentials:** session cookie.
- **Replayable artifacts:** consent decision itself should be single-use per transaction — UNVERIFIED.
- **Security decisions:** denial path must not be able to issue a code under any circumstance (explicit instructions.md check) — UNVERIFIED; server-supplied redirect target (`res.data.redirect`) is followed via `router.push` — whether this is validated server-side against the registered redirect_uri or could be manipulated is a direct open-redirect question, UNVERIFIED.
- **Persistence:** consent record (model not yet directly cited — likely on `AuthorizationCode` or a dedicated consent table).
- **Audit events:** consent grant/revoke logging UNVERIFIED.
- **Failure paths:** deny, expired transaction.

### 3.10 Password Reset and Recovery

```mermaid
sequenceDiagram
    participant U as End user
    participant App as apps/accounts (forgot-password/reset-password)
    participant API as packages/server
    participant Mail as SMTP

    U->>App: Submit email
    App->>API: POST /users/forgot-password
    API->>API: Generate token, hash for storage
    API->>Mail: Send reset link (nodemailer)
    API->>App: Generic success response (enumeration resistance UNVERIFIED)
    U->>App: Click link, submit new password
    App->>API: POST /users/reset-password (token, new password)
    API->>API: Look up PasswordReset by tokenHash, check used/expiresAt
    API->>API: Atomically mark used, update passwordHash
    API->>API: Revoke existing sessions? — UNVERIFIED
```

- **Attacker-controlled inputs:** email (enumeration probe), reset token (guessing/interception), new password.
- **Trust-boundary crossing:** Internet→App→API; email delivery crosses into a third-party SMTP boundary — compromised email account is a named attacker in scope.
- **Bearer credentials:** reset token functions as a bearer credential for this narrow action.
- **Replayable artifacts:** reset token — single-use enforcement (`used` field present) and atomicity of consumption UNVERIFIED.
- **Cryptographic operations:** token hashing.
- **Security decisions:** whether successful reset revokes all existing sessions/refresh tokens (critical containment step after account compromise) — UNVERIFIED; redirect/link target validation to prevent open-redirect in reset emails — UNVERIFIED.
- **Persistence:** `PasswordReset` row.
- **Audit events:** reset requested/completed logging UNVERIFIED.
- **Failure paths:** expired/used/invalid token, weak new password.

### 3.11 Session Creation and Revocation

```mermaid
sequenceDiagram
    participant U as End user
    participant API as packages/server
    participant DB as Postgres

    U->>API: Successful authentication (any method)
    API->>DB: Create UserSession (sessionToken, ipAddress, deviceInfo)
    API->>U: Set-Cookie
    Note over U,API: Later...
    U->>API: DELETE /sessions/:sessionToken  (or /sessions/others, /sessions/revoke-all-sessions)
    API->>API: authenticate middleware confirms caller owns target session — ownership check UNVERIFIED
    API->>DB: Set revokedAt
    API->>U: 204
```

- **Attacker-controlled inputs:** `:sessionToken` path param — IDOR risk if ownership isn't checked (explicit instructions.md pattern to search for).
- **Trust-boundary crossing:** browser↔API.
- **Bearer credentials:** the session cookie authorizing the revocation call itself.
- **Replayable artifacts:** N/A (revocation is intended to be idempotent-safe).
- **Security decisions:** does revoking a session also revoke associated refresh tokens? (cross-flow dependency with 3.3) — UNVERIFIED.
- **Persistence:** `UserSession.revokedAt`.
- **Audit events:** session revocation logging UNVERIFIED.
- **Failure paths:** revoking someone else's session (authorization boundary — see §5 cross-tenant attacker), revoking an already-revoked session.

### 3.12 Signing-Key Rotation

```mermaid
sequenceDiagram
    participant Admin as Internal admin (apps/admin) or client owner
    participant API as packages/server
    participant DB as Postgres

    Admin->>API: POST /clients/:id/keys/rotate (or /internal-admin/signing-keys/rotate)
    API->>API: Generate new RSA keypair
    API->>API: Encrypt private key (AES-256-GCM per encryption.service.ts), store IV
    API->>DB: Insert new SigningKey (new kid), keep old key for verification-only period
    API->>API: JWKS now serves both kid values until old key retires
    API->>DB: Mark old key inactive-for-signing at some point — retirement policy UNVERIFIED
```

- **Attacker-controlled inputs:** none directly (privileged operation) — but authorization to trigger rotation is itself the security-relevant question.
- **Trust-boundary crossing:** internal-admin or console↔API — privileged sub-boundary.
- **Bearer credentials:** admin/owner session.
- **Replayable artifacts:** N/A.
- **Cryptographic operations:** RSA keypair generation, AES-256-GCM encryption of the private key.
- **Security decisions:** who is authorized to rotate (`requirePermission` scope UNVERIFIED for which permission name applies), whether old keys remain available for the grace period needed to verify already-issued, not-yet-expired tokens (explicit discovery/JWKS check in instructions.md) — UNVERIFIED.
- **Persistence:** `SigningKey` rows (multiple `kid`s coexist).
- **Audit events:** key creation/activation/rotation/retirement logging — model exists (`AuditLog`/`AdminAuditLog`), emission site UNVERIFIED.
- **Failure paths:** rotation failure mid-operation leaving JWKS inconsistent — UNVERIFIED, relevant to Part 14 (availability/resilience).

### 3.13 API-Key Authentication

```mermaid
sequenceDiagram
    participant SDK as Developer backend (@authcore/sdk or direct)
    participant API as packages/server
    participant DB as Postgres

    SDK->>API: Request with API key (header — exact header name UNVERIFIED)
    API->>API: Extract keyPrefix, look up ApiKey by prefix
    API->>API: Compare presented key against keyHash
    API->>DB: Check revoked/expired
    API->>API: Scope check — which client/Application this key is valid for
    API->>SDK: Authorized response or 401
```

- **Attacker-controlled inputs:** the presented API key value (brute force / credential-stuffing target).
- **Trust-boundary crossing:** DevApp backend↔API — server-to-server, not browser-mediated.
- **Bearer credentials:** the API key itself.
- **Replayable artifacts:** the key is inherently reusable by design (not single-use) — theft = full impersonation until revoked.
- **Cryptographic operations:** key hashing, prefix-based lookup for efficiency.
- **Security decisions:** scoping — "API keys accepted for unintended Applications or environments" is an explicit instructions.md concern — UNVERIFIED; rate limiting/brute-force resistance on the lookup path — UNVERIFIED.
- **Persistence:** `ApiKey.keyHash`/`keyPrefix`.
- **Audit events:** creation/revocation/use logging — "use" logging in particular is expensive at scale and its presence/absence is UNVERIFIED.
- **Failure paths:** revoked key, expired key, wrong scope.

### 3.14 Webhook Signing and Delivery

```mermaid
sequenceDiagram
    participant API as packages/server
    participant Recv as Developer's webhook receiver (attacker-influenced URL)

    API->>API: Event occurs (e.g. user.created)
    API->>API: Serialize payload canonically, compute HMAC with WebhookSubscription.secret
    API->>Recv: POST event + signature header (+ timestamp — signed timestamp UNVERIFIED)
    alt receiver unreachable/errors
        API->>API: Retry with backoff — bounded? amplification risk UNVERIFIED
    end
```

- **Attacker-controlled inputs:** the webhook destination URL itself is developer-supplied — classic SSRF surface (internal network targeting) — protections UNVERIFIED.
- **Trust-boundary crossing:** API→developer-controlled receiver — outbound, but the URL is attacker/developer-controlled input into a system that will make server-side HTTP requests.
- **Bearer credentials:** none for the receiver to present back; the HMAC signature is what authenticates AuthCore *to* the receiver.
- **Replayable artifacts:** the signed payload — replay-window enforcement is receiver-side by spec, but whether AuthCore signs a timestamp/nonce to make that possible is UNVERIFIED.
- **Cryptographic operations:** HMAC signing with `WebhookSubscription.secret`; timing-safe comparison is a receiver-side concern but AuthCore's own signature generation correctness matters.
- **Security decisions:** SSRF protection against internal/private-network URLs (explicit instructions.md item), redirect-following restrictions, DNS-rebinding consideration — all UNVERIFIED.
- **Persistence:** delivery attempt/result logging location UNVERIFIED.
- **Audit events:** creation/secret-rotation/failure logging UNVERIFIED.
- **Failure paths:** unbounded retries → amplification (instructions.md explicitly calls this out as an abuse-resistance concern).

### 3.15 Internal Administrator Actions

```mermaid
sequenceDiagram
    participant Admin as Internal admin (apps/admin)
    participant API as packages/server
    participant DB as Postgres

    Admin->>API: GET /users/me (base session)
    Admin->>API: GET /internal-admin/me (roles/permissions)
    alt has permission
        Admin->>API: e.g. POST /internal-admin/users/:id/suspend
        API->>API: requireInternalAdmin + requirePermission("authcore.users.suspend")
        API->>DB: Update target User, write AdminAuditLog
        API->>Admin: 200
    else no admin roles
        API->>Admin: 403 (apps/admin shows "Access denied" client-side too)
    end
```

- **Attacker-controlled inputs:** target `:id` (cross-tenant/cross-user action risk), request body for e.g. role changes.
- **Trust-boundary crossing:** this is the deepest privileged boundary in the system — a compromised admin session or a bypass here compromises every tenant simultaneously.
- **Bearer credentials:** admin's session cookie.
- **Replayable artifacts:** N/A (state-changing actions, not tokens).
- **Security decisions:** permission-name-per-route completeness (is every sensitive `/internal-admin/*` route actually gated, or are some reachable with only a valid session and no permission check — this is exactly the "internal admin actions reachable through customer tokens" item in instructions.md) — UNVERIFIED; separation between legacy `User.role==="ADMIN"` and new RBAC (audit §7) is directly relevant here — if the legacy check is still honored anywhere, it could be a bypass path for the newer permission system.
- **Persistence:** `AdminAuditLog`.
- **Audit events:** this domain is audit-logging's primary reason to exist; completeness of coverage UNVERIFIED.
- **Failure paths:** missing permission, target not found, target in different tenant than expected (N/A — admin is cross-tenant by design, so the "failure path" here is really "should this admin have been allowed to touch this tenant at all," which for internal admins is expected to be yes, making over-broad grants the risk rather than under-scoping).

### 3.16 Application Role and Permission Resolution

```mermaid
sequenceDiagram
    participant EU as Application end user
    participant DA as Developer App backend
    participant API as packages/server
    participant DB as Postgres

    EU->>DA: Authenticated request (access token)
    DA->>API: GET /oauth/effective-access (or similar, token-scoped to Application)
    API->>API: Verify access token, extract userId + applicationId (audience)
    API->>DB: Resolve ApplicationUserRole -> ApplicationRole -> ApplicationPermission, plus ApplicationGroup memberships
    API->>API: Merge/flatten effective permission set — algorithm and caching UNVERIFIED
    API->>DA: effective roles/permissions for this user in this Application
```

- **Attacker-controlled inputs:** the access token's claimed Application/audience (must not be swappable across Applications).
- **Trust-boundary crossing:** DevApp backend↔API.
- **Bearer credentials:** access token.
- **Replayable artifacts:** N/A for this read path (though the token itself is replayable if stolen, shared with other flows).
- **Security decisions:** whether role resolution is strictly scoped to the token's own Application (cross-Application role leakage would be a direct multi-tenancy failure) — UNVERIFIED; stale-cache behavior after a role change (instructions.md explicitly asks about stale permission caches) — UNVERIFIED, no caching layer for this was identified in Phase 1 exploration but Redis is used pervasively elsewhere so its absence here is not confirmed either way.
- **Persistence:** read-only for this flow; writes happen via the role/permission/group management routes (audit §7 domain 3).
- **Audit events:** role/permission change logging (not resolution reads) — UNVERIFIED.
- **Failure paths:** token for wrong Application, user removed from Application mid-session, revoked role not yet reflected.

---

## 4. Attacker Model

For each attacker: capabilities, targets, plausible attack paths (hypotheses, not confirmed exploits), existing mitigations observed in Phase 1, and unresolved risk. **No attack path here has been executed or proven — this is threat modeling, not a penetration test.**

### Unauthenticated internet attacker
- **Capabilities:** can reach all four public Next.js origins and every public `packages/server` route (`/oauth/*`, `/users/login`, `/users/signup/*`, `/users/forgot-password`, discovery/JWKS).
- **Targets:** account enumeration, credential stuffing, open-redirect via `redirect_uri`/consent redirect, signup abuse.
- **Attack paths:** brute-force login (mitigated by `auth` rate-limit tier, 10/60s — bypass via distributed IPs UNVERIFIED); probing `/users/forgot-password` for enumeration (response-uniformity UNVERIFIED); malformed OAuth requests probing error-message leakage.
- **Mitigations observed:** Redis-backed rate limiting exists (`rate-limiter-flexible`), `zod` validation present.
- **Unresolved risk:** rate-limit fail-open/fail-closed behavior during Redis outage UNVERIFIED; whether limits are IP-only (bypassable via forwarded-header spoofing) UNVERIFIED.

### Malicious registered user
- **Capabilities:** valid AuthCore account, can authenticate normally.
- **Targets:** other users' data via IDOR, other workspaces/Applications, privilege escalation to admin.
- **Attack paths:** manipulating `:id` params on session/passkey/application routes if ownership checks are missing (explicit instructions.md concern, e.g. `DELETE /sessions/:sessionToken`); attempting to become a workspace member without invitation.
- **Mitigations observed:** `requireWorkspace`/`requireApplication`/`requireClient` middleware exists.
- **Unresolved risk:** whether service-layer/repository queries consistently apply tenant predicates beyond the middleware layer — flagged as the central open question of Phase 7.

### Malicious OAuth client / compromised developer application
- **Capabilities:** registered `client_id`, possibly a leaked `client_secret`.
- **Targets:** obtain tokens for users who never consented, exceed granted scopes, impersonate another client.
- **Attack paths:** parameter pollution on `/oauth/authorize`; requesting scopes beyond consent; reusing another client's authorization code (should fail on binding check per §3.2 if `redirect_uri`/client binding is enforced — UNVERIFIED).
- **Mitigations observed:** PKCE fields, `redirectUri` presumably stored per client.
- **Unresolved risk:** redirect_uri matching strictness (exact vs. loose) is entirely UNVERIFIED and is one of the highest-value items for Phase 3.

### Compromised developer application (backend/API key)
- **Capabilities:** valid API key or refresh token for that Application.
- **Targets:** that Application's end users' data; lateral movement to other Applications if scoping is weak.
- **Attack paths:** using an API key issued for Application A against Application B's endpoints if `ApiKey` scoping isn't enforced server-side.
- **Mitigations observed:** `ApiKey` is nested under `/clients/:id/api-keys`, implying per-client scoping intent.
- **Unresolved risk:** enforcement depth at the actual authorization-check site, not just the route path shape.

### Compromised browser (end user)
- **Capabilities:** XSS or malware in the end user's browser session.
- **Targets:** session cookie theft, passkey ceremony hijack (cannot extract private key material, but can trigger unwanted ceremonies while session is live), CSRF if protections are weak.
- **Attack paths:** XSS via unescaped Application branding on the consent screen (explicit instructions.md concern); cookie theft if `HttpOnly`/`Secure`/`SameSite` are misconfigured (UNVERIFIED — not yet cited).
- **Mitigations observed:** `helmet` is present (specific CSP configuration UNVERIFIED).
- **Unresolved risk:** CSP strictness, cookie flag configuration per app.

### Stolen access token
- **Capabilities:** bearer possession of a valid, unexpired access token.
- **Targets:** any resource that token's scope/audience allows.
- **Attack paths:** direct API calls until expiry or revocation; no sender-constraining (DPoP/mTLS) observed, consistent with instructions.md treating those as future controls.
- **Mitigations observed:** short-lived-by-design token model (exact TTL UNVERIFIED); `TokenBlacklist` model exists for revocation.
- **Unresolved risk:** whether the blacklist is checked on every verification path or only some; propagation delay of revocation across any caching.

### Stolen refresh token
- **Capabilities:** bearer possession of a valid refresh token.
- **Targets:** indefinite token issuance until family is revoked or absolute lifetime hit.
- **Attack paths:** using the token before the legitimate holder does, racing rotation.
- **Mitigations observed:** `family` field suggests reuse-detection is architecturally intended.
- **Unresolved risk:** this is the single most consequential UNVERIFIED item in the whole model — see §3.3.

### Stolen authorization code
- **Capabilities:** possession of a leaked code (referrer leakage, log exposure, network interception without PKCE).
- **Targets:** one-time token issuance for the victim's session.
- **Mitigations observed:** PKCE fields present, code hashing, `used` flag.
- **Unresolved risk:** whether PKCE is *required* (not just supported) for public clients, and whether code-consumption is atomic under concurrent exchange attempts.

### Malicious workspace member
- **Capabilities:** legitimate access to one workspace's Applications.
- **Targets:** escalate within the workspace, or use workspace-scoped credentials against other workspaces.
- **Attack paths:** UNVERIFIED whether multi-member workspaces with distinct roles even exist as a shipped feature (see audit §7, domain 2 — this attacker may currently be largely theoretical if workspaces are single-owner).
- **Unresolved risk:** resolving whether this domain is implemented is itself the first step.

### Compromised API key
- Covered under "compromised developer application" above; same evidence base.

### Malicious upstream identity provider response
- **Capabilities:** control over Google/GitHub account or a per-Application BYO provider's responses (the latter is developer-controlled, raising the stakes if a developer's own OAuth app is compromised).
- **Targets:** account takeover via forged/attacker-controlled email claims, account linking.
- **Attack paths:** unverified-email auto-linking (see §3.5) is the primary hypothesis.
- **Unresolved risk:** this is a named, specific concern in instructions.md Part 4 and is entirely UNVERIFIED from Phase 1 evidence.

### Database read attacker
- **Capabilities:** read-only access to Postgres (backup leak, misconfigured access, SQLi if any exists — SQLi presence UNVERIFIED, ORM used throughout reduces but doesn't eliminate risk pending raw-query review).
- **Targets:** every hashed secret becomes an offline cracking target; encrypted fields (signing keys, TOTP secrets, provider secrets) depend entirely on `KEY_ENCRYPTION_KEY` staying outside the database.
- **Unresolved risk:** whether the encryption key is ever colocated with the data it protects (e.g. same host/backup) is an operational question outside repo scope.

### Database write attacker
- **Capabilities:** can insert/modify rows.
- **Targets:** insert a session/token row directly, bypassing all issuance logic and hashing on the read side would still require knowing the plaintext-to-verify relationship, but a write attacker with app-level access could set `mfaEnabled=false`, `role='ADMIN'`, etc.
- **Unresolved risk:** this attacker bypasses almost every application-layer control by definition; the only mitigations are database access control and detection (audit logging), both outside pure code review.

### Redis compromise
- **Capabilities:** read/write to rate-limit counters, OAuth flow state, passkey/security-step challenges, token blacklist.
- **Targets:** bypass rate limits, forge or hijack in-flight OAuth transactions, remove entries from the token blacklist to un-revoke a token.
- **Unresolved risk:** whether Redis compromise alone (without DB access) is sufficient to complete an in-flight authorization/consent transaction as a different user is UNVERIFIED and worth a dedicated trace in Phase 3/5.

### Signing-key compromise
- Covered in §1 (asset ranking) and §3.12. Platform-wide token forgery if the compromised key is shared across Applications rather than per-client — whether keys are per-`OAuthClient` or shared is suggested (per-client keys route `/clients/:id/keys`) but blast radius still depends on how many Applications/clients share a key in practice — UNVERIFIED.

### Encryption-key compromise
- `KEY_ENCRYPTION_KEY`/`PROVIDER_CREDENTIALS_ENCRYPTION_KEY` are plain env vars with no KMS/HSM observed — compromise (e.g. via env leakage, `.env` file exposure per audit §3's operational note) immediately decrypts every TOTP secret and BYO provider secret with no additional barrier.

### Malicious internal administrator
- **Capabilities:** full `/internal-admin/*` access per assigned permissions.
- **Targets:** any tenant, any user, cross-tenant data.
- **Mitigations observed:** `AdminAuditLog` exists specifically for this domain; permission-name granularity (per audit §7) suggests intent to limit blast radius per admin.
- **Unresolved risk:** whether any single permission (e.g. `authcore.admins.manage`) allows self-escalation to all other permissions; whether audit logs for this domain are tamper-evident/immutable (explicitly required by instructions.md, not yet assessed).

### CI/CD compromise
- **Not applicable in current form** — no `.github/workflows/` or other CI/CD configuration exists in the repository. This attacker category cannot be assessed until deployment tooling is identified; flagged as UNVERIFIED/NOT_APPLICABLE pending Phase 12 evidence of how deployment actually happens.

### Dependency/supply-chain compromise
- **Targets:** `speakeasy` (TOTP) is unmaintained; a compromised or vulnerable version affects MFA integrity platform-wide. `jsonwebtoken`/`jose` dual-library usage widens the supply-chain surface for JWT handling specifically.
- **Unresolved risk:** no automated dependency scanning/SAST configuration was found (consistent with no CI/CD existing at all).

### Cross-tenant attacker
- The unifying concern behind §7's "areas requiring deeper review" — a user or developer of one workspace/Application attempting to read/write another's data. This is the single most important category for Phase 7 given the explicit warning in instructions.md against assuming `findUnique({ where: { id } })`-style patterns are safe.

### Race-condition attacker
- **Targets:** concurrent authorization-code exchange (§3.1), concurrent refresh-token rotation (§3.3), concurrent session revocation. All three have atomicity marked UNVERIFIED in this document.

### Denial-of-service attacker
- **Targets:** expensive-hash endpoints (login triggers bcrypt), account lockout used as a DoS lever against a specific victim, webhook retry amplification (§3.14), JWKS `kid` flooding.
- **Mitigations observed:** tiered rate limiting exists.
- **Unresolved risk:** fail-open vs. fail-closed during Redis outage is the load-bearing unknown here.

### Attacker with access to logs or traces
- **Targets:** `AuditLog`/`AdminAuditLog` `metadata` fields, application logs.
- **Unresolved risk:** whether secrets (tokens, codes, passwords) are ever logged is UNVERIFIED across every flow in §3 — this is a cross-cutting concern for every later phase, not just Part 10.

---

## 5. Preliminary Attack Paths (hypotheses for later verification)

These are **not findings**. Each names the flow, the hypothesis, and what evidence would confirm or refute it — this is the handoff list into Phase 3+.

1. **Refresh-token replay without family-wide containment** (§3.3) — if reuse of a rotated-out refresh token does not revoke the whole `family`, a stolen refresh token and the legitimate user's next refresh could both succeed, or worse, only the attacker's does. *Verify in:* `token.service.ts` refresh-rotation implementation.
2. **Redirect URI matching looseness** (§3.1, §4 malicious-client) — matching strictness is completely unverified; prefix/substring matching would allow open redirect and code theft. *Verify in:* wherever `redirect_uri` is compared, likely `oauth/validators` or `authorize.controller.ts`.
3. **Unverified-email social-login auto-linking → account takeover** (§3.5) — attacker creates an upstream account with a victim's email (if the provider allows unverified emails) and gets auto-linked to the victim's existing AuthCore account. *Verify in:* `google-auth.service.ts`/`github-auth.service.ts`/`federated-identity.service.ts` linking logic.
4. **Legacy `User.role === "ADMIN"` check as an admin-RBAC bypass** (§7, §3.15) — if any internal-admin route still honors the legacy flag in addition to `requirePermission`, a user with just that flag set (and no formal `AdminRole`) could reach admin routes, or the two systems could disagree in exploitable ways. *Verify in:* every route mounted under `/internal-admin`, checking which middleware combination actually gates it.
5. **Consent-flow open redirect via `res.data.redirect`** (§3.9) — the hosted UI trusts a server-supplied redirect target and calls `router.push` on it; if that target isn't itself re-validated against the registered `redirect_uri` server-side before being handed to the client, a manipulated response (e.g. via a compromised intermediate step) could redirect to an attacker origin with a valid code attached. *Verify in:* `oauth/controllers` consent-completion handler.
6. **TOTP secret / webhook secret at-rest plaintext exposure** (asset inventory) — both fields lack clear encryption evidence unlike `SigningKey.privateKey` which has an explicit `encryptionIv` companion field. *Verify in:* `encryption.service.ts` call sites — grep for every model field it actually touches.
7. **Tenant-scoping bypass via ID-only Prisma queries** (§7 cross-tenant attacker) — the instructions explicitly warn about this pattern; needs a systematic route-by-route sweep, not spot-checking.
8. **Webhook URL SSRF** (§3.14) — developer-supplied delivery URLs reaching internal network resources (Redis, Postgres, cloud metadata endpoints) if no allowlist/deny-list is applied before the outbound request.
9. **Redis-only OAuth transaction state manipulation** (§4 Redis compromise) — if authorization/consent transaction state lives only in Redis without a Postgres cross-check, an attacker with Redis access could complete another user's in-flight OAuth transaction.
10. **`packages/server/.env` secret exposure** (audit §3 operational note) — confirmed via `git check-ignore -v` and `git log --all --diff-filter=A` that this file is gitignored and has never been committed to this repository's history. Downgraded from an open risk to a closed item for the *repository* itself; still an operational question for wherever the actual deployed secrets live (secret manager vs. plain env vars on the host) which is outside repo scope.

## 6. Unresolved Architectural Questions

Carried forward from `SECURITY-AUDIT.md` §8, restated as open questions to close before deeper-phase findings can be trusted:

1. ~~Is `packages/server/.env` committed to git?~~ Resolved in Phase 1: no, gitignored and never committed. Where do production secrets actually live (env vars on host, secret manager, KMS)? — still open, outside repo scope.
2. Which store — Postgres, Redis, or both — is authoritative for in-flight OAuth authorization/consent transactions, and are they kept consistent?
3. Does refresh-token reuse revoke the entire token family, or only the reused token?
4. What is the exact `redirect_uri` matching algorithm?
5. Does social-login account linking require a verified email claim from the upstream provider?
6. Does the legacy `User.role === "ADMIN"` check still gate any route, and if so, which ones relative to the newer `AdminRole`/`AdminPermission` system?
7. Are `TOTP secrets` and `webhook secrets` encrypted at rest, and with what key/algorithm?
8. Does multi-member workspace collaboration (domain 2 of the authorization-domain model) actually exist as shipped functionality, or is each workspace effectively single-owner today?
9. Is `iron-session` actually used anywhere, or is it a vestigial dependency?
10. What is AuthCore's actual production deployment topology (hosting, network boundaries, managed vs. self-hosted Postgres/Redis)? Nothing beyond local `docker-compose.yml` is verifiable from the repository.
11. Is there SSRF protection on webhook delivery URLs and on per-Application federated-provider issuer/discovery URLs?
12. Are secrets (tokens, codes, passwords, keys) ever written to logs or `AuditLog.metadata`?
