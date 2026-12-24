"use client"

import { useState, useEffect, Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import Link from "next/link"
import { Eye, EyeOff, Loader2, CheckCircle, XCircle } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import { Skeleton } from "@/components/ui/skeleton"
import { useApi } from "@/hooks/use-api"
import axios from "axios"
import { API_BASE_URL } from "@/lib/api-url";

function ResetPasswordForm() {

    const searchParams = useSearchParams();
    const router = useRouter();
    const token = searchParams.get("token");
    // Unlike axios's bare default export, this instance already carries withCredentials and the
    // CSRF double-submit header (see hooks/use-api.ts) — using the bare import here was silently
    // sending requests with no x-csrf-token header at all, rejected as csrf_token_mismatch.
    const api = useApi();

    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);

    useEffect(() => {
        if (!token) {
            setError("Invalid or missing reset token");
        }
    }, [token]);

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault();

        // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- compares the user's two typed fields in their own browser, not a secret
        if (password !== confirmPassword) {
            setError("Passwords do not match");
            return;
        }

         if (password.length < 8) {
            setError("Password must be at least 8 characters");
            return;
        }
        
        setLoading(true);
        setError("");

        try {

            await api.post(
                `${API_BASE_URL}/users/reset-password`,
                { token, newPassword: password }
            );
            setSuccess(true);
            setTimeout(() => {
                router.push("/auth/login?reset=true");
            }, 3000);
        } catch (err) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to reset password");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    }

    if (!token && !success) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="glass-card p-8 max-w-md w-full text-center">
                    <XCircle size={40} className="mx-auto mb-4" style={{ color: "var(--color-error)" }} />
                    <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>Invalid Reset Link</h1>
                    <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
                        This password reset link is invalid or has expired.
                    </p>
                    <Link href="/auth/forgot-password" className="hover:underline" style={{ color: "var(--accent)" }}>
                        Request a new reset link →
                    </Link>
                </div>
            </div>
        );
    }

    if (success) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="glass-card p-8 max-w-md w-full text-center animate-fade-up">
                    <CheckCircle size={48} className="mx-auto mb-4 text-green-500" />
                    <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>Password Reset!</h1>
                    <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
                        Your password has been successfully reset.
                    </p>
                    <Link
                        href="/auth/login?reset=true"
                        className="btn-primary"
                    >
                        Sign in with new password
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="glass-card p-8 max-w-md w-full animate-fade-up">
                <div className="flex justify-center mb-6">
                    <AuthCoreLogo size="md" />
                </div>

                <div className="text-center mb-6">
                    <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>Create new password</h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Enter your new password below.
                    </p>
                </div>

                {error && (
                    <div className="error-msg mb-4">{error}</div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                            New password
                        </label>
                        <div className="relative">
                            <input
                                type={showPassword ? "text" : "password"}
                                className="input-base pr-10"
                                placeholder="••••••••"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                required
                                minLength={8}
                                autoFocus
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2"
                                style={{ color: "var(--text-tertiary)" }}
                            >
                                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                            Confirm new password
                        </label>
                        <div className="relative">
                            <input
                                type={showPassword ? "text" : "password"}
                                className="input-base pr-10"
                                placeholder="••••••••"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        className="btn-primary flex items-center justify-center gap-2 w-full"
                    >
                        {loading && <Loader2 size={16} className="animate-spin" />}
                        {loading ? "Resetting..." : "Reset password"}
                    </button>
                </form>

                <div className="mt-6 text-center">
                    <Link
                        href="/auth/login"
                        className="text-sm"
                        style={{ color: "var(--text-secondary)" }}
                    >
                        ← Back to sign in
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default function ResetPasswordPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="glass-card p-8 max-w-md w-full">
                    <div className="flex justify-center mb-6">
                        <Skeleton className="h-10 w-10 rounded-full" />
                    </div>
                    <div className="flex flex-col items-center mb-6">
                        <Skeleton className="h-5 w-48 mb-2" />
                        <Skeleton className="h-4 w-56" />
                    </div>
                    <div className="space-y-4">
                        <Skeleton className="h-10 w-full rounded-md" />
                        <Skeleton className="h-10 w-full rounded-md" />
                        <Skeleton className="h-10 w-full rounded-md" />
                    </div>
                </div>
            </div>
        }>
            <ResetPasswordForm />
        </Suspense>
    );
}