You are acting as the principal product security engineer and identity-protocol security architect for AuthCore.

AuthCore must no longer be assessed as a student or portfolio project. Treat it as an internet-facing, multi-tenant Identity Provider and Authentication-as-a-Service platform intended to protect real customer applications and user identities.

Your task is to perform a comprehensive, evidence-based security assessment of the entire AuthCore monorepo and produce a detailed security checklist, findings report, threat model, and prioritized hardening roadmap.

This phase is an audit and verification exercise.

Do not immediately rewrite large parts of the system.

Do not assume a control is implemented merely because:

* a model or configuration field exists;
* a route has middleware attached;
* a function has a security-related name;
* a README claims support;
* an algorithm such as AES, RSA, bcrypt, Argon2, PKCE, or WebAuthn appears somewhere;
* the UI exposes a toggle;
* an audit event enum exists;
* a test mocks a successful response.

A security control counts as implemented only when you can trace and verify its complete enforcement path.

For every claimed security feature, locate and document:

1. Entry point
2. Input validation
3. Authentication requirement
4. Authorization decision
5. Tenant/Application/OAuth Client scoping
6. Service-layer enforcement
7. Persistence behavior
8. Cryptographic operation, if applicable
9. Replay protection
10. Failure behavior
11. Logging and audit behavior
12. Rate limiting or abuse protection
13. Tests proving success and failure cases
14. Operational assumptions
15. Remaining bypasses or weaknesses

The final result must distinguish clearly between:

* Implemented and verified
* Implemented but weak
* Partially implemented
* UI/configuration only
* Declared but not enforced
* Missing
* Not applicable
* Unable to verify

## Standards and security baselines

Assess AuthCore against the intent and relevant requirements of:

* OAuth 2.0 Security Best Current Practice, RFC 9700
* OAuth 2.0 Authorization Framework and Bearer Token Usage
* OAuth 2.0 for Browser-Based Applications where applicable
* OAuth 2.0 for Native Applications, RFC 8252
* Proof Key for Code Exchange, RFC 7636
* OAuth 2.0 Token Revocation, RFC 7009
* OAuth 2.0 Token Introspection, RFC 7662, if supported
* OAuth 2.0 Authorization Server Metadata, RFC 8414
* OAuth 2.0 Protected Resource Metadata, RFC 9728, where applicable
* OpenID Connect Core
* OpenID Connect Discovery
* OpenID Connect Session Management and logout specifications where supported
* JWT Best Current Practices, RFC 8725
* JSON Web Key and JSON Web Signature standards
* WebAuthn and FIDO2 security requirements
* NIST SP 800-63B-4 authentication and authenticator-management guidance
* OWASP ASVS 5 Level 3 where relevant to an identity provider
* OWASP Authentication, Session Management, Cryptographic Storage, Forgot Password, OAuth, and WebAuthn guidance
* FAPI 2.0 Security Profile and its attacker model as a high-assurance reference

AuthCore does not need to claim FAPI compliance unless it actually implements and passes the required profile.

Use FAPI as a high-security comparison baseline, not as a marketing label.

Do not claim compliance or certification with any standard based solely on code review.

## Repository scope

Inspect the complete monorepo, including:

* OAuth/hosted authentication application
* Accounts application
* Developer Console
* Central server/API
* Server SDK
* Browser or redirect SDK
* React SDK if present
* Shared packages
* Prisma schema and migrations
* Redis usage
* background jobs
* email flows
* deployment configuration
* CI/CD configuration
* tests
* documentation
* environment-specific configuration
* logging and monitoring integration
* rate-limiting infrastructure
* cryptographic utility modules
* authentication and authorization middleware

Do not limit the review to files with names such as `security`, `auth`, `oauth`, or `crypto`.

Trace dependencies and call paths across packages.

## Required output files

Create a dedicated security audit directory, following the repository’s documentation conventions where possible.

Produce at least:

```text
docs/security/
├── SECURITY-AUDIT.md
├── SECURITY-CONTROL-MATRIX.md
├── THREAT-MODEL.md
├── OAUTH-OIDC-SECURITY-REVIEW.md
├── CRYPTOGRAPHY-KEY-MANAGEMENT-REVIEW.md
├── AUTHENTICATION-SESSION-REVIEW.md
├── MULTI-TENANCY-AUTHORIZATION-REVIEW.md
├── INFRASTRUCTURE-OPERATIONS-REVIEW.md
├── SECURITY-TEST-PLAN.md
└── SECURITY-HARDENING-ROADMAP.md
```

Adjust filenames only if an established documentation structure already exists.

Do not overwrite existing security documentation without preserving useful content.

# Part 1: System and trust-boundary mapping

Before evaluating controls, map the system.

Document:

* all deployed applications and services;
* public and internal origins;
* trust relationships;
* network boundaries;
* databases and caches;
* external identity providers;
* email providers;
* signing-key storage;
* encryption-key storage;
* browser-to-hosted-authentication interactions;
* developer-application-to-AuthCore interactions;
* SDK-to-AuthCore interactions;
* service-to-service calls;
* admin access paths;
* CI/CD deployment paths;
* observability and secret-management systems;
* third-party dependencies with privileged access.

