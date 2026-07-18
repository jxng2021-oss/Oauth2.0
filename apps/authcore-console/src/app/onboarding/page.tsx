"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import {
    ArrowRight, ArrowLeft, Check, Loader2, Eye, EyeOff, Sparkles, Rocket, Building2,
    Sun, Moon, Monitor, Server, Code2, HelpCircle,
} from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { ConsoleLogo } from "@/components/console-logo"
import { GoogleIcon } from "@/components/google-icon"
import { GitHubIcon } from "@/components/github-icon"
import {
    type SignInOptionKey,
    type AppearanceKey,
    IMPLEMENTED_OAUTH_PROVIDERS,
    OAUTH_PROVIDER_META,
    SIGNIN_OPTIONS,
    APPEARANCE_OPTIONS,
    toggleSignInOption as toggleSignInOptionInSet,
} from "@/lib/signin-options"
import axios from "axios"

// Approximate palettes for the live preview only — the real theme definitions live in the
// oauth app's globals.css ([data-theme="..."] blocks) and are what actually gets applied.
// Kept identical to /applications/new so the onboarding preview matches exactly.
const PREVIEW_THEMES: Record<AppearanceKey, { canvas: string; card: string; border: string; ink: string; muted: string; primaryBtn: string; primaryText: string }> = {
    light: { canvas: "#ffffff", card: "#f5f5f5", border: "#e5e7eb", ink: "#111111", muted: "#6b7280", primaryBtn: "#111111", primaryText: "#ffffff" },
    dark: { canvas: "#101010", card: "#1e1e21", border: "#2a2a2e", ink: "#f5f5f5", muted: "#a1a1aa", primaryBtn: "#f5f5f5", primaryText: "#101010" },
};

function StepPill({ index, label, active, done }: { index: number; label: string; active: boolean; done: boolean }) {
    return (
        <div className="flex items-center gap-2">
            <div
                className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
                style={{
                    background: active || done ? "var(--accent)" : "var(--color-surface-card)",
                    color: active || done ? "white" : "var(--text-tertiary)",
                    border: active || done ? "none" : "1px solid var(--border)",
                }}
            >
                {done ? <Check size={11} strokeWidth={3} /> : index}
            </div>
            <span className="text-xs font-medium" style={{ color: active ? "var(--text-primary)" : "var(--text-tertiary)" }}>
                {label}
            </span>
        </div>
    );
}

type UsageIntent = "personal" | "business" | "enterprise";
type Theme = "light" | "dark" | "system";
type AppStack = "node" | "nextjs" | "python" | "other";
type OnboardingStep = "welcome" | "preferences" | "application" | "stack" | "finish";

const STEP_NUMBER: Record<OnboardingStep, number> = {
    welcome: 1,
    preferences: 2,
    application: 3,
    stack: 4,
    finish: 5,
};

const USAGE_OPTIONS: { value: UsageIntent; label: string; desc: string; icon: React.ReactNode }[] = [
    { value: "personal", label: "Personal projects / Learning", desc: "Side projects, hobby apps, or getting to grips with OAuth", icon: <Sparkles size={16} /> },
    { value: "business", label: "Startup / Business", desc: "Adding auth to a product you're building or running", icon: <Rocket size={16} /> },
    { value: "enterprise", label: "Enterprise (1000+ employees)", desc: "Rolling AuthCore out across a larger organization", icon: <Building2 size={16} /> },
];

const THEME_OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
];

const LANGUAGE_OPTIONS: { value: string; label: string }[] = [
    { value: "en", label: "English" },
    { value: "es", label: "Español" },
    { value: "fr", label: "Français" },
    { value: "de", label: "Deutsch" },
    { value: "pt", label: "Português" },
    { value: "ja", label: "日本語" },
    { value: "zh", label: "中文（简体）" },
    { value: "ko", label: "한국어" },
    { value: "hi", label: "हिन्दी" },
    { value: "ar", label: "العربية" },
];

