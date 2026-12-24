"use client";

import { useState, useEffect, Fragment } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, Minus, Sparkles, ChevronDown } from "lucide-react";
import { ConsoleLogo } from "@/components/console-logo";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";

type BillingCycle = "monthly" | "annual";

interface Plan {
    id: string;
    name: string;
    priceLabel?: string;
    tagline: string;
    highlighted?: boolean;
    cta: string;
    // A short, curated list of the standout reasons to pick this plan — not
    // every feature. The full breakdown lives in the comparison table below.
    highlights: string[];
}

// Plan copy (name/tagline/CTA/highlight bullets) is display text and stays hardcoded here.
// Prices and every comparison-table cell value are data — sourced from GET /plans, which
// reads the plans/plan_feature_values tables. The constants below double as the initial
// render state, seeded with the exact values the database is seeded with, so the page looks
// identical on first paint and never visibly changes once the fetch resolves.
const PLANS: Plan[] = [
    {
        id: "free",
        name: "Free",
        tagline: "For solo developers experimenting.",
        cta: "Current plan",
        highlights: [
            "Up to 5 OAuth clients",
            "5,000 monthly token issuances",
            "7-day audit log retention",
            "Full OAuth 2.0 + OIDC support",
            "MFA support",
        ],
    },
    {
        id: "pro",
        name: "Pro",
        tagline: "For professionals building real applications.",
        cta: "Upgrade to Pro",
        highlights: [
            "Up to 25 OAuth clients",
            "100,000 monthly token issuances",
            "30-day audit log retention",
            "Webhooks",
            "Authentication analytics",
        ],
    },
    {
        id: "business",
        name: "Business",
        highlighted: true,
        tagline: "For teams building production applications.",
        cta: "Upgrade to Business",
        highlights: [
            "Unlimited OAuth clients & API keys",
            "500,000 monthly token issuances",
            "Organisations & teams, up to 25 members",
            "Custom branding & environments",
            "Audit log export (CSV)",
        ],
    },
    {
        id: "enterprise",
        name: "Enterprise",
        priceLabel: "Custom",
        tagline: "For enterprises with advanced identity and security requirements.",
        cta: "Contact us",
        highlights: [
            "Everything in Business",
            "Custom domains & SSO / SAML",
            "SCIM user provisioning",
            "Advanced threat detection",
            "Dedicated support & custom SLAs",
        ],
    },
];

interface PlanPrice {
    monthly: number | null;
    annual: number | null;
}

// Matches exactly what prisma/seed.ts's PLAN_SEED writes to the plans table — the fallback
// used before the fetch resolves, and if the fetch ever fails.
const DEFAULT_PRICES: Record<string, PlanPrice> = {
    free: { monthly: 0, annual: 0 },
    pro: { monthly: 19, annual: 15 },
    business: { monthly: 59, annual: 47 },
    enterprise: { monthly: null, annual: null },
};