Create data-flow diagrams in Mermaid.

At minimum include:

1. Authorization Code with PKCE
2. Confidential-client token exchange
3. Refresh-token rotation
4. Password authentication
5. Google/social identity brokering
6. TOTP enrollment and verification
7. Passkey registration and authentication
8. Session creation and revocation
9. Signing-key creation, activation, publication, rotation, and retirement
10. Password reset and account recovery
11. Developer API-key authentication
12. Webhook signing and delivery
13. Internal administrator action
14. Application-user role and permission evaluation

For each flow identify:

* trust boundaries;
* bearer credentials;
* replayable artifacts;
* cryptographic keys;
* personally identifiable information;
* tenant identifiers;
* attacker-controlled inputs;
* security decisions;
* irreversible operations.

# Part 2: Attacker model

Develop a realistic attacker model.

Include at least:

* unauthenticated internet attacker;
* malicious registered end user;
* compromised end-user browser;
* malicious OAuth client;
* compromised developer application;
* malicious workspace member;
* compromised developer API key;
* compromised client secret;
* stolen access token;
* stolen refresh token;
* stolen authorization code;
* OAuth mix-up attacker;
* open-redirect attacker;
* malicious upstream identity provider response;
* compromised email account;
* SIM-swap or weak out-of-band authentication concern;
* malicious AuthCore support administrator;
* compromised AuthCore internal administrator;
* database read attacker;
* database write attacker;
* Redis compromise;
* source-code leakage;
* signing-key compromise;
* encryption-key compromise;
* CI/CD compromise;
* dependency or supply-chain compromise;
* server-side request forgery attacker;
* denial-of-service and credential-stuffing attacker;
* cross-tenant attacker;
* race-condition attacker;
* insider with production access;
* attacker able to view logs or traces;
* attacker controlling a webhook receiver;
* attacker exploiting stale JWTs during revocation.

For each attacker document:

* assumed capabilities;
* targeted assets;
* plausible attack paths;
* current mitigations;
* gaps;
* residual risk.

Use STRIDE where useful, but do not reduce the assessment to a generic STRIDE table.

# Part 3: OAuth 2.0 and OpenID Connect security checklist

Inspect every authorization and token flow.

## Authorization endpoint

Verify:

* exact redirect URI matching;
* no wildcard, prefix, substring, partial, or unsafe normalization matching;
* redirect URI parsing cannot be bypassed through encoding, fragments, userinfo syntax, path traversal, mixed casing, alternate ports, or Unicode hostname tricks;
* registered URI schemes are appropriately restricted;
* native-app loopback redirects follow appropriate rules;
* authorization requests require valid client identity;
* disabled Applications and OAuth Clients are rejected;
* response type and grant type are allowed for that client;
* public and confidential clients are handled differently;
* PKCE is required where appropriate;
* only `S256` is accepted unless there is a documented compatibility exception;
* `plain` PKCE is rejected;
* code challenge is bound to the authorization code;
* state is returned unchanged but is not falsely treated as server-side CSRF protection unless AuthCore maintains corresponding state;
* nonce is required and validated where appropriate for OIDC;
* issuer identification prevents authorization-server mix-up;
* request parameters cannot be overwritten through duplicated query/body parameters;
* parameter pollution is rejected deterministically;
* scopes are validated against the Application and OAuth Client;
* unknown scopes are rejected rather than silently elevated;
* `openid` requirements are enforced;
* consent is bound to the correct Application, user, scopes, and authorization transaction;
* authentication results cannot be swapped between transactions;
* account selection is bound to the active authorization session;
* MFA/passkey results are bound to the exact authorization session;
* authorization sessions expire;
* authorization sessions are single-use or transition safely;
* abandoned flows are cleaned up;
* denial and cancellation paths cannot issue codes;
* UI framing protections prevent clickjacking;
* login and consent CSRF protections are present;
* login initiation and callback endpoints resist CSRF and login CSRF;
* sensitive values are not placed in referrer-leaking locations;
* errors do not redirect to unvalidated destinations;
* error descriptions do not leak secrets or internal details.

## Authorization codes

Verify:

* codes are generated using a cryptographically secure random source;
* entropy is sufficient;
* only hashes are stored where practical;
* codes are short-lived;
* codes are single-use;
* code consumption is atomic;
* concurrent exchanges cannot both succeed;
* codes are bound to:

  * user;
  * Application;
  * OAuth Client;
  * redirect URI;
  * PKCE challenge;
  * scopes;
  * authorization session;
  * nonce where applicable;
  * authentication assurance context where applicable;
* replay attempts trigger security logging;
* failed exchanges do not consume or corrupt unrelated codes;
* database and Redis consistency cannot enable replay;
* clock-skew behavior is explicit and limited.

