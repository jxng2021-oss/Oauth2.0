# Usage & Analytics — v1

This document covers the Usage & Analytics page in the AuthCore Developer
Console (`apps/authcore-console`), under **Integrations → Usage & Analytics**
(`/usage`). Like Webhooks, this is meant to be genuinely usable today — but
unlike Webhooks, it adds **no new tracking infrastructure at all**. It's
entirely a read-side view over data that was already being written.

---

## 1. What this is for

A quick "is my integration actually being used" snapshot: how many tokens
your OAuth clients have issued recently, how many users have granted consent,
how many clients and webhooks you have active, and which of your clients is
generating the most activity.

## 2. What a developer can see

At **`/usage`**:

- **Stat tiles**: Tokens issued (30d), Active OAuth clients, Consents granted
  (30d), Active webhooks.
- **A line chart**: daily token-issuance counts over the last 30 days, with a
  hover crosshair + tooltip showing the exact count for any day.
- **A table**: total audit events per client over the last 30 days, sorted
  descending — the fastest way to see which client is actually in use.

Everything is scoped to the signed-in developer's own OAuth clients — no
cross-tenant data is ever visible, the same scoping guarantee as Webhooks
(see `docs/WEBHOOKS.md` §3).

---

## 3. Why this is built on `audit_logs`, not new tracking

Before this page, there was no per-developer usage data anywhere:

- Prometheus-style `metrics.service.ts` tracks request counts/latency
  globally, not scoped per developer or client — unusable for this.
- API keys don't authenticate anything yet (`docs/API_KEYS.md` §5), so
  there's no per-key request data to show.
- Webhooks only persist the *most recent* delivery (`lastDeliveryAt`/
  `lastResponseStatus`), not a history — so "deliveries over time" isn't
  answerable yet either.

What *does* already exist, and is complete enough to build on: `audit_logs`.
Every token issuance, client change, and consent grant/revoke already writes
a row there (`packages/server/src/audit/audit.service.ts`), with `clientId`,
`action`, and `createdAt` — exactly what a usage dashboard needs. Rather than
stand up a second, parallel tracking system, this page is a set of
aggregation queries over data that's already correct and already being
written on every request that matters.

**Practical implication**: this dashboard is only as complete as the audit
log is. It shows real activity for the 8 events wired up to audit logging
(tokens, clients, consent, webhooks, API keys) — but nothing about, say, raw
HTTP traffic to your endpoints, since that was never logged anywhere to
begin with.

---

## 4. Backend

One new endpoint, no new tables:

**`GET /audit/usage-summary`** (`packages/server/src/audit/audit.controller.ts`,
`audit.repository.ts`) — behind `authenticate` (any signed-in user, not
admin-only, same as `/audit/mine`). Runs a handful of `count`/`groupBy`
queries against `audit_logs`, scoped to the caller's own client IDs
(`client.ownerId = req.user.id`, excluding the internal `"system"` client):

```ts
{
  tokensIssued30d: number;
  activeClients: number;
  consentsGranted30d: number;
  activeWebhooks: number;
  dailyTokenIssuance: { date: string; count: number }[]; // one row per day, last 30 days
  eventsByClient: { clientId: string; clientName: string; count: number }[]; // sorted desc
}
```

`dailyTokenIssuance` is the one query that needed raw SQL
(`date_trunc('day', created_at)`) since Prisma's `groupBy` can't bucket by a
truncated timestamp — everything else is a plain `count`/`groupBy`.

## 5. Frontend

`/usage/page.tsx` — no charting library. The line chart is a small inline SVG
component built to the house dataviz spec: 2px line in the app's accent
color, hairline recessive gridlines, an end-marker with a surface ring, and a
hover crosshair + tooltip (values lead, label follows). Single series, so no
legend box — the chart's own title says what's plotted. Y-axis rounds to a
clean ceiling; X-axis only labels ~6 of the 30 days to avoid collisions.

---

## 6. Scope & what's deferred

| Deferred | Why |
|---|---|
| **Per-API-key usage** (requests today/month, last-used breakdown) | Keys don't authenticate any request yet — there's nothing to count. Revisit once `docs/API_KEYS.md`'s deferred auth middleware ships. |
| **Per-webhook delivery history/charts** | Only the latest delivery is persisted (`docs/WEBHOOKS.md` §5's deferred `WebhookDelivery` table). Once that exists, delivery volume/success-rate charts are a natural addition here. |
| **Response time / error rate** | Not captured per-developer anywhere; would need new instrumentation, not just a new query. |
| **Custom date ranges** | Hardcoded to a 30-day window. A date-range picker is straightforward to add later but wasn't needed for a v1 snapshot. |
| **Charts beyond token issuance** (e.g. consent grants over time, per-event-type breakdown) | The `eventsByClient` table covers "which client," but a full multi-series time view was left out to keep this pass to one chart, per the deliberately simple v1 scope. |

As with the other two Integrations pages, nothing here needs a rework to
extend — new columns/tables slot in, and the existing `/audit/usage-summary`
endpoint just gains more fields.
