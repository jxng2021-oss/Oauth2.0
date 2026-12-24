"use client";

import Link from "next/link";
import { useAuth } from "@/context/auth-context";
import { useState } from "react";
import { LogOut, User as UserIcon, Check } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

const OAUTH_FLOW_STEPS = [
    {
        step: "01",
        title: "Client registers",
        desc: "Developer registers an OAuth client in the Console, receives a client_id and client_secret.",
    },
    {
        step: "02",
        title: "Redirect to AuthCore",
        desc: "Client app redirects the user to /oauth/authorize with PKCE code_challenge, state, nonce, and requested scopes.",
    },
    {
        step: "03",
        title: "User authenticates",
        desc: "User logs in on the AuthCore-hosted login page. Credentials never leave AuthCore.",
    },
    {
        step: "04",
        title: "Consent screen",
        desc: "User reviews and approves the exact scopes the application is requesting. Individual scopes can be deselected.",
    },
    {
        step: "05",
        title: "Authorization code",
        desc: "AuthCore redirects back with a one-time authorization code. Only a SHA-256 hash is stored server-side.",
    },
    {
        step: "06",
        title: "Token exchange",
        desc: "Client exchanges the code + code_verifier for access token, ID token, and refresh token via POST /oauth/token.",
    },
    {
        step: "07",
        title: "Verify & use",
        desc: "Client verifies the ID token using AuthCore's JWKS public key, checks nonce, and authenticates the user.",
    },
];

const SECURITY_FEATURES = [
    {
        tag: "RFC 7636",
        title: "PKCE S256",
        desc: "Authorization code interception prevention. code_verifier never transmitted.",
    },
    {
        tag: "RFC 7517",
        title: "RS256 + JWKS",
        desc: "Asymmetric signing. Private key never leaves AuthCore. Public keys distributed via JWKS endpoint.",
    },
    {
        tag: "OIDC",
        title: "ID tokens + nonce",
        desc: "Replay attack prevention. Every ID token is tied to a specific login attempt via nonce.",
    },
    {
        tag: "Security",
        title: "HttpOnly cookies",
        desc: "Tokens stored in HttpOnly cookies. JavaScript cannot read them — XSS cannot steal sessions.",
    },
    {
        tag: "Security",
        title: "Token rotation",
        desc: "Refresh tokens rotate on every use. Reuse of a revoked token triggers full family revocation.",
    },
    {
        tag: "RFC 6238",
        title: "TOTP MFA",
        desc: "Time-based one-time passwords. Compatible with Google Authenticator and any RFC 6238 app.",
    },
];

const ENDPOINTS = [
    { method: "GET", path: "/oauth/authorize", desc: "Initiate authorization code flow" },
    { method: "POST", path: "/oauth/token", desc: "Exchange code or rotate refresh token" },
    { method: "GET", path: "/oauth/userinfo", desc: "Fetch user claims (Bearer)" },
    { method: "POST", path: "/oauth/revoke", desc: "Revoke a token (RFC 7009)" },
    { method: "GET", path: "/.well-known/jwks.json", desc: "Public RSA keys in JWK format" },
    { method: "POST", path: "/users/login", desc: "Authenticate, set HttpOnly cookies" },
];

const METHOD_TONE: Record<string, string> = {
    GET: "badge-green",
    POST: "badge-purple",
    PUT: "badge-gray",
    DELETE: "badge-red",
};

const TECH_STACK = [
    "TypeScript",
    "Node.js",
    "Express 5",
    "PostgreSQL",
    "Prisma 7",
    "Redis",
    "Next.js 16",
    "Tailwind CSS 4",
    "jsonwebtoken",
    "bcrypt",
    "speakeasy",
    "Zod 4",
];

