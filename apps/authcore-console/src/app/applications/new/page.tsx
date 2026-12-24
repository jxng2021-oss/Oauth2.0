"use client";

import { useState } from "react";
import {
    ArrowLeft,
    ArrowRight,
    Plus,
    Trash2,
    Loader2,
    Copy,
    Check,
    Eye,
    EyeOff,
    Sparkles,
    AlertTriangle,
    X,
} from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useApi } from "@/hooks/use-api";
import { ConsoleLogo } from "@/components/console-logo";
import { GoogleIcon } from "@/components/google-icon";
import { GitHubIcon } from "@/components/github-icon";
import {
    type SignInOptionKey,
    type AppearanceKey,
    IMPLEMENTED_OAUTH_PROVIDERS,
    OAUTH_PROVIDER_META,
    SIGNIN_OPTIONS,
    APPEARANCE_OPTIONS,
    toggleSignInOption as toggleSignInOptionInSet,
} from "@/lib/signin-options";
import { SCOPES, PLATFORMS, platformLabel, type Platform } from "@/lib/oauth-client-options";
import Link from "next/link";
import axios from "axios";

// Approximate palettes for the live preview only — the real theme definitions live in the
// oauth app's globals.css ([data-theme="..."] blocks) and are what actually gets applied.
const PREVIEW_THEMES: Record<
    AppearanceKey,
    {
        canvas: string;
        card: string;
        border: string;
        ink: string;
        muted: string;
        primaryBtn: string;
        primaryText: string;
    }
> = {
    light: {
        canvas: "#ffffff",
        card: "#f5f5f5",
        border: "#e5e7eb",
        ink: "#111111",
        muted: "#6b7280",
        primaryBtn: "#111111",
        primaryText: "#ffffff",
    },
    dark: {
        canvas: "#101010",
        card: "#1e1e21",
        border: "#2a2a2e",
        ink: "#f5f5f5",
        muted: "#a1a1aa",
        primaryBtn: "#f5f5f5",
        primaryText: "#101010",
    },
};

const STEPS = ["Sign-in preview", "Connect providers", "App configuration"];

