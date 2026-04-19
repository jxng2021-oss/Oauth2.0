"use client"

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { AuthCoreLogo } from "@/components/authcore-logo";
import axios from "axios";

function OAuthLoginForm() {

    console.log("Rendering OAuth Login Page...");

    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    const scope = searchParams.get("scope") ?? "";
    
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

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!sessionId) return;

        setLoading(true);
        setError("");

        try {

            // Login user
            const loginRes = await axios.post(
                `${process.env.NEXT_PUBLIC_API_URL}/users/login`, 
                { email, password }
            );

            // If MFA is required, redirect to MFA page
            if (loginRes.data.mfaRequired) {
                router.push(`/oauth/mfa?session_id=${sessionId}&user_id=${loginRes.data.userId}&client_name=${encodeURIComponent(clientName)}`);
                return;
            };

            // Call OAuth callback with session + user
            const callbackRes = await axios.post(
                `${process.env.NEXT_PUBLIC_API_URL}/oauth/callback`,
                { session_id: sessionId, user_id: loginRes.data.user.id },
                { headers: { Authorization: `Bearer ${loginRes.data.accessToken }` } }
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
        <div className="glass-card p-10">
            {/* Logo */}
            <div className="flex justify-center mb-6">
            <AuthCoreLogo size="md" />
            </div>

            {/* Heading */}
            <div className="text-center mb-6">
            <h1
                className="text-lg font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                Sign in to continue
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                <span
                className="font-medium"
                style={{ color: "var(--text-primary)" }}
                >
                {clientName}
                </span>{" "}
                is requesting access to your AuthCore account
            </p>
            </div>

            {/* Scope pills */}
            {requestedScopes.length > 0 && (
            <div
                className="rounded-xl p-3 mb-5 space-y-1.5"
                style={{
                background: "rgba(99, 102, 241, 0.06)",
                border: "1px solid rgba(99, 102, 241, 0.15)",
                }}
            >
                {requestedScopes.map((s) => (
                <div key={s} className="flex items-center gap-2">
                    <div
                    className="w-1 h-1 rounded-full shrink-0"
                    style={{ background: "var(--accent)" }}
                    />
                    <span
                    className="text-xs"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    {scopeLabels[s] ?? s}
                    </span>
                </div>
                ))}
            </div>
            )}

            {/* Error */}
            {error && <div className="error-msg mb-4">{error}</div>}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-3">
            <div>
                <label
                className="block text-xs font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
                >
                Email
                </label>
                <input
                type="email"
                className="input-base"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                />
            </div>

            <div>
                <div className="flex justify-between items-center mb-1.5">
                <label
                    className="text-xs font-medium"
                    style={{ color: "var(--text-secondary)" }}
                >
                    Password
                </label>
                <Link
                    href={`/auth/forgot-password`}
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

            {/* Divider */}
            <div className="divider my-5">or</div>

            {/* Sign up link */}
            <p className="text-center text-sm" style={{ color: "var(--text-secondary)" }}>
            Don&apos;t have an account?{" "}
            <Link
                href={`/oauth/signup?session_id=${sessionId}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}`}
                className="font-medium transition-colors"
                style={{ color: "var(--accent)" }}
            >
                Create one
            </Link>
            </p>
        </div>

        {/* Footer */}
        <p
            className="text-center text-xs mt-4"
            style={{ color: "var(--text-tertiary)" }}
        >
            Secured by AuthCore · Your credentials are never shared
        </p>
        </div>
    );
}

export default function OAuthLoginPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen flex items-center justify-center p-4">
                <Loader2 size={32} className="animate-spin text-indigo-500" />
            </div>
        }>
            <OAuthLoginForm />
        </Suspense>
    );
}