// Matches exactly what prisma/seed.ts's PLAN_SEED writes to plan_feature_values, keyed the
// same way: plan key -> featureKey -> raw value ("true" | "false" | a display string).
const DEFAULT_FEATURES: Record<string, Record<string, string>> = {
    free: {
        "limits.oauthClients": "5",
        "limits.monthlyTokenIssuances": "5,000",
        "limits.auditLogRetention": "7 days",
        "limits.activeSigningKeys": "1",
        "limits.apiKeys": "2",
        "core.oauthOidc": "true",
        "core.authCodePkce": "true",
        "core.clientCredentials": "true",
        "core.refreshTokens": "true",
        "core.tokenRevocationIntrospection": "true",
        "core.jwksDiscovery": "true",
        "core.mfaSupport": "true",
        "integrations.webhooks": "false",
        "integrations.authAnalytics": "false",
        "integrations.auditLogExport": "false",
        "teams.orgsTeams": "false",
        "teams.membersPerOrg": "—",
        "teams.customBranding": "false",
        "teams.environments": "false",
        "teams.clientSecretRotation": "false",
        "enterprise.customDomains": "false",
        "enterprise.ssoSaml": "false",
        "enterprise.scimProvisioning": "false",
        "enterprise.threatDetection": "false",
        "enterprise.autoKeyRotation": "false",
        "enterprise.siemIntegrations": "false",
        "enterprise.dedicatedSupport": "false",
    },
    pro: {
        "limits.oauthClients": "25",
        "limits.monthlyTokenIssuances": "100,000",
        "limits.auditLogRetention": "30 days",
        "limits.activeSigningKeys": "5",
        "limits.apiKeys": "20",
        "core.oauthOidc": "true",
        "core.authCodePkce": "true",
        "core.clientCredentials": "true",
        "core.refreshTokens": "true",
        "core.tokenRevocationIntrospection": "true",
        "core.jwksDiscovery": "true",
        "core.mfaSupport": "true",
        "integrations.webhooks": "true",
        "integrations.authAnalytics": "true",
        "integrations.auditLogExport": "false",
        "teams.orgsTeams": "false",
        "teams.membersPerOrg": "—",
        "teams.customBranding": "false",
        "teams.environments": "false",
        "teams.clientSecretRotation": "false",
        "enterprise.customDomains": "false",
        "enterprise.ssoSaml": "false",
        "enterprise.scimProvisioning": "false",
        "enterprise.threatDetection": "false",
        "enterprise.autoKeyRotation": "false",
        "enterprise.siemIntegrations": "false",
        "enterprise.dedicatedSupport": "false",
    },
    business: {
        "limits.oauthClients": "Unlimited",
        "limits.monthlyTokenIssuances": "500,000",
        "limits.auditLogRetention": "180 days",
        "limits.activeSigningKeys": "Unlimited",
        "limits.apiKeys": "Unlimited",
        "core.oauthOidc": "true",
        "core.authCodePkce": "true",
        "core.clientCredentials": "true",
        "core.refreshTokens": "true",
        "core.tokenRevocationIntrospection": "true",
        "core.jwksDiscovery": "true",
        "core.mfaSupport": "true",
        "integrations.webhooks": "true",
        "integrations.authAnalytics": "true",
        "integrations.auditLogExport": "CSV",
        "teams.orgsTeams": "true",
        "teams.membersPerOrg": "25",
        "teams.customBranding": "true",
        "teams.environments": "true",
        "teams.clientSecretRotation": "true",
        "enterprise.customDomains": "false",
        "enterprise.ssoSaml": "false",
        "enterprise.scimProvisioning": "false",
        "enterprise.threatDetection": "false",
        "enterprise.autoKeyRotation": "false",
        "enterprise.siemIntegrations": "false",
        "enterprise.dedicatedSupport": "false",
    },
    enterprise: {
        "limits.oauthClients": "Unlimited",
        "limits.monthlyTokenIssuances": "Custom",
        "limits.auditLogRetention": "1 year (custom)",
        "limits.activeSigningKeys": "Unlimited",
        "limits.apiKeys": "Unlimited",
        "core.oauthOidc": "true",
        "core.authCodePkce": "true",
        "core.clientCredentials": "true",
        "core.refreshTokens": "true",
        "core.tokenRevocationIntrospection": "true",
        "core.jwksDiscovery": "true",
        "core.mfaSupport": "true",
        "integrations.webhooks": "true",
        "integrations.authAnalytics": "true",
        "integrations.auditLogExport": "Full",
        "teams.orgsTeams": "Unlimited",
        "teams.membersPerOrg": "Unlimited",
        "teams.customBranding": "true",
        "teams.environments": "true",
        "teams.clientSecretRotation": "Automatic",
        "enterprise.customDomains": "true",
        "enterprise.ssoSaml": "true",
        "enterprise.scimProvisioning": "true",
        "enterprise.threatDetection": "true",
        "enterprise.autoKeyRotation": "true",
        "enterprise.siemIntegrations": "true",
        "enterprise.dedicatedSupport": "true",
    },
};

interface PlansApiResponse {
    plans: Array<{ key: string; priceMonthly: number | null; priceAnnual: number | null }>;
    features: Record<string, Record<string, string>>;
}

const ALL_PLANS_INCLUDE = [
    "OAuth 2.0 Authorization Server",
    "OpenID Connect (OIDC)",
    "PKCE support",
    "JWT access tokens",
    "Refresh tokens",
    "OAuth scopes",
    "Redirect URI validation",
    "Secure token storage",
    "HTTPS enforcement",
    "MFA support",
    "99.9% uptime SLA",
];

type CellValue = true | false | string;

interface ComparisonRow {
    label: string;
    // featureKey into featuresByPlan[plan.id] — the row's four displayed cells (Free, Pro,
    // Business, Enterprise) are looked up from there at render time, not hardcoded here.
    key: string;
}