## Token endpoint

Verify:

* client authentication method is enforced according to client configuration;
* confidential clients cannot omit authentication;
* public clients are not incorrectly required to possess secrets;
* client secrets are verified with timing-safe behavior or appropriate password-hash verification;
* token endpoint authentication methods cannot be confused;
* duplicate credentials in Basic and request body are rejected;
* grant type is allowed;
* redirect URI matches the original authorization request;
* PKCE verifier is validated correctly;
* token requests are rate-limited without enabling trivial denial of service;
* malformed requests return standards-compatible errors;
* internal error details are not exposed;
* authorization codes are consumed transactionally;
* token issuance cannot occur after Application, client, user, or session disablement;
* token responses use appropriate cache-control headers;
* secrets and tokens are never logged.

## Access tokens

Verify:

* issuer is correct and stable;
* audience is explicit and validated;
* subject is correct;
* client identifier is included or otherwise safely bound;
* token lifetime is deliberately chosen;
* `iat`, `exp`, and optional `nbf` are validated;
* algorithms are allowlisted;
* `alg: none` is rejected;
* algorithm confusion is prevented;
* HMAC/asymmetric key confusion is prevented;
* `kid` is validated safely;
* arbitrary remote key URLs cannot be injected through JOSE headers;
* `jku`, `x5u`, and embedded JWK headers are rejected unless explicitly supported safely;
* claims cannot be overridden by custom claims;
* authorization claims are scoped to the correct Application;
* tokens do not leak unnecessary PII;
* token size is bounded;
* disabled keys are not used for signing;
* retired keys remain available only for the required verification period;
* stale tokens and revocation limitations are documented;
* bearer-token theft risks are explicitly handled;
* sender-constrained tokens such as DPoP or mTLS are assessed as future controls where appropriate.

## ID tokens

Verify:

* ID tokens are only issued for OIDC requests;
* issuer, audience, subject, nonce, authentication time, and authorized party are correct;
* multi-audience behavior validates `azp`;
* access-token and authorization-code hash claims are generated correctly when required;
* authentication context and method references accurately represent the completed authentication;
* ID tokens are not accepted as API access tokens;
* UserInfo claims and ID token claims are consistent;
* claims are minimized;
* no sensitive internal metadata is exposed.

## Refresh tokens

Verify:

* tokens contain sufficient entropy;
* only hashes are persisted where practical;
* refresh tokens are bound to user, Application, OAuth Client, session, scopes, and token family;
* rotation is enforced;
* old refresh tokens become unusable atomically;
* replay detection revokes or quarantines the token family;
* concurrent legitimate refresh behavior is deliberately handled;
* race conditions cannot produce multiple valid descendants;
* absolute lifetime exists;
* idle lifetime exists;
* logout and session revocation invalidate refresh capability;
* password reset, account compromise, user suspension, Application disablement, client disablement, and credential compromise trigger appropriate revocation;
* refresh tokens are not issued unless permitted;
* `offline_access` consent and policy are enforced where applicable;
* refresh tokens are not exposed to browser JavaScript when cookie/BFF architecture is intended;
* cookie-backed refresh handling uses secure cookie properties and CSRF protections.

## Discovery and JWKS

Verify:

* issuer metadata is internally consistent;
* endpoint URLs match the production issuer;
* no environment crossover occurs;
* supported algorithms are accurate;
* unsupported grants or response modes are not advertised;
* JWKS contains only public material;
* private key parameters can never be serialized;
* unique `kid` values are guaranteed;
* key use and algorithm metadata are correct;
* cache headers support safe rollover;
* old public keys remain available for the necessary grace period;
* emergency key revocation is supported;
* key rotation cannot create a period where valid tokens are unverifiable;
* unknown or attacker-controlled `kid` values cannot cause database or network abuse.

## Deprecated or dangerous OAuth behavior

Explicitly search for and identify:

* implicit grant;
* resource-owner password credentials grant;
* wildcard redirects;
* open redirectors;
* PKCE `plain`;
* long-lived authorization codes;
* bearer tokens in query strings;
* access tokens stored in localStorage by default;
* unvalidated post-logout redirects;
* dynamic algorithms selected from token headers;
* automatic account linking by unverified email;
* client-secret use in public clients;
* silent fallback to insecure flows;
* refresh tokens without rotation;
* broad scopes granted without consent;
* tokens accepted for the wrong audience;
* OAuth access tokens accepted as AuthCore dashboard sessions without correct validation.

Classify each as:

* absent;
* intentionally unsupported;
* present but blocked;
* present and vulnerable;
* unable to determine.

# Part 4: Authentication security

## Password authentication

Verify:

