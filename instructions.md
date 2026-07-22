# AuthCore Security Refactor — Phase 1: Application-Scoped MFA and Passkeys

You are working inside the AuthCore monorepo.

Your task is to inspect the entire codebase and refactor the MFA and passkey ownership model so that MFA enrolments, passkey credentials, recovery methods, policies, challenges, and related security state are isolated by AuthCore Application.

Do not assume the current implementation matches the intended design. Trace the actual implementation from the database schema through backend services, API routes, middleware, hosted authentication pages, accounts portal, developer console, SDKs, tests, and documentation before making changes.

## Product model

AuthCore has the following hierarchy:

```text
Developer
└── Workspace
    └── Application
        ├── Users
        ├── MFA enrolments
        ├── Passkeys
        ├── Sessions
        ├── OAuth clients
        └── Security policies
```

The AuthCore `Application` is the end-user identity and security isolation boundary.

A person may use the same email address in multiple Applications, but those identities and their security credentials must remain independent.

Example:

```text
Application A
└── alice@example.com
    ├── TOTP enabled
    ├── 2 passkeys
    └── recovery codes

Application B
└── alice@example.com
    ├── no TOTP
    ├── no passkeys
    └── separate sessions
```

Enabling, disabling, resetting, enrolling, challenging, or deleting MFA or passkeys in Application A must never affect Application B.

## Current problem

The current implementation appears to treat MFA and passkeys as account-wide credentials.

The developer console currently includes language indicating that an existing enrolment:

> “isn't caused by this app”

This implies that enrolments may currently belong to a globally shared user account rather than an Application-scoped user identity.

That behaviour must be removed.

## Primary objective

Refactor AuthCore so that all MFA and passkey state belongs to an Application-scoped end user.

The effective ownership chain must be:

```text
Application
└── User
    ├── MFA enrolments
    ├── Passkey credentials
    ├── Recovery codes
    ├── MFA challenges
    └── security-related sessions and audit events
```

The developer configures Application-level authentication policy.

The end user owns enrolments inside that Application.

These are different concepts and must remain separate.

---

# Phase A — Inspect and document the existing implementation

Before editing code, inspect the entire repository.

Find every model, route, service, controller, middleware, component, helper, SDK method, test, migration, queue job, audit event, and documentation reference related to:

* MFA
* TOTP
* OTP
* authenticator apps
* recovery codes
* backup codes
* passkeys
* WebAuthn
* credentials
* authenticators
* authentication challenges
* step-up authentication
* security factors
* MFA policy
* passkey policy
* user security settings
* account-wide security settings
* Application security settings

Trace each important flow end to end:

```text
Frontend
→ API request
→ Route
→ Middleware
→ Controller
→ Service
→ Database
→ Service response
→ Controller response
→ Frontend
```

At minimum, trace:

1. TOTP enrolment
2. TOTP verification
3. TOTP challenge during login
4. TOTP removal or reset
5. Recovery-code generation
6. Recovery-code consumption
7. Passkey registration
8. Passkey authentication
9. Passkey deletion
10. Application MFA-policy updates
11. Application passkey-policy updates
12. Developer viewing a user’s enrolled factors
13. Developer resetting a user’s factors
14. End-user viewing security methods
15. End-user accessing multiple Applications
16. Audit-log generation for all related actions

Create a temporary implementation analysis section in your working notes containing:

* current ownership model;
* affected database tables;
* affected uniqueness constraints;
* affected APIs;
* affected frontend pages;
* affected SDKs;
* security vulnerabilities or cross-Application leakage risks;
* migration risks;
* backward-compatibility risks.

Do not implement changes until this analysis is complete.

---

# Phase B — Define the target ownership model

Use the existing model names where possible. Do not rename major domain entities unnecessarily.

The required invariant is:

> Every MFA enrolment and passkey credential must be traceable to exactly one AuthCore Application.

Prefer ownership through an Application-scoped user:

```text
Application
└── User
    └── MfaEnrollment / Passkey
```