interface ComparisonGroup {
    label: string;
    rows: ComparisonRow[];
}

const COMPARISON: ComparisonGroup[] = [
    {
        label: "Limits",
        rows: [
            { label: "OAuth clients", key: "limits.oauthClients" },
            { label: "Monthly token issuances", key: "limits.monthlyTokenIssuances" },
            { label: "Audit log retention", key: "limits.auditLogRetention" },
            { label: "Active signing keys", key: "limits.activeSigningKeys" },
            { label: "API keys", key: "limits.apiKeys" },
        ],
    },
    {
        label: "Core OAuth & OIDC",
        rows: [
            { label: "OAuth 2.0 + OpenID Connect", key: "core.oauthOidc" },
            { label: "Authorization Code Flow + PKCE", key: "core.authCodePkce" },
            { label: "Client Credentials Flow", key: "core.clientCredentials" },
            { label: "Refresh tokens", key: "core.refreshTokens" },
            { label: "Token revocation & introspection", key: "core.tokenRevocationIntrospection" },
            { label: "JWKS & OIDC discovery endpoints", key: "core.jwksDiscovery" },
            { label: "MFA support", key: "core.mfaSupport" },
        ],
    },
    {
        label: "Integrations & insights",
        rows: [
            { label: "Webhooks", key: "integrations.webhooks" },
            { label: "Authentication analytics", key: "integrations.authAnalytics" },
            { label: "Audit log export", key: "integrations.auditLogExport" },
        ],
    },
    {
        label: "Teams & branding",
        rows: [
            { label: "Organisations & teams", key: "teams.orgsTeams" },
            { label: "Members per organisation", key: "teams.membersPerOrg" },
            { label: "Custom branding", key: "teams.customBranding" },
            { label: "Dev / staging / prod environments", key: "teams.environments" },
            { label: "Client secret rotation", key: "teams.clientSecretRotation" },
        ],
    },
    {
        label: "Enterprise & security",
        rows: [
            { label: "Custom domains", key: "enterprise.customDomains" },
            { label: "SSO / SAML 2.0", key: "enterprise.ssoSaml" },
            { label: "SCIM provisioning", key: "enterprise.scimProvisioning" },
            { label: "Advanced threat detection", key: "enterprise.threatDetection" },
            { label: "Automatic signing key rotation", key: "enterprise.autoKeyRotation" },
            { label: "SIEM integrations", key: "enterprise.siemIntegrations" },
            { label: "Dedicated support & SLAs", key: "enterprise.dedicatedSupport" },
        ],
    },
];

// The DB stores every cell as a plain string ("true"/"false" for booleans, or a display
// string like "25"/"Unlimited"/"CSV") — this turns that back into the CellValue the
// existing <Cell> renderer already knows how to draw, unchanged.
function parseCellValue(raw: string | undefined): CellValue {
    if (raw === "true") return true;
    if (raw === "false") return false;
    return raw ?? "";
}

function Cell({ value }: { value: CellValue }) {
    if (value === true) return <Check size={14} className="mx-auto" style={{ color: "var(--color-success)" }} />;
    if (value === false)
        return <Minus size={13} className="mx-auto" style={{ color: "var(--color-muted)", opacity: 0.4 }} />;
    return (
        <span className="text-xs" style={{ color: "var(--color-body)" }}>
            {value}
        </span>
    );
}