* password hashing algorithm and parameters;
* Argon2id usage or justified alternative;
* unique salts;
* optional server-side pepper architecture;
* parameter-upgrade strategy;
* constant-behavior account lookup where practical;
* resistance to user enumeration;
* breached-password screening strategy;
* minimum password length;
* allowance of long passwords;
* no arbitrary composition rules unless justified;
* no truncation;
* Unicode handling and normalization are explicit;
* password changes require recent authentication;
* password changes revoke appropriate sessions;
* password reset tokens are securely generated, hashed, single-use, short-lived, and transaction-bound;
* reset-token consumption is atomic;
* reset flow does not reveal account existence;
* reset cannot be redirected to attacker-controlled origins;
* password history, if present, is implemented safely;
* credential stuffing and password spraying controls exist;
* distributed rate-limit bypass is considered;
* account lockout cannot be abused for denial of service;
* alerts are generated for suspicious authentication activity.

## Email verification

Verify:

* codes or links are high entropy;
* stored values are hashed where appropriate;
* expiration exists;
* resend invalidates or safely coexists with previous challenges;
* attempt limits exist;
* verification is bound to the intended user and email;
* changing email invalidates previous verification;
* verification links cannot be replayed;
* email verification is not treated as phishing-resistant MFA;
* email messages do not leak sensitive session data;
* link scanners cannot accidentally consume one-time actions without confirmation where relevant.

## MFA/TOTP

Verify:

* TOTP secrets are generated securely;
* secrets are encrypted at rest;
* encryption provides authenticity, not only confidentiality;
* associated data binds ciphertext to user/credential context;
* secrets are only exposed during enrollment;
* enrollment is not considered complete until a valid TOTP is confirmed;
* clock drift window is limited and documented;
* replay of the same TOTP timestep is prevented where practical;
* attempts are rate-limited;
* recovery codes are high entropy;
* only recovery-code hashes are stored;
* each recovery code is single-use;
* regeneration invalidates previous codes;
* removal requires recent authentication;
* required-policy users cannot remove their final compliant method without replacement;
* MFA reset and recovery are heavily protected and audited;
* support staff cannot trivially bypass MFA;
* MFA fatigue concerns are considered for push mechanisms if ever introduced;
* application-level MFA policy is separated from global credential ownership.

## Passkeys/WebAuthn

Verify:

* RP ID is correct per deployed origin;
* allowed origins are exact and environment-specific;
* localhost/development origins cannot leak into production;
* challenges are cryptographically random;
* challenges are single-use and short-lived;
* challenge consumption is atomic;
* registration is bound to the authenticated user and intended operation;
* authentication is bound to the intended authorization/session flow;
* user verification policy is explicit;
* resident/discoverable credential choices are deliberate;
* credential ID uniqueness is enforced;
* public keys are stored correctly;
* signature counters are handled correctly without breaking multi-device passkeys;
* backup eligibility and backup state are handled;
* transports are treated as hints, not trust;
* attestation policy is explicit;
* algorithm allowlist is explicit;
* unsupported algorithms are rejected;
* origin and RP ID verification cannot be bypassed;
* passkey credentials cannot be attached to a different user through race or session swapping;
* registration requires recent authentication;
* removal requires recent authentication;
* passkey authentication correctly satisfies configured assurance requirements;
* social login plus passkey step-up behavior is explicit;
* account recovery does not undermine passkey security;
* WebAuthn errors do not expose sensitive implementation details.

## Social login and identity brokering

Verify:

* each Application’s upstream-provider credentials are isolated;
* AuthCore dashboard credentials are never used as fallback;
* OAuth state is generated, stored, validated, and single-use;
* nonce is validated for upstream OIDC;
* PKCE is used with providers where supported;
* callback is bound to the initiating AuthCore authorization session;
* callback cannot resume another Application’s flow;
* provider issuer and audience are validated;
* provider access tokens are not logged or unnecessarily stored;
* provider refresh tokens are encrypted and lifecycle-managed if stored;
* user profile claims are normalized cautiously;
* email verification claims are trusted only according to provider semantics;
* automatic account linking cannot produce account takeover;
* unverified matching email does not link accounts;
* explicit linking requires recent authentication;
* unlinking cannot leave the account unrecoverable;
* provider compromise and provider-account recovery risks are documented;
* SSRF protections apply to metadata or discovery fetching;
* arbitrary developer-supplied issuer URLs cannot access internal networks.

# Part 5: Session security

Identify every session type separately:

* AuthCore global SSO session
* Accounts session
* Console session
* hosted OAuth transaction session
* developer-application session managed through SDK
* refresh-token session
* internal administrator session
* pending MFA/passkey/email-verification flow
* password-reset flow

For each session type verify:

* identifier entropy;
* storage location;
* hashing at rest;
* expiration;
* idle timeout;
* absolute timeout;
* rotation after authentication;
* rotation after privilege elevation;
* fixation resistance;
* concurrent-session policy;
* revocation;
* logout behavior;
* device/session listing accuracy;
* user-agent and IP metadata handling;
* secure cookie configuration;
* Domain and Path scope;
* `HttpOnly`;
* `Secure`;
* appropriate `SameSite`;
* CSRF protection;
* subdomain takeover implications;
* cross-application cookie collision;
* environment separation;
* session invalidation after password reset;
* session invalidation after MFA reset;
* session invalidation after account suspension;
* session invalidation after key compromise;
* race-safe revocation;
* bounded failure and retry behavior.

