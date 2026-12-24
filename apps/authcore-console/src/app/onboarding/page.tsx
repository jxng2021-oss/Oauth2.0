"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
    ArrowRight,
    ArrowLeft,
    Check,
    Loader2,
    Sparkles,
    Rocket,
    Building2,
    Sun,
    Moon,
    Monitor,
    Server,
    Code2,
    HelpCircle,
} from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { ConsoleLogo } from "@/components/console-logo";
import axios from "axios";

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
    {
        value: "personal",
        label: "Personal projects / Learning",
        desc: "Side projects, hobby apps, or getting to grips with OAuth",
        icon: <Sparkles size={16} />,
    },
    {
        value: "business",
        label: "Startup / Business",
        desc: "Adding auth to a product you're building or running",
        icon: <Rocket size={16} />,
    },
    {
        value: "enterprise",
        label: "Enterprise (1000+ employees)",
        desc: "Rolling AuthCore out across a larger organization",
        icon: <Building2 size={16} />,
    },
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
    {
        value: "node",
        label: "Node.js / Express",
        desc: "Server-side JavaScript or TypeScript",
        icon: <Server size={16} />,
    },
    {
        value: "nextjs",
        label: "Next.js / React",
        desc: "Frontend-heavy apps with server routes",
        icon: <Code2 size={16} />,
    },
    { value: "python", label: "Python", desc: "Django, Flask, FastAPI, or similar", icon: <Code2 size={16} /> },
    {
        value: "other",
        label: "Something else",
        desc: "We'll point you to the general integration guide",
        icon: <HelpCircle size={16} />,
    },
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
                        background: i <= n ? "var(--accent)" : "var(--color-hairline)",
                    }}
                />
            ))}
        </div>
    );
}