If `User` is already guaranteed to belong to exactly one Application, the primary relationship may remain:

```text
MfaEnrollment.userId
Passkey.userId
```

However, all queries must verify the user belongs to the current Application.

Adding `applicationId` directly to security tables is acceptable when it materially improves:

* tenant-safe queries;
* database constraints;
* indexing;
* auditability;
* defence in depth;
* migration safety.

Do not duplicate `applicationId` blindly. Explain whether it is necessary.

## Required entities

Adapt these concepts to the existing schema rather than creating duplicates without need.

### Application security policy

```text
ApplicationSecurityPolicy
- applicationId
- mfaPolicy
- allowedMfaMethods
- passkeyPolicy
- passwordLoginEnabled
- recoveryCodesEnabled
- updatedAt
```

Suggested MFA policy values:

```text
DISABLED
OPTIONAL
REQUIRED
ADAPTIVE
```

Suggested passkey policy values:

```text
DISABLED
ALLOWED
PREFERRED
REQUIRED
```

Use existing enums where suitable.

### MFA enrolment

An MFA enrolment must belong to one Application-scoped user.

Possible fields:

```text
MfaEnrollment
- id
- userId
- applicationId, if justified
- type
- encryptedSecret
- status
- verifiedAt
- lastUsedAt
- createdAt
- disabledAt
```

Do not store TOTP secrets in plaintext.

### Passkey credential

A passkey must belong to one Application-scoped user.

Possible fields:

```text
PasskeyCredential
- id
- userId
- applicationId, if justified
- credentialId
- publicKey
- signCount
- transports
- aaguid
- deviceType
- backedUp
- createdAt
- lastUsedAt
- revokedAt
```

Preserve standards-compliant WebAuthn behaviour.

### Recovery codes

Recovery codes must be Application-scoped through the owning user or explicit Application relationship.

They must:

* be generated using a cryptographically secure random generator;
* be stored as hashes rather than plaintext;
* be single-use;
* be invalidated when regenerated;
* never be exposed again after initial generation;
* not be usable across Applications.

### Challenges

MFA and WebAuthn challenges must be bound to:

* Application;
* user, when known;
* authentication transaction or session;
* purpose;
* expiration;
* one-time use.

A challenge generated for Application A must not be accepted by Application B.

---

# Phase C — Database and migration changes

Inspect the current Prisma schema, migrations, seeds, fixtures, and database access patterns.

Implement the required schema changes.

## Database invariants

Enforce as many isolation guarantees as reasonably possible at the database layer.

Examples:

```text
User.applicationId must match MfaEnrollment.applicationId
User.applicationId must match PasskeyCredential.applicationId
User.applicationId must match RecoveryCode.applicationId
```

If the database cannot enforce cross-table ownership directly, enforce it through:

* composite foreign keys;
* composite unique constraints;
* service-layer validation;
* repository helpers;
* transaction boundaries;
* tenant-scoped query utilities.

Consider constraints such as:

```text
unique(applicationId, email)
unique(applicationId, credentialId)
unique(userId, credentialId)
```

Select the correct constraints based on the existing product model and WebAuthn requirements.

Do not make credential IDs globally reusable when the WebAuthn implementation requires uniqueness.

## Migration strategy

Do not silently assign existing global credentials to arbitrary Applications.

First inspect whether current users can belong to:

* one Application only;
* multiple Applications;
* a global account plus Application memberships;
* multiple OAuth clients within one Application.

Then implement the safest migration strategy.

Possible migration cases:

### Existing credential maps to one Application

Migrate it directly to that Application.

### Existing credential maps to multiple Applications

Do not duplicate sensitive credentials automatically unless there is a deliberate, documented security reason.

Prefer one of these approaches:

1. mark the affected Application identities as requiring re-enrolment;
2. preserve the credential only in a designated original Application;
3. create a temporary legacy state that cannot be used until revalidated.

Choose the safest approach based on the actual schema.

Any ambiguous records must be surfaced in a migration report or log.

The migration must be:

