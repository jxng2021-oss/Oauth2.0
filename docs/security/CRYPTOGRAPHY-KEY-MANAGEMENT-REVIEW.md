# AuthCore Cryptography & Key Management Review — Phase 3

> Companion to `AUTHENTICATION-SESSION-REVIEW.md` (credentials/MFA/passkeys/social login, this same phase), `OAUTH-OIDC-SECURITY-REVIEW.md`, and `SECURITY-AUDIT.md`. This document covers the complete cryptographic inventory, `encryption.service.ts` internals, signing-key lifecycle, and webhook signing. No fixes applied. Same test-coverage baseline as prior phases: **zero automated tests exist anywhere in the repository** — every claim below is a static code trace, never a runtime-verified result.
>
> Per `instructions.md`: no recommendation in this document proposes changing RS256 or any algorithm merely for novelty. All recommendations concern key custody, associated-data binding, versioning, and rotation/compromise-response gaps — not algorithm choice.

---

## 1. Complete Cryptographic Inventory

| # | Protected asset | Algorithm | Mode | Key size | Library | Key source | Storage format | Key version | Nonce/IV | Associated data | Rotation | Failure behavior | Logging exposure |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `User.passwordHash` | bcrypt | — | cost factor 12 | `bcrypt` (npm) | Per-hash random salt (library-internal) | Full bcrypt string (`$2b$12$...`) | N/A (bcrypt self-describes cost/salt) | bcrypt-internal salt | N/A | No rehash-on-login upgrade path exists (see Finding AUTH-07 in `AUTHENTICATION-SESSION-REVIEW.md`) | `bcrypt.compare` returns `false` | Not found in any log call |
| 2 | `OAuthClient.clientSecretHash` | bcrypt | — | cost 12 | `bcrypt` | 32-byte random secret | bcrypt string | N/A | bcrypt-internal | N/A | Manual "rotate secret" console action exists (Phase 1/2 evidence) | `compare` → `false` | Not found in any log call |
| 3 | `ApiKey.keyHash` | SHA-256 | — | n/a (hash, not encryption) | `node:crypto` | 24-byte random key value | Hex digest | N/A | N/A | N/A | Revoke + reissue only; no rotation-with-overlap | Lookup miss → 401 | Not found in any log call |
| 4 | `AuthorizationCode.codeHash` | SHA-256 | — | n/a | `node:crypto` | 32-byte random code (Phase 2 evidence) | Hex digest | N/A | N/A | N/A | Single-use, 10-min TTL | Lookup miss → `invalid_grant` | Not found in any log call |
| 5 | `RefreshToken.tokenHash` / `AccessToken.tokenHash` | SHA-256 | — | n/a | `node:crypto` | 64-byte random (refresh, Phase 2 evidence) | Hex digest | N/A | N/A | N/A | Rotation on refresh (Phase 2) | Lookup miss → `invalid_grant` | Not found in any log call |
| 6 | `UserSession.sessionToken` | **None — plaintext** (contrast: `SsoSession.browserToken` is SHA-256 hashed) | — | — | `node:crypto` | 32-byte random | Raw hex in DB column | N/A | N/A | N/A | — | — | Not found in any log call, but plaintext at rest regardless (see `AUTHENTICATION-SESSION-REVIEW.md` Finding SESSION-04) |
| 7 | `PasswordReset.tokenHash` | SHA-256 | — | n/a | `node:crypto` | 32-byte random | Hex digest | N/A | N/A | N/A | Single-use, 1-hour TTL | Lookup miss / used → `invalid_token` | Not found in any log call |
| 8 | `VerificationToken.token` | SHA-256 | — | n/a | `node:crypto` | 32-byte random | Hex digest | N/A | N/A | N/A | Single-use, 1-hour TTL, resend deletes prior unused tokens | Lookup miss / used → `token_used` | Not found in any log call |
| 9 | `MfaBackupCode.codeHash` | bcrypt | — | cost 10 | `bcrypt` | 5-byte random hex (40 bits) | bcrypt string | N/A | bcrypt-internal | N/A | Full regeneration deletes all prior codes | `compare` → `false` | Not found in any log call |
| 10 | `ApplicationOAuthProvider.providerClientSecretEnc` | AES-256-GCM | GCM | 256-bit | `node:crypto` via `encryption.service.ts` | `KEY_ENCRYPTION_KEY` env var, used directly as key material | `iv:authTag:ciphertext` string | **None** | Random 16 bytes (`crypto.randomBytes(16)`) | **None — see Finding CRYPTO-01** | **None — see Finding CRYPTO-02** | Decrypt throws on tag mismatch (fail closed) | Not found in any log call |
| 11 | `User.mfaSecret` (TOTP secret) | **None — plaintext, contradicting an explicit schema comment claiming "Encrypted TOTP secret"** | — | — | — | — | Plaintext base32 string | — | — | — | — | — | Not directly logged, but plaintext at rest regardless (see `AUTHENTICATION-SESSION-REVIEW.md` Finding MFA-01) |
| 12 | `SigningKey.privateKey` | RSA-2048 keypair, encrypted at rest with AES-256-GCM | GCM | RSA 2048 / AES 256 | `node:crypto` `generateKeyPairSync` + `encryption.service.ts` | `KEY_ENCRYPTION_KEY` direct | IV+authTag in `encryptionIv`, ciphertext in `privateKey` | Rollover tracked via `activeUntil`/`expiresAt` (10-day active / 20-day total per Phase 2), **no encryption-key version tag** | Random 16 bytes | **None — see Finding CRYPTO-01** | 10-day active / 20-day total lifespan (Phase 2) | Decrypt throws on tag mismatch | `key.service.ts` logs only a deletion *count*, never key material |
| 13 | `WebhookSubscription.secret` | HMAC-SHA256 for signing; **now encrypted at rest — Finding CRYPTO-04 code-complete via Ticket SEC-018, migration not yet applied** | AES-256-GCM (`encryptionService`) | 32-byte random | `node:crypto` | `crypto.randomBytes(32)` | **Encrypted (`iv:authTag:ciphertext`) for new/migrated rows; dual-read accepts legacy plaintext until `scripts/migrate-webhook-secrets.ts` runs** | N/A | N/A | N/A | **None — no rotation endpoint found, see Finding CRYPTO-06** | Signature mismatch → delivery rejected (receiver-side) | Not found in any log call |
| 14 | Any other `encryptionService` use | None found beyond rows 10 and 12 | — | — | — | — | — | — | — | — | — | — | — |
| 15 | Service-to-service authentication | **NOT_APPLICABLE** | — | — | — | — | — | — | — | — | — | — | — |

