# Webhooks — v1

This document covers the Webhooks feature in the AuthCore Developer Console
(`apps/authcore-console`), under **Integrations → Webhooks**. Unlike the API
Keys v1 (issuance/lifecycle only, deliberately inert), webhooks in this v1
**actually deliver real events** — that was the point of building this one:
a feature developers can use today, not scaffolding for later.

---

## 1. What this is for

A webhook lets a developer's backend receive an HTTP POST the moment
something happens on one of their **OAuth clients** — instead of polling
AuthCore's API to find out. Each webhook is a URL + a set of event types the
developer subscribes to; AuthCore signs and POSTs a JSON payload to that URL
whenever a matching event occurs.

---

## 2. What a developer can see and do

At **`/webhooks`** in the console:

- See every webhook they've created: name, optional description, endpoint
  URL, subscribed events (as tags), when it was created, when it last fired,
  and the HTTP status of that last delivery attempt.
- Click **"Create Webhook"** to open `/webhooks/new`:
  1. Enter a **name** (required), **endpoint URL** (required), and optional
     **description**.
  2. Check which **events** to subscribe to, grouped by category (OAuth
     Clients / Tokens & Consent).
  3. Submit to create it.
- **The signing secret is shown exactly once**, immediately after creation,
  with a copy button — used to verify the `X-Webhook-Signature` header on
  every delivery so the developer's endpoint can confirm a payload really
  came from AuthCore and wasn't forged.
- **Delete** a webhook from the list (with an inline confirm). This is
  permanent in v1 — there's no separate "disable and keep the config."

## 3. What actually happens when an event fires

Unlike the events listed in `instructions.md` (which include things like
"Team member invited" or "API Key created" — features that don't exist in
this codebase), this v1 only wires up events that have a real, unambiguous
"which developer should get this?" answer: **anything that happens on one
of a developer's own OAuth clients.**

| Event | Fires when | Delivered to |
|---|---|---|
| `client.created` | A developer registers a new OAuth client | That developer |
| `client.updated` | A developer edits a client's settings | That developer |
| `client.deleted` | A developer deactivates a client | That developer |
| `token.issued` | A user completes the OAuth flow for a client | The client's owner |
| `token.refreshed` | A client's access token is refreshed | The client's owner |
| `token.revoked` | A token is revoked (`/oauth/revoke`) | The client's owner |
| `consent.granted` | A user approves access for a client | The client's owner |
| `consent.revoked` | A user revokes access for a client | The client's owner |

**Deliberately not wired in v1:** `user.created`, `user.updated`,
`user.deleted`, `user.login`, `user.logout` still exist in the `WebhookEvent`
type (`packages/server/src/webhooks/webhooks.types.ts`) and are accepted by
the API if you subscribe to them by name, but nothing fires them. There's no
single clear owner for a generic "a user logged in" event — the console's own
account login isn't tied to any OAuth client, and firing it to *every*
developer for *every* user's login would leak data across tenants. Rather
than guess at a scoping rule, they're left unwired; the create-webhook UI
only offers the 8 events above so a developer can't silently subscribe to
something that will never fire.

### Delivery mechanics

- Every delivery is **signed**: `X-Webhook-Signature: HMAC-SHA256(payload, secret)`.
- **Retries**: up to 3 attempts per delivery, with backoff (1s, 5s, 15s)
  between attempts, on any non-2xx response or network error.