* deterministic;
* repeatable where possible;
* transaction-safe;
* protected against partial completion;
* documented;
* covered by tests.

---

# Phase D — Backend authorization and tenant isolation

Every MFA and passkey endpoint must derive Application ownership from trusted authenticated context.

Never trust a caller-supplied `applicationId` without verifying access.

For developer-management APIs:

```text
Authenticated console member
→ resolve selected Application
→ verify workspace membership
→ verify Application permission
→ query only users and credentials belonging to that Application
```

For end-user authentication APIs:

```text
OAuth client / authorization request
→ resolve OAuth client
→ derive owning Application
→ resolve Application-scoped user
→ load only that Application’s policy and credentials
```

## Required checks

For every operation:

* verify the user belongs to the Application;
* verify the factor belongs to that same user and Application;
* verify the session or challenge belongs to the same Application;
* reject mismatched resources;
* avoid resource-existence leakage across Applications;
* use generic `404` or equivalent responses where appropriate;
* produce a security audit event for denied cross-Application access.

A request authenticated for Application A must never be able to enumerate, read, modify, challenge, reset, or delete credentials from Application B.

## Query safety

Avoid unsafe patterns such as:

```ts
findUnique({ where: { id: factorId } })
```

followed by application checks later.

Prefer tenant-constrained queries such as:

```ts
findFirst({
  where: {
    id: factorId,
    userId,
    applicationId,
  },
})
```

or equivalent ownership-safe repository methods.

Create reusable tenant-safe data-access helpers where this reduces repeated mistakes.

---

# Phase E — Authentication behaviour

## MFA policy

The Application controls whether MFA is:

* unavailable;
* optional;
* required;
* adaptive.

The user controls their enrolment through an AuthCore-hosted secure flow.

A developer may:

* enable or disable the availability of MFA;
* require MFA;
* select allowed factors;
* view adoption statistics;
* initiate a secure factor-reset workflow where authorised.

A developer must not:

* directly set a user’s TOTP secret;
* directly create a passkey;
* retrieve private credential material;
* retrieve recovery-code plaintext;
* copy credentials between Applications.

## Passkey policy

Passkeys must use the correct Application-specific WebAuthn context.

Inspect and correctly configure:

* relying-party ID;
* relying-party name;
* expected origin;
* allowed origins;
* challenge;
* user handle;
* credential ownership;
* sign counter;
* user-verification requirements;
* discoverable-credential behaviour.

Do not allow a passkey registration ceremony initiated for Application A to complete under Application B.

Where AuthCore uses a shared hosted authentication domain, ensure the protocol still cryptographically and logically binds the credential to the intended Application identity.

Document the selected RP-ID strategy.

## Login flow

During authentication:

1. resolve the OAuth client;
2. derive its owning Application;
3. resolve the Application-scoped user;
4. load that Application’s security policy;
5. load only that user’s factors for the Application;
6. challenge according to the policy;
7. bind the successful factor to the transaction;
8. issue tokens containing the appropriate authentication-method and assurance claims.

Where supported, include standards-aligned claims such as:

```json
{
  "amr": ["pwd", "otp"],
  "acr": "urn:authcore:aal2",
  "auth_time": 1234567890
}
```

Do not add claims unless they are correctly validated and consistently implemented.

---

# Phase F — Console changes

Update the Application-level `MFA & Passkeys` page.

Remove all language implying that credentials are account-wide or unrelated to the selected Application.

Replace the current concept with:

> MFA and passkey policies configured here apply only to users of this Application. User enrolments are created through secure AuthCore enrolment flows and are isolated from other Applications.

The page should clearly separate:

## Application policy

* MFA enabled status;
* MFA policy;
* allowed MFA methods;
* passkey enabled status;
* passkey policy;
* recovery-code policy;
* relevant security warnings.

## Adoption metrics

* users eligible for MFA;
* users with verified MFA;
* users with one or more passkeys;
* users requiring enrolment;
* failed or incomplete enrolments where appropriate.

All statistics must be scoped to the selected Application.

## User detail

Update the user-detail page to show Application-scoped factors:

```text
Security methods
- TOTP authenticator
- Passkeys
- Recovery codes
- Last MFA verification
- Assurance level
```

Provide safe actions only where authorised:

* require re-enrolment;
* revoke a passkey;
* reset MFA factors;
* regenerate recovery codes through an end-user-controlled flow;
* revoke related sessions if required.

Destructive actions must require confirmation and create audit events.

Do not expose:

* TOTP secrets;
* private keys;
* recovery-code plaintext after creation;
* raw WebAuthn private material.

---

# Phase G — Accounts portal and hosted pages

Inspect the end-user accounts portal and hosted authentication pages.

Ensure they resolve the active Application context explicitly.

The user must always understand which Application they are managing security for.

Display Application branding or name during:

* MFA enrolment;
* passkey creation;
* passkey deletion;
* recovery-code generation;
* factor reset;
* MFA challenges.

Do not show a misleading global “AuthCore account security” screen when the credentials are Application-scoped.

If an end user accesses the accounts portal without an Application context, implement a safe Application-selection flow or a scoped URL.

Do not accidentally merge factors from multiple Applications into one list.

---

# Phase H — SDK and API changes

Inspect all AuthCore SDKs and public APIs for methods such as:

```text
enableMfa
disableMfa
resetMfa
listPasskeys
deletePasskey
beginPasskeyRegistration
verifyPasskeyRegistration
beginMfaEnrollment
verifyMfaEnrollment
```

Update them so Application context is unambiguous.

Prefer deriving Application context from:

* an Application-scoped server SDK client;
* OAuth client credentials;
* an Application API key;
* an authenticated Application session.

Avoid accepting an arbitrary `applicationId` on every method when the SDK instance should already be scoped.

Example:

```ts
const authcore = new AuthCore({
  apiKey: process.env.AUTHCORE_API_KEY,
});
```

The API key should resolve to one Application internally.

Then:

```ts
await authcore.users.resetMfa(userId);
```

must only affect a user in that API key’s Application.

If cross-Application administration is required for privileged workspace tooling, expose it through a separate explicitly privileged API rather than weakening normal Application isolation.

Preserve backward compatibility only where it does not retain unsafe global behaviour.

Where breaking changes are necessary:

* document them;
* provide migration guidance;
* mark deprecated methods;
* update examples;
* update generated types.

---

# Phase I — Audit logging

Add or update audit events for:

* MFA policy enabled;
* MFA policy disabled;
* MFA policy changed;
* MFA enrolment started;
* MFA enrolment completed;
* MFA enrolment failed;
* MFA factor removed;
* MFA factors reset;
* recovery codes generated;
* recovery code consumed;
* passkey registration started;
* passkey registered;
* passkey registration failed;
* passkey used;
* passkey removed;
* passkey reset;
* cross-Application access denied.

Each event must include:

```text
workspaceId
applicationId
userId, where relevant
actor type
actor ID
OAuth client ID, where relevant
session or transaction ID, where relevant
factor type
result
IP
user agent
timestamp
safe metadata
```

Never log:

* TOTP secrets;
* recovery-code plaintext;
* WebAuthn private material;
* full sensitive challenge values;
* raw access or refresh tokens.

---

# Phase J — Tests

Add comprehensive automated tests.

## Database and model tests

Verify:

* the same email may exist independently in different Applications;
* MFA enrolments belong to the correct Application-scoped user;
* passkeys belong to the correct Application-scoped user;
* recovery codes cannot cross Applications;
* uniqueness constraints behave correctly;
* migration logic handles existing data safely.

## API isolation tests

Create at least two Applications:

```text
Application A
Application B
```

Create users with the same email in both.

Verify:

* enrolling TOTP in A does not affect B;
* enabling required MFA in A does not require MFA in B;
* passkeys created in A are not listed in B;
* a factor ID from A cannot be read or deleted through B;
* a challenge from A cannot be completed through B;
* recovery codes from A fail in B;
* resetting MFA in A leaves B unchanged;
* deleting Application A does not delete B’s credentials;
* API keys from A cannot manage B;
* console members without access cannot inspect either Application;
* audit logs are Application-scoped.

