# Audit & Security Logging — Full Inventory

This document is a complete inventory of every audit/security logging mechanism in the
OAuth 2.0 application: what is logged, from where, what metadata is captured, how logs are
exposed via API, how they're displayed in the console UI, and what is currently missing.

There is **one unified audit log system** in this codebase — there is no separate "console log"
vs "account log" table. A single `audit_logs` table stores every event; the console frontend
splits them into categories (Account Security / Session Activity / Connected Apps) purely for
display purposes.

---

## 1. Data model

`packages/server/prisma/schema.prisma`

```prisma
model AuditLog {
  id        String      @id @default(uuid()) @db.Uuid
  userId    String?     @map("user_id") @db.Uuid
  user      User?       @relation(fields: [userId], references: [id])
  clientId  String?     @map("client_id") @db.Uuid
  client    Client?     @relation(fields: [clientId], references: [id])
  action    AuditAction
  status    String      // "success" | "failure" | "pending"
  ip        String?
  userAgent String?     @map("user_agent")
  details   Json?       // free-form context, e.g. { reason }, { scopes }
  createdAt DateTime    @default(now())

  @@index([userId])
  @@index([clientId])
  @@index([action])
  @@index([status])
  @@index([createdAt])
  @@map("audit_logs")
}
```

### Fields captured per entry

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | Primary key |
| `userId` | UUID (nullable) | The account the event is about / performed by. Null for system-level events (e.g. key rotation). |
| `clientId` | UUID (nullable) | The OAuth client involved, if any. |
| `action` | `AuditAction` enum | Event type — see §2 |
| `status` | string | `"success"`, `"failure"`, or `"pending"` |
| `ip` | string (nullable) | Request IP, from `req.ip` |
| `userAgent` | string (nullable) | From `req.get("User-Agent")` |
| `details` | JSON (nullable) | Free-form extra context (varies per event — see §2) |
| `createdAt` | timestamp | Auto-set on insert |

No severity field, no correlation/trace ID, and no explicit "actor vs target" distinction
beyond `userId`/`clientId`.

---

## 2. Event types (`AuditAction` enum)

24 event types are defined. **Only 8 are actually wired up to code paths that fire them** —
the rest exist in the schema/service but are never called (dead code / gaps, see §6).

| Enum value | UI label | Status | Fired by |
|---|---|---|---|
| `LOGIN` | Sign in | ✅ active | `auth.controller.ts` |
| `FAILED_LOGIN` | Failed sign-in | ✅ active | `user.service.ts` |
| `ACCOUNT_LOCKED` | Account locked | ✅ active | `user.service.ts` |
| `ACCOUNT_UNLOCKED` | Account unlocked | ❌ not called | — (no unlock flow exists) |
| `TOKEN_ISSUED` | Token issued | ✅ active | `token.controller.ts` |
| `TOKEN_REFRESHED` | Token refreshed | ✅ active | `refresh-token.controller.ts` |
| `TOKEN_REVOKED` | Token revoked | ❌ not called | method exists, no call site |
| `TOKEN_REUSE_DETECTED` | Token reuse detected | ✅ active | `refresh-token.controller.ts` (security incident: refresh token replay) |
| `AUTH_CODE_GENERATED` | Auth code generated | ✅ active | `authorize.controller.ts` |
| `CONSENT_GRANTED` | Consent granted | ✅ active | `authorize.controller.ts` (includes granted `scopes` in `details`) |
| `CONSENT_REVOKED` | Consent revoked | ❌ not called | `profile.controller.ts` revoke flow doesn't log it |
| `MFA_SETUP` | MFA setup | ❌ not called | method exists, no call site |
| `MFA_ENABLED` | MFA enabled | ❌ not called | method exists, no call site |
| `MFA_DISABLED` | MFA disabled | ❌ not called | method exists, no call site |
| `MFA_VERIFIED` | MFA verified | ❌ not called | method exists, no call site |
| `MFA_FAILED` | MFA failed | ❌ not called | method exists, no call site |
| `CLIENT_REGISTERED` | Client registered | ❌ not called | method exists, no call site |
| `CLIENT_UPDATED` | Client updated | ❌ not called | no service method even wraps this action |
| `CLIENT_SECRET_ROTATED` | Secret rotated | ❌ not called | method exists, no call site |
| `PASSWORD_CHANGED` | Password changed | ❌ not called | method exists, no call site |
| `PASSWORD_RESET_REQUESTED` | Password reset requested | ❌ not called | method exists, no call site |
| `PASSWORD_RESET_COMPLETED` | Password reset completed | ❌ not called | method exists, no call site |
| `KEY_ROTATED` | Key rotated | ❌ not called | method exists, no call site |
| `RATE_LIMIT_EXCEEDED` | Rate limit exceeded | ❌ not called | method exists, rate-limit middleware doesn't call it |