export default function LandingPage() {
    const { user, loading, logoutOnLanding } = useAuth();
    const [isLoggingOut, setIsLoggingOut] = useState(false);

    const handleLogout = async () => {
        setIsLoggingOut(true);
        await logoutOnLanding();
        setIsLoggingOut(false);
    };

    if (loading) {
        return (
            <div style={{ minHeight: "100vh", background: "var(--color-canvas)" }}>
                <div
                    style={{
                        position: "sticky",
                        top: 0,
                        zIndex: 50,
                        height: 64,
                        background: "var(--color-canvas)",
                        borderBottom: "1px solid var(--color-hairline)",
                        display: "flex",
                        alignItems: "center",
                    }}
                >
                    <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px", width: "100%" }}>
                        <Skeleton className="h-6 w-32" />
                    </div>
                </div>
                <div className="flex flex-col items-center" style={{ padding: "96px 24px" }}>
                    <Skeleton className="h-12 w-full max-w-xl mb-4" />
                    <Skeleton className="h-10 w-full max-w-md mb-8" />
                    <Skeleton className="h-10 w-40 rounded-md" />
                </div>
            </div>
        );
    }

    const consoleUrl = process.env.NEXT_PUBLIC_AUTHCORE_CONSOLE || "http://localhost:3001";

    return (
        <main style={{ minHeight: "100vh", background: "var(--color-canvas)" }}>
            {/* ── top-nav ─────────────────────────────────────────────────── */}
            <nav
                style={{
                    position: "sticky",
                    top: 0,
                    zIndex: 50,
                    height: 64,
                    background: "var(--color-canvas)",
                    borderBottom: "1px solid var(--color-hairline)",
                }}
            >
                <div
                    style={{
                        maxWidth: 1200,
                        margin: "0 auto",
                        padding: "0 24px",
                        height: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                    }}
                >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
                            <rect width="32" height="32" rx="8" fill="#111111" />
                            <path
                                d="M16 7L9 11V16.5C9 20.09 12.03 23.45 16 24.5C19.97 23.45 23 20.09 23 16.5V11L16 7Z"
                                fill="white"
                                fillOpacity="0.15"
                                stroke="white"
                                strokeWidth="1.5"
                                strokeLinejoin="round"
                            />
                            <path
                                d="M13 16L15.5 18.5L20 13.5"
                                stroke="white"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                        <span
                            style={{
                                fontWeight: 600,
                                fontSize: 16,
                                color: "var(--color-ink)",
                                letterSpacing: "-0.02em",
                            }}
                        >
                            AuthCore
                        </span>
                        <span className="badge-pill badge-gray" style={{ fontFamily: "monospace", fontSize: 10 }}>
                            v2.0
                        </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {user ? (
                            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                <Link
                                    href="/dashboard"
                                    className="text-sm"
                                    style={{
                                        color: "var(--color-body)",
                                        textDecoration: "none",
                                        padding: "8px 14px",
                                        borderRadius: "var(--radius-md)",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 6,
                                    }}
                                >
                                    <UserIcon size={14} />
                                    {user.givenName || user.username?.split("@")[0] || "Account"}
                                </Link>
                                <button
                                    onClick={handleLogout}
                                    disabled={isLoggingOut}
                                    className="text-sm"
                                    style={{
                                        color: "var(--color-muted)",
                                        padding: "8px 14px",
                                        borderRadius: "var(--radius-md)",
                                        cursor: "pointer",
                                        background: "transparent",
                                        border: "none",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 6,
                                    }}
                                >
                                    <LogOut size={14} />
                                    {isLoggingOut ? "Signing out..." : "Sign out"}
                                </button>
                            </div>
                        ) : (
                            <>
                                <Link
                                    href="/auth/login"
                                    className="text-sm"
                                    style={{ color: "var(--color-body)", textDecoration: "none", padding: "8px 14px" }}
                                >
                                    Sign in
                                </Link>
                                <Link
                                    href="/auth/signup"
                                    className="btn-primary"
                                    style={{ width: "auto", textDecoration: "none" }}
                                >
                                    Sign up free
                                </Link>
                            </>
                        )}
                    </div>
                </div>
            </nav>

            {/* ── hero-band ───────────────────────────────────────────────── */}
            <section style={{ maxWidth: 1200, margin: "0 auto", padding: "96px 24px" }}>
                <div style={{ display: "grid", gridTemplateColumns: "7fr 5fr", gap: 48, alignItems: "center" }}>
                    <div>
                        <span className="badge-pill badge-gray" style={{ marginBottom: 24, fontFamily: "monospace" }}>
                            OAuth 2.0 · OIDC · RS256 · PKCE · TOTP MFA
                        </span>
                        <h1 className="display-xl" style={{ maxWidth: 620, marginTop: 20, marginBottom: 24 }}>
                            The authorization server you build yourself to understand it.
                        </h1>
                        <p
                            style={{
                                fontSize: 18,
                                lineHeight: 1.7,
                                color: "var(--color-body)",
                                maxWidth: 520,
                                marginBottom: 32,
                            }}
                        >
                            AuthCore implements the full OAuth 2.0 authorization code flow from scratch — not a wrapper
                            around Auth0 or Firebase. Every token, every security decision, every RFC, built
                            independently.
                        </p>
                        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                            <Link
                                href={user ? "/dashboard" : "/auth/signup"}
                                className="btn-primary"
                                style={{ width: "auto", textDecoration: "none" }}
                            >
                                {user ? "View your account" : "Open Accounts"}
                                <span style={{ opacity: 0.7 }}>→</span>
                            </Link>
                            <a
                                href={consoleUrl}
                                className="btn-ghost"
                                style={{ width: "auto", textDecoration: "none" }}
                            >
                                {user ? "View your Developer Console" : "Open Console"}
                                <span style={{ opacity: 0.6 }}>→</span>
                            </a>
                        </div>
                    </div>

                    {/* hero-app-mockup-card */}
                    <div className="glass-card" style={{ padding: 24 }}>
                        <p
                            style={{
                                fontSize: 11,
                                fontFamily: "monospace",
                                color: "var(--color-muted-soft)",
                                marginBottom: 16,
                                textTransform: "uppercase",
                                letterSpacing: "0.08em",
                            }}
                        >
                            Stats
                        </p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                            {[
                                { value: "RS256", label: "JWT signing algorithm" },
                                { value: "PKCE", label: "S256 code challenge" },
                                { value: "HttpOnly", label: "Cookie token storage" },
                                { value: "TOTP", label: "RFC 6238 two-factor auth" },
                            ].map(({ value, label }) => (
                                <div key={label} className="card-soft" style={{ padding: 16 }}>
                                    <p
                                        style={{
                                            fontSize: 18,
                                            fontWeight: 600,
                                            color: "var(--color-ink)",
                                            marginBottom: 4,
                                            fontFamily: "monospace",
                                        }}
                                    >
                                        {value}
                                    </p>
                                    <p style={{ fontSize: 12, color: "var(--color-muted)" }}>{label}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </section>

            {/* ── feature-card grid: two applications ────────────────────── */}
            <section style={{ background: "var(--color-surface-soft)", padding: "96px 0" }}>
                <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px" }}>
                    <SectionLabel>Two applications</SectionLabel>
                    <h2 className="display-md" style={{ marginBottom: 12 }}>
                        One server. Two interfaces.
                    </h2>
                    <p style={subStyle}>
                        AuthCore ships with two separate Next.js frontends. They share the same backend but serve
                        completely different audiences.
                    </p>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginTop: 40 }}>
                        <AppCard
                            href="/auth/signup"
                            label="localhost:3000"
                            title="AuthCore Accounts"
                            subtitle="For end users"
                            description="A Google Account-style dashboard where users manage their identity, security settings, MFA, connected apps, and data privacy."
                            features={[
                                "Home with activity feed and security status",
                                "Personal info with inline field editing",
                                "MFA setup: QR code, TOTP verification",
                                "Sign-in & password management",
                                "Third-party apps — view and revoke consents",
                                "OAuth login, signup, consent, and MFA pages",
                            ]}
                            tag="User-facing"
                        />
                        <AppCard
                            href={consoleUrl}
                            label="localhost:3001"
                            title="AuthCore Console"
                            subtitle="For developers"
                            description="A developer console for registering and managing OAuth client applications — similar in concept to Google Cloud Console or the Auth0 dashboard."
                            features={[
                                "Overview with client count and recent activity",
                                "Register new OAuth clients (Public or Confidential)",
                                "View client_id, manage client_secret (shown once)",
                                "Rotate client secrets with one click",
                                "Configure allowed scopes and redirect URIs",
                                "Full audit log with search and status filters",
                            ]}
                            tag="Developer-facing"
                        />
                    </div>
                </div>
            </section>

            {/* ── product-mockup-card: OAuth flow ────────────────────────── */}
            <section style={{ maxWidth: 1200, margin: "0 auto", padding: "96px 24px" }}>
                <SectionLabel>Authorization flow</SectionLabel>
                <h2 className="display-md" style={{ marginBottom: 12 }}>
                    How the OAuth 2.0 flow works
                </h2>
                <p style={subStyle}>
                    The authorization code flow with PKCE — from client redirect to verified identity, implemented from
                    scratch following RFC 6749 and RFC 7636.
                </p>

                <div className="card-mockup" style={{ marginTop: 40, padding: 24 }}>
                    {OAUTH_FLOW_STEPS.map(({ step, title, desc }, i) => (
                        <div key={step} style={{ display: "grid", gridTemplateColumns: "40px 1fr", gap: "0 20px" }}>
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                                <div
                                    className="badge-pill badge-gray"
                                    style={{
                                        width: 32,
                                        height: 32,
                                        padding: 0,
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                    }}
                                >
                                    <span style={{ fontSize: 11, fontFamily: "monospace", fontWeight: 600 }}>
                                        {step}
                                    </span>
                                </div>
                                {i < OAUTH_FLOW_STEPS.length - 1 && (
                                    <div
                                        style={{
                                            width: 1,
                                            flex: 1,
                                            minHeight: 24,
                                            background: "var(--color-hairline)",
                                            margin: "4px 0",
                                        }}
                                    />
                                )}
                            </div>
                            <div style={{ paddingBottom: i < OAUTH_FLOW_STEPS.length - 1 ? 20 : 0 }}>
                                <p
                                    style={{
                                        fontSize: 14,
                                        fontWeight: 600,
                                        color: "var(--color-ink)",
                                        marginBottom: 4,
                                    }}
                                >
                                    {title}
                                </p>
                                <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-muted)" }}>{desc}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            {/* ── feature-card grid: security ────────────────────────────── */}
            <section style={{ background: "var(--color-surface-soft)", padding: "96px 0" }}>
                <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px" }}>
                    <SectionLabel>Security</SectionLabel>
                    <h2 className="display-md" style={{ marginBottom: 12 }}>
                        Built around attack prevention
                    </h2>
                    <p style={subStyle}>
                        Every security feature was designed by first asking: what attack does this prevent? Each one
                        stops a specific, documented attack vector.
                    </p>

                    <div
                        style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(3, 1fr)",
                            gap: 24,
                            marginTop: 40,
                        }}
                    >
                        {SECURITY_FEATURES.map(({ tag, title, desc }) => (
                            <div key={title} className="glass-card" style={{ padding: 24 }}>
                                <span
                                    className="badge-pill badge-gray"
                                    style={{
                                        fontFamily: "monospace",
                                        fontSize: 10,
                                        marginBottom: 12,
                                        display: "inline-flex",
                                    }}
                                >
                                    {tag}
                                </span>
                                <p
                                    className="text-md"
                                    style={{
                                        fontSize: 16,
                                        fontWeight: 600,
                                        color: "var(--color-ink)",
                                        marginTop: 12,
                                        marginBottom: 6,
                                    }}
                                >
                                    {title}
                                </p>
                                <p style={{ fontSize: 14, lineHeight: 1.6, color: "var(--color-body)" }}>{desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── product-mockup-card: API endpoints ─────────────────────── */}
            <section style={{ maxWidth: 1200, margin: "0 auto", padding: "96px 24px" }}>
                <SectionLabel>API</SectionLabel>
                <h2 className="display-md" style={{ marginBottom: 12 }}>
                    Key endpoints
                </h2>
                <p style={subStyle}>
                    All requests go to the AuthCore backend at{" "}
                    <code style={{ fontFamily: "monospace", fontSize: 13, color: "var(--color-brand-accent)" }}>
                        localhost:4000
                    </code>
                    . Tokens are passed via HttpOnly cookies for browser clients or{" "}
                    <code style={{ fontFamily: "monospace", fontSize: 13, color: "var(--color-brand-accent)" }}>
                        Authorization: Bearer
                    </code>{" "}
                    for API clients.
                </p>

                <div className="card-mockup" style={{ marginTop: 40, overflow: "hidden" }}>
                    {ENDPOINTS.map(({ method, path, desc }, i) => (
                        <div
                            key={path}
                            style={{
                                display: "grid",
                                gridTemplateColumns: "72px 260px 1fr",
                                gap: "0 20px",
                                alignItems: "center",
                                padding: "14px 20px",
                                background: i % 2 === 0 ? "var(--color-surface-soft)" : "transparent",
                                borderBottom:
                                    i < ENDPOINTS.length - 1 ? "1px solid var(--color-hairline-soft)" : "none",
                            }}
                        >
                            <span
                                className={`badge-pill ${METHOD_TONE[method] ?? "badge-gray"}`}
                                style={{ fontFamily: "monospace", fontWeight: 700, justifyContent: "center" }}
                            >
                                {method}
                            </span>
                            <code style={{ fontSize: 13, fontFamily: "monospace", color: "var(--color-ink)" }}>
                                {path}
                            </code>
                            <span style={{ fontSize: 13, color: "var(--color-muted)" }}>{desc}</span>
                        </div>
                    ))}
                </div>
            </section>

            {/* ── tech stack ──────────────────────────────────────────────── */}
            <section style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px 96px" }}>
                <SectionLabel>Stack</SectionLabel>
                <h2 className="display-md" style={{ marginBottom: 24 }}>
                    Built with
                </h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {TECH_STACK.map((tech) => (
                        <span key={tech} className="badge-pill badge-gray" style={{ fontFamily: "monospace" }}>
                            {tech}
                        </span>
                    ))}
                </div>
            </section>

            {/* ── cta-band-light ──────────────────────────────────────────── */}
            <section style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px 96px" }}>
                <div className="card-soft" style={{ padding: 48, textAlign: "center" }}>
                    <h2 className="display-sm" style={{ marginBottom: 12 }}>
                        Smarter, simpler identity.
                    </h2>
                    <p
                        style={{
                            fontSize: 16,
                            color: "var(--color-body)",
                            marginBottom: 24,
                            maxWidth: 480,
                            margin: "0 auto 24px",
                        }}
                    >
                        One authorization server, built and understood from the ground up.
                    </p>
                    <Link
                        href={user ? "/dashboard" : "/auth/signup"}
                        className="btn-primary"
                        style={{ width: "auto", textDecoration: "none", display: "inline-flex" }}
                    >
                        {user ? "View your account" : "Get started"}
                    </Link>
                </div>
            </section>

            {/* ── dark footer ─────────────────────────────────────────────── */}
            <footer style={{ background: "var(--color-surface-dark)", padding: "64px 24px" }}>
                <div style={{ maxWidth: 1200, margin: "0 auto" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 32 }}>
                        <svg width="20" height="20" viewBox="0 0 32 32" fill="none">
                            <rect width="32" height="32" rx="7" fill="#ffffff" fillOpacity="0.1" />
                            <path
                                d="M16 7L9 11V16.5C9 20.09 12.03 23.45 16 24.5C19.97 23.45 23 20.09 23 16.5V11L16 7Z"
                                fill="white"
                                fillOpacity="0.15"
                                stroke="white"
                                strokeWidth="1.5"
                                strokeLinejoin="round"
                            />
                            <path
                                d="M13 16L15.5 18.5L20 13.5"
                                stroke="white"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                        <span style={{ fontSize: 14, color: "var(--color-on-dark)", fontWeight: 600 }}>AuthCore</span>
                    </div>
                    <div
                        style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(4, 1fr)",
                            gap: 16,
                            paddingBottom: 32,
                            marginBottom: 32,
                            borderBottom: "1px solid rgba(255,255,255,0.08)",
                        }}
                    >
                        {[
                            { label: "Accounts", href: "/auth/login" },
                            { label: "Console", href: consoleUrl },
                            { label: "API", href: "http://localhost:4000/health" },
                        ].map(({ label, href }) => (
                            <a
                                key={label}
                                href={href}
                                style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}
                            >
                                {label}
                            </a>
                        ))}
                    </div>
                    <p style={{ fontSize: 13, color: "var(--color-on-dark-soft)" }}>
                        AuthCore · OAuth 2.0 / OIDC Authorization Server
                    </p>
                </div>
            </footer>
        </main>
    );
}

// ── Shared sub-components ────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
    return (
        <p
            style={{
                fontSize: 11,
                fontFamily: "monospace",
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                color: "var(--color-muted)",
                marginBottom: 12,
            }}
        >
            {children}
        </p>
    );
}