export default function UpgradePage() {
    const router = useRouter();
    const { user } = useAuth();
    const api = useApi();
    const [cycle, setCycle] = useState<BillingCycle>("monthly");
    const [showComparison, setShowComparison] = useState(false);

    // Seeded with the exact static defaults so the very first paint is identical to the old
    // fully-static page; GET /plans then silently reconciles these with the DB (which is
    // seeded with the same values), so nothing visibly changes once it resolves.
    const [priceByPlan, setPriceByPlan] = useState<Record<string, PlanPrice>>(DEFAULT_PRICES);
    const [featuresByPlan, setFeaturesByPlan] = useState<Record<string, Record<string, string>>>(DEFAULT_FEATURES);

    useEffect(() => {
        if (!user) return;

        api.get<PlansApiResponse>("/plans")
            .then((res) => {
                const prices: Record<string, PlanPrice> = {};
                for (const plan of res.data.plans) {
                    prices[plan.key] = { monthly: plan.priceMonthly, annual: plan.priceAnnual };
                }
                setPriceByPlan(prices);
                setFeaturesByPlan(res.data.features);
            })
            .catch(() => {
                // Keep the static defaults already in state — the page still renders correctly.
            });
    }, [user]);

    return (
        <div className="min-h-screen" style={{ background: "var(--color-canvas)" }}>
            {/* Header — no sidebar on this page */}
            <div
                className="flex items-center justify-between px-6 py-4"
                style={{ borderBottom: "1px solid var(--color-hairline)" }}
            >
                <button
                    onClick={() => router.back()}
                    className="flex items-center gap-2 text-xs"
                    style={{ color: "var(--color-body)" }}
                >
                    <ArrowLeft size={14} />
                    Back
                </button>
                <ConsoleLogo size="sm" />
                <div style={{ width: 52 }} />
            </div>

            <div className="max-w-6xl mx-auto px-6 py-14 fade-up">
                {/* Title */}
                <div className="text-center mb-10">
                    <h1 className="text-4xl font-medium tracking-tight mb-3" style={{ color: "var(--color-ink)" }}>
                        Upgrade your plan
                    </h1>
                    <p className="text-sm max-w-xl mx-auto" style={{ color: "var(--color-body)" }}>
                        Pick the plan that matches how you build. Every plan includes the full OAuth 2.0 / OIDC
                        authorization server. Higher tiers unlock scale, collaboration, and enterprise controls.
                    </p>

                    {/* Billing toggle */}
                    <div
                        className="inline-flex items-center gap-1 mt-7 p-1 rounded-full"
                        style={{ background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)" }}
                    >
                        {(["monthly", "annual"] as const).map((c) => (
                            <button
                                key={c}
                                onClick={() => setCycle(c)}
                                className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 rounded-full transition-all capitalize"
                                style={{
                                    background: cycle === c ? "var(--color-ink)" : "transparent",
                                    color: cycle === c ? "var(--color-canvas)" : "var(--color-body)",
                                }}
                            >
                                {c}
                                {c === "annual" && (
                                    <span
                                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                                        style={{
                                            background:
                                                cycle === "annual"
                                                    ? "var(--overlay-on-ink)"
                                                    : "var(--color-success-bg)",
                                            color: cycle === "annual" ? "var(--color-canvas)" : "var(--color-success)",
                                        }}
                                    >
                                        Save 20%
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Plan cards — curated highlights only, not every feature */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
                    {PLANS.map((plan) => (
                        <div
                            key={plan.id}
                            className="rounded-2xl p-6 flex flex-col relative"
                            style={{
                                background: plan.highlighted ? "var(--color-feature-surface)" : "var(--bg-surface)",
                                border: plan.highlighted
                                    ? "1px solid var(--color-feature-surface)"
                                    : "1px solid var(--color-hairline)",
                                boxShadow: plan.highlighted ? "0 12px 32px var(--color-feature-shadow)" : "none",
                            }}
                        >
                            {plan.highlighted && (
                                <div
                                    className="absolute -top-3 left-1/2 -translate-x-1/2 flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full"
                                    style={{
                                        background: "var(--color-feature-cta-bg)",
                                        color: "var(--color-feature-cta-text)",
                                    }}
                                >
                                    <Sparkles size={10} />
                                    Most popular
                                </div>
                            )}

                            <p
                                className="text-xs font-medium mb-1 uppercase tracking-wide"
                                style={{ color: plan.highlighted ? "rgba(255,255,255,0.6)" : "var(--color-muted)" }}
                            >
                                {plan.name}
                            </p>

                            <div className="mb-2 flex items-baseline gap-1">
                                {plan.priceLabel ? (
                                    <span
                                        className="text-3xl font-semibold"
                                        style={{ color: plan.highlighted ? "#fff" : "var(--color-ink)" }}
                                    >
                                        {plan.priceLabel}
                                    </span>
                                ) : (
                                    <>
                                        <span
                                            className="text-3xl font-semibold"
                                            style={{ color: plan.highlighted ? "#fff" : "var(--color-ink)" }}
                                        >
                                            ${priceByPlan[plan.id]?.[cycle]}
                                        </span>
                                        <span
                                            className="text-xs"
                                            style={{
                                                color: plan.highlighted
                                                    ? "rgba(255,255,255,0.6)"
                                                    : "var(--color-muted)",
                                            }}
                                        >
                                            /month
                                        </span>
                                    </>
                                )}
                            </div>

                            <p
                                className="text-xs mb-5 min-h-[32px]"
                                style={{ color: plan.highlighted ? "rgba(255,255,255,0.75)" : "var(--color-body)" }}
                            >
                                {plan.tagline}
                            </p>

                            <button
                                className="w-full text-xs font-medium py-2.5 rounded-lg mb-6 transition-opacity hover:opacity-90"
                                style={{
                                    background: plan.highlighted
                                        ? "var(--color-feature-cta-bg)"
                                        : plan.id === "free"
                                          ? "var(--color-surface-card)"
                                          : "var(--color-ink)",
                                    color: plan.highlighted
                                        ? "var(--color-feature-cta-text)"
                                        : plan.id === "free"
                                          ? "var(--color-body)"
                                          : "var(--color-canvas)",
                                    cursor: plan.id === "free" ? "default" : "pointer",
                                }}
                                disabled={plan.id === "free"}
                            >
                                {plan.cta}
                            </button>

                            <div className="space-y-2.5">
                                {plan.highlights.map((f) => (
                                    <div key={f} className="flex items-start gap-2">
                                        <Check
                                            size={13}
                                            className="shrink-0 mt-0.5"
                                            style={{ color: plan.highlighted ? "#fff" : "var(--color-success)" }}
                                        />
                                        <span
                                            className="text-xs"
                                            style={{
                                                color: plan.highlighted ? "rgba(255,255,255,0.9)" : "var(--color-body)",
                                            }}
                                        >
                                            {f}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>

                {/* Compare all features — collapsed by default so it doesn't compete with the cards */}
                <div className="mt-8 text-center">
                    <button
                        onClick={() => setShowComparison((s) => !s)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium"
                        style={{ color: "var(--accent)" }}
                    >
                        {showComparison ? "Hide full feature comparison" : "Compare all features"}
                        <ChevronDown
                            size={13}
                            style={{
                                transform: showComparison ? "rotate(180deg)" : "none",
                                transition: "transform 0.15s ease",
                            }}
                        />
                    </button>
                </div>

                {showComparison && (
                    <div className="mt-6 card p-0 overflow-hidden fade-up">
                        <div className="overflow-x-auto">
                            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                                <thead>
                                    <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                                        <th
                                            className="text-left px-5 py-3 text-xs font-medium"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            Feature
                                        </th>
                                        {PLANS.map((p) => (
                                            <th
                                                key={p.id}
                                                className="text-center px-4 py-3 text-xs font-semibold"
                                                style={{ color: "var(--color-ink)" }}
                                            >
                                                {p.name}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {COMPARISON.map((group) => (
                                        <Fragment key={group.label}>
                                            <tr style={{ background: "var(--color-surface-soft)" }}>
                                                <td
                                                    colSpan={5}
                                                    className="px-5 py-1.5 text-[11px] font-medium uppercase tracking-wide"
                                                    style={{ color: "var(--color-muted)" }}
                                                >
                                                    {group.label}
                                                </td>
                                            </tr>
                                            {group.rows.map((row) => (
                                                <tr
                                                    key={row.label}
                                                    style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                                >
                                                    <td
                                                        className="px-5 py-2.5 text-xs"
                                                        style={{ color: "var(--color-body)" }}
                                                    >
                                                        {row.label}
                                                    </td>
                                                    {PLANS.map((plan) => (
                                                        <td key={plan.id} className="px-4 py-2.5 text-center">
                                                            <Cell
                                                                value={parseCellValue(
                                                                    featuresByPlan[plan.id]?.[row.key]
                                                                )}
                                                            />
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))}
                                        </Fragment>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* All plans include */}
                <div className="mt-8 card p-7">
                    <h2 className="text-sm font-semibold mb-4" style={{ color: "var(--color-ink)" }}>
                        All plans include
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2.5">
                        {ALL_PLANS_INCLUDE.map((f) => (
                            <div key={f} className="flex items-center gap-2">
                                <Check size={12} style={{ color: "var(--color-success)" }} />
                                <span className="text-xs" style={{ color: "var(--color-body)" }}>
                                    {f}
                                </span>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs mt-5" style={{ color: "var(--color-muted)" }}>
                        Annual billing available with a 20% discount.{" "}
                        <Link href="/docs" style={{ color: "var(--accent)" }}>
                            Learn more
                        </Link>
                    </p>
                </div>
            </div>
        </div>
    );
}