// Keep in sync with STACK_LABELS in the docs page.
const STACK_OPTIONS: { value: AppStack; label: string; desc: string; icon: React.ReactNode }[] = [
    { value: "node", label: "Node.js / Express", desc: "Server-side JavaScript or TypeScript", icon: <Server size={16} /> },
    { value: "nextjs", label: "Next.js / React", desc: "Frontend-heavy apps with server routes", icon: <Code2 size={16} /> },
    { value: "python", label: "Python", desc: "Django, Flask, FastAPI, or similar", icon: <Code2 size={16} /> },
    { value: "other", label: "Something else", desc: "We'll point you to the general integration guide", icon: <HelpCircle size={16} /> },
];

function StepDots({ current }: { current: OnboardingStep }) {
    const n = STEP_NUMBER[current];
    return (
        <div className="flex items-center justify-center gap-1.5 mb-6">
            {[1, 2, 3, 4, 5].map((i) => (
                <div
                    key={i}
                    className="rounded-full transition-all"
                    style={{
                        width: i === n ? 18 : 6,
                        height: 6,
                        background: i <= n ? "var(--accent)" : "var(--border)",
                    }}
                />
            ))}
        </div>
    );
}

function RadioCard({ selected, onClick, icon, label, desc }: { selected: boolean; onClick: () => void; icon: React.ReactNode; label: string; desc: string }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="w-full flex items-center gap-3 p-3.5 rounded-lg text-left transition-all"
            style={{
                background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
            }}
        >
            <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: "var(--color-surface-soft)", color: selected ? "var(--accent)" : "var(--text-tertiary)" }}
            >
                {icon}
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-xs font-medium" style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>{label}</p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>{desc}</p>
            </div>
            <div
                className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                style={{
                    background: selected ? "var(--accent)" : "transparent",
                    border: `1.5px solid ${selected ? "var(--accent)" : "var(--border-strong)"}`,
                }}
            >
                {selected && <Check size={10} color="white" strokeWidth={3} />}
            </div>
        </button>
    );
}