const subStyle: React.CSSProperties = {
    fontSize: 16,
    lineHeight: 1.7,
    color: "var(--color-body)",
    maxWidth: 560,
};

function AppCard({
    href,
    label,
    title,
    subtitle,
    description,
    features,
    tag,
}: {
    href: string;
    label: string;
    title: string;
    subtitle: string;
    description: string;
    features: string[];
    tag: string;
}) {
    return (
        <div className="glass-card" style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "24px 24px 20px", borderBottom: "1px solid var(--color-hairline-soft)" }}>
                <div
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}
                >
                    <code style={{ fontSize: 11, fontFamily: "monospace", color: "var(--color-muted-soft)" }}>
                        {label}
                    </code>
                    <span className="badge-pill badge-gray">{tag}</span>
                </div>
                <h3
                    style={{
                        fontSize: 18,
                        fontWeight: 600,
                        color: "var(--color-ink)",
                        letterSpacing: "-0.01em",
                        marginBottom: 4,
                    }}
                >
                    {title}
                </h3>
                <p style={{ fontSize: 13, color: "var(--color-muted)", fontWeight: 500, marginBottom: 12 }}>
                    {subtitle}
                </p>
                <p style={{ fontSize: 14, lineHeight: 1.7, color: "var(--color-body)" }}>{description}</p>
            </div>

            <div style={{ padding: "20px 24px", flex: 1 }}>
                <p
                    style={{
                        fontSize: 11,
                        fontFamily: "monospace",
                        color: "var(--color-muted-soft)",
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        marginBottom: 12,
                    }}
                >
                    Includes
                </p>
                <ul
                    style={{
                        listStyle: "none",
                        padding: 0,
                        margin: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                    }}
                >
                    {features.map((f) => (
                        <li key={f} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                            <span
                                style={{
                                    marginTop: 2,
                                    width: 16,
                                    height: 16,
                                    borderRadius: "50%",
                                    flexShrink: 0,
                                    background: "var(--color-surface-card)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Check size={10} color="var(--color-ink)" strokeWidth={2.5} />
                            </span>
                            <span style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-body)" }}>{f}</span>
                        </li>
                    ))}
                </ul>
            </div>

            <div style={{ padding: "0 24px 24px" }}>
                <a href={href} className="btn-ghost" style={{ textDecoration: "none", display: "flex" }}>
                    Open {title.replace("AuthCore ", "")}
                    <span style={{ opacity: 0.6 }}>→</span>
                </a>
            </div>
        </div>
    );
}