Pay particular attention to sharing SSO across:

* console;
* accounts;
* hosted OAuth application.

Determine whether cookie Domain scope creates unnecessary attack surface.

Evaluate whether a central SSO cookie, handoff code, back-channel session check, or another architecture is safer.

# Part 6: Cryptography and key management

Create an inventory of every cryptographic operation.

For each operation record:

* asset protected;
* algorithm;
* mode;
* key length;
* library;
* key origin;
* storage;
* rotation;
* versioning;
* nonce/IV generation;
* associated data;
* failure handling;
* access controls;
* logging exposure;
* backup and recovery;
* compromise procedure;
* tests.

Inspect:

* password hashing;
* OAuth client-secret hashing;
* API-key hashing;
* authorization-code hashing;
* refresh-token hashing;
* session-token hashing;
* password-reset token hashing;
* verification-code hashing;
* recovery-code hashing;
* provider-secret encryption;
* TOTP-secret encryption;
* signing keys;
* webhook signatures;
* database field encryption;
* internal service authentication.

Verify:

* no custom cryptographic primitives;
* no AES-CBC without a secure authentication construction;
* AEAD such as AES-GCM or ChaCha20-Poly1305 is used appropriately;
* nonces are never reused with the same key;
* random values use cryptographically secure APIs;
* encryption keys are separated by purpose;
* signing and encryption keys are not reused;
* development keys cannot be used in production;
* key identifiers and versions are persisted;
* ciphertext includes version information;
* associated data prevents ciphertext swapping between records;
* decryption failures fail closed;
* key rotation supports decrypting old records and encrypting new records;
* envelope encryption is evaluated;
* KMS/HSM integration is assessed;
* raw private signing keys are not unnecessarily loaded into application memory;
* signing operations have strict authorization boundaries;
* emergency rotation and revocation procedures exist;
* backups do not expose plaintext keys;
* database compromise does not immediately reveal every protected secret;
* logs, errors, traces, heap dumps, and metrics cannot expose key material.

Do not recommend changing RS256 merely because newer algorithms exist.

Evaluate interoperability, operational key protection, algorithm agility, and implementation correctness.

# Part 7: Authorization and multi-tenancy

AuthCore contains multiple authorization domains:

1. AuthCore internal administrators
2. Workspace members managing developer resources
3. Application end users with developer-defined roles and permissions

Verify these domains are structurally separated.

Inspect every route and service for:

* broken object-level authorization;
* broken function-level authorization;
* cross-workspace access;
* cross-Application access;
* cross-OAuth-Client access;
* user-controlled tenant identifiers;
* missing ownership checks;
* authorization enforced only in controllers or UI;
* repository queries missing tenant predicates;
* update/delete operations scoped only by resource ID;
* predictable identifiers;
* mass assignment;
* role escalation;
* owner removal;
* invitation abuse;
* stale permission caches;
* archived roles still contributing according to documented policy;
* delete-while-referenced behavior;
* internal admin actions reachable through customer tokens;
* management API keys scoped too broadly;
* API keys accepted for unintended Applications or environments.

Create a route-by-route authorization matrix containing:

* HTTP method;
* path;
* authentication mechanism;
* required role/permission/scope;
* tenant boundary;
* resource ownership check;
* service-layer enforcement;
* test coverage;
* finding.

Search for unsafe patterns such as:

```ts
findUnique({ where: { id } })
update({ where: { id } })
delete({ where: { id } })
```

when a tenant predicate or prior authorization check is required.

Do not assume UUIDs prevent unauthorized access.

# Part 8: API and web application security

Verify:

* strict request schemas;
* unexpected-property rejection where appropriate;
* safe parsing of duplicate parameters;
* body-size limits;
* query-size limits;
* header-size limits;
* upload limits;
* content-type enforcement;
* CORS allowlists;
* credentialed CORS safety;
* CSRF protections;
* SSRF protections;
* redirect safety;
* host-header validation;
* forwarded-header trust configuration;
* proxy trust configuration;
* response security headers;
* Content Security Policy;
* frame protections;
* Referrer Policy;
* Permissions Policy;
* HSTS;
* cache-control for security-sensitive responses;
* XSS protections in hosted login and consent pages;
* safe rendering of developer-controlled Application names, logos, descriptions, URLs, and branding;
* HTML/email template escaping;
* SQL injection resistance beyond merely using an ORM;
* raw-query review;
* command injection;
* path traversal;
* prototype pollution;
* unsafe object merging;
* ReDoS;
* unsafe deserialization;
* GraphQL-specific controls if applicable;
* error response sanitization;
* source-map exposure;
* stack-trace exposure;
* debug endpoints;
* health endpoint information leakage;
* production admin/debug routes.