---

## 3. Service layer — `audit.service.ts`

`packages/server/src/audit/audit.service.ts`

All logging goes through one low-level primitive:

```ts
async log(data: {
  userId?: string; clientId?: string; action: AuditAction;
  status: "success" | "failure" | "pending";
  ip?: string; userAgent?: string; details?: Record<string, unknown>;
}) {
  auditRepository.create(data).catch((err) => {
    console.error("Audit log failed:", err);
  });
}
```

**Important behavior:** this is fire-and-forget — the promise is not awaited, and DB failures
are swallowed to a `console.error`. If audit log writes fail, the request that triggered them
still succeeds and no one is alerted. This means audit logging is *best-effort*, not guaranteed.

Convenience wrappers (24 total) each pin an `action`/`status` and forward to `log()` — see table
in §2 for which of these are actually invoked anywhere.

---

## 4. Active call sites (what's actually logged today)

| File | Line | Trigger | Call |
|---|---|---|---|
| `src/users/auth.controller.ts` | 134 | Successful password login | `auditService.logLogin(user.id, req.ip, req.get("User-Agent"))` |
| `src/users/user.service.ts` | 111 | Account locked after N failed attempts | `auditService.logAccountLocked(user.id, ip)` |
| `src/users/user.service.ts` | 115 | Failed login (bad password) | `auditService.logLoginFailed(user?.id, ip, userAgent, "invalid_password")` |
| `src/users/refresh-token.controller.ts` | 84 | Refresh token reuse detected | `auditService.logTokenReuseDetected(storedToken.userId, req.ip)` |
| `src/users/refresh-token.controller.ts` | 188 | Refresh token used to mint new tokens | `auditService.logTokenRefreshed(result.userId, result.clientId, req.ip, req.get("User-Agent"))` |
| `src/oauth/controllers/token.controller.ts` | 70 | Authorization-code exchange succeeds | `auditService.logTokenIssued(user.id, client.id, req.ip, req.get("User-Agent"))` |
| `src/oauth/controllers/authorize.controller.ts` | 144 | User approves consent screen | `auditService.logConsentGranted(user_id, oauthSession.clientId, approved_scopes)` |
| `src/oauth/controllers/authorize.controller.ts` | 157 | Authorization code issued | `auditService.logAuthCodeGenerated(user_id, oauthSession.clientId, req.ip, req.get("User-Agent"))` |

Notice `FAILED_LOGIN` doesn't capture `userAgent` in one of the two failure branches, and
`logLoginFailed` may be called with `userId: undefined` when the email doesn't match any
account (so failed logins for non-existent emails are still recorded, just without a `userId`).

---

## 5. API surface — reading logs

`packages/server/src/audit/audit.routes.ts` + `audit.controller.ts`

| Method & path | Auth required | Purpose | Notes |
|---|---|---|---|
| `GET /audit/mine` | Authenticated user | Current user's own logs | Query: `action`, `status`, `from`, `to`, `limit` (default 50), `offset`. Scoped to `req.user.id` server-side. |
| `GET /audit/` | Admin | All logs, any filter | Query: `userId`, `clientId`, `action`, `status`, `from`, `to`, `limit`, `offset` |
| `GET /audit/today` | Admin | All logs from today | No filters |
| `GET /audit/stats` | Admin | Count of events grouped by action | For dashboards |
| `GET /audit/user/:userId` | Admin | Logs for one user | Hard-capped at 100 |
| `GET /audit/client/:clientId` | Admin | Logs for one client | Hard-capped at 100 |