export default function OnboardingPage() {

    const router = useRouter();
    const { user, refreshUser } = useAuth();
    const api = useApi();

    const [step, setStep] = useState<OnboardingStep>("welcome");

    // Step 1 — what they're using AuthCore for, informs step 5's messaging
    const [usageIntent, setUsageIntent] = useState<UsageIntent | null>(null);

    // Step 2 — console theme (real, applied immediately) + language (captured only, cosmetic)
    const [theme, setThemeState] = useState<Theme>("system");
    const [language, setLanguage] = useState("en");

    // Step 3 — trimmed version of the /applications/new wizard: sign-in preview + connect
    // providers only, app configuration is skipped entirely and filled with defaults.
    const [appSubStep, setAppSubStep] = useState<"preview" | "providers">("preview");
    const [appForm, setAppForm] = useState({ name: "My First Application", logoUri: "" });
    const [signInOptions, setSignInOptions] = useState<Set<SignInOptionKey>>(new Set(["email", "google"]));
    const [appearance, setAppearance] = useState<AppearanceKey>("light");
    const [providerCreds, setProviderCreds] = useState<Record<string, { clientId: string; clientSecret: string }>>({});
    const [showProviderSecret, setShowProviderSecret] = useState<Record<string, boolean>>({});
    const [creatingClient, setCreatingClient] = useState(false);
    const [clientError, setClientError] = useState("");
    const [createdClient, setCreatedClient] = useState<{ id: string; name: string } | null>(null);

    // Step 4 — only reached if a client was actually created in step 3
    const [appStack, setAppStack] = useState<AppStack | null>(null);

    // Step 5
    const [finishing, setFinishing] = useState(false);

    // Already finished onboarding (e.g. direct navigation back here) — nothing to do.
    useEffect(() => {
        if (user?.onboardingCompletedAt) {
            router.replace("/overview");
        }
    }, [user, router]);

    useEffect(() => {
        setThemeState((localStorage.getItem("authcore-theme") as Theme | null) ?? "system");
    }, []);

    const applyTheme = (t: Theme) => {
        const resolved = t === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : t;
        document.documentElement.setAttribute("data-theme", resolved);
    };

    const selectTheme = (t: Theme) => {
        setThemeState(t);
        localStorage.setItem("authcore-theme", t);
        applyTheme(t);
    };

    const selectLanguage = (lang: string) => {
        setLanguage(lang);
        localStorage.setItem("authcore-language", lang);
    };

    const toggleSignInOption = (key: SignInOptionKey) => {
        setSignInOptions((prev) => toggleSignInOptionInSet(prev, key));
    };

    const selectedOAuthProviders = Array.from(signInOptions).filter((k) => IMPLEMENTED_OAUTH_PROVIDERS.includes(k));

    const updateProviderCred = (provider: string, field: "clientId" | "clientSecret", value: string) => {
        setProviderCreds((prev) => ({
            ...prev,
            [provider]: { clientId: prev[provider]?.clientId ?? "", clientSecret: prev[provider]?.clientSecret ?? "", [field]: value },
        }));
    };

    const providerCredsComplete = selectedOAuthProviders.every(
        (p) => providerCreds[p]?.clientId.trim() && providerCreds[p]?.clientSecret.trim()
    );

    const createClient = async () => {

        setCreatingClient(true);
        setClientError("");

        try {
            const res = await api.post<{ application: { id: string; name: string } }>("/applications", {
                name: appForm.name,
                logoUri: appForm.logoUri.trim() || undefined,
                clientType: "CONFIDENTIAL",
                allowedScopes: "openid profile email",
                signInMethods: Array.from(signInOptions).join(" "),
                appearance,
                redirectUris: ["http://localhost:3000/callback"],
                oauthProviders: selectedOAuthProviders.map((provider) => ({
                    provider,
                    providerClientId: providerCreds[provider]?.clientId ?? "",
                    providerClientSecret: providerCreds[provider]?.clientSecret ?? "",
                })),
            });

            setCreatedClient(res.data.application);
            setStep("stack");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setClientError(err.response?.data?.message ?? "Failed to create application.");
            }
        } finally {
            setCreatingClient(false);
        }
    };

    const skipApplication = () => {
        setCreatedClient(null);
        setStep("finish");
    };

    const finishOnboarding = async () => {

        setFinishing(true);

        try {
            await api.post("/users/me/onboarding-complete");
            await refreshUser(true);
        } catch {
            // Fall through and navigate anyway — AuthGuard will re-send them here if the
            // flag genuinely didn't save, which is safer than getting stuck on this screen.
        }

        if (createdClient && appStack) {
            router.push(`/docs?stack=${appStack}`);
        } else {
            router.push("/overview");
        }
    };

    // ── Step 3: application (reuses the /applications/new wizard's sign-in preview + connect
    // providers steps, with app configuration skipped and defaulted) ──
    if (step === "application") {

        if (appSubStep === "preview") {

            const hasBasicMethod = signInOptions.has("email") || signInOptions.has("phone") || signInOptions.has("username");
            const hasSocialMethod = signInOptions.has("google") || signInOptions.has("github");

            const basicLabel = signInOptions.has("email")
                ? { label: "Email address", placeholder: "you@example.com", needsPassword: true }
                : signInOptions.has("phone")
                ? { label: "Phone number", placeholder: "+1 (555) 000-0000", needsPassword: false }
                : { label: "Username", placeholder: "Choose a username", needsPassword: true };

            return (
                <AuthGuard>
                <div className="min-h-screen" style={{ background: "var(--color-canvas)" }}>
                    <div className="max-w-6xl mx-auto px-6 py-8 fade-up">

                        {/* Top bar */}
                        <div className="flex items-center justify-between mb-8">
                            <ConsoleLogo size="sm" />
                            <button onClick={skipApplication} className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                                Skip for now
                            </button>
                        </div>

                        <StepDots current="application" />

                        {/* Step indicator — same two steps as /applications/new, app configuration is skipped in onboarding */}
                        <div className="flex items-center gap-3 mb-6">
                            <StepPill index={1} label="Sign-in preview" active done={false} />
                            <div style={{ width: 28, height: 1, background: "var(--border)" }} />
                            <StepPill index={2} label="Connect providers" active={false} done={false} />
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">

                            {/* Configure panel */}
                            <div className="lg:col-span-2 card p-6">
                                <h1 className="text-base font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                                    Create your first application
                                </h1>
                                <p className="text-xs mb-4" style={{ color: "var(--text-secondary)" }}>
                                    This shows up on the sign-in screen your users see. You can rename it anytime.
                                </p>
                                <input
                                    type="text"
                                    className="input-base mb-4"
                                    value={appForm.name}
                                    onChange={(e) => setAppForm((p) => ({ ...p, name: e.target.value }))}
                                    autoFocus
                                />

                                <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                                    App logo
                                </h2>
                                <p className="text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                                    Optional, a image shown beside your app name on sign-in page.
                                </p>
                                <div className="flex items-center gap-3 mb-6">
                                    <div
                                        className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                        style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)" }}
                                    >
                                        {appForm.logoUri.trim() ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={appForm.logoUri.trim()} alt="" className="w-full h-full object-cover" />
                                        ) : (
                                            <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>—</span>
                                        )}
                                    </div>
                                    <input
                                        type="url"
                                        className="input-base flex-1"
                                        placeholder="https://yourapp.com/logo.png"
                                        value={appForm.logoUri}
                                        onChange={(e) => setAppForm((p) => ({ ...p, logoUri: e.target.value }))}
                                    />
                                </div>

                                <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                                    Sign-in methods
                                </h2>
                                <p className="text-xs mb-4" style={{ color: "var(--text-secondary)" }}>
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
                                                    background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                                    border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                                                }}
                                            >
                                                <div
                                                    className="w-3.5 h-3.5 rounded flex items-center justify-center shrink-0"
                                                    style={{
                                                        background: selected ? "var(--accent)" : "transparent",
                                                        border: `1.5px solid ${selected ? "var(--accent)" : "var(--border-strong)"}`,
                                                    }}
                                                >
                                                    {selected && <Check size={9} color="white" strokeWidth={3} />}
                                                </div>
                                                <div style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>
                                                    <p className="text-xs font-medium flex items-center gap-1.5">{icon} {label}</p>
                                                    <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: "10px" }}>{desc}</p>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>

                                <h2 className="text-sm font-semibold mb-1 mt-6" style={{ color: "var(--text-primary)" }}>
                                    Appearance
                                </h2>
                                <p className="text-xs mb-4" style={{ color: "var(--text-secondary)" }}>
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
                                                    background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                                    border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                                                }}
                                            >
                                                <div
                                                    className="w-7 h-7 rounded-full flex items-center justify-center"
                                                    style={{ background: swatch, border: "1px solid var(--border)" }}
                                                >
                                                    {selected && <Check size={12} color={textSwatch} strokeWidth={3} />}
                                                </div>
                                                <span className="text-xs" style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>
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
                                    <Sparkles size={12} style={{ color: "var(--text-tertiary)" }} />
                                    <span className="text-xs font-medium" style={{ color: "var(--text-tertiary)" }}>Live preview</span>
                                </div>

                                {/* Browser chrome mock — colored to match the chosen appearance. Sized
                                    to fill the whole panel height (not just its content's natural
                                    height) so a taller left column doesn't leave a gap that shows
                                    through as the console's own white card background underneath. */}
                                <div
                                    className="rounded-lg overflow-hidden flex-1 flex flex-col"
                                    style={{ border: `1px solid ${PREVIEW_THEMES[appearance].border}`, background: PREVIEW_THEMES[appearance].canvas }}
                                >
                                    <div
                                        className="flex items-center gap-1.5 px-3 py-2 shrink-0"
                                        style={{ background: PREVIEW_THEMES[appearance].canvas, borderBottom: `1px solid ${PREVIEW_THEMES[appearance].border}` }}
                                    >
                                        <span className="w-2 h-2 rounded-full" style={{ background: "#ff5f57" }} />
                                        <span className="w-2 h-2 rounded-full" style={{ background: "#febc2e" }} />
                                        <span className="w-2 h-2 rounded-full" style={{ background: "#28c840" }} />
                                        <span
                                            className="ml-2 text-xs px-2 py-0.5 rounded mono flex-1 truncate"
                                            style={{ background: PREVIEW_THEMES[appearance].card, color: PREVIEW_THEMES[appearance].muted, fontSize: "10px" }}
                                        >
                                            auth.yourapp.com/sign-in
                                        </span>
                                    </div>

                                    {/* Browser background — visible around the sign-in card, matching the real hosted page's layout */}
                                    <div className="p-6 flex items-center justify-center flex-1" style={{ background: PREVIEW_THEMES[appearance].canvas, minHeight: 340 }}>
                                        {/* The actual sign-in card, floating on the browser background above */}
                                        <div
                                            className="w-full max-w-72 h-fit rounded-xl p-5"
                                            style={{
                                                background: PREVIEW_THEMES[appearance].canvas,
                                                border: `1px solid ${PREVIEW_THEMES[appearance].border}`,
                                                boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
                                            }}
                                        >
                                        {appForm.logoUri.trim() && (
                                            <div className="flex items-center justify-center gap-1.5 mb-2">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img src={appForm.logoUri.trim()} alt="" className="w-4 h-4 rounded object-cover shrink-0" />
                                                <span className="text-xs font-medium" style={{ color: PREVIEW_THEMES[appearance].muted }}>
                                                    {appForm.name.trim() || "your app"}
                                                </span>
                                            </div>
                                        )}
                                        <h2 className="text-sm font-semibold text-center mb-1" style={{ color: PREVIEW_THEMES[appearance].ink }}>
                                            Sign in to {appForm.name.trim() || "your app"}
                                        </h2>
                                        <p className="text-xs text-center mb-4" style={{ color: PREVIEW_THEMES[appearance].muted }}>
                                            Welcome back! Please sign in to continue
                                        </p>

                                        <div className="space-y-2">
                                            {signInOptions.has("google") && (
                                                <button
                                                    type="button"
                                                    className="w-full flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium"
                                                    style={{ background: PREVIEW_THEMES[appearance].card, border: `1px solid ${PREVIEW_THEMES[appearance].border}`, color: PREVIEW_THEMES[appearance].ink }}
                                                >
                                                    <GoogleIcon size={14} /> Continue with Google
                                                </button>
                                            )}
                                            {signInOptions.has("github") && (
                                                <button
                                                    type="button"
                                                    className="w-full flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium"
                                                    style={{ background: PREVIEW_THEMES[appearance].card, border: `1px solid ${PREVIEW_THEMES[appearance].border}`, color: PREVIEW_THEMES[appearance].ink }}
                                                >
                                                    <GitHubIcon size={14} /> Continue with GitHub
                                                </button>
                                            )}
                                        </div>

                                        {hasSocialMethod && hasBasicMethod && (
                                            <div className="flex items-center gap-3 my-4">
                                                <div style={{ flex: 1, height: 1, background: PREVIEW_THEMES[appearance].border }} />
                                                <span className="text-xs" style={{ color: PREVIEW_THEMES[appearance].muted }}>or</span>
                                                <div style={{ flex: 1, height: 1, background: PREVIEW_THEMES[appearance].border }} />
                                            </div>
                                        )}

                                        {hasBasicMethod && (
                                            <div className={hasSocialMethod ? "" : "mt-4"}>
                                                <p className="text-xs font-medium mb-1.5" style={{ color: PREVIEW_THEMES[appearance].ink }}>{basicLabel.label}</p>
                                                <input
                                                    readOnly
                                                    placeholder={basicLabel.placeholder}
                                                    className="w-full rounded-lg px-3 py-2 text-xs mb-3"
                                                    style={{ background: PREVIEW_THEMES[appearance].card, border: `1px solid ${PREVIEW_THEMES[appearance].border}`, color: PREVIEW_THEMES[appearance].muted }}
                                                />
                                                {basicLabel.needsPassword && (
                                                    <>
                                                        <p className="text-xs font-medium mb-1.5" style={{ color: PREVIEW_THEMES[appearance].ink }}>Password</p>
                                                        <input
                                                            readOnly
                                                            type="password"
                                                            placeholder="••••••••"
                                                            className="w-full rounded-lg px-3 py-2 text-xs mb-3"
                                                            style={{ background: PREVIEW_THEMES[appearance].card, border: `1px solid ${PREVIEW_THEMES[appearance].border}`, color: PREVIEW_THEMES[appearance].muted }}
                                                        />
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium"
                                                    style={{ background: PREVIEW_THEMES[appearance].primaryBtn, color: PREVIEW_THEMES[appearance].primaryText }}
                                                >
                                                    {basicLabel.needsPassword ? "Sign in" : "Continue"} <ArrowRight size={13} />
                                                </button>
                                            </div>
                                        )}

                                        {!hasBasicMethod && !hasSocialMethod && (
                                            <p className="text-xs text-center py-4" style={{ color: PREVIEW_THEMES[appearance].muted }}>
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
                                {clientError && <div className="error-msg mr-auto">{clientError}</div>}
                                <button
                                    onClick={() => (selectedOAuthProviders.length > 0 ? setAppSubStep("providers") : createClient())}
                                    disabled={!appForm.name.trim() || creatingClient}
                                    className="btn-primary flex items-center gap-1.5"
                                >
                                    {creatingClient && <Loader2 size={13} className="animate-spin" />}
                                    {selectedOAuthProviders.length > 0 ? "Connect your OAuth apps" : "Create application"}
                                    <ArrowRight size={13} />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
                </AuthGuard>
            );
        }

        // appSubStep === "providers"
        return (
            <AuthGuard>
            <div className="min-h-screen p-7 fade-up" style={{ background: "var(--color-canvas)" }}>
            <div className="max-w-3xl mx-auto">
                <div className="flex items-center justify-between mb-6">
                    <ConsoleLogo size="sm" />
                    <button onClick={skipApplication} className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                        Skip for now
                    </button>
                </div>
                <StepDots current="application" />

                <div className="flex items-center gap-3 mb-5">
                    <button type="button" onClick={() => setAppSubStep("preview")} className="btn-secondary" style={{ padding: "7px 10px" }}>
                        <ArrowLeft size={13} />
                    </button>
                    <div>
                        <h1 className="text-base font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                            Connect your OAuth apps
                        </h1>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            Bring your own Google/GitHub app so your users sign in through it, not AuthCore&apos;s.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-3 mb-6">
                    <StepPill index={1} label="Sign-in preview" active={false} done />
                    <div style={{ width: 28, height: 1, background: "var(--border)" }} />
                    <StepPill index={2} label="Connect providers" active done={false} />
                </div>

                <div className="space-y-4 mb-5">
                    {selectedOAuthProviders.map((provider) => {
                        const meta = OAUTH_PROVIDER_META[provider];
                        const cred = providerCreds[provider] ?? { clientId: "", clientSecret: "" };
                        const revealed = showProviderSecret[provider] ?? false;

                        return (
                            <div key={provider} className="card p-5">
                                <h2 className="text-sm font-semibold mb-1 flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
                                    {meta?.icon} {meta?.label ?? provider}
                                </h2>
                                <p className="text-xs mb-4" style={{ color: "var(--text-secondary)" }}>
                                    From your app&apos;s registration in {meta?.consoleName ?? "the provider's console"}.
                                </p>
                                <div className="space-y-3">
                                    <div>
                                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Client ID</label>
                                        <input
                                            type="text"
                                            className="input-base"
                                            value={cred.clientId}
                                            onChange={(e) => updateProviderCred(provider, "clientId", e.target.value)}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Client Secret</label>
                                        <div className="relative">
                                            <input
                                                type={revealed ? "text" : "password"}
                                                className="input-base pr-9"
                                                value={cred.clientSecret}
                                                onChange={(e) => updateProviderCred(provider, "clientSecret", e.target.value)}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowProviderSecret((prev) => ({ ...prev, [provider]: !revealed }))}
                                                className="absolute right-3 top-1/2 -translate-y-1/2"
                                                style={{ color: "var(--text-tertiary)" }}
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

                {clientError && <div className="error-msg mb-3">{clientError}</div>}

                <div className="flex justify-end">
                    <button
                        onClick={createClient}
                        disabled={!providerCredsComplete || creatingClient}
                        className="btn-primary flex items-center gap-1.5"
                    >
                        {creatingClient && <Loader2 size={13} className="animate-spin" />}
                        Create application
                        <ArrowRight size={13} />
                    </button>
                </div>
            </div>
            </div>
            </AuthGuard>
        );
    }

    // ── Steps 1, 2, 4, 5: shared narrow-card shell ──
    return (
        <AuthGuard>
        <div className="min-h-screen flex items-center justify-center p-4" style={{ background: "var(--color-canvas)" }}>
            <div className="w-full max-w-md fade-up">
                <div className="flex justify-center mb-6"><ConsoleLogo size="md" /></div>
                <StepDots current={step} />

                <div className="card p-7">

                    {step === "welcome" && (
                        <>
                            <h1 className="text-base font-semibold mb-1 text-center" style={{ color: "var(--text-primary)" }}>
                                Welcome to AuthCore!
                            </h1>
                            <p className="text-xs mb-5 text-center" style={{ color: "var(--text-secondary)" }}>
                                What are you using AuthCore for?
                            </p>
                            <div className="space-y-2 mb-6">
                                {USAGE_OPTIONS.map((opt) => (
                                    <RadioCard
                                        key={opt.value}
                                        selected={usageIntent === opt.value}
                                        onClick={() => setUsageIntent(opt.value)}
                                        icon={opt.icon}
                                        label={opt.label}
                                        desc={opt.desc}
                                    />
                                ))}
                            </div>
                            <button
                                onClick={() => setStep("preferences")}
                                disabled={!usageIntent}
                                className="btn-primary w-full flex items-center justify-center gap-1.5"
                            >
                                Continue <ArrowRight size={13} />
                            </button>
                        </>
                    )}

                    {step === "preferences" && (
                        <>
                            <h1 className="text-base font-semibold mb-1 text-center" style={{ color: "var(--text-primary)" }}>
                                Make it yours
                            </h1>
                            <p className="text-xs mb-5 text-center" style={{ color: "var(--text-secondary)" }}>
                                Set your appearance and language — you can change these anytime.
                            </p>

                            <p className="text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>Appearance</p>
                            <div className="grid grid-cols-3 gap-2 mb-5">
                                {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
                                    const selected = theme === value;
                                    return (
                                        <button
                                            key={value}
                                            onClick={() => selectTheme(value)}
                                            className="flex flex-col items-center gap-1.5 p-3 rounded-lg transition-all"
                                            style={{
                                                background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                                border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                                            }}
                                        >
                                            <Icon size={16} style={{ color: selected ? "var(--text-primary)" : "var(--text-tertiary)" }} />
                                            <span className="text-xs font-medium" style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>{label}</span>
                                        </button>
                                    );
                                })}
                            </div>

                            <label className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
                                Preferred language
                            </label>
                            <select
                                value={language}
                                onChange={(e) => selectLanguage(e.target.value)}
                                className="input-base mb-1.5"
                            >
                                {LANGUAGE_OPTIONS.map((l) => (
                                    <option key={l.value} value={l.value}>{l.label}</option>
                                ))}
                            </select>
                            <p className="text-xs mb-6" style={{ color: "var(--text-tertiary)" }}>
                                More languages are coming soon — the console will stay in English until then.
                            </p>

                            <div className="flex items-center justify-between">
                                <button onClick={() => setStep("welcome")} className="text-xs flex items-center gap-1" style={{ color: "var(--text-tertiary)" }}>
                                    <ArrowLeft size={12} /> Back
                                </button>
                                <button onClick={() => setStep("application")} className="btn-primary flex items-center gap-1.5">
                                    Continue <ArrowRight size={13} />
                                </button>
                            </div>
                        </>
                    )}

                    {step === "stack" && (
                        <>
                            <h1 className="text-base font-semibold mb-1 text-center" style={{ color: "var(--text-primary)" }}>
                                What&apos;s your application&apos;s stack?
                            </h1>
                            <p className="text-xs mb-5 text-center" style={{ color: "var(--text-secondary)" }}>
                                We&apos;ll take you to the right SDK docs for {createdClient?.name ?? "your application"}.
                            </p>
                            <div className="space-y-2 mb-6">
                                {STACK_OPTIONS.map((opt) => (
                                    <RadioCard
                                        key={opt.value}
                                        selected={appStack === opt.value}
                                        onClick={() => setAppStack(opt.value)}
                                        icon={opt.icon}
                                        label={opt.label}
                                        desc={opt.desc}
                                    />
                                ))}
                            </div>
                            <div className="flex items-center justify-between">
                                <button onClick={() => setStep("application")} className="text-xs flex items-center gap-1" style={{ color: "var(--text-tertiary)" }}>
                                    <ArrowLeft size={12} /> Back
                                </button>
                                <button
                                    onClick={() => setStep("finish")}
                                    disabled={!appStack}
                                    className="btn-primary flex items-center gap-1.5"
                                >
                                    Continue <ArrowRight size={13} />
                                </button>
                            </div>
                        </>
                    )}

                    {step === "finish" && (
                        <>
                            <h1 className="text-base font-semibold mb-1 text-center" style={{ color: "var(--text-primary)" }}>
                                You&apos;re all set!
                            </h1>
                            <p className="text-xs mb-5 text-center" style={{ color: "var(--text-secondary)" }}>
                                {createdClient
                                    ? <>{createdClient.name} is ready to go.</>
                                    : "You can create your first application anytime from the Applications tab."}
                            </p>

                            {usageIntent === "personal" ? (
                                <div className="rounded-lg p-4 mb-6" style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)" }}>
                                    <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-primary)" }}>
                                        Workspaces keep things organized
                                    </p>
                                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                        You already have a Personal workspace — every application, API key, and audit log
                                        lives inside one. As your projects grow, AuthCore Pro adds more workspaces, higher
                                        rate limits, and priority support. You can switch or create workspaces anytime
                                        from the top of the dashboard.
                                    </p>
                                </div>
                            ) : (
                                <div className="rounded-lg p-4 mb-6" style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)" }}>
                                    <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-primary)" }}>
                                        Organisations for your users
                                    </p>
                                    <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                                        Organisations let the people using your app collaborate under a shared account —
                                        invite teammates, assign roles, and manage access as a group instead of one user
                                        at a time. For dedicated support, custom SLAs, and enterprise-grade compliance,
                                        our Business and Enterprise plans are built for teams like yours.
                                    </p>
                                    <a href="/organisations" className="btn-secondary" style={{ padding: "6px 12px", fontSize: "12px" }}>
                                        Explore Organisations
                                    </a>
                                </div>
                            )}

                            <button
                                onClick={finishOnboarding}
                                disabled={finishing}
                                className="btn-primary w-full flex items-center justify-center gap-1.5"
                            >
                                {finishing && <Loader2 size={13} className="animate-spin" />}
                                {finishing ? "Finishing up..." : "Go to dashboard"}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
        </AuthGuard>
    );
}