**Row 15 detail:** No internal API key, mTLS, or shared-secret mechanism exists between `packages/server` and any other component — the architecture is a single Express monolith with four separate frontend clients, all authenticating as ordinary end-user/developer callers via the same session/token mechanisms already documented in `AUTHENTICATION-SESSION-REVIEW.md` and `OAUTH-OIDC-SECURITY-REVIEW.md`. There is no separate service-to-service trust boundary within `packages/server` itself to secure. This is a structural fact, not a gap — if the deployment topology (Phase 1's "UNVERIFIED" area) ever splits this monolith into separate services, service-to-service authentication would need to be introduced at that point.

## 2. `encryption.service.ts` — Detailed Verification

The single shared encryption utility (`packages/server/src/lib/encryption.service.ts`) backs rows 10 and 12 above (`ApplicationOAuthProvider.providerClientSecretEnc`, `SigningKey.privateKey`). ~~It is **not** used for `User.mfaSecret` (row 11) or `WebhookSubscription.secret` (row 13) despite both being reasonable candidates~~ — **both gaps are now remediated at the code level** via Tickets SEC-017 and SEC-018 respectively (production data migration for both still pending — see the corresponding findings in this document and in `AUTHENTICATION-SESSION-REVIEW.md`).

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | No custom cryptographic primitives | **VERIFIED** | Uses `node:crypto`'s built-in `createCipheriv`/`createDecipheriv` with the standard `aes-256-gcm` algorithm string — no hand-rolled crypto. |
| 2 | Appropriate AEAD usage (not unauthenticated CBC) | **VERIFIED** | `aes-256-gcm` used throughout; `decipher.setAuthTag(...)` is called before finalizing decryption, so authentication is actually enforced, not merely available and unused. |
| 3 | Nonce/IV uniqueness | **VERIFIED — fresh per call, but non-standard length** | `const iv = crypto.randomBytes(16)` generated freshly on every `encrypt()` invocation (not reused/cached). GCM's recommended IV length is 96 bits (12 bytes); this implementation uses 128 bits (16 bytes) — Node's GCM implementation supports non-96-bit IVs via an internal GHASH derivation, so this remains cryptographically sound and does not create a nonce-reuse vulnerability, but it is a deviation from the standard/most-efficient GCM IV size. See Finding CRYPTO-03 (LOW — hardening only, not a vulnerability). |
| 4 | Secure random number generation | **VERIFIED** | `crypto.randomBytes` used for both the IV and every other random-value generation site inventoried in §1 (rows 3–9) — no `Math.random()` found anywhere in this codebase's credential/token generation paths. |
| 5 | Purpose-separated keys (encryption vs. signing) | **PARTIAL** | `KEY_ENCRYPTION_KEY` is the single symmetric key protecting both `ApplicationOAuthProvider.providerClientSecretEnc` (row 10) and `SigningKey.privateKey` (row 12) — two conceptually distinct purposes (a developer-facing OAuth credential vs. AuthCore's own token-signing private key) share one key. Signing itself (RSA private key operations) is naturally separate from this symmetric encryption key, satisfying the signing/encryption-key-separation principle at the RSA-vs-AES level, but the AES key itself is not further purpose-partitioned between its two very different use cases. |
| 6 | Development/production key separation | **UNVERIFIED — operational** | `KEY_ENCRYPTION_KEY` is sourced from environment configuration (Phase 1 evidence); whether distinct values are actually used per environment is an operational fact outside repository scope, consistent with Phase 1's finding that production deployment topology cannot be verified from code. |
| 7 | Key versioning | **MISSING — see Finding CRYPTO-02** | No key-id/version is stored alongside any ciphertext; `encrypt()`/`decrypt()` take no version parameter. |
| 8 | Ciphertext versioning | **MISSING** | Same gap as #7 — the `iv:authTag:ciphertext` format carries no format/version tag either, so even a future *format* change (not just key rotation) would have no way to distinguish old vs. new ciphertext shapes. |
| 9 | Associated data (AAD) preventing ciphertext swapping between records | **MISSING — see Finding CRYPTO-01** | `encrypt(text: string)` / `decrypt(encryptedText, ivHex, authTagHex)` take no third "context" argument; grep for `setAAD`/`additionalData` across `src` returns zero matches. |
| 10 | Fail-closed decryption | **VERIFIED** | `decipher.final('utf8')` throws on auth-tag mismatch (tampered ciphertext, wrong key, or corrupted data) with no surrounding try/catch in `encryption.service.ts` itself, `key.repository.ts`, or `client-oauth-provider.service.ts` that would suppress or convert the failure into a silent fallback — the exception propagates. |
| 11 | Old-key decryption during rotation | **MISSING (no key-rotation support at all) — see Finding CRYPTO-02** | Because there is no key version, there is structurally no way to decrypt data encrypted under a *previous* `KEY_ENCRYPTION_KEY` after that key changes — every existing encrypted row becomes permanently undecryptable the moment the env var is rotated. |
| 12 | New-key encryption after rotation | **N/A given #11** | There is no rotation mechanism to evaluate a "new key" path for. |
| 13 | Envelope-encryption readiness | **MISSING** | The key is used directly to encrypt data (single-layer), not as a key-encryption-key wrapping per-record data-encryption-keys — no envelope-encryption structure exists. |
| 14 | KMS/HSM readiness | **MISSING** | The key is a raw environment variable, not sourced from or wrapped by any KMS/HSM integration; no such integration was found anywhere in `packages/server`. |
| 15 | Raw private-key exposure (application memory) | **VERIFIED — decrypted fresh per operation, not cached** | Both `key.repository.ts` call sites that decrypt `SigningKey.privateKey` invoke `encryptionService.decrypt(...)` inline per invocation and return a fresh object; no module-level variable holds a decrypted private key across requests. The Redis key cache (`keyService.cacheKey`) stores only `publicKey`/`algorithm`/`kid`/`clientId` — confirmed by direct inspection of the cached object literal, which omits any private-key field. |
| 16 | Signing operations have strict authorization boundaries | **PARTIAL — see Finding CRYPTO-08** | Normal signing-key selection (`findActiveWithDecryptedKey`) is correctly scoped by `oauthClientId`. A secondary function, `getKeyForSigning(oauthClientId, kid)`, has an explicit-`kid` code path (`findByKidWithDecryptedKey(kid)`) that does **not** filter by `oauthClientId` — if any caller ever passes an attacker-influenced or cross-client `kid` here, it would return a different client's decrypted private key. No caller passing an untrusted `kid` into this path was located in the files read for this phase; this is flagged as UNVERIFIED exploitability, not a confirmed bypass. |
| 17 | Emergency key rotation (encryption keys) | **MISSING** | No operational or code-level emergency-rotation procedure exists for `KEY_ENCRYPTION_KEY` — and per #11, a rotation of any kind (emergency or routine) would currently destroy all existing encrypted data rather than gracefully re-encrypting it. |
| 18 | Backup protection | **UNVERIFIED — operational** | Whether database backups are themselves encrypted, and whether `KEY_ENCRYPTION_KEY` is stored separately from database backups, is outside repository scope (consistent with Phase 1's infrastructure-topology gap). |
| 19 | Log/trace redaction of decrypted secrets | **VERIFIED (as far as static analysis can confirm)** | No log call anywhere in `src/keys/`, `src/clients/client-oauth-provider.service.ts`, or `encryption.service.ts` itself was found to include decrypted plaintext, a private key, or a provider secret. The only related log line found (`key.service.ts`) logs a numeric count of deleted expired keys, not key material. This is UNVERIFIED beyond static grep for any indirect exposure via a generic error-object dump in an APM/error-tracking integration, since no such integration was located in the files read. |

## 3. Password/Client-Secret/API-Key Hashing — Cross-Reference

Password hashing (bcrypt, cost 12), OAuth client-secret hashing (bcrypt, cost 12), and API-key/authorization-code/refresh-token/session-adjacent SHA-256 hashing are fully detailed with exact call sites in `AUTHENTICATION-SESSION-REVIEW.md` §Password Hashing and in `OAUTH-OIDC-SECURITY-REVIEW.md` §2/§6 (Phase 2). This document's inventory (§1, rows 1–9) cross-references rather than repeats that evidence to avoid duplication; findings specific to those hashing implementations (e.g. missing pepper, no rehash-on-login upgrade) are recorded as Findings AUTH-07 in `AUTHENTICATION-SESSION-REVIEW.md`, not duplicated here.

## 4. Signing-Key Lifecycle

This section extends Phase 2's JWKS/rotation findings (`OAUTH-OIDC-SECURITY-REVIEW.md` §8) with the cryptographic-generation and custody details traced in Phase 3.

| Stage | Status | Evidence |
|---|---|---|
| Generation | **VERIFIED** | `node:crypto` `generateKeyPairSync` produces an RSA-2048 keypair (`key.service.ts`). |
| Persistence | **VERIFIED** | Public key stored in plaintext (`SigningKey.publicKey`, PEM/SPKI, expected — it's public); private key stored AES-256-GCM-encrypted (`SigningKey.privateKey` + `encryptionIv`). |
| Encryption vs. external custody | **Encryption only, no external custody** | The private key is encrypted at the application layer with a key sourced from an environment variable — there is no KMS/HSM external-custody option (§2, item 14). |
| Activation | **VERIFIED** | New keys are marked active and begin being used for signing; prior key(s) are deactivated (`isActive: false`) but retained per the rollover design. |
| Token signing | **VERIFIED — Finding CRYPTO-08 remediated via Ticket SEC-020** | Standard path correctly scopes key selection to the requesting `oauthClientId`; the explicit-`kid` administrative path (`getKeyForSigning`) now also re-verifies client ownership, rejecting a mismatch identically to an unknown `kid`. 3 tests passing. |
| JWKS publication | **VERIFIED** (Phase 2) | Public keys only, `kid`-unique, correct `use`/`alg`. |
| Rotation | **VERIFIED** (Phase 2) | `rotateKeys()` deactivates old, generates new. |
| Overlap | **VERIFIED** (Phase 2) | 10-day active-verification grace period after rotation. |
| Retirement | **VERIFIED** (Phase 2) | `deleteExpiredKeys()` removes rows past `expiresAt` (20-day total lifespan). |
| Emergency revocation | **MISSING** (Phase 2 Finding OAUTH-09, restated here for completeness) | No `isActive` filter in the verification-lookup query — a rotated-out key remains cryptographically trusted for the full grace period even if compromise is confirmed. |
| Deletion | **VERIFIED** | Handled by `deleteExpiredKeys()`, time-based only (no manual/emergency delete path found). |
| Audit events | **UNVERIFIED** | Whether key generation/activation/rotation/retirement are logged via `auditService` was not directly confirmed in this pass (Phase 2 flagged this as UNVERIFIED and it remains so). |
| Failure recovery | **UNVERIFIED** | No code path was found handling a failure mid-rotation (e.g., new key generation succeeding but the DB write failing) — not confirmed as either safe or unsafe from the files read. |
| Per-OAuth-Client isolation, consistently enforced | **VERIFIED — Finding CRYPTO-08 remediated via Ticket SEC-020** | Enforced on both the primary signing path and the secondary explicit-`kid` administrative path. |

## 5. Webhook Signatures

Primary file: `packages/server/src/webhooks/webhooks.service.ts` (read in full).

```js
// Signing (sendToWebhook)
const signature = crypto.createHmac("sha256", secret).update(payload).digest('hex');
// payload = JSON.stringify({ id: crypto.randomUUID(), event, timestamp: new Date().toISOString(), data })
// delivered as header "X-Webhook-Signature", body = the exact signed string

// Verification (verifySignature)
const expected = crypto.createHmac("sha256", secret).update(payload).digest('hex');
return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
```

| # | Control | Status | Evidence |
|---|---|---|---|
| 1 | Secret entropy | **VERIFIED** | `crypto.randomBytes(32)` (per Phase 1/3 cross-referenced evidence) — 256 bits. |
| 2 | Secret storage | **VERIFIED (code-complete, migration pending) — Finding CRYPTO-04 remediated via Ticket SEC-018** | `webhooks.controller.ts::createSubscription` now calls `packWebhookSecret` (AES-256-GCM via `encryptionService`) before persisting; `webhooks.service.ts` decrypts transiently at signing time via `unpackWebhookSecret`. 8 tests passing (`webhook-secret-encryption.test.ts` + `webhook-create-secret-encrypted.test.ts`); production data migration not yet run. |
| 3 | Standard HMAC construction | **VERIFIED** | HMAC-SHA256 over the exact JSON string that is also sent as the request body — a correct sign-what-you-send pattern that requires no canonicalization/reconstruction on the receiver's side. |
| 4 | Timestamp signed | **VERIFIED** | `timestamp` is a field inside the signed JSON payload itself (not merely an unsigned header), so it is covered by the HMAC. |
| 5 | Event ID signed | **VERIFIED** | `id: crypto.randomUUID()` is likewise inside the signed payload. |
| 6 | Canonical payload serialization | **VERIFIED (sign-what-you-send pattern)** | Because AuthCore signs the exact string it transmits (not a re-derived canonical form), there is no canonicalization mismatch risk between signer and verifier — the receiver only needs to HMAC the raw bytes it received, not reconstruct a canonical JSON form. |
| 7 | Replay window enforced (by receivers) | **UNVERIFIED / no documentation found** | The signed `timestamp` gives receivers the *means* to enforce a replay window, but AuthCore does not enforce one itself (correctly, per spec — this is expected to be receiver-side), and no developer-facing documentation of a recommended replay window was found within `packages/server` (documentation may exist outside this package — UNVERIFIED). |
| 8 | Timing-safe comparison | **VERIFIED, with a robustness caveat — see Finding CRYPTO-05** | `crypto.timingSafeEqual` is used correctly for the comparison itself, but it throws a `RangeError` if the two buffers differ in length (e.g., an attacker submitting a signature header of the wrong length) rather than that mismatch being handled as a clean "invalid signature" — this only matters for AuthCore's own inbound `verifySignature` usage (if any endpoint calls it to verify an *incoming* signed request), and was not confirmed to be called anywhere in the traced files (this function's only located purpose in the codebase is available for verification use, e.g., by a test harness or a not-yet-located inbound consumer). |
| 9 | Secret rotation with overlap | **MISSING — see Finding CRYPTO-06** | No rotation endpoint or dual-secret-acceptance window was found for `WebhookSubscription.secret`. |
| 10 | Sensitive-data minimization in payloads | **UNVERIFIED** | The `data: Record<string, unknown>` payload content is caller-supplied per event type; whether any event type includes more sensitive data than necessary was not audited field-by-field in this pass. |
| 11 | Retry safety (bounded, no amplification) | **VERIFIED** | `MAX_RETRIES = 3` with fixed backoff `[1000, 5000, 15000]` ms — bounded, not exponential-unbounded, and delivery is `Promise.all`-parallel per subscription rather than per-event fan-out multiplication. |
| 12 | SSRF protection on delivery URL | **MISSING — see Finding CRYPTO-07** | `sendToWebhook` calls `fetch(url, ...)` directly on the developer-supplied `sub.url` with no validation against internal/private IP ranges, no DNS-rebinding protection, and no restriction on redirect-following (Node's `fetch` follows redirects by default). |
| 13 | Internal-header leakage in delivery | **VERIFIED safe** | Only `Content-Type` and `X-Webhook-Signature` are sent as headers — no internal AuthCore headers (auth cookies, internal tokens) are attached to the outbound request. |

---

## Findings

### Finding CRYPTO-01
```
Finding ID: CRYPTO-01
Title: encryption.service.ts provides no associated-data (AAD) binding, allowing ciphertext to be swapped between database records
Severity: MEDIUM
Confidence: High
Affected assets: SigningKey.privateKey, ApplicationOAuthProvider.providerClientSecretEnc (and any future field using this service)
Affected components: packages/server/src/lib/encryption.service.ts (encrypt/decrypt)
Attack prerequisites: A database write attacker (per THREAT-MODEL.md's attacker model) able to copy an encrypted column value from one row to another.
Attack scenario: encrypt()/decrypt() take no AAD/context parameter. AES-GCM's authentication tag binds ciphertext+IV together but nothing else — it does not bind the ciphertext to the specific database row/owner it belongs to. A database write attacker could copy Client A's encryptionIv+privateKey (or Application A's providerClientSecretEnc) verbatim into Client B's/Application B's row; decrypt() would succeed with a valid auth tag, since the shared KEY_ENCRYPTION_KEY decrypts it correctly regardless of which row it's read from — the swap is undetectable by the cryptographic layer itself.
Technical evidence: encryption.service.ts encrypt(text: string) / decrypt(encryptedText, ivHex, authTagHex) — no third "associated data" argument at any call site; grep for setAAD/additionalData across src returns zero matches.
Current controls: None at the cryptographic layer. Application-layer integrity (e.g. whether such a swap would be independently caught by some other check) was not confirmed either way in this pass.
Why controls are insufficient: AEAD's full security value (including record-binding) is only realized when associated data ties ciphertext to its context; omitting it reduces the design to confidentiality+tamper-detection without cross-record swap detection.
Impact: A database write attacker (already a severe precondition per THREAT-MODEL.md) gains an additional, harder-to-detect manipulation primitive: silently substituting one tenant's signing key or provider secret into another's row, potentially enabling that tenant's tokens to be forged with a different tenant's key, or one Application's federated-login flow to authenticate against a different Application's provider credentials.
Likelihood: Low standalone (requires DB write access, an already-severe precondition), but meaningfully raises the impact ceiling of that precondition.
Recommended remediation: Add an AAD parameter to encrypt()/decrypt() bound to the owning record's stable identifier (e.g. clientId or applicationId + field name), and reject decryption if the AAD doesn't match the expected context.
Verification test: Encrypt a value for record A, copy the ciphertext/IV/authTag into record B's row, and confirm decryption now fails once AAD is implemented (currently it would succeed).
Related standards: NIST SP 800-38D (GMAC/AAD guidance); instructions.md Part 6 ("associated data prevents ciphertext swapping between records").
```

### Finding CRYPTO-02
```
Finding ID: CRYPTO-02
Title: No key versioning — rotating KEY_ENCRYPTION_KEY would permanently destroy all existing encrypted data with no migration path
Severity: MEDIUM
Confidence: High
Affected assets: SigningKey.privateKey, ApplicationOAuthProvider.providerClientSecretEnc
Affected components: packages/server/src/lib/encryption.service.ts
Attack prerequisites: None — this is an operational/resilience gap triggered by an operator action (key rotation), not an attacker action; included here because instructions.md explicitly requires evaluating rotation-readiness as a security property.
Attack scenario: If an operator rotates KEY_ENCRYPTION_KEY (whether routinely or in response to a suspected compromise of that key), every existing SigningKey.privateKey and ApplicationOAuthProvider.providerClientSecretEnc ciphertext becomes permanently undecryptable — decrypt() will throw an auth-tag-mismatch error for every row, with no fallback to a prior key version because none is ever recorded. There is no envelope-encryption or key-ID-prefix structure that would let old ciphertext continue decrypting under the retired key while new ciphertext uses the new one.
Technical evidence: Storage format is iv:authTag:ciphertext with no key-version segment (key.repository.ts encryptionIv: `${iv}:${authTag}` pattern; client-oauth-provider.service.ts `${iv}:${authTag}:${encrypted}` pattern) — neither includes any identifier of which key encrypted it.
Current controls: None.
Why controls are insufficient: The precise scenario where key rotation is most needed — a suspected compromise of KEY_ENCRYPTION_KEY itself — is also the scenario where this design forces an operator to choose between "rotate and lose all encrypted data" (bricking every Application's federated login and every OAuth Client's signing key) or "don't rotate and leave the compromised key in place."
Impact: Directly undermines the platform's ability to respond to an encryption-key compromise without a significant, all-at-once outage across every tenant's signing keys and federated-provider credentials.
Likelihood: N/A for exploitation (this is a resilience gap, not an attack path) — but the operational likelihood of eventually needing to rotate this key is high over the platform's lifetime.
Recommended remediation: Add a key-version identifier to the ciphertext format (or maintain a small keyed-key registry), support decrypting under any previously-known key version while encrypting new/updated values under the current version, and provide a background re-encryption migration path.
Verification test: Simulate a KEY_ENCRYPTION_KEY rotation in a test environment and confirm previously-encrypted rows remain decryptable once versioning is implemented (currently they would not).
Related standards: instructions.md Part 6 ("key rotation supports decrypting old records and encrypting new records", "envelope encryption is evaluated").
```

### Finding CRYPTO-03
```
Finding ID: CRYPTO-03
Title: AES-GCM IV length is 16 bytes rather than the standard 12 bytes
Severity: LOW
Confidence: High
Affected assets: SigningKey.privateKey, ApplicationOAuthProvider.providerClientSecretEnc ciphertext
Affected components: packages/server/src/lib/encryption.service.ts
Attack prerequisites: None — hardening observation, not an exploitable weakness under Node's GCM implementation.
Attack scenario: N/A — not a break; Node's crypto module correctly supports non-96-bit GCM IVs by internally deriving the counter via GHASH, so confidentiality and authenticity both remain intact with a 16-byte IV. This is flagged purely because it deviates from the NIST SP 800-38D-recommended 96-bit IV size, which is the size most GCM implementations and interoperability guidance are optimized around, and because a fresh random 16-byte IV per encryption (as verified here) is the property that actually matters for security, not the specific length.
Technical evidence: crypto.randomBytes(16) used to build the IV (encryption.service.ts), vs. the standard 12-byte recommendation.
Current controls: N/A.
Why controls are insufficient: N/A — not a control gap.
Impact: None identified beyond minor computational overhead from the non-96-bit GHASH derivation path; included for completeness per the audit's cryptographic-inventory requirement, not as a vulnerability.
Likelihood: N/A.
Recommended remediation: Optional hardening — switch to a 12-byte IV for standard-size alignment if a future crypto-layer change is made for other reasons (e.g. alongside CRYPTO-01/CRYPTO-02); not independently worth a dedicated change.
Verification test: N/A.
Related standards: NIST SP 800-38D §8.2 (recommended IV construction).
```

### Finding CRYPTO-04
```
Finding ID: CRYPTO-04
Title: Webhook subscription secrets are stored fully in plaintext in the database
Severity: HIGH
Confidence: High
Affected assets: WebhookSubscription.secret for every developer's webhook integration
Affected components: packages/server/src/webhooks/webhooks.controller.ts (creation), webhooks.repository.ts (persistence)
Attack prerequisites: Database read access (per THREAT-MODEL.md's "database read attacker").
Attack scenario: Unlike every other credential-like secret in the schema (which is at minimum hashed, or in the case of SigningKey/ApplicationOAuthProvider, AES-256-GCM encrypted via encryptionService), WebhookSubscription.secret is written to the database exactly as generated — no encryptionService call exists anywhere in the webhooks module. A database-read compromise immediately yields every developer's webhook signing secret, letting the attacker forge arbitrary, validly-signed webhook events to any receiver that trusts AuthCore's signature — a direct integrity attack on every downstream system that consumes AuthCore webhooks.
Technical evidence: webhooks.repository.ts persists secret as received from webhooks.controller.ts's crypto.randomBytes(32) generation, with no encryptionService.encrypt call anywhere in packages/server/src/webhooks/.
Current controls: None — this field is the one clear outlier among the platform's secret-storage patterns, all of which apply either hashing or authenticated encryption elsewhere.
Why controls are insufficient: A webhook secret does need to remain recoverable in plaintext at signing time (unlike a password, which only ever needs comparison) — but that is exactly the case encryptionService (already used for the structurally identical ApplicationOAuthProvider.providerClientSecretEnc, also a recoverable-at-use-time developer secret) was built for. There is no technical reason this field diverges from that established pattern.
Impact: A database-read compromise directly enables forged webhook deliveries to every affected developer's receiver endpoint, potentially triggering false account/security events, false payment/entitlement signals, or any other action the receiver takes in response to a "validly signed" AuthCore webhook.
Likelihood: Tied to the broader database-read-attacker likelihood assessed in THREAT-MODEL.md; not independently likely, but removes a layer of defense-in-depth that every comparable secret in the schema already has.
Recommended remediation: Encrypt WebhookSubscription.secret at rest using the existing encryptionService (matching the ApplicationOAuthProvider pattern), decrypting only at signing time.
Verification test: Confirm via direct DB query after remediation that the webhook_subscription.secret column no longer contains the raw signing-secret value.
Related standards: instructions.md Part 6 ("webhook secrets" explicitly listed as an item requiring hashing/encryption assessment); OWASP ASVS 5 V6 (Cryptography at Rest).
```

STATUS: CODE-LEVEL REMEDIATION COMPLETE, NOT YET FULLY CLOSED (Ticket SEC-018, docs/security/SECURITY-REMEDIATION-BACKLOG.md) — identical shape to Ticket SEC-017's MFA-secret remediation.

What changed: `packages/server/src/webhooks/webhooks.service.ts` now encrypts `WebhookSubscription.secret` at rest using the existing `encryptionService` (AES-256-GCM), matching the pattern already used for `ApplicationOAuthProvider.providerClientSecretEnc` and (as of Ticket SEC-017) `User.mfaSecret`. Three new helpers — `packWebhookSecret`, `isEncryptedWebhookSecret`, `unpackWebhookSecret` — implement the identical `iv:authTag:ciphertext` storage convention used elsewhere. `webhooks.controller.ts::createSubscription` now calls `packWebhookSecret` before persisting, while still returning the raw plaintext secret once in the response body (the caller genuinely needs it to configure their receiver — only the database copy is encrypted). `webhooks.service.ts::deliverEventForClient` now calls `unpackWebhookSecret(sub.secret)` before computing the outbound HMAC signature, so decryption happens only transiently at signing time. The `prisma/schema.prisma` comment on `WebhookSubscription.secret` was corrected to describe the actual encrypted format.

Migration strategy (dual-read, not a hard cutover — same reasoning as SEC-017): `unpackWebhookSecret` accepts both the new encrypted format (exactly two colons) and a legacy plaintext hex value (`crypto.randomBytes(32).toString('hex')`, never contains a colon), returning the legacy value as-is. A hard cutover would have broken HMAC signature generation for every webhook subscription created before this fix shipped — an incorrectly-decrypted secret produces an invalid signature the receiver silently rejects, exactly the failure mode the ticket calls "equally sensitive as the MFA migration in SEC-017." A standalone, idempotent backfill script, `packages/server/scripts/migrate-webhook-secrets.ts` (identical shape to `migrate-mfa-secrets.ts`), was added to perform the actual migration — safe to re-run and safe to run live, since `unpackWebhookSecret`'s dual-read means a subscription is signable correctly regardless of which format its row is in at delivery time.

Tests added: `packages/server/src/webhooks/__tests__/webhook-secret-encryption.test.ts` (7 tests) — pure pack/unpack round-trip correctness (fresh IV per call, GCM tamper detection), and — the specific migration-correctness proof this ticket requires — `webhookService.sendToWebhook` producing a byte-identical, receiver-verifiable HMAC signature whether the subscription's stored secret is freshly-encrypted or still a legacy plaintext row. `packages/server/src/webhooks/__tests__/webhook-create-secret-encrypted.test.ts` (1 test) — confirms `createSubscription` persists an encrypted value while still returning the correct raw secret to the caller. While implementing this, a latent 1-in-256 flakiness bug was found and fixed in both this new test suite and the sibling SEC-017 `mfa-secret-encryption.test.ts`'s tamper-detection test (the original tamper method could coincidentally reproduce the untampered ciphertext if the original random byte happened to already equal the replacement value). Full suite: 123/123 passing, stable across repeated runs.

Update (2026-07-20): `scripts/migrate-webhook-secrets.ts` has now been run against a real (local dev) PostgreSQL database — it found zero `WebhookSubscription` rows at all (no webhook has ever been created in this dev/seed database), so it correctly reported "nothing to do" and exited cleanly on its own (unlike SEC-017's sibling script, this one's import chain doesn't pull in the Redis client, so no equivalent hang-on-exit bug applies here).

Why this finding is still NOT marked fully REMEDIATED: identical reasoning to SEC-017 — the code fix, at-rest format, and test coverage are complete and verified, and the backfill script is now confirmed to run correctly against a real database, but because this specific database has no webhook subscription at all, this run does not demonstrate the script's actual encrypt-and-write path against real data, nor does it say anything about any other environment. Until an operator runs it to completion in every environment that actually has webhook subscriptions and confirms zero legacy rows remain, (a) any already-compromised database dump taken before migration in such an environment still contains plaintext webhook secrets, and (b) the plaintext-fallback branch in `unpackWebhookSecret` must remain in the code as a smaller residual exposure surface compared to a hard cutover.
```

### Finding CRYPTO-05
```
Finding ID: CRYPTO-05
Title: Webhook signature comparison throws on mismatched input length instead of failing gracefully
Severity: LOW
Confidence: Medium (mechanism confirmed; whether any inbound caller of verifySignature exists and would crash was not confirmed)
Affected assets: Any endpoint that calls webhookService.verifySignature on caller-supplied input
Affected components: packages/server/src/webhooks/webhooks.service.ts (verifySignature)
Attack prerequisites: Ability to submit an arbitrary-length string to whatever endpoint (if any) calls verifySignature on untrusted input.
Attack scenario: crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) throws a RangeError if the two buffers are not the same byte length. An attacker submitting a signature header shorter or longer than the expected 64-character hex digest would trigger an unhandled exception rather than a clean "invalid signature" rejection, unless the caller wraps this in its own try/catch. Whether such a caller exists and handles this correctly was not confirmed in the files read for this phase — verifySignature's only located definition site is in webhooks.service.ts; no inbound call site consuming attacker-supplied signatures was found in packages/server/src (this function may be intended for external consumers, e.g. documentation/reference for developers verifying AuthCore's own webhook signatures, rather than for verifying inbound requests to AuthCore).
Technical evidence: webhooks.service.ts verifySignature(): crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) with no length pre-check and no surrounding try/catch in the function itself.
Current controls: Standard Express error-handling middleware would catch an unhandled throw and return a generic 500 rather than crashing the process — so worst case is a noisy/incorrect error response, not a full outage, assuming Express's default error boundary is intact.
Why controls are insufficient: A length pre-check (rejecting immediately on mismatch, before calling timingSafeEqual) is trivial and avoids relying on outer error-handling middleware to convert an unexpected exception into the correct semantic result (invalid signature, not a server error).
Impact: Low — likely produces an incorrect HTTP status/response shape for malformed signatures rather than a security bypass, assuming no caller currently exists that is actually exposed to untrusted input through this function.
Likelihood: Low, contingent on an actual inbound caller existing (not confirmed).
Recommended remediation: Add a length check before calling timingSafeEqual, returning false directly on mismatch.
Verification test: Call verifySignature with a signature string of a different length than the expected digest; confirm it returns false rather than throwing, once remediated.
Related standards: instructions.md Part 11 ("signature comparison is timing-safe" — this finding is about a related but distinct correctness gap, not the timing-safety property itself, which is otherwise satisfied).
```

### Finding CRYPTO-06
```
Finding ID: CRYPTO-06
Title: No webhook secret rotation mechanism with overlap support
Severity: LOW
Confidence: High
Affected assets: WebhookSubscription.secret
Affected components: packages/server/src/webhooks (entire module — no rotation endpoint found)
Attack prerequisites: None — availability/operational gap.
Attack scenario: If a developer suspects their webhook secret has leaked, there is no in-product way to rotate it while keeping delivery running during a transition window (dual-secret acceptance) — the only options visible in the traced code are delete-and-recreate the subscription (losing delivery history/config) or leave a suspected-compromised secret in place.
Technical evidence: No rotate/regenerate-secret route or service method found anywhere in packages/server/src/webhooks.
Current controls: None.
Why controls are insufficient: N/A — the control is absent.
Impact: Increases the operational cost and blast-radius duration of a suspected webhook-secret leak.
Likelihood: N/A (availability of a feature, not an attack probability).
Recommended remediation: Add a rotate-secret action that supports a brief dual-secret acceptance window, mirroring the signing-key rollover pattern already used for SigningKey.
Verification test: N/A until implemented.
Related standards: instructions.md Part 11 ("secret rotation supports overlap").
```

### Finding CRYPTO-07
```
Finding ID: CRYPTO-07
Title: Webhook delivery has no SSRF protection on developer-supplied destination URLs
Severity: MEDIUM
Confidence: High
Affected assets: Internal network resources reachable from the packages/server host
Affected components: packages/server/src/webhooks/webhooks.service.ts (sendToWebhook)
Attack prerequisites: Ability to register or control a webhook subscription URL for an Application/OAuth Client (a developer-level capability, not requiring platform compromise).
Attack scenario: sendToWebhook calls fetch(url, ...) directly on the stored sub.url with no validation against internal/private IP ranges (RFC 1918, link-local, loopback), no DNS-rebinding protection, and Node's fetch follows redirects by default with no restriction — a developer (malicious or whose account is compromised) could register a webhook URL pointing at an internal service, cloud metadata endpoint (e.g. 169.254.169.254), or another internal AuthCore component, and have the platform's own server make authenticated-by-network-position requests to it on every triggering event, potentially exfiltrating response status/timing or triggering unintended internal actions.
Technical evidence: webhooks.service.ts sendToWebhook(subscriptionId, url, payload, secret): const response = await fetch(url, {...}) — url comes directly from the stored WebhookSubscription.url with no validation function called beforehand anywhere in this file.
Current controls: None found — no allowlist, no private-IP-range rejection, no redirect restriction.
Why controls are insufficient: The control is entirely absent, not merely weak.
Impact: A standard SSRF outcome — potential access to internal services, cloud provider metadata endpoints, or other components not intended to be reachable from developer-controlled input, entirely from a normal (non-privileged) webhook-registration action.
Likelihood: Medium — requires only ordinary developer-level access to register a webhook URL, no special privilege or existing compromise needed.
Recommended remediation: Validate webhook URLs at registration time (reject private/internal IP ranges, loopback, link-local, and non-HTTP(S) schemes) and re-validate the resolved IP at request time (to prevent DNS-rebinding bypassing a registration-time-only check); disable or cap redirect-following on the outbound fetch.
Verification test: Register a webhook URL pointing at 127.0.0.1 or a private RFC 1918 address; confirm registration or delivery is rejected once remediated (currently it would succeed).
Related standards: instructions.md Part 11 ("SSRF protections prevent internal/private-network access", "DNS rebinding is considered"); OWASP ASVS 5 V12 (SSRF).
```

### Finding CRYPTO-08
```
Finding ID: CRYPTO-08
Title: Explicit-kid signing-key lookup path does not verify OAuth Client ownership
Severity: LOW
Confidence: Medium (mechanism confirmed via code; no exploitable caller located)
Affected assets: SigningKey.privateKey across all OAuth Clients
Affected components: packages/server/src/keys/key.service.ts (getKeyForSigning), key.repository.ts (findByKidWithDecryptedKey)
Attack prerequisites: A code path (not confirmed to exist) that calls getKeyForSigning(oauthClientId, kid) with a kid value not actually belonging to that oauthClientId.
Attack scenario: The standard signing-key-selection path (findActiveWithDecryptedKey) correctly filters by oauthClientId. A secondary function intended for administrative/rotation use, getKeyForSigning, has a branch that looks up a key purely by an explicitly-supplied kid (findByKidWithDecryptedKey(kid)) without cross-checking that the resolved key's oauthClientId matches the oauthClientId argument also passed in. If any caller ever supplies a kid influenced by client input (rather than always an internally-trusted value), this could return and use a different client's decrypted private signing key.
Technical evidence: key.service.ts getKeyForSigning(oauthClientId, kid) — comment marks it "admin/rotation only"; key.repository.ts findByKidWithDecryptedKey(kid) filters only on kid, no oauthClientId predicate.
Current controls: The function is documented/commented as admin/rotation-only, suggesting the intended callers are trusted internal code, not request-driven with attacker-influenced parameters.
Why controls are insufficient: A comment is not an enforced boundary; the function itself performs no ownership cross-check that would make it safe even if called with untrusted input in the future.
Impact: If exploitable, this would allow signing tokens for one OAuth Client using another Client's private key — a cross-tenant token-forgery primitive. Severity is capped at LOW here specifically because no caller passing untrusted kid input into this function was found in the files read for this phase; this should be re-escalated if such a caller is found in a later pass.
Likelihood: Low, contingent on an as-yet-unlocated caller.
Recommended remediation: Add an explicit oauthClientId match check inside findByKidWithDecryptedKey/getKeyForSigning regardless of caller trust assumptions, as defense in depth.
Verification test: Call getKeyForSigning(clientA_id, clientB_kid) directly and confirm it currently returns Client B's key (demonstrating the gap) or rejects it (once remediated).
Related standards: instructions.md Part 6 ("signing operations have strict authorization boundaries").
```

STATUS: REMEDIATED (Ticket SEC-020, docs/security/SECURITY-REMEDIATION-BACKLOG.md).

What changed: `key.service.ts::getKeyForSigning`'s explicit-`kid` branch now verifies `key.oauthClientId === oauthClientId` after resolving the key via `findByKidWithDecryptedKey`, before returning it. A mismatch throws the identical `404 key_not_found` error used for a genuinely unknown `kid` — deliberately not a distinct error code or message, so this check can never be used to confirm a given `kid` exists under a different client. `findByKidWithDecryptedKey` itself was left unchanged (the check lives in the service layer, matching the pattern of other ownership checks already added throughout this engagement, e.g. SEC-013's `revokeToken`).

Confirmed during implementation: a repo-wide grep found `getKeyForSigning` still has **zero callers anywhere in the codebase** — the exploitability gap this finding described remains theoretical, matching its own "no exploitable caller located" confidence note. The fix was still implemented exactly as the ticket required, as defense-in-depth regardless of current caller-trust assumptions.

Tests added: `packages/server/src/keys/__tests__/get-key-for-signing-ownership.test.ts` (3 tests) — the ticket's own required scenario (`getKeyForSigning(clientA_id, clientB_kid)` rejected), confirmation that a cross-client `kid` and a genuinely-unknown `kid` produce identical error shape (no ownership leak via a different error code), and that a `kid` genuinely belonging to the requested client still succeeds. Full suite: 133/133 passing.

No schema change, no data migration, no live-database dependency. This finding can be closed in full.
```

### Finding CRYPTO-09
```
Finding ID: CRYPTO-09
Title: Encryption key used directly as AES key material with no key-derivation function
Severity: INFORMATIONAL
Confidence: High
Affected assets: All data protected by encryption.service.ts
Affected components: packages/server/src/lib/encryption.service.ts
Attack prerequisites: N/A — hardening observation.
Attack scenario: N/A — ENCRYPTION_KEY = process.env.KEY_ENCRYPTION_KEY is validated as a 64-character hex string (32 bytes) and used directly as the AES-256 key via Buffer.from(ENCRYPTION_KEY, 'hex'). This is not unsafe provided the environment value genuinely has full 256-bit entropy (e.g., generated via a CSPRNG at provisioning time, not a human-chosen passphrase) — but the code provides no defense-in-depth via a KDF (HKDF/scrypt) that would also protect against a lower-entropy source value.
Technical evidence: encryption.service.ts: Buffer.from(ENCRYPTION_KEY, 'hex') used directly as the cipher key, no KDF call.
Current controls: A format check (64 hex chars) enforces the correct byte length but not entropy quality.
Why controls are insufficient: N/A given current assumed provisioning; flagged only as a defense-in-depth observation.
Impact: None under the assumption the env value is already a properly-generated 256-bit random key (consistent with Phase 1's evidence that this is a generated key, not a passphrase).
Likelihood: N/A.
Recommended remediation: Optional — pass the raw secret through HKDF before use as the AES key, providing a safety margin if the source value's provisioning process ever changes.
Verification test: N/A.
Related standards: NIST SP 800-108 (KDF guidance) — advisory only, not a deviation from a mandatory requirement.
```

---

## Tests Run and Test Gaps

**Tests run:** None — same repo-wide absence of test infrastructure documented in every prior-phase document.

**Test gaps specific to this domain:**
- Ciphertext-swapping-between-records (CRYPTO-01) — no test exists; straightforward to add once AAD is implemented, as a regression test.
- Old-key decryption after a simulated `KEY_ENCRYPTION_KEY` rotation (CRYPTO-02) — no test exists; currently would demonstrate total data loss, which is itself useful to document even before remediation.
- Webhook signature timing-safety and length-mismatch handling (CRYPTO-05) — no test exists.
- Signing-key rollover (old key still verifies tokens signed before rotation; new key signs new tokens) — flagged in Phase 2 as a test gap, restated here since Phase 3 confirmed the underlying mechanism in more detail; still no test exists.
- Explicit-`kid` cross-client signing-key retrieval (CRYPTO-08) — no test exists; would need a synthetic caller since no real caller with untrusted input was located.
- Webhook SSRF (CRYPTO-07) — no test exists; recommend an integration test registering a webhook pointed at a loopback/private address and asserting rejection once remediated.

**Conformance/standards testing recommended for later phases:** None specific to this document beyond what's already listed in `OAUTH-OIDC-SECURITY-REVIEW.md` (JWKS/signing-key conformance as part of an eventual OIDC conformance suite run).