function Steps({ current }: { current: 1 | 2 | 3 }) {
    return (
        <ol className="flex items-center gap-2 mb-7 flex-wrap">
            {STEPS.map((label, i) => {
                const index = i + 1;
                const done = index < current;
                const active = index === current;
                return (
                    <li key={label} className="flex items-center gap-2">
                        {i > 0 && (
                            <span
                                aria-hidden
                                style={{
                                    width: 24,
                                    height: 1,
                                    background: done || active ? "var(--brand-border)" : "var(--color-hairline)",
                                }}
                            />
                        )}
                        <span
                            className="w-6 h-6 rounded-full flex items-center justify-center mono shrink-0"
                            style={{
                                fontSize: 11,
                                background: done ? "var(--brand)" : active ? "var(--brand-soft)" : "transparent",
                                color: done ? "var(--brand-ink)" : active ? "var(--accent)" : "var(--color-muted)",
                                border: `1px solid ${done || active ? "var(--brand-border)" : "var(--color-hairline)"}`,
                            }}
                        >
                            {done ? <Check size={12} strokeWidth={3} /> : index}
                        </span>
                        <span
                            className="text-xs"
                            style={{
                                color: active ? "var(--color-ink)" : "var(--color-muted)",
                                fontWeight: active ? 500 : 400,
                            }}
                        >
                            {label}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}

/** Full-screen frame shared by every step: brand bar, exit link, constrained content. */
function WizardShell({ children, width = 1120 }: { children: React.ReactNode; width?: number }) {
    return (
        <div className="min-h-screen" style={{ background: "var(--color-canvas)" }}>
            <header
                className="sticky top-0 z-10 flex items-center justify-between px-5 md:px-8"
                style={{
                    height: "var(--topbar-h)",
                    borderBottom: "1px solid var(--color-hairline)",
                    background: "color-mix(in srgb, var(--color-canvas) 85%, transparent)",
                    backdropFilter: "blur(12px)",
                }}
            >
                <Link href="/overview" aria-label="Console home">
                    <ConsoleLogo size="sm" />
                </Link>
                <Link href="/applications" className="btn-ghost btn-sm">
                    <X size={14} /> Exit setup
                </Link>
            </header>
            <div className="mx-auto px-5 md:px-8 py-8 md:py-10 fade-up" style={{ maxWidth: width }}>
                {children}
            </div>
        </div>
    );
}

function WizardTitle({
    title,
    description,
    onBack,
}: {
    title: React.ReactNode;
    description?: React.ReactNode;
    onBack?: () => void;
}) {
    return (
        <div className="flex items-start gap-3 mb-6">
            {onBack && (
                <button
                    type="button"
                    onClick={onBack}
                    className="btn-secondary shrink-0"
                    style={{ width: 36, padding: 0 }}
                    aria-label="Previous step"
                >
                    <ArrowLeft size={14} />
                </button>
            )}
            <div className="min-w-0">
                <h1
                    style={{
                        fontSize: 26,
                        fontWeight: 500,
                        letterSpacing: "-0.03em",
                        color: "var(--color-ink)",
                        lineHeight: 1.15,
                    }}
                >
                    {title}
                </h1>
                {description && (
                    <p className="text-sm mt-2 max-w-2xl" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                        {description}
                    </p>
                )}
            </div>
        </div>
    );
}

export default function NewApplicationPage() {
    const api = useApi();

    const [step, setStep] = useState<1 | 2 | 3>(1);

    // Step 1 — a live preview of what a sign-in page for this app could look like.
    // Purely illustrative: AuthCore's hosted login/consent screen is the same for every
    // application today, so these toggles aren't persisted — they just help you picture the
    // app you're about to register.
    const [signInOptions, setSignInOptions] = useState<Set<SignInOptionKey>>(new Set(["email", "google"]));

    const toggleSignInOption = (key: SignInOptionKey) => {
        setSignInOptions((prev) => toggleSignInOptionInSet(prev, key));
    };

    // Theme applied to the hosted /authorize, /consent, and choose-account pages.
    const [appearance, setAppearance] = useState<AppearanceKey>("light");

    const selectedOAuthProviders = Array.from(signInOptions).filter((k) => IMPLEMENTED_OAUTH_PROVIDERS.includes(k));

    // Step 2 — for each social provider selected in step 1, the dev's own OAuth app
    // credentials for it ("bring your own OAuth app"), so their end users authenticate
    // through their Google/GitHub app rather than AuthCore's shared one.
    const [providerCreds, setProviderCreds] = useState<Record<string, { clientId: string; clientSecret: string }>>({});
    const [showProviderSecret, setShowProviderSecret] = useState<Record<string, boolean>>({});

    const updateProviderCred = (provider: string, field: "clientId" | "clientSecret", value: string) => {
        setProviderCreds((prev) => ({
            ...prev,
            [provider]: {
                clientId: prev[provider]?.clientId ?? "",
                clientSecret: prev[provider]?.clientSecret ?? "",
                [field]: value,
            },
        }));
    };

    const providerCredsComplete = selectedOAuthProviders.every(
        (p) => providerCreds[p]?.clientId.trim() && providerCreds[p]?.clientSecret.trim()
    );

    // Step 3 — the fields that actually get sent to the API. These configure the default
    // OAuth client created alongside the Application in one step — additional platforms are
    // added afterward from the OAuth Clients page. Platform defaults to "web" and is skippable
    // (the wizard works exactly as before if it's never touched).
    const [form, setForm] = useState({
        name: "My Application",
        description: "",
        clientType: "CONFIDENTIAL" as "CONFIDENTIAL" | "PUBLIC",
        platform: "web" as Platform,
        websiteUri: "",
        logoUri: "",
    });
    const [selectedScopes, setSelectedScopes] = useState<Set<string>>(new Set(["openid", "profile", "email"]));
    const [redirectUris, setRedirectUris] = useState(["http://localhost:3000/callback"]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [created, setCreated] = useState<{
        applicationId: string;
        clientId: string;
        clientName: string;
        clientSecret?: string;
        oauthProviders: { provider: string; providerClientId: string; callbackUrl: string }[];
        missingOAuthProviders: string[];
    } | null>(null);
    const [copied, setCopied] = useState<string | null>(null);
    const [showSecret, setShowSecret] = useState(false);

    const toggleScope = (scope: string) => {
        setSelectedScopes((prev) => {
            const next = new Set(prev);

            if (next.has(scope)) next.delete(scope);
            else next.add(scope);

            return next;
        });
    };

    const addRedirectUri = () => setRedirectUris((prev) => [...prev, ""]);
    const updateRedirectUri = (i: number, val: string) =>
        setRedirectUris((prev) => prev.map((u, idx) => (idx === i ? val : u)));
    const removeRedirectUri = (i: number) => setRedirectUris((prev) => prev.filter((_, idx) => idx !== i));

    const copyToClipboard = async (text: string, type: string) => {
        await navigator.clipboard.writeText(text);
        setCopied(type);
        setTimeout(() => setCopied(null), 2000);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        // Scopes and redirect URIs are both optional — a client with neither yet just can't
        // complete a real login until they're added later from the OAuth Clients page.
        const validUris = redirectUris.filter((u) => u.trim());

        setLoading(true);
        setError("");

        try {
            const res = await api.post<{
                application: { id: string; name: string; signInMethods: string };
                defaultClient: { id: string; clientId: string; name: string; platform: string };
                clientSecret?: string;
                oauthProviders: { provider: string; providerClientId: string; callbackUrl: string }[];
                missingOAuthProviders: string[];
            }>("/applications", {
                name: form.name,
                description: form.description || undefined,
                clientType: form.clientType,
                platform: form.platform,
                websiteUri: form.websiteUri || undefined,
                logoUri: form.logoUri.trim() || undefined,
                allowedScopes: Array.from(selectedScopes).join(" ") || undefined,
                signInMethods: Array.from(signInOptions).join(" "),
                appearance,
                redirectUris: validUris.length > 0 ? validUris : undefined,
                // Only providers with both fields actually filled in — an untouched/partial
                // entry is simply omitted rather than sent as empty strings (the server
                // requires non-empty clientId/secret for any entry that IS present).
                oauthProviders: selectedOAuthProviders
                    .filter(
                        (provider) =>
                            providerCreds[provider]?.clientId.trim() && providerCreds[provider]?.clientSecret.trim()
                    )
                    .map((provider) => ({
                        provider,
                        providerClientId: providerCreds[provider]!.clientId,
                        providerClientSecret: providerCreds[provider]!.clientSecret,
                    })),
            });

            setCreated({
                applicationId: res.data.application.id,
                clientId: res.data.defaultClient.clientId,
                clientName: res.data.defaultClient.name,
                clientSecret: res.data.clientSecret,
                oauthProviders: res.data.oauthProviders ?? [],
                missingOAuthProviders: res.data.missingOAuthProviders ?? [],
            });
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to create application.");
            }
        } finally {
            setLoading(false);
        }
    };

    if (created) {
        return (
            <AuthGuard>
                <WizardShell width={620}>
                    <div>
                        <div
                            className="card p-6"
                            style={{
                                borderColor: "var(--color-success)",
                                background: "var(--color-success-bg)",
                            }}
                        >
                            <div className="flex items-center gap-2 mb-4">
                                <div
                                    className="w-7 h-7 rounded-full flex items-center justify-center"
                                    style={{ background: "var(--color-success-bg)" }}
                                >
                                    <Check size={14} style={{ color: "var(--color-success)" }} />
                                </div>
                                <h2 className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                                    Application created successfully
                                </h2>
                            </div>

                            <p className="text-xs mb-4" style={{ color: "var(--color-body)" }}>
                                A default <strong>{created.clientName}</strong> OAuth client was created for this
                                application — add more platforms anytime from the OAuth Clients page.
                            </p>

                            {created.clientSecret && (
                                <div
                                    className="rounded-lg p-3 mb-4"
                                    style={{
                                        background: "var(--color-warning-bg)",
                                        border: "1px solid var(--color-warning-text)",
                                    }}
                                >
                                    <p
                                        className="text-xs font-medium mb-1"
                                        style={{ color: "var(--color-warning-text)" }}
                                    >
                                        Save your client secret — it won&apos;t be shown again
                                    </p>
                                    <p className="text-xs" style={{ color: "var(--color-body)" }}>
                                        Store this somewhere secure like a password manager or environment variable.
                                    </p>
                                </div>
                            )}

                            <div className="space-y-3">
                                <div>
                                    <p className="text-xs mb-1.5" style={{ color: "var(--color-muted)" }}>
                                        Client ID ({created.clientName})
                                    </p>
                                    <div
                                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                                        style={{
                                            background: "var(--color-surface-soft)",
                                            border: "1px solid var(--color-hairline)",
                                        }}
                                    >
                                        <code
                                            className="mono text-xs flex-1 min-w-0 overflow-x-auto whitespace-nowrap"
                                            style={{ color: "var(--color-ink)" }}
                                        >
                                            {created.clientId}
                                        </code>
                                        <button
                                            onClick={() => copyToClipboard(created.clientId, "id")}
                                            className="shrink-0"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            {copied === "id" ? (
                                                <Check size={13} style={{ color: "var(--color-success)" }} />
                                            ) : (
                                                <Copy size={13} />
                                            )}
                                        </button>
                                    </div>
                                </div>

                                {created.clientSecret && (
                                    <div>
                                        <p className="text-xs mb-1.5" style={{ color: "var(--color-muted)" }}>
                                            Client Secret
                                        </p>
                                        <div
                                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                                            style={{
                                                background: "var(--color-surface-soft)",
                                                border: "1px solid var(--color-hairline)",
                                            }}
                                        >
                                            <code
                                                className="mono text-xs flex-1 min-w-0 overflow-x-auto whitespace-nowrap"
                                                style={{ color: "var(--color-ink)" }}
                                            >
                                                {showSecret ? created.clientSecret : "•".repeat(32)}
                                            </code>
                                            <button
                                                onClick={() => setShowSecret((s) => !s)}
                                                className="shrink-0"
                                                style={{ color: "var(--color-muted)" }}
                                            >
                                                {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                                            </button>
                                            <button
                                                // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- copies the newly issued secret to the clipboard, nothing hardcoded
                                                onClick={() => copyToClipboard(created.clientSecret!, "secret")}
                                                className="shrink-0"
                                                style={{ color: "var(--color-muted)" }}
                                            >
                                                {copied === "secret" ? (
                                                    <Check size={13} style={{ color: "var(--color-success)" }} />
                                                ) : (
                                                    <Copy size={13} />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="flex gap-2 mt-5">
                                <Link href={`/applications/${created.applicationId}`} className="btn-primary">
                                    View application
                                </Link>
                                <Link href="/applications" className="btn-secondary">
                                    All applications
                                </Link>
                            </div>
                        </div>

                        {created.missingOAuthProviders.length > 0 && (
                            <div
                                className="card p-4 mt-4 flex items-start gap-2.5"
                                style={{
                                    background: "var(--color-warning-bg)",
                                    borderColor: "var(--color-warning-text)",
                                }}
                            >
                                <AlertTriangle
                                    size={15}
                                    style={{ color: "var(--color-warning-text)" }}
                                    className="shrink-0 mt-0.5"
                                />
                                <p className="text-xs" style={{ color: "var(--color-body)" }}>
                                    <strong style={{ color: "var(--color-ink)" }}>Incomplete: </strong>
                                    {created.missingOAuthProviders
                                        .map((p) => OAUTH_PROVIDER_META[p]?.label ?? p)
                                        .join(" and ")}{" "}
                                    {created.missingOAuthProviders.length > 1 ? "are" : "is"} enabled as a sign-in
                                    method, but {created.missingOAuthProviders.length > 1 ? "have" : "has"} no provider
                                    credentials yet — the button stays hidden from end users on your sign-in page until
                                    you add them from the application&apos;s page.
                                </p>
                            </div>
                        )}

                        {created.oauthProviders.length > 0 && (
                            <div className="card p-6 mt-4">
                                <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>
                                    Finish connecting your OAuth apps
                                </h2>
                                <p className="text-xs mb-4" style={{ color: "var(--color-body)" }}>
                                    For each provider below, add this callback URL to that provider&apos;s own console —
                                    that&apos;s where they&apos;ll redirect users back to once they finish signing in.
                                </p>
                                <div className="space-y-3">
                                    {created.oauthProviders.map(({ provider, callbackUrl }) => {
                                        const meta = OAUTH_PROVIDER_META[provider];
                                        const copyKey = `callback-${provider}`;
                                        return (
                                            <div key={provider}>
                                                <p
                                                    className="text-xs font-medium mb-1.5 flex items-center gap-1.5"
                                                    style={{ color: "var(--color-body)" }}
                                                >
                                                    {meta?.icon} {meta?.label ?? provider} — add to{" "}
                                                    {meta?.consoleName ?? "its OAuth app settings"}
                                                </p>
                                                <div
                                                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                                                    style={{
                                                        background: "var(--color-surface-soft)",
                                                        border: "1px solid var(--color-hairline)",
                                                    }}
                                                >
                                                    <code
                                                        className="mono text-xs flex-1 min-w-0 overflow-x-auto whitespace-nowrap"
                                                        style={{ color: "var(--color-ink)" }}
                                                    >
                                                        {callbackUrl}
                                                    </code>
                                                    <button
                                                        onClick={() => copyToClipboard(callbackUrl, copyKey)}
                                                        className="shrink-0"
                                                        style={{ color: "var(--color-muted)" }}
                                                    >
                                                        {copied === copyKey ? (
                                                            <Check
                                                                size={13}
                                                                style={{ color: "var(--color-success)" }}
                                                            />
                                                        ) : (
                                                            <Copy size={13} />
                                                        )}
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                </WizardShell>
            </AuthGuard>
        );
    }

    if (step === 1) {
        const hasBasicMethod =
            signInOptions.has("email") || signInOptions.has("phone") || signInOptions.has("username");
        const hasSocialMethod = signInOptions.has("google") || signInOptions.has("github");

        const basicLabel = signInOptions.has("email")
            ? { label: "Email address", placeholder: "you@example.com", needsPassword: true }
            : signInOptions.has("phone")
              ? { label: "Phone number", placeholder: "+1 (555) 000-0000", needsPassword: false }
              : { label: "Username", placeholder: "Choose a username", needsPassword: true };

        return (
            <AuthGuard>
                <WizardShell>
                    <Steps current={1} />

                    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
                        {/* Configure panel */}
                        <div className="lg:col-span-2 card p-6">
                            <h1
                                className="mb-1"
                                style={{
                                    fontSize: 22,
                                    fontWeight: 500,
                                    letterSpacing: "-0.03em",
                                    color: "var(--color-ink)",
                                }}
                            >
                                Name your application
                            </h1>
                            <p className="text-xs mb-4" style={{ color: "var(--color-body)" }}>
                                This shows up on the sign-in screen your users see. You can rename it anytime.
                            </p>
                            <input
                                type="text"
                                className="input-base mb-4"
                                value={form.name}
                                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                                autoFocus
                            />

                            <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>
                                App logo
                            </h2>
                            <p className="text-xs mb-2" style={{ color: "var(--color-body)" }}>
                                Optional, a image shown beside your app name on sign-in page.
                            </p>
                            <div className="flex items-center gap-3 mb-6">
                                <div
                                    className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                    style={{
                                        background: "var(--color-surface-card)",
                                        border: "1px solid var(--color-hairline)",
                                    }}
                                >
                                    {form.logoUri.trim() ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={form.logoUri.trim()} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                        <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                                            —
                                        </span>
                                    )}
                                </div>
                                <input
                                    type="url"
                                    className="input-base flex-1"
                                    placeholder="https://yourapp.com/logo.png"
                                    value={form.logoUri}
                                    onChange={(e) => setForm((p) => ({ ...p, logoUri: e.target.value }))}
                                />
                            </div>

                            <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>
                                Sign-in methods
                            </h2>
                            <p className="text-xs mb-4" style={{ color: "var(--color-body)" }}>
                                Pick what you&apos;d like to offer. It drives the preview alongside.
                            </p>

                            <div className="grid grid-cols-2 gap-2">
                                {SIGNIN_OPTIONS.map(({ key, label, desc, icon }) => {
                                    const selected = signInOptions.has(key);
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            onClick={() => toggleSignInOption(key)}
                                            className="flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-all"
                                            style={{
                                                background: selected ? "var(--brand-soft)" : "var(--color-panel)",
                                                border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                            }}
                                        >
                                            <div
                                                className="w-3.5 h-3.5 rounded flex items-center justify-center shrink-0"
                                                style={{
                                                    background: selected ? "var(--accent)" : "transparent",
                                                    border: `1.5px solid ${selected ? "var(--accent)" : "var(--color-surface-strong)"}`,
                                                }}
                                            >
                                                {selected && (
                                                    <Check size={9} color="var(--brand-ink)" strokeWidth={3} />
                                                )}
                                            </div>
                                            <div style={{ color: selected ? "var(--color-ink)" : "var(--color-body)" }}>
                                                <p className="text-xs font-medium flex items-center gap-1.5">
                                                    {icon} {label}
                                                </p>
                                                <p
                                                    className="text-xs"
                                                    style={{ color: "var(--color-muted)", fontSize: "10px" }}
                                                >
                                                    {desc}
                                                </p>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            <h2 className="text-sm font-semibold mb-1 mt-6" style={{ color: "var(--color-ink)" }}>
                                Appearance
                            </h2>
                            <p className="text-xs mb-4" style={{ color: "var(--color-body)" }}>
                                Sets the theme of the hosted pages your users see.
                            </p>

                            <div className="grid grid-cols-5 gap-2">
                                {APPEARANCE_OPTIONS.map(({ value, label, swatch, textSwatch }) => {
                                    const selected = appearance === value;
                                    return (
                                        <button
                                            key={value}
                                            type="button"
                                            onClick={() => setAppearance(value)}
                                            className="flex flex-col items-center gap-1.5 p-2 rounded-lg transition-all"
                                            style={{
                                                background: selected ? "var(--brand-soft)" : "var(--color-panel)",
                                                border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                            }}
                                        >
                                            <div
                                                className="w-7 h-7 rounded-full flex items-center justify-center"
                                                style={{
                                                    background: swatch,
                                                    border: "1px solid var(--color-hairline)",
                                                }}
                                            >
                                                {selected && <Check size={12} color={textSwatch} strokeWidth={3} />}
                                            </div>
                                            <span
                                                className="text-xs"
                                                style={{ color: selected ? "var(--color-ink)" : "var(--color-body)" }}
                                            >
                                                {label}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Preview panel */}
                        <div className="lg:col-span-3 card p-4 flex flex-col">
                            <div className="flex items-center gap-1.5 mb-3">
                                <Sparkles size={12} style={{ color: "var(--color-muted)" }} />
                                <span className="text-xs font-medium" style={{ color: "var(--color-muted)" }}>
                                    Live preview
                                </span>
                            </div>

                            {/* Browser chrome mock — colored to match the chosen appearance. Sized
                                to fill the whole panel height (not just its content's natural
                                height) so a taller left column doesn't leave a gap that shows
                                through as the console's own white card background underneath. */}
                            <div
                                className="rounded-lg overflow-hidden flex-1 flex flex-col"
                                style={{
                                    border: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                    background: PREVIEW_THEMES[appearance].canvas,
                                }}
                            >
                                <div
                                    className="flex items-center gap-1.5 px-3 py-2 shrink-0"
                                    style={{
                                        background: PREVIEW_THEMES[appearance].canvas,
                                        borderBottom: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                    }}
                                >
                                    <span className="w-2 h-2 rounded-full" style={{ background: "#ff5f57" }} />
                                    <span className="w-2 h-2 rounded-full" style={{ background: "#febc2e" }} />
                                    <span className="w-2 h-2 rounded-full" style={{ background: "#28c840" }} />
                                    <span
                                        className="ml-2 text-xs px-2 py-0.5 rounded mono flex-1 truncate"
                                        style={{
                                            background: PREVIEW_THEMES[appearance].card,
                                            color: PREVIEW_THEMES[appearance].muted,
                                            fontSize: "10px",
                                        }}
                                    >
                                        auth.yourapp.com/sign-in
                                    </span>
                                </div>

                                {/* Browser background — visible around the sign-in card, matching the real hosted page's layout */}
                                <div
                                    className="p-6 flex items-center justify-center flex-1"
                                    style={{ background: PREVIEW_THEMES[appearance].canvas, minHeight: 340 }}
                                >
                                    {/* The actual sign-in card, floating on the browser background above */}
                                    <div
                                        className="w-full max-w-72 h-fit rounded-xl p-5"
                                        style={{
                                            background: PREVIEW_THEMES[appearance].canvas,
                                            border: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                            boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
                                        }}
                                    >
                                        {form.logoUri.trim() && (
                                            <div className="flex items-center justify-center gap-1.5 mb-2">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={form.logoUri.trim()}
                                                    alt=""
                                                    className="w-4 h-4 rounded object-cover shrink-0"
                                                />
                                                <span
                                                    className="text-xs font-medium"
                                                    style={{ color: PREVIEW_THEMES[appearance].muted }}
                                                >
                                                    {form.name.trim() || "your app"}
                                                </span>
                                            </div>
                                        )}
                                        <h2
                                            className="text-sm font-semibold text-center mb-1"
                                            style={{ color: PREVIEW_THEMES[appearance].ink }}
                                        >
                                            Sign in to {form.name.trim() || "your app"}
                                        </h2>
                                        <p
                                            className="text-xs text-center mb-4"
                                            style={{ color: PREVIEW_THEMES[appearance].muted }}
                                        >
                                            Welcome back! Please sign in to continue
                                        </p>

                                        <div className="space-y-2">
                                            {signInOptions.has("google") && (
                                                <button
                                                    type="button"
                                                    className="w-full flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium"
                                                    style={{
                                                        background: PREVIEW_THEMES[appearance].card,
                                                        border: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                                        color: PREVIEW_THEMES[appearance].ink,
                                                    }}
                                                >
                                                    <GoogleIcon size={14} /> Continue with Google
                                                </button>
                                            )}
                                            {signInOptions.has("github") && (
                                                <button
                                                    type="button"
                                                    className="w-full flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium"
                                                    style={{
                                                        background: PREVIEW_THEMES[appearance].card,
                                                        border: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                                        color: PREVIEW_THEMES[appearance].ink,
                                                    }}
                                                >
                                                    <GitHubIcon size={14} /> Continue with GitHub
                                                </button>
                                            )}
                                        </div>

                                        {hasSocialMethod && hasBasicMethod && (
                                            <div className="flex items-center gap-3 my-4">
                                                <div
                                                    style={{
                                                        flex: 1,
                                                        height: 1,
                                                        background: PREVIEW_THEMES[appearance].border,
                                                    }}
                                                />
                                                <span
                                                    className="text-xs"
                                                    style={{ color: PREVIEW_THEMES[appearance].muted }}
                                                >
                                                    or
                                                </span>
                                                <div
                                                    style={{
                                                        flex: 1,
                                                        height: 1,
                                                        background: PREVIEW_THEMES[appearance].border,
                                                    }}
                                                />
                                            </div>
                                        )}

                                        {hasBasicMethod && (
                                            <div className={hasSocialMethod ? "" : "mt-4"}>
                                                <p
                                                    className="text-xs font-medium mb-1.5"
                                                    style={{ color: PREVIEW_THEMES[appearance].ink }}
                                                >
                                                    {basicLabel.label}
                                                </p>
                                                <input
                                                    readOnly
                                                    placeholder={basicLabel.placeholder}
                                                    className="w-full rounded-lg px-3 py-2 text-xs mb-3"
                                                    style={{
                                                        background: PREVIEW_THEMES[appearance].card,
                                                        border: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                                        color: PREVIEW_THEMES[appearance].muted,
                                                    }}
                                                />
                                                {basicLabel.needsPassword && (
                                                    <>
                                                        <p
                                                            className="text-xs font-medium mb-1.5"
                                                            style={{ color: PREVIEW_THEMES[appearance].ink }}
                                                        >
                                                            Password
                                                        </p>
                                                        <input
                                                            readOnly
                                                            type="password"
                                                            placeholder="••••••••"
                                                            className="w-full rounded-lg px-3 py-2 text-xs mb-3"
                                                            style={{
                                                                background: PREVIEW_THEMES[appearance].card,
                                                                border: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                                                color: PREVIEW_THEMES[appearance].muted,
                                                            }}
                                                        />
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium"
                                                    style={{
                                                        background: PREVIEW_THEMES[appearance].primaryBtn,
                                                        color: PREVIEW_THEMES[appearance].primaryText,
                                                    }}
                                                >
                                                    {basicLabel.needsPassword ? "Sign in" : "Continue"}{" "}
                                                    <ArrowRight size={13} />
                                                </button>
                                            </div>
                                        )}

                                        {!hasBasicMethod && !hasSocialMethod && (
                                            <p
                                                className="text-xs text-center py-4"
                                                style={{ color: PREVIEW_THEMES[appearance].muted }}
                                            >
                                                Select at least one sign-in method to preview it here.
                                            </p>
                                        )}

                                        <div
                                            className="flex items-center justify-center gap-1.5 mt-4 pt-3"
                                            style={{ borderTop: `1px solid ${PREVIEW_THEMES[appearance].border}` }}
                                        >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10"
                                                alt="AuthCore Logo"
                                                width={14}
                                                height={14}
                                                style={{ objectFit: "contain" }}
                                            />
                                            <p className="text-xs" style={{ color: PREVIEW_THEMES[appearance].muted }}>
                                                Secured by AuthCore
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Sits under the preview panel specifically — since the left panel is
                            naturally taller, this fills the gap below the shorter right panel
                            instead of leaving blank space. */}
                        <div className="lg:col-start-3 lg:col-span-3 flex justify-end">
                            <button
                                onClick={() => setStep(selectedOAuthProviders.length > 0 ? 2 : 3)}
                                disabled={!form.name.trim()}
                                className="btn-primary flex items-center gap-1.5"
                            >
                                {selectedOAuthProviders.length > 0
                                    ? "Connect your OAuth apps"
                                    : "Continue to configuration"}
                                <ArrowRight size={13} />
                            </button>
                        </div>
                    </div>
                </WizardShell>
            </AuthGuard>
        );
    }

    if (step === 2) {
        return (
            <AuthGuard>
                <WizardShell width={820}>
                    <Steps current={2} />
                    <WizardTitle
                        onBack={() => setStep(1)}
                        title="Connect your OAuth apps"
                        description="Bring your own Google or GitHub app so users sign in through it, not AuthCore's. Optional: you can add these later from the application page. Until then the app is flagged incomplete and that provider's button stays hidden from users."
                    />

                    <div className="space-y-4">
                        {selectedOAuthProviders.map((provider) => {
                            const meta = OAUTH_PROVIDER_META[provider];
                            const cred = providerCreds[provider] ?? { clientId: "", clientSecret: "" };
                            const revealed = showProviderSecret[provider] ?? false;

                            return (
                                <div key={provider} className="card p-5">
                                    <h2
                                        className="text-sm font-semibold mb-1 flex items-center gap-2"
                                        style={{ color: "var(--color-ink)" }}
                                    >
                                        {meta?.icon} {meta?.label ?? provider}
                                    </h2>
                                    <p className="text-xs mb-4" style={{ color: "var(--color-body)" }}>
                                        From your app&apos;s registration in{" "}
                                        {meta?.consoleName ?? "the provider's console"}.
                                    </p>

                                    <div className="space-y-3">
                                        <div>
                                            <label
                                                className="block text-xs font-medium mb-1.5"
                                                style={{ color: "var(--color-body)" }}
                                            >
                                                Client ID
                                            </label>
                                            <input
                                                type="text"
                                                className="input-base"
                                                value={cred.clientId}
                                                onChange={(e) =>
                                                    updateProviderCred(provider, "clientId", e.target.value)
                                                }
                                            />
                                        </div>
                                        <div>
                                            <label
                                                className="block text-xs font-medium mb-1.5"
                                                style={{ color: "var(--color-body)" }}
                                            >
                                                Client Secret
                                            </label>
                                            <div className="relative">
                                                <input
                                                    type={revealed ? "text" : "password"}
                                                    className="input-base pr-9"
                                                    value={cred.clientSecret}
                                                    onChange={(e) =>
                                                        updateProviderCred(provider, "clientSecret", e.target.value)
                                                    }
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setShowProviderSecret((prev) => ({
                                                            ...prev,
                                                            [provider]: !revealed,
                                                        }))
                                                    }
                                                    className="absolute right-3 top-1/2 -translate-y-1/2"
                                                    style={{ color: "var(--color-muted)" }}
                                                >
                                                    {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="flex items-center justify-end gap-2 mt-5">
                        {!providerCredsComplete && (
                            <button type="button" onClick={() => setStep(3)} className="btn-secondary">
                                Add them later
                            </button>
                        )}
                        <button
                            onClick={() => setStep(3)}
                            disabled={!providerCredsComplete}
                            className="btn-primary flex items-center gap-1.5"
                        >
                            Continue to configuration
                            <ArrowRight size={13} />
                        </button>
                    </div>
                </WizardShell>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <WizardShell width={1040}>
                <Steps current={3} />
                <WizardTitle
                    onBack={() => setStep(selectedOAuthProviders.length > 0 ? 2 : 1)}
                    title="Configure your application"
                    description={
                        <>
                            This also sets up its default &quot;{platformLabel(form.platform)}&quot; OAuth client. You
                            can add more platforms later.
                        </>
                    }
                />

                {error && <div className="error-msg mb-5">{error}</div>}

                <form onSubmit={handleSubmit}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        {/* Left column */}
                        <div className="space-y-5">
                            {/* Basic info */}
                            <div className="card p-5">
                                <h2 className="text-xs font-medium mb-4" style={{ color: "var(--color-body)" }}>
                                    Application details
                                </h2>
                                <div className="space-y-3">
                                    <div>
                                        <label
                                            className="block text-xs font-medium mb-1.5"
                                            style={{ color: "var(--color-body)" }}
                                        >
                                            Application name <span style={{ color: "var(--color-error-text)" }}>*</span>
                                        </label>
                                        <input
                                            type="text"
                                            className="input-base"
                                            placeholder="My Application"
                                            value={form.name}
                                            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-xs font-medium mb-1.5"
                                            style={{ color: "var(--color-body)" }}
                                        >
                                            Description
                                        </label>
                                        <input
                                            type="text"
                                            className="input-base"
                                            placeholder="What does your app do?"
                                            value={form.description}
                                            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-xs font-medium mb-1.5"
                                            style={{ color: "var(--color-body)" }}
                                        >
                                            Website URL
                                        </label>
                                        <input
                                            type="url"
                                            className="input-base"
                                            placeholder="https://yourapp.com"
                                            value={form.websiteUri}
                                            onChange={(e) => setForm((p) => ({ ...p, websiteUri: e.target.value }))}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Client details */}
                            <div className="card p-5">
                                <h2 className="text-xs font-medium mb-1" style={{ color: "var(--color-body)" }}>
                                    Client details
                                </h2>
                                <p className="text-xs mb-4" style={{ color: "var(--color-muted)" }}>
                                    Configures the default OAuth client created alongside this application.
                                </p>

                                <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-body)" }}>
                                    Platform
                                </p>
                                <p className="text-xs mb-2" style={{ color: "var(--color-muted)" }}>
                                    Optional — defaults to Web if you skip this.
                                </p>
                                <div className="grid grid-cols-3 gap-2 mb-5">
                                    {PLATFORMS.map(({ value, label }) => (
                                        <button
                                            key={value}
                                            type="button"
                                            onClick={() => setForm((p) => ({ ...p, platform: value }))}
                                            className="p-2.5 rounded-lg text-center transition-all"
                                            style={{
                                                background:
                                                    form.platform === value
                                                        ? "var(--brand-soft)"
                                                        : "var(--color-panel)",
                                                border: `1px solid ${form.platform === value ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                            }}
                                        >
                                            <p
                                                className="text-xs font-medium"
                                                style={{
                                                    color:
                                                        form.platform === value
                                                            ? "var(--color-ink)"
                                                            : "var(--color-body)",
                                                }}
                                            >
                                                {label}
                                            </p>
                                        </button>
                                    ))}
                                </div>

                                <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-body)" }}>
                                    Client type
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                    {(["CONFIDENTIAL", "PUBLIC"] as const).map((type) => (
                                        <button
                                            key={type}
                                            type="button"
                                            onClick={() => setForm((p) => ({ ...p, clientType: type }))}
                                            className="p-3 rounded-lg text-left transition-all"
                                            style={{
                                                background:
                                                    form.clientType === type
                                                        ? "var(--color-surface-card)"
                                                        : "var(--color-canvas)",
                                                border: `1px solid ${
                                                    form.clientType === type
                                                        ? "var(--color-ink)"
                                                        : "var(--color-hairline)"
                                                }`,
                                            }}
                                        >
                                            <p
                                                className="text-xs font-medium mb-1"
                                                style={{
                                                    color:
                                                        form.clientType === type
                                                            ? "var(--color-ink)"
                                                            : "var(--color-body)",
                                                }}
                                            >
                                                {type === "CONFIDENTIAL" ? "Confidential" : "Public"}
                                            </p>
                                            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                                                {type === "CONFIDENTIAL"
                                                    ? "Server-side apps with a client secret"
                                                    : "SPAs and mobile apps — no secret"}
                                            </p>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Right column */}
                        <div className="space-y-5">
                            {/* Scopes */}
                            <div className="card p-5">
                                <h2 className="text-xs font-medium mb-4" style={{ color: "var(--color-body)" }}>
                                    Allowed scopes ({platformLabel(form.platform)})
                                </h2>
                                <div className="grid grid-cols-2 gap-2">
                                    {SCOPES.map(({ value, label, desc }) => {
                                        const selected = selectedScopes.has(value);
                                        return (
                                            <button
                                                key={value}
                                                type="button"
                                                onClick={() => toggleScope(value)}
                                                className="flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-all"
                                                style={{
                                                    background: selected
                                                        ? "var(--color-surface-card)"
                                                        : "var(--color-canvas)",
                                                    border: `1px solid ${
                                                        selected ? "var(--color-ink)" : "var(--color-hairline)"
                                                    }`,
                                                }}
                                            >
                                                <div
                                                    className="w-3.5 h-3.5 rounded flex items-center justify-center shrink-0"
                                                    style={{
                                                        background: selected ? "var(--accent)" : "transparent",
                                                        border: `1.5px solid ${selected ? "var(--accent)" : "var(--color-surface-strong)"}`,
                                                    }}
                                                >
                                                    {selected && (
                                                        <Check size={9} color="var(--brand-ink)" strokeWidth={3} />
                                                    )}
                                                </div>
                                                <div>
                                                    <p className="mono" style={{ color: "var(--color-ink)" }}>
                                                        {label}
                                                    </p>
                                                    <p
                                                        className="text-xs"
                                                        style={{ color: "var(--color-muted)", fontSize: "10px" }}
                                                    >
                                                        {desc}
                                                    </p>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Redirect URIs */}
                            <div className="card p-5">
                                <div className="flex items-center justify-between mb-4">
                                    <h2 className="text-xs font-medium" style={{ color: "var(--color-body)" }}>
                                        Redirect URIs ({platformLabel(form.platform)})
                                    </h2>
                                    <button type="button" onClick={addRedirectUri} className="btn-secondary btn-sm">
                                        <Plus size={11} />
                                        Add URI
                                    </button>
                                </div>
                                <div className="space-y-2">
                                    {redirectUris.map((uri, i) => (
                                        <div key={i} className="flex gap-2">
                                            <input
                                                type="text"
                                                className="input-base"
                                                placeholder="https://yourapp.com/callback"
                                                value={uri}
                                                onChange={(e) => updateRedirectUri(i, e.target.value)}
                                            />
                                            {redirectUris.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => removeRedirectUri(i)}
                                                    className="shrink-0 p-2 rounded-lg transition-colors"
                                                    style={{ color: "var(--color-muted)" }}
                                                    onMouseEnter={(e) => {
                                                        e.currentTarget.style.color = "var(--color-error-text)";
                                                        e.currentTarget.style.background = "var(--color-error-bg)";
                                                    }}
                                                    onMouseLeave={(e) => {
                                                        e.currentTarget.style.color = "var(--color-muted)";
                                                        e.currentTarget.style.background = "transparent";
                                                    }}
                                                >
                                                    <Trash2 size={13} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Submit */}
                    <div className="flex justify-end gap-2 mt-6">
                        <button
                            type="button"
                            onClick={() => setStep(selectedOAuthProviders.length > 0 ? 2 : 1)}
                            className="btn-secondary"
                        >
                            Back
                        </button>
                        <button type="submit" className="btn-primary" disabled={loading}>
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Creating…" : "Create application"}
                        </button>
                    </div>
                </form>
            </WizardShell>
        </AuthGuard>
    );
}
