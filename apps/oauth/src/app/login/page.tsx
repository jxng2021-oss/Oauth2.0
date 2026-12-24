"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { GoogleIcon } from "@/components/google-icon";
import { GitHubIcon } from "@/components/github-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

const BASIC_METHODS = ["email", "phone", "username"] as const;
type BasicMethod = (typeof BASIC_METHODS)[number];

const BASIC_METHOD_META: Record<BasicMethod, { label: string; placeholder: string; inputType: string }> = {
    email: { label: "Email", placeholder: "you@example.com", inputType: "email" },
    phone: { label: "Phone number", placeholder: "+1 (555) 000-0000", inputType: "tel" },
    username: { label: "Username", placeholder: "Your username", inputType: "text" },
};

function OAuthLoginForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    const scope = searchParams.get("scope") ?? "";
    const signInMethods = (searchParams.get("sign_in_methods") ?? "email").split(" ").filter(Boolean);
    const appearance = searchParams.get("appearance") ?? "light";
    const logoUri = searchParams.get("logo_uri") ?? "";

    const basicMethod: BasicMethod = BASIC_METHODS.find((m) => signInMethods.includes(m)) ?? "email";
    const showGoogle = signInMethods.includes("google");
    const showGitHub = signInMethods.includes("github");
    const hasSocialMethod = showGoogle || showGitHub;

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!sessionId) {
            setError("Invalid authorization request, missing session");
        }
    }, [sessionId]);

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    const startProviderLogin = (provider: "google" | "github") => {
        if (!sessionId) return;
        window.location.href = `${API_BASE_URL}/oauth/providers/${provider}/start?session_id=${encodeURIComponent(sessionId)}`;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!sessionId) return;

        setLoading(true);
        setError("");

        try {
            // Login user — sessionId lets the server check whether the application being
            // signed into has its own MFA requirement turned off, in which case the personal
            // AuthCore account MFA step is skipped for this login.
            const loginRes = await axios.post(
                `${API_BASE_URL}/users/login`,
                { email, password, sessionId },
                { withCredentials: true } // required to receive the session/access-token cookies, and to send the csrf_token cookie back on this mutating request
            );

            // If MFA is required, redirect to MFA page. This is the user's own personal-account
            // MFA (verified via /users/verify-mfa, which issues real dashboard tokens directly)
            // — a separate mechanism from the Application-level security policy steps under
            // /oauth/security/*, which resume a not-yet-authenticated OAuth session instead.
            if (loginRes.data.mfaRequired) {
                router.push(
                    `/mfa?session_id=${sessionId}&user_id=${loginRes.data.userId}&challenge_token=${encodeURIComponent(loginRes.data.challengeToken)}&client_name=${encodeURIComponent(clientName)}&appearance=${appearance}&logo_uri=${encodeURIComponent(logoUri)}`
                );
                return;
            }

            // Call OAuth callback now that the user is authenticated. The acting user is
            // determined server-side from the session/access-token cookie /users/login just set
            // (withCredentials) — this endpoint no longer trusts a client-supplied user identity
            // (see docs/security/OAUTH-OIDC-SECURITY-REVIEW.md Finding OAUTH-01). Note there is no
            // Bearer token to forward here: /users/login's no-MFA response never included one.
            const callbackRes = await axios.post(
                `${API_BASE_URL}/oauth/callback`,
                { session_id: sessionId },
                {
                    withCredentials: true, // required to send the just-set access-token cookie, and to receive the authcore_sso_session cookie cross-origin
                }
            );

            // Backend returns either consent redirect or final redirect
            router.push(callbackRes.data.redirect);
        } catch (err) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Login failed. Please try again");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    };

    const scopeLabels: Record<string, string> = {
        openid: "Verify your identity",
        profile: "Access your name and profile picture",
        email: "Access your email address",
        offline_access: "Stay signed in",
        read: "Read your data",
        write: "Modify your data",
    };

    const requestedScopes = scope.split(" ").filter(Boolean);

    return (
        <div className="w-full max-w-120 animate-fade-up">
            {/* Card */}
            <div className="glass-card" style={{ overflow: "hidden" }}>
                <div className="p-10">
                    {/* Heading */}
                    <div className="text-center mb-6">
                        {logoUri && (
                            <div className="flex items-center justify-center gap-2.5 mb-6">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={logoUri} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" />
                                <span className="text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
                                    {clientName}
                                </span>
                            </div>
                        )}
                        <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                            Sign in to {clientName}
                        </h1>
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                            Welcome back! Please sign in to continue.
                        </p>
                    </div>

                    {/* Scope pills */}
                    {requestedScopes.length > 0 && (
                        <div
                            className="rounded-xl p-3 mb-5 space-y-1.5"
                            style={{
                                background: "var(--color-surface-soft)",
                                border: "1px solid var(--color-hairline)",
                            }}
                        >
                            {requestedScopes.map((s) => (
                                <div key={s} className="flex items-center gap-2">
                                    <div
                                        className="w-1 h-1 rounded-full shrink-0"
                                        style={{ background: "var(--color-ink)" }}
                                    />
                                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                        {scopeLabels[s] ?? s}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Social sign-in methods */}
                    {hasSocialMethod && (
                        <div className="space-y-2 mb-5">
                            {showGoogle && (
                                <button
                                    type="button"
                                    className="btn-ghost"
                                    onClick={() => startProviderLogin("google")}
                                    disabled={!sessionId}
                                >
                                    <GoogleIcon size={15} /> Continue with Google
                                </button>
                            )}
                            {showGitHub && (
                                <button
                                    type="button"
                                    className="btn-ghost"
                                    onClick={() => startProviderLogin("github")}
                                    disabled={!sessionId}
                                >
                                    <GitHubIcon size={15} /> Continue with GitHub
                                </button>
                            )}
                        </div>
                    )}

                    {hasSocialMethod && <div className="divider my-5">or</div>}

                    {/* Error */}
                    {error && <div className="error-msg mb-4">{error}</div>}

                    {/* Form */}
                    <form onSubmit={handleSubmit} className="space-y-3">
                        <div>
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                {BASIC_METHOD_META[basicMethod].label}
                            </label>
                            <input
                                type={BASIC_METHOD_META[basicMethod].inputType}
                                className="input-base"
                                placeholder={BASIC_METHOD_META[basicMethod].placeholder}
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                                autoFocus
                            />
                        </div>

                        <div>
                            <div className="flex justify-between items-center mb-1.5">
                                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                                    Password
                                </label>
                                <Link
                                    href={`${process.env.NEXT_PUBLIC_ACCOUNTS_URL}/auth/forgot-password`}
                                    className="text-xs transition-colors"
                                    style={{ color: "var(--accent)" }}
                                >
                                    Forgot password?
                                </Link>
                            </div>
                            <div className="relative">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    className="input-base pr-10"
                                    placeholder="••••••••"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                                    style={{ color: "var(--text-tertiary)" }}
                                >
                                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                        </div>

                        <div className="pt-1">
                            <button
                                type="submit"
                                className="btn-primary flex items-center justify-center gap-2"
                                disabled={loading || !sessionId}
                            >
                                {loading && <Loader2 size={14} className="animate-spin" />}
                                {loading ? "Signing in..." : "Continue"}
                            </button>
                        </div>
                    </form>
                </div>

                {/* Sign up link */}
                <p
                    className="text-center text-sm py-4"
                    style={{ color: "var(--text-secondary)", borderTop: "1px solid var(--color-hairline)" }}
                >
                    Don&apos;t have an account?{" "}
                    <Link
                        href={`/signup?session_id=${sessionId}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}&appearance=${appearance}&logo_uri=${encodeURIComponent(logoUri)}`}
                        className="font-medium transition-colors"
                        style={{ color: "var(--accent)" }}
                    >
                        Sign up
                    </Link>
                </p>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-center gap-1.5 mt-4">
                <AuthCoreLogo size="sm" iconOnly />
                <p className="text-center text-xs" style={{ color: "var(--text-tertiary)" }}>
                    Secured by AuthCore · Your credentials are never shared
                </p>
            </div>
        </div>
    );
}

export default function OAuthLoginPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen flex items-center justify-center p-4">
                    <div className="w-full max-w-120">
                        <div className="glass-card p-10">
                            <div className="flex justify-center mb-6">
                                <Skeleton className="h-10 w-10 rounded-full" />
                            </div>
                            <div className="flex flex-col items-center mb-6">
                                <Skeleton className="h-4 w-48 mb-3" />
                                <Skeleton className="h-3 w-56" />
                            </div>
                            <div className="space-y-3">
                                <Skeleton className="h-10 w-full rounded-md" />
                                <Skeleton className="h-10 w-full rounded-md" />
                                <Skeleton className="h-10 w-full rounded-md" />
                            </div>
                        </div>
                    </div>
                </div>
            }
        >
            <OAuthLoginForm />
        </Suspense>
    );
}