# Part 9: Abuse resistance and automated attack controls

Evaluate:

* login brute force;
* password spraying;
* credential stuffing;
* verification-code guessing;
* MFA-code guessing;
* recovery-code guessing;
* password-reset abuse;
* signup abuse;
* account enumeration;
* email bombing;
* SMS/push bombing if applicable;
* authorization endpoint flooding;
* token endpoint flooding;
* refresh endpoint flooding;
* JWKS abuse through random `kid` values;
* expensive password-hash denial of service;
* WebAuthn challenge flooding;
* API-key brute force;
* webhook retry amplification;
* audit-log storage flooding;
* client-registration abuse;
* client-secret rotation abuse;
* signing-key rotation abuse;
* account lockout denial of service;
* distributed attacks across IP addresses.

Assess whether rate limits are:

* distributed;
* atomic;
* route-specific;
* user-specific;
* account-specific;
* client-specific;
* Application-specific;
* IP/network-specific;
* resistant to spoofed forwarding headers;
* fail-open or fail-closed;
* observable;
* configurable by environment;
* safe during Redis outages.

Rate limiting alone is not sufficient.

Assess progressive delays, risk signals, challenges, alerts, circuit breakers, and operational response.

# Part 10: Audit logging, monitoring, and incident detection

Verify security events are not merely declared but actually emitted.

At minimum assess events for:

* successful and failed login;
* password reset requested/completed;
* password changed;
* email changed;
* MFA enrollment/removal/reset;
* recovery-code use/regeneration;
* passkey registration/use/removal;
* social identity link/unlink;
* suspicious account linking;
* consent grant/revoke;
* authorization-code issuance/replay;
* access-token issuance;
* refresh-token rotation/replay;
* session creation/revocation;
* client creation/update/disable/delete;
* redirect URI changes;
* client-secret reveal/rotation;
* API-key creation/revocation/use;
* webhook creation/secret rotation/failure;
* signing-key creation/activation/rotation/retirement;
* role/permission/group changes;
* workspace membership and invitation changes;
* internal admin access and actions;
* rate-limit triggers;
* access-control denials;
* encryption/decryption failures;
* suspicious cross-tenant requests.

Verify logs contain useful context:

* event type;
* actor;
* subject;
* Application;
* OAuth Client;
* workspace;
* resource;
* outcome;
* reason;
* correlation ID;
* request ID;
* source IP;
* normalized user agent;
* timestamp;
* authentication method;
* assurance level.

Verify logs do not contain:

* passwords;
* access tokens;
* refresh tokens;
* authorization codes;
* session cookies;
* API keys;
* client secrets;
* TOTP secrets;
* MFA codes;
* password-reset tokens;
* passkey private material;
* complete provider tokens;
* encryption keys;
* recovery codes.

Assess:

* log integrity;
* append-only or tamper-evident storage;
* retention;
* access control;
* export;
* alerting;
* anomaly detection;
* clock synchronization;
* privacy minimization;
* incident correlation across services.

# Part 11: Webhooks and outbound integrations

Verify:

* webhook secrets have sufficient entropy;
* secrets are hashed or encrypted appropriately;
* signatures use a standard MAC construction;
* timestamp is signed;
* event identifier is signed;
* replay window is enforced by receivers and documented;
* canonical serialization is deterministic;
* signature comparison is timing-safe;
* secret rotation supports overlap;
* delivery does not leak internal headers;
* redirect following is restricted;
* SSRF protections prevent internal/private-network access;
* DNS rebinding is considered;
* IP resolution is revalidated appropriately;
* HTTPS requirements are enforced;
* retry behavior is bounded;
* idempotency keys exist;
* delivery payloads minimize sensitive data;
* failed deliveries cannot become amplification attacks.

# Part 12: Infrastructure and deployment security

Inspect configuration actually present in the repository.

Assess:

* production and development environment separation;
* Vercel deployment boundaries;
* serverless runtime implications;
* database TLS;
* Redis TLS and authentication;
* connection-pool exhaustion;
* migration security;
* backup encryption;
* restoration testing;
* production data access;
* least-privilege database users;
* read/write separation where relevant;
* network exposure;
* private services;
* service-to-service authentication;
* DNS security;
* domain and subdomain inventory;
* abandoned deployment/subdomain takeover risks;
* certificate and TLS configuration;
* minimum TLS version;
* security headers on every deployed application;
* WAF and DDoS protection assumptions;
* regional availability;
* failover;
* health/readiness checks;
* dependency pinning;
* lockfile integrity;
* automated dependency scanning;
* secret scanning;
* SAST;
* DAST;
* container scanning if containers are used;
* infrastructure-as-code review;
* CI permissions;
* protected branches;
* required reviews;
* artifact provenance;
* package publishing security;
* npm account MFA and provenance;
* build-time secret exposure;
* preview-deployment data access;
* production source maps;
* rollback procedures.

Do not claim infrastructure controls that cannot be verified from the repository.

Mark them as operational questions requiring evidence.