- **Scoped, not broadcast**: a webhook only ever receives events for its
  owner's own clients — `webhooks.repository.ts`'s `findByEventForOwner`
  filters by `ownerId`, not just by event type. (This was a real bug in the
  pre-existing delivery code before this pass — `findByEvent` had no owner
  filter at all, which would have delivered every developer's events to
  every other developer's webhooks. Fixed as part of building this out.)
- **Fire-and-forget from the caller's perspective**: `webhookService.deliverEvent(...)`
  is intentionally *not* awaited at call sites (login, client CRUD, token
  issuance, etc.) — a slow or dead webhook endpoint must never add latency to
  the request that triggered it. Delivery happens in the background; errors
  are caught and logged, never thrown back to the original caller.
- **Last delivery is tracked directly on the webhook row** — `lastDeliveryAt`
  and `lastResponseStatus` are updated after every attempt (the final
  attempt's outcome, success or failure). This is what powers the "Last
  delivery" / status badge shown in the list — see §5 for what's deliberately
  *not* tracked (a full per-attempt log).

---

## 4. Data model

`packages/server/prisma/schema.prisma`:

```prisma
model WebhookSubscription {
  id                 String    @id @default(uuid()) @db.Uuid
  name               String    @default("Untitled webhook")
  description        String?
  url                String    @db.Text
  events             String[]
  secret             String    @db.Text
  ownerId            String    @map("owner_id") @db.Uuid
  owner              User      @relation(fields: [ownerId], references: [id])
  isActive           Boolean   @default(true)
  lastDeliveryAt     DateTime? @map("last_delivery_at")
  lastResponseStatus Int?      @map("last_response_status")
  createdAt          DateTime  @default(now()) @map("created_at")
  updatedAt          DateTime  @updatedAt @map("updated_at")

  @@index([ownerId])
  @@index([isActive])
  @@map("webhook_subscriptions")
}
```

`name`, `description`, `lastDeliveryAt`, `lastResponseStatus` are new in this
pass (migration `20260702030000_add_webhook_fields`); `url`/`events`/`secret`/
`ownerId`/`isActive` already existed from earlier work. `secret` is stored in
plaintext (needed to compute the HMAC signature on every delivery, unlike API
key secrets which are one-way hashed and never need to be read back).

`isActive` is set to `false` by the existing `delete()` repository method —
in practice this means **delete is permanent**: `findByOwner` only returns
`isActive: true` rows, so a "deleted" webhook disappears from the list
entirely rather than showing as "Disabled." There's no reversible pause in
v1 (see §5).

---

## 5. Scope & what's deferred

Following the same phased approach as API Keys:

| Deferred | Why |
|---|---|
| **Per-delivery log / Deliveries tab** (timestamp, event, response code, duration, retry button per attempt) | Only the *last* attempt's outcome is tracked, directly on the webhook row. A full append-only delivery log needs its own table (`WebhookDelivery`) and was scoped out to keep this pass simple — the "Last delivery" summary is enough to tell a developer their webhook is working. |
| **Delivery detail view** (payload/headers JSON viewer, signature inspector) | Depends on the per-delivery log above. |
| **Pause vs. Delete** | Only one, permanent action exists (Delete). A reversible "Disable" toggle would be a small addition (`isActive` already exists) but the list/detail UI for it doesn't. |
| **Regenerate secret** | Not built — today, deleting and recreating a webhook is the only way to rotate its secret. |
| **Configurable retry policy / delivery timeout** | Hardcoded at 3 attempts / 1s-5s-15s backoff in `webhooks.service.ts`. |
| **Webhook details page** (Overview/Events/Deliveries/Security/Settings/Danger Zone tabs from the original spec) | The list page already shows everything v1 tracks; a details page is only worth it once there's a real delivery log to drill into. |
| **User-lifecycle events** (`user.created/updated/deleted/login/logout`) | See §3 — no unambiguous owner to deliver them to without risking cross-tenant data leaks. |
| **Events tied to features that don't exist** (API Key events, Team/Organization events, Environment events) | Those features themselves don't exist yet in this codebase. |
| **Test Webhook / Send Sample Event button, IP allowlisting, custom headers, dead-letter queue, webhook health score** | Listed as future enhancements in the original spec; not started. |

As with API Keys, the schema and delivery code were kept intentionally simple
so each of these is additive (a new table, a new column, a new page) rather
than a rework of what's shipped.