function RadioCard({
    selected,
    onClick,
    icon,
    label,
    desc,
}: {
    selected: boolean;
    onClick: () => void;
    icon: React.ReactNode;
    label: string;
    desc: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="w-full flex items-center gap-3 p-3.5 rounded-lg text-left transition-all"
            style={{
                background: selected ? "var(--brand-soft)" : "var(--color-panel)",
                border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
            }}
        >
            <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{
                    background: "var(--color-surface-soft)",
                    color: selected ? "var(--accent)" : "var(--color-muted)",
                }}
            >
                {icon}
            </div>
            <div className="flex-1 min-w-0">
                <p
                    className="text-xs font-medium"
                    style={{ color: selected ? "var(--color-ink)" : "var(--color-body)" }}
                >
                    {label}
                </p>
                <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                    {desc}
                </p>
            </div>
            <div
                className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                style={{
                    background: selected ? "var(--accent)" : "transparent",
                    border: `1.5px solid ${selected ? "var(--accent)" : "var(--color-surface-strong)"}`,
                }}
            >
                {selected && <Check size={10} color="var(--brand-ink)" strokeWidth={3} />}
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

    // Step 3 — just a name, nothing else. Sign-in methods, OAuth provider credentials,
    // appearance, and every other app-config field a new user doesn't need on day one are all
    // left at sane defaults (email-only sign-in, light theme, no social providers) and can be
    // changed anytime from the Applications tab — the point of onboarding is a quick, working
    // application, not a full setup wizard.
    const [appForm, setAppForm] = useState({ name: "My First Application" });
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
        setThemeState((localStorage.getItem("authcore-theme") as Theme | null) ?? "dark");
    }, []);

    const applyTheme = (t: Theme) => {
        const resolved =
            t === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : t;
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

    const createClient = async () => {
        setCreatingClient(true);
        setClientError("");

        try {
            const res = await api.post<{ application: { id: string; name: string } }>("/applications", {
                name: appForm.name,
                clientType: "CONFIDENTIAL",
                allowedScopes: "openid profile email",
                signInMethods: "email",
                appearance: "light",
                redirectUris: ["http://localhost:3000/callback"],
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

    return (
        <AuthGuard>
            <div
                className="min-h-screen flex items-center justify-center p-4"
                style={{ background: "var(--color-canvas)" }}
            >
                <div className="w-full max-w-md fade-up">
                    <div className="flex justify-center mb-6">
                        <ConsoleLogo size="md" />
                    </div>
                    <StepDots current={step} />

                    <div className="card p-7">
                        {step === "welcome" && (
                            <>
                                <h1
                                    className="text-[22px] font-medium tracking-tight mb-1 text-center"
                                    style={{ color: "var(--color-ink)" }}
                                >
                                    Welcome to AuthCore!
                                </h1>
                                <p className="text-xs mb-5 text-center" style={{ color: "var(--color-body)" }}>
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
                                <h1
                                    className="text-[22px] font-medium tracking-tight mb-1 text-center"
                                    style={{ color: "var(--color-ink)" }}
                                >
                                    Make it yours
                                </h1>
                                <p className="text-xs mb-5 text-center" style={{ color: "var(--color-body)" }}>
                                    Set your appearance and language — you can change these anytime.
                                </p>

                                <p className="text-xs font-medium mb-2" style={{ color: "var(--color-body)" }}>
                                    Appearance
                                </p>
                                <div className="grid grid-cols-3 gap-2 mb-5">
                                    {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
                                        const selected = theme === value;
                                        return (
                                            <button
                                                key={value}
                                                onClick={() => selectTheme(value)}
                                                className="flex flex-col items-center gap-1.5 p-3 rounded-lg transition-all"
                                                style={{
                                                    background: selected ? "var(--brand-soft)" : "var(--color-panel)",
                                                    border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                                }}
                                            >
                                                <Icon
                                                    size={16}
                                                    style={{
                                                        color: selected ? "var(--color-ink)" : "var(--color-muted)",
                                                    }}
                                                />
                                                <span
                                                    className="text-xs font-medium"
                                                    style={{
                                                        color: selected ? "var(--color-ink)" : "var(--color-body)",
                                                    }}
                                                >
                                                    {label}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                <label
                                    className="block text-xs font-medium mb-2"
                                    style={{ color: "var(--color-body)" }}
                                >
                                    Preferred language
                                </label>
                                <select
                                    value={language}
                                    onChange={(e) => selectLanguage(e.target.value)}
                                    className="input-base mb-1.5"
                                >
                                    {LANGUAGE_OPTIONS.map((l) => (
                                        <option key={l.value} value={l.value}>
                                            {l.label}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-xs mb-6" style={{ color: "var(--color-muted)" }}>
                                    More languages are coming soon — the console will stay in English until then.
                                </p>

                                <div className="flex items-center justify-between">
                                    <button
                                        onClick={() => setStep("welcome")}
                                        className="text-xs flex items-center gap-1"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        <ArrowLeft size={12} /> Back
                                    </button>
                                    <button
                                        onClick={() => setStep("application")}
                                        className="btn-primary flex items-center gap-1.5"
                                    >
                                        Continue <ArrowRight size={13} />
                                    </button>
                                </div>
                            </>
                        )}

                        {step === "application" && (
                            <>
                                <h1
                                    className="text-[22px] font-medium tracking-tight mb-1 text-center"
                                    style={{ color: "var(--color-ink)" }}
                                >
                                    Name your first application
                                </h1>
                                <p className="text-xs mb-5 text-center" style={{ color: "var(--color-body)" }}>
                                    That&apos;s all we need to get started — sign-in methods, OAuth providers, and
                                    everything else can be added anytime from the Applications tab.
                                </p>

                                <input
                                    type="text"
                                    className="input-base mb-5"
                                    placeholder="My First Application"
                                    value={appForm.name}
                                    onChange={(e) => setAppForm({ name: e.target.value })}
                                    autoFocus
                                />

                                {clientError && <div className="error-msg mb-4">{clientError}</div>}

                                <button
                                    onClick={createClient}
                                    disabled={!appForm.name.trim() || creatingClient}
                                    className="btn-primary w-full flex items-center justify-center gap-1.5 mb-3"
                                >
                                    {creatingClient && <Loader2 size={13} className="animate-spin" />}
                                    {creatingClient ? "Creating..." : "Create application"}
                                </button>

                                <div className="flex items-center justify-between">
                                    <button
                                        onClick={() => setStep("preferences")}
                                        className="text-xs flex items-center gap-1"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        <ArrowLeft size={12} /> Back
                                    </button>
                                    <button
                                        onClick={skipApplication}
                                        className="text-xs font-medium"
                                        style={{ color: "var(--color-body)" }}
                                    >
                                        Skip for now
                                    </button>
                                </div>
                            </>
                        )}

                        {step === "stack" && (
                            <>
                                <h1
                                    className="text-[22px] font-medium tracking-tight mb-1 text-center"
                                    style={{ color: "var(--color-ink)" }}
                                >
                                    What&apos;s your application&apos;s stack?
                                </h1>
                                <p className="text-xs mb-5 text-center" style={{ color: "var(--color-body)" }}>
                                    We&apos;ll take you to the right SDK docs for{" "}
                                    {createdClient?.name ?? "your application"}.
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
                                    <button
                                        onClick={() => setStep("application")}
                                        className="text-xs flex items-center gap-1"
                                        style={{ color: "var(--color-muted)" }}
                                    >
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
                                <h1
                                    className="text-[22px] font-medium tracking-tight mb-1 text-center"
                                    style={{ color: "var(--color-ink)" }}
                                >
                                    You&apos;re all set!
                                </h1>
                                <p className="text-xs mb-5 text-center" style={{ color: "var(--color-body)" }}>
                                    {createdClient ? (
                                        <>{createdClient.name} is ready to go.</>
                                    ) : (
                                        "You can create your first application anytime from the Applications tab."
                                    )}
                                </p>

                                {usageIntent === "personal" ? (
                                    <div
                                        className="rounded-lg p-4 mb-6"
                                        style={{
                                            background: "var(--color-surface-card)",
                                            border: "1px solid var(--color-hairline)",
                                        }}
                                    >
                                        <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink)" }}>
                                            Workspaces keep things organized
                                        </p>
                                        <p className="text-xs" style={{ color: "var(--color-body)" }}>
                                            You already have a Personal workspace — every application, API key, and
                                            audit log lives inside one. As your projects grow, AuthCore Pro adds more
                                            workspaces, higher rate limits, and priority support. You can switch or
                                            create workspaces anytime from the top of the dashboard.
                                        </p>
                                    </div>
                                ) : (
                                    <div
                                        className="rounded-lg p-4 mb-6"
                                        style={{
                                            background: "var(--color-surface-card)",
                                            border: "1px solid var(--color-hairline)",
                                        }}
                                    >
                                        <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink)" }}>
                                            Organisations for your users
                                        </p>
                                        <p className="text-xs mb-3" style={{ color: "var(--color-body)" }}>
                                            Organisations let the people using your app collaborate under a shared
                                            account — invite teammates, assign roles, and manage access as a group
                                            instead of one user at a time. For dedicated support, custom SLAs, and
                                            enterprise-grade compliance, our Business and Enterprise plans are built for
                                            teams like yours.
                                        </p>
                                        <a
                                            href="/organisations"
                                            className="btn-secondary"
                                            style={{ padding: "6px 12px", fontSize: "12px" }}
                                        >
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