# Part 13: Supply-chain security

Review:

* package dependencies;
* deprecated or abandoned security libraries;
* duplicate JWT, OAuth, crypto, cookie, and session libraries;
* transitive dependency risk;
* unsafe install scripts;
* version ranges;
* lockfiles;
* workspace package boundaries;
* package integrity;
* build scripts;
* code generation;
* Prisma generation;
* npm publishing configuration;
* dependency confusion risks;
* private-package namespace protection;
* malicious provider adapters;
* SDK release signing/provenance;
* CI token permissions.

Identify security-critical dependencies and document:

* purpose;
* version;
* maintenance status;
* known advisories where tooling provides them;
* replacement or upgrade recommendation;
* blast radius if compromised.

# Part 14: Availability and resilience as security properties

Evaluate:

* single points of failure;
* database outage behavior;
* Redis outage behavior;
* KMS/key-service outage behavior;
* email-provider outage behavior;
* upstream social-provider outage behavior;
* partial deployment mismatch;
* clock drift;
* key-rotation failure;
* JWKS cache behavior;
* retry storms;
* refresh-token retry races;
* webhook retry storms;
* exhausted database pools;
* queue backlog;
* regional outage;
* accidental mass revocation;
* accidental key deletion;
* corrupted security state;
* restore from backup;
* degraded-mode safety.

Determine which failures:

* fail closed;
* fail open;
* preserve existing valid sessions;
* incorrectly log users out;
* incorrectly grant access;
* cause data inconsistency.

# Part 15: Privacy and sensitive-data minimization

Inventory:

* personal data;
* authentication data;
* device data;
* IP addresses;
* user agents;
* audit data;
* provider profiles;
* passkey metadata;
* biometric-related representations, noting AuthCore should not receive raw biometrics;
* location/risk signals;
* payment data if any.

Assess:

* collection necessity;
* retention;
* deletion;
* export;
* tenant access;
* internal administrator access;
* logging duplication;
* analytics exposure;
* backups after deletion;
* test-data handling;
* production-data use in development;
* encryption;
* data residency assumptions.

# Part 16: Security testing

Create a concrete test plan.

Include:

## Unit tests

* token claim validation;
* algorithm allowlisting;
* audience and issuer validation;
* redirect URI matching;
* PKCE verification;
* authorization-code binding;
* refresh rotation;
* replay detection;
* password hashing;
* encryption/decryption;
* tenant-scoped authorization;
* TOTP verification windows;
* WebAuthn origin/RP ID checks;
* audit redaction.

## Integration tests

* full Authorization Code + PKCE flow;
* code replay;
* concurrent code exchange;
* refresh-token reuse;
* concurrent refresh;
* disabled Application/client behavior;
* wrong redirect URI;
* wrong audience;
* wrong issuer;
* invalid `kid`;
* cross-client token use;
* cross-Application access;
* consent revocation;
* MFA required/optional/disabled;
* passkey required/optional/disabled;
* social callback session swapping;
* account-linking attacks;
* session fixation;
* password-reset replay.

## Adversarial tests

* parameter pollution;
* malformed JWTs;
* algorithm confusion;
* oversized JWTs;
* deeply nested JSON;
* random `kid` flooding;
* open redirect payloads;
* Unicode domain confusion;
* encoded redirect bypasses;
* CSRF;
* login CSRF;
* XSS through Application branding;
* SSRF through webhook URLs;
* SSRF through provider metadata;
* IDOR/cross-tenant access;
* race-condition tests;
* rate-limit bypass;
* log injection;
* sensitive-data leakage.

## Property and fuzz testing

Identify parsers and validators suitable for fuzzing:

* redirect URI validation;
* JWT parsing;
* OAuth request parsing;
* scope parsing;
* webhook signature verification;
* URL allowlisting;
* provider metadata parsing;
* cookie parsing;
* identifier validation.

## Conformance testing

Assess readiness for:

* OpenID Connect conformance suite;
* OAuth/OIDC protocol conformance tests;
* FAPI conformance tests only if AuthCore intentionally implements that profile.

Do not claim conformance without running official tests.

# Part 17: Control matrix format

In `SECURITY-CONTROL-MATRIX.md`, use a table with:

| ID | Domain | Control | Status | Evidence | Enforcement point | Test evidence | Severity if missing | Recommendation |
| -- | ------ | ------- | ------ | -------- | ----------------- | ------------- | ------------------- | -------------- |

Status must be one of:

* VERIFIED
* WEAK
* PARTIAL
* UI_ONLY
* DECLARED_NOT_ENFORCED
* MISSING
* NOT_APPLICABLE
* UNVERIFIED

Evidence must include exact:

* file paths;
* function/class names;
* route paths;
* schema/model names;
* migration names;
* test names;
* line numbers where practical.

Do not write vague evidence such as:

> Implemented in OAuth service.

Write:

> `packages/server/src/oauth/token/token.service.ts`, `exchangeAuthorizationCode()`, validates X but does not bind Y.

