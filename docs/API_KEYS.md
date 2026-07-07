# API Keys — v1

This document covers the API Keys feature added to the AuthCore Developer Console
(`apps/authcore-console`), under an application's **API Keys** tab
(`/clients/[id]/api-keys`) — API keys belong to a specific application, not the
workspace as a whole. It's a v1: key issuance and lifecycle management only. It
intentionally does **not** yet authenticate any real request — see
[Scope & what's deferred](#scope--whats-deferred) below.

---

## 1. What this is for

API Keys let a developer represent *themselves* to AuthCore without a browser
session — for scripts, CI/CD pipelines, deployment tooling, and other
server-to-server callers. They are conceptually similar to a Stripe secret key
or a GitHub personal access token.

**API Keys are not OAuth Clients.** OAuth Clients (`/clients` in the console)
authenticate *end users* through the authorization-code flow. API Keys
authenticate the *developer/automation* calling AuthCore's own management
surface directly.

---

## 2. What a developer can see and do (v1)

At **`/clients/[id]/api-keys`** in the console (the API Keys tab of a specific
application):

- See a list of every API key belonging to that application: name, optional
  description, a masked key prefix (e.g. `ak_live_3f9a****************`),
  status, when it was created, when it was last used (`"Never"` if it hasn't
  been), and when it expires (`"Never"` if it doesn't).
- Click **"Create API Key"** to open `/clients/[id]/api-keys/new`:
  1. Enter a **name** (required) and **description** (optional).
  2. Choose an **expiration**: 30 / 90 / 180 / 365 days, or Never.
  3. Submit to generate the key.
- **The raw key is shown exactly once**, immediately after creation, with a
  copy button and an explicit warning that it won't be shown again. After
  leaving that screen, only the masked prefix is ever retrievable again —
  the server never stores the raw value.
- **Revoke** a key from the list (with an inline confirm step). Revocation is
  permanent in this version — there is no "un-revoke."
- Status is shown per key: **Active**, **Revoked**, or **Expired** (computed
  from `expiresAt` — no cron job needed to "expire" a key).

A key a developer can't see again after creation: the raw secret itself. Only
the first 12 characters (`ak_live_` + 4 hex chars) are persisted in plaintext
for identification; the rest exists only in the response of the create call.

---

## 3. Data model

`packages/server/prisma/schema.prisma`:

```prisma
model ApiKey {
  id          String    @id @default(uuid()) @db.Uuid
  name        String
  description String?
  keyPrefix   String    @map("key_prefix")   // e.g. "ak_live_3f9a" — shown masked in the UI
  keyHash     String    @unique @map("key_hash") // SHA-256 of the full raw key
  ownerId     String    @map("owner_id") @db.Uuid
  owner       User      @relation(fields: [ownerId], references: [id])
  clientId    String    @map("client_id") @db.Uuid
  client      Client    @relation(fields: [clientId], references: [id])
  lastUsedAt  DateTime? @map("last_used_at")
  expiresAt   DateTime? @map("expires_at")    // null = never expires
  revokedAt   DateTime? @map("revoked_at")
  createdAt   DateTime  @default(now()) @map("created_at")

  @@index([ownerId])
  @@index([clientId])
  @@index([keyHash])
  @@map("api_keys")
}
```

Notes on the design:

- **Client (application) scoped** — same pattern as `WebhookSubscription`.
  A key belongs to one OAuth client/application, not the developer's whole
  workspace. `ownerId` is kept for convenient ownership checks without a join.
- **`keyHash` only, never the raw key** — identical pattern to refresh tokens:
  SHA-256 at rest, so a database leak doesn't leak usable keys.
- **No `status` column.** Status (`ACTIVE` / `REVOKED` / `EXPIRED`) is
  *derived* at read time from `revokedAt`/`expiresAt` (see
  `packages/server/src/api-keys/api-keys.controller.ts`, `statusOf()`). This
  keeps the schema minimal for v1 while leaving room to add a real `DISABLED`
  state later (see below) without a data migration for what already exists.
- **No permissions/scopes column yet** — deliberately omitted for v1 (see
  §5). Adding it later is a straightforward additive migration.

Migration: `packages/server/prisma/migrations/20260702020000_add_api_keys/`.

Two new `AuditAction` enum values were added alongside: `API_KEY_CREATED`,
`API_KEY_REVOKED`. The existing `API_KEY` `AuditResourceType` (already present
from an earlier audit-log redesign) is used as the `resourceType` on these
events.

---

## 4. Backend

`packages/server/src/api-keys/`:

| File | Responsibility |
|---|---|
| `api-keys.repository.ts` | Raw Prisma CRUD: `create`, `findByClient`, `findById`, `revoke` |
| `api-keys.controller.ts` | Key generation (`ak_live_` + 24 random bytes hex), hashing, expiry-string mapping, status derivation, response shaping |
| `api-keys.routes.ts` | `POST /`, `GET /`, `DELETE /:apiKeyId` — mounted at `/clients/:id/api-keys`, behind the existing cookie-session `authenticate` middleware plus `requireClient` (verifies the caller owns that application) |

Mounted from `packages/server/src/clients/clients.routes.ts` as
`clientRoutes.use("/:id/api-keys", apiKeyRoutes)`.

### Endpoints

- **`POST /clients/:id/api-keys`** — body `{ name, description?, expiresIn?: "30d"|"90d"|"180d"|"365d"|"never" }`.
  Returns the created key's metadata **plus the raw `key` value** (only ever
  returned here). Logs `API_KEY_CREATED` with `clientId` set to `:id`.
- **`GET /clients/:id/api-keys`** — lists that application's keys, masked, with
  computed `status`. Never returns `keyHash` or the raw key.
- **`DELETE /clients/:id/api-keys/:apiKeyId`** — revokes (sets `revokedAt`); a
  404 if the key doesn't exist, isn't owned by the caller, or belongs to a
  different application than `:id`. Idempotent — revoking an already-revoked
  key just returns its current state without re-logging. Logs `API_KEY_REVOKED`.

All routes require an authenticated console session (cookie-based) and
ownership of the application in the URL, the same as every other per-app
console-management endpoint (signing keys, webhooks). Creating or revoking a
key is an action *taken through the console*, not an action *taken by the key
itself* — the key isn't usable as credentials for anything yet (see below).

### Audit logging

`packages/server/src/audit/audit.service.ts` gained `logApiKeyCreated` /
`logApiKeyRevoked`, both `category: "CONSOLE"`, `resourceType: "API_KEY"`.
`API_KEY_REVOKED` is logged at `WARNING` severity (destructive action),
`API_KEY_CREATED` at the default `INFO`. These show up in that application's
Audit Logs tab (`/clients/[id]/audit-logs`).

---

## 5. Scope & what's deferred

This is intentionally a **phased v1** — issuance and lifecycle only. The
following were scoped out on purpose and are not wired up:

| Deferred | Why |
|---|---|
| **The key doesn't authenticate anything yet.** No `authenticateApiKey` middleware exists, and no endpoint checks a `keyHash` against an incoming `Authorization` header. | There's no "Management API" surface today for a key to call — building bearer-key auth before there's something to protect would be scaffolding with no consumer. |
| **Permissions / scopes** (the grouped-checkbox picker in the original spec) | v1 keys are all-or-nothing, like a single admin-level secret. Fine-grained permissions need an actual authorization check somewhere to mean anything — see above. |
| **`DISABLED` status** (reversible pause) vs. the current permanent **Revoke** | Only one destructive, permanent action exists in v1. Disable/re-enable needs a real column and toggle UI; deferred until there's demand. |
| **Regenerate** (rotate secret, keep the same key row) | Not build yet — today, revoking and creating a new key is the only path. |
| **Per-key details page** (Overview / Permissions / Usage / Audit Logs tabs) | The list page shows everything v1 tracks. A details page is straightforward to add once Usage/Permissions exist to fill it. |
| **Usage analytics** (requests today/this month, charts, response time, error rate) | Requires request-tracking middleware keyed by API key, which doesn't exist until keys actually authenticate requests. |
| **`lastUsedAt` population** | The column exists on the model but nothing currently writes to it, since nothing consumes the key yet. Will start populating once bearer-key auth is wired up. |
| **"Created By" attribution, Download button, IP/User-Agent restriction, environment scoping, key-health warnings** | Listed as "Future Enhancements" in the original spec; not started. |

None of this requires reworking what's shipped — the schema, controller, and
UI were deliberately kept simple so each of the above is an additive change
(new columns, a new middleware, a new page) rather than a rewrite.