`/audit/mine` is the only endpoint a regular (non-admin) end user can hit — this is what
powers the console's "Audit Logs" page.

---

## 6. Console frontend display

`packages/authcore-console/src/app/(dashboard)/audit-logs/page.tsx`

The console groups the same underlying `AuditLog` rows into three UI sections by `action`:

- **Account Security** — `LOGIN`, `FAILED_LOGIN`, `PASSWORD_*`, `MFA_*`, `ACCOUNT_LOCKED`/`ACCOUNT_UNLOCKED`
- **Session Activity** — `TOKEN_REFRESHED` (system-client sessions)
- **Connected Apps** — `TOKEN_ISSUED`, `CONSENT_GRANTED`, `CONSENT_REVOKED` (per third-party client)

Each section shows the top 5 most recent events with a "See all" modal (paginated, 20/page,
searchable by event type / user email / client name, filterable by status). Displayed fields:
action label, status badge, user email, client name, IP address, relative timestamp.

Because most of the 24 event types are never actually written (§2), several of these UI
categories will appear mostly empty in practice — e.g. the "Account Security" section will
never show a password change or MFA event today, since nothing logs those yet.

---

## 7. Retention / rotation

**There is no retention policy.** Audit logs are inserted and never deleted or archived:

- No TTL/expiry field on `AuditLog`.
- No scheduled job (cron, queue worker) that prunes old rows.
- Compare to `session.repository.ts` (`cleanupExpired()`) and `key.service.ts`
  (`deleteExpiredKeys()`), which *do* clean up their respective tables — audit logs have no
  equivalent.
- Logs accumulate indefinitely; for a production/compliance deployment you'd want an explicit
  retention window (e.g. 90 days or 1 year) and an archival or deletion job.

---

## 8. Gaps / recommendations

Highest-impact gaps, roughly in order of security relevance:

1. **MFA events aren't logged at all** (`MFA_SETUP/ENABLED/DISABLED/VERIFIED/FAILED`). This is
   a meaningful blind spot — you can't see MFA being disabled on an account, which is a common
   account-takeover step.
2. **Password change/reset events aren't logged.** Same concern — no trail for credential
   changes.
3. **`RATE_LIMIT_EXCEEDED` isn't logged** — brute-force/credential-stuffing patterns against
   login or token endpoints won't show up in the audit trail even though the rate limiter is
   presumably blocking them.
4. **`CONSENT_REVOKED` isn't logged** — a user revoking a third-party app's access leaves no
   audit trace.
5. **`TOKEN_REVOKED`, `CLIENT_REGISTERED`, `CLIENT_SECRET_ROTATED`, `KEY_ROTATED` aren't
   logged** — no trail for client secret rotation or signing-key rotation, which matters for
   incident forensics.
6. **`ACCOUNT_UNLOCKED` has no implementation** — there's no unlock flow at all currently, so
   nothing to log yet.
7. **`CLIENT_UPDATED` has no service wrapper** — even implementing it requires adding a new
   `logClientUpdated()` method first.
8. **Fire-and-forget writes with swallowed errors** (`audit.service.ts` `log()`): a DB outage
   silently drops audit events with only a `console.error`, no alerting/metric, no retry.
9. **No retention policy** — unbounded growth of `audit_logs`.
10. **No severity/criticality field** — `TOKEN_REUSE_DETECTED` (a likely attack indicator) is
    stored identically to routine `FAILED_LOGIN` events, making it hard to build alerting on
    top of this table without hardcoding action names.

To close these gaps, the fix is mechanical in each case: call the already-defined
`auditService.log*()` method from the corresponding controller/service (see file locations
listed in §2's "not called" rows) — the service layer and enum already support all of these
event types, they're just not wired up yet.