# Part 18: Finding format

Every security finding must contain:

```text
Finding ID:
Title:
Severity:
Confidence:
Affected assets:
Affected components:
Attack prerequisites:
Attack scenario:
Technical evidence:
Current controls:
Why controls are insufficient:
Impact:
Likelihood:
Recommended remediation:
Verification test:
Related standards:
```

Use severities:

* CRITICAL
* HIGH
* MEDIUM
* LOW
* INFORMATIONAL

Do not inflate severity.

A critical finding should generally involve plausible:

* identity-provider compromise;
* signing-key compromise;
* arbitrary account takeover at scale;
* cross-tenant administrative access;
* universal authentication bypass;
* mass token forgery;
* remote secret disclosure;
* production infrastructure compromise.

# Part 19: Prioritization

Create a phased roadmap.

## Phase 0 — Immediate release blockers

Controls whose absence means AuthCore should not be presented as safe for production use.

Examples may include:

* authentication bypass;
* token forgery;
* cross-tenant access;
* authorization-code replay;
* refresh-token replay without containment;
* unsafe redirect validation;
* insecure key storage;
* account-linking takeover;
* unprotected internal admin routes;
* plaintext MFA/provider secrets;
* missing passkey origin validation.

Only include issues proven or strongly supported by evidence.

## Phase 1 — Identity core hardening

* OAuth/OIDC correctness
* token lifecycle
* sessions
* password and recovery
* MFA
* passkeys
* social identity linking
* tenant isolation
* key management

## Phase 2 — Abuse and operational security

* distributed rate limiting
* anomaly detection
* audit integrity
* alerting
* incident response
* secure administrative access
* dependency security
* deployment controls

## Phase 3 — High-assurance capabilities

Evaluate, but do not automatically implement:

* PAR
* JAR
* JARM
* DPoP
* mTLS
* FAPI 2.0 profile
* hardware-backed signing
* HSM/KMS isolation
* immutable audit storage
* multi-region resilience
* continuous risk evaluation
* formal conformance certification

For each recommendation include:

* security value;
* complexity;
* prerequisites;
* operational burden;
* whether it is necessary now;
* whether it is only needed for regulated/high-risk customers.

# Part 20: Honest final security posture

At the top of `SECURITY-AUDIT.md`, provide an executive summary answering:

1. Can AuthCore currently be considered production-ready?
2. What is the strongest part of its security design?
3. What is the weakest part?
4. What are the top five attack paths?
5. Which security claims are currently unsupported?
6. Which controls are cosmetic or configuration-only?
7. What must be fixed before protecting real external users?
8. What residual risks would remain after the proposed roadmap?
9. Which controls require infrastructure or organizational processes beyond code?
10. What evidence would be required before claiming enterprise-grade security?

Be direct.

Do not soften conclusions because this is a portfolio project.

Do not describe AuthCore as enterprise-grade merely because it contains MFA, passkeys, OAuth, JWTs, encryption, rate limiting, or audit logs.

# Constraints

* Do not introduce unrelated product features.
* Do not perform broad refactors during the initial audit.
* Do not silently fix findings before documenting them.
* Do not delete existing behavior without explaining compatibility impact.
* Do not claim a vulnerability is exploitable without tracing a plausible path.
* Do not claim a control is secure without evidence.
* Do not rely on frontend enforcement.
* Do not rely on obscurity or UUID unpredictability.
* Do not treat environment variables as a complete key-management strategy.
* Do not treat encryption at rest as sufficient without key isolation and lifecycle management.
* Do not treat audit logging as useful without integrity, retention, access control, and alerting.
* Do not treat rate limiting as sufficient abuse prevention.
* Do not treat JWT signature validation alone as complete token validation.
* Do not treat successful unit tests as proof of protocol conformance.
* Do not expose secrets, tokens, credentials, or production configuration in generated documentation.

# Execution sequence

Follow this order:

1. Map repository and deployed components.
2. Map authentication and authorization flows.
3. Build asset inventory.
4. Build trust-boundary diagrams.
5. Build attacker model.
6. Inventory claimed controls.
7. Trace implementation evidence.
8. Run existing tests and security tooling.
9. Identify gaps and attack paths.
10. Produce the control matrix.
11. Produce detailed findings.
12. Produce the security test plan.
13. Produce the prioritized roadmap.
14. Give an honest production-readiness conclusion.

Do not begin implementation of the roadmap unless separately instructed.

# Final response

After completing the audit, report:

1. Overall security posture.
2. Number of findings by severity.
3. Top five risks.
4. Controls that were verified.
5. Controls that were previously assumed but not enforced.
6. Security-critical files inspected.
7. Tests and commands run.
8. Documentation files created.
9. Areas that could not be verified.
10. Recommended immediate next task.

State clearly that code review alone cannot prove enterprise readiness and identify which operational evidence, penetration testing, conformance testing, infrastructure controls, and incident-response capabilities remain necessary.