## Authentication tests

Verify:

* MFA policy is derived from the OAuth client’s owning Application;
* optional, required, disabled, and adaptive policies behave correctly;
* passkey RP-ID and origin validation are correct;
* expired and replayed challenges fail;
* challenges are single-use;
* authentication assurance claims reflect the actual methods used.

## Frontend tests

Verify:

* Application A statistics do not include Application B;
* the UI clearly identifies the selected Application;
* account-wide credential wording is removed;
* destructive actions require confirmation;
* loading and empty states remain correct;
* unauthorised resources do not appear briefly before redirect or rejection.

Do not weaken tests merely to make the implementation pass.

---

# Phase K — Documentation

Update internal and public documentation to state:

```text
Workspace = developer ownership and administration boundary
Application = end-user identity and security isolation boundary
OAuth Client = technical client operating inside an Application
```

Document that:

* users are Application-scoped;
* MFA enrolments are Application-scoped;
* passkeys are Application-scoped;
* policies are Application-scoped;
* sessions are Application-scoped;
* one Application cannot mutate credentials belonging to another;
* identical email addresses across Applications do not imply shared credentials.

Remove any documentation describing MFA or passkeys as universal AuthCore account credentials unless a separate, explicitly designed global AuthCore-account authentication system exists.

---

# Security requirements

The final implementation must satisfy these invariants:

1. Application A cannot access Application B’s factors.
2. Application A cannot alter Application B’s factors.
3. Application A cannot challenge Application B’s factors.
4. Application A cannot use Application B’s recovery codes.
5. Application A cannot include Application B’s enrolments in analytics.
6. An OAuth client can only use the security policy of its owning Application.
7. Application identity is derived from trusted context.
8. Sensitive credential material is never exposed or logged.
9. Existing ambiguous global credentials are not silently assigned or duplicated.
10. All important actions are auditable.

Use constant-time comparison where secret comparison is required.

Use cryptographically secure randomness.

Use transactions for multi-step factor enrolment, reset, and migration operations.

Follow the current project’s established architectural patterns unless those patterns are the source of the isolation defect.

---

# Implementation process

Work in this order:

1. Inspect the repository.
2. Produce a concise current-state findings report.
3. Identify affected files and database models.
4. Define the target ownership model.
5. Define the migration strategy.
6. Implement schema and migrations.
7. Implement tenant-safe backend queries and authorization.
8. Update authentication flows.
9. Update console and accounts interfaces.
10. Update SDKs and API contracts.
11. Add tests.
12. Update documentation.
13. Run formatting, linting, type checking, tests, and build commands.
14. Review the final diff for cross-Application leakage.

Do not stop after modifying the Prisma schema.

Do not leave the frontend and backend using contradictory ownership models.

Do not preserve unsafe account-wide behaviour solely for backward compatibility.

Do not perform unrelated refactors.

---

# Required final report

After implementation, provide a detailed report containing:

## Existing implementation

* how ownership worked before;
* why it was unsafe or inconsistent;
* affected flows.

## Changes made

* database changes;
* migration behaviour;
* backend authorization changes;
* frontend changes;
* SDK changes;
* audit-log changes;
* documentation changes.

## Files changed

Group by:

```text
Database
Backend
Console
Accounts / hosted authentication
SDKs
Tests
Documentation
```

## Isolation guarantees

Explain exactly how the implementation now prevents cross-Application access.

## Migration outcome

Include:

* number or types of records migrated;
* handling of ambiguous global credentials;
* re-enrolment requirements;
* rollback considerations.

## Verification

Provide the exact commands run and their results:

```text
format
lint
typecheck
unit tests
integration tests
end-to-end tests
build
migration validation
```

## Remaining risks

List any unresolved security, compatibility, or migration risks honestly.

Do not claim the task is complete if relevant tests fail or any interface still treats credentials as account-wide.
