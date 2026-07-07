"use client"

import { useState, Fragment } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Check, Minus, Sparkles, ChevronDown } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { ConsoleLogo } from "@/components/console-logo"

type BillingCycle = "monthly" | "annual";

interface Plan {
    id: string;
    name: string;
    price: { monthly: number | null; annual: number | null };
    priceLabel?: string;
    tagline: string;
    highlighted?: boolean;
    cta: string;
    // A short, curated list of the standout reasons to pick this plan — not
    // every feature. The full breakdown lives in the comparison table below.
    highlights: string[];
}

const PLANS: Plan[] = [
    {
        id: "free",
        name: "Free",
        price: { monthly: 0, annual: 0 },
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
        price: { monthly: 19, annual: 15 },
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
        price: { monthly: 59, annual: 47 },
        tagline: "For teams building production applications.",
        highlighted: true,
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
        price: { monthly: null, annual: null },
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

const ALL_PLANS_INCLUDE = [
    "OAuth 2.0 Authorization Server", "OpenID Connect (OIDC)", "PKCE support",
    "JWT access tokens", "Refresh tokens", "OAuth scopes",
    "Redirect URI validation", "Secure token storage", "HTTPS enforcement",
    "MFA support", "99.9% uptime SLA",
];

type CellValue = true | false | string;

interface ComparisonRow {
    label: string;
    values: [CellValue, CellValue, CellValue, CellValue]; // Free, Pro, Business, Enterprise
}

interface ComparisonGroup {
    label: string;
    rows: ComparisonRow[];
}

const COMPARISON: ComparisonGroup[] = [
    {
        label: "Limits",
        rows: [
            { label: "OAuth clients", values: ["5", "25", "Unlimited", "Unlimited"] },
            { label: "Monthly token issuances", values: ["5,000", "100,000", "500,000", "Custom"] },
            { label: "Audit log retention", values: ["7 days", "30 days", "180 days", "1 year (custom)"] },
            { label: "Active signing keys", values: ["1", "5", "Unlimited", "Unlimited"] },
            { label: "API keys", values: ["2", "20", "Unlimited", "Unlimited"] },
        ],
    },
    {
        label: "Core OAuth & OIDC",
        rows: [
            { label: "OAuth 2.0 + OpenID Connect", values: [true, true, true, true] },
            { label: "Authorization Code Flow + PKCE", values: [true, true, true, true] },
            { label: "Client Credentials Flow", values: [true, true, true, true] },
            { label: "Refresh tokens", values: [true, true, true, true] },
            { label: "Token revocation & introspection", values: [true, true, true, true] },
            { label: "JWKS & OIDC discovery endpoints", values: [true, true, true, true] },
            { label: "MFA support", values: [true, true, true, true] },
        ],
    },
    {
        label: "Integrations & insights",
        rows: [
            { label: "Webhooks", values: [false, true, true, true] },
            { label: "Authentication analytics", values: [false, true, true, true] },
            { label: "Audit log export", values: [false, false, "CSV", "Full"] },
        ],
    },
    {
        label: "Teams & branding",
        rows: [
            { label: "Organisations & teams", values: [false, false, true, "Unlimited"] },
            { label: "Members per organisation", values: ["—", "—", "25", "Unlimited"] },
            { label: "Custom branding", values: [false, false, true, true] },
            { label: "Dev / staging / prod environments", values: [false, false, true, true] },
            { label: "Client secret rotation", values: [false, false, true, "Automatic"] },
        ],
    },
    {
        label: "Enterprise & security",
        rows: [
            { label: "Custom domains", values: [false, false, false, true] },
            { label: "SSO / SAML 2.0", values: [false, false, false, true] },
            { label: "SCIM provisioning", values: [false, false, false, true] },
            { label: "Advanced threat detection", values: [false, false, false, true] },
            { label: "Automatic signing key rotation", values: [false, false, false, true] },
            { label: "SIEM integrations", values: [false, false, false, true] },
            { label: "Dedicated support & SLAs", values: [false, false, false, true] },
        ],
    },
];

function Cell({ value }: { value: CellValue }) {

    if (value === true) return <Check size={14} className="mx-auto" style={{ color: "var(--success)" }} />;
    if (value === false) return <Minus size={13} className="mx-auto" style={{ color: "var(--text-tertiary)", opacity: 0.4 }} />;
    return <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{value}</span>;
}

export default function UpgradePage() {

    const router = useRouter();
    const [cycle, setCycle] = useState<BillingCycle>("monthly");
    const [showComparison, setShowComparison] = useState(false);

    return (
        <AuthGuard>
        <div className="min-h-screen" style={{ background: "var(--color-canvas)" }}>
            {/* Header — no sidebar on this page */}
            <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                <button
                    onClick={() => router.back()}
                    className="flex items-center gap-2 text-xs"
                    style={{ color: "var(--text-secondary)" }}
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
                    <h1 className="text-3xl font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                        Upgrade your plan
                    </h1>
                    <p className="text-sm max-w-xl mx-auto" style={{ color: "var(--text-secondary)" }}>
                        Pick the plan that matches how you build. Every plan includes the full OAuth 2.0 / OIDC
                        authorization server. Higher tiers unlock scale, collaboration, and enterprise controls.
                    </p>

                    {/* Billing toggle */}
                    <div className="inline-flex items-center gap-1 mt-7 p-1 rounded-full" style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)" }}>
                        {(["monthly", "annual"] as const).map((c) => (
                            <button
                                key={c}
                                onClick={() => setCycle(c)}
                                className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 rounded-full transition-all capitalize"
                                style={{
                                    background: cycle === c ? "var(--color-ink)" : "transparent",
                                    color: cycle === c ? "var(--color-canvas)" : "var(--text-secondary)",
                                }}
                            >
                                {c}
                                {c === "annual" && (
                                    <span
                                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                                        style={{
                                            background: cycle === "annual" ? "var(--overlay-on-ink)" : "var(--success-bg)",
                                            color: cycle === "annual" ? "var(--color-canvas)" : "var(--success)",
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
                                border: plan.highlighted ? "1px solid var(--color-feature-surface)" : "1px solid var(--border)",
                                boxShadow: plan.highlighted ? "0 12px 32px var(--color-feature-shadow)" : "none",
                            }}
                        >
                            {plan.highlighted && (
                                <div
                                    className="absolute -top-3 left-1/2 -translate-x-1/2 flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full"
                                    style={{ background: "var(--color-feature-cta-bg)", color: "var(--color-feature-cta-text)" }}
                                >
                                    <Sparkles size={10} />
                                    Most popular
                                </div>
                            )}

                            <p
                                className="text-xs font-medium mb-1 uppercase tracking-wide"
                                style={{ color: plan.highlighted ? "rgba(255,255,255,0.6)" : "var(--text-tertiary)" }}
                            >
                                {plan.name}
                            </p>

                            <div className="mb-2 flex items-baseline gap-1">
                                {plan.priceLabel ? (
                                    <span className="text-3xl font-semibold" style={{ color: plan.highlighted ? "#fff" : "var(--text-primary)" }}>
                                        {plan.priceLabel}
                                    </span>
                                ) : (
                                    <>
                                        <span className="text-3xl font-semibold" style={{ color: plan.highlighted ? "#fff" : "var(--text-primary)" }}>
                                            ${plan.price[cycle]}
                                        </span>
                                        <span className="text-xs" style={{ color: plan.highlighted ? "rgba(255,255,255,0.6)" : "var(--text-tertiary)" }}>
                                            /month
                                        </span>
                                    </>
                                )}
                            </div>

                            <p
                                className="text-xs mb-5 min-h-[32px]"
                                style={{ color: plan.highlighted ? "rgba(255,255,255,0.75)" : "var(--text-secondary)" }}
                            >
                                {plan.tagline}
                            </p>

                            <button
                                className="w-full text-xs font-medium py-2.5 rounded-lg mb-6 transition-opacity hover:opacity-90"
                                style={{
                                    background: plan.highlighted ? "var(--color-feature-cta-bg)" : plan.id === "free" ? "var(--color-surface-card)" : "var(--color-ink)",
                                    color: plan.highlighted ? "var(--color-feature-cta-text)" : plan.id === "free" ? "var(--text-secondary)" : "var(--color-canvas)",
                                    cursor: plan.id === "free" ? "default" : "pointer",
                                }}
                                disabled={plan.id === "free"}
                            >
                                {plan.cta}
                            </button>

                            <div className="space-y-2.5">
                                {plan.highlights.map((f) => (
                                    <div key={f} className="flex items-start gap-2">
                                        <Check size={13} className="shrink-0 mt-0.5" style={{ color: plan.highlighted ? "#fff" : "var(--success)" }} />
                                        <span className="text-xs" style={{ color: plan.highlighted ? "rgba(255,255,255,0.9)" : "var(--text-secondary)" }}>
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
                        <ChevronDown size={13} style={{ transform: showComparison ? "rotate(180deg)" : "none", transition: "transform 0.15s ease" }} />
                    </button>
                </div>

                {showComparison && (
                    <div className="mt-6 card p-0 overflow-hidden fade-up">
                        <div className="overflow-x-auto">
                            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                                <thead>
                                    <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                        <th className="text-left px-5 py-3 text-xs font-medium" style={{ color: "var(--text-tertiary)" }}>Feature</th>
                                        {PLANS.map((p) => (
                                            <th key={p.id} className="text-center px-4 py-3 text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                                                {p.name}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {COMPARISON.map((group) => (
                                        <Fragment key={group.label}>
                                            <tr style={{ background: "var(--color-surface-soft)" }}>
                                                <td colSpan={5} className="px-5 py-1.5 text-[11px] font-medium uppercase tracking-wide" style={{ color: "var(--text-tertiary)" }}>
                                                    {group.label}
                                                </td>
                                            </tr>
                                            {group.rows.map((row) => (
                                                <tr key={row.label} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                                    <td className="px-5 py-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>{row.label}</td>
                                                    {row.values.map((v, i) => (
                                                        <td key={i} className="px-4 py-2.5 text-center">
                                                            <Cell value={v} />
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
                    <h2 className="text-sm font-semibold mb-4" style={{ color: "var(--text-primary)" }}>
                        All plans include
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2.5">
                        {ALL_PLANS_INCLUDE.map((f) => (
                            <div key={f} className="flex items-center gap-2">
                                <Check size={12} style={{ color: "var(--success)" }} />
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{f}</span>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs mt-5" style={{ color: "var(--text-tertiary)" }}>
                        Annual billing available with a 20% discount.{" "}
                        <Link href="/docs" style={{ color: "var(--accent)" }}>Learn more</Link>
                    </p>
                </div>
            </div>
        </div>
        </AuthGuard>
    );
}
