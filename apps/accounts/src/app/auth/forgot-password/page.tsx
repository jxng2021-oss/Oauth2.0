"use client"

import React, { useState } from "react"
import Link from "next/link"
import { ArrowLeft, Loader2, CheckCircle } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import { useApi } from "@/hooks/use-api"
import axios from "axios"
import { API_BASE_URL } from "@/lib/api-url";

export default function ForgotPasswordPage() {

    // Unlike axios's bare default export, this instance already carries withCredentials and the
    // CSRF double-submit header (see hooks/use-api.ts) — using the bare import here was silently
    // sending requests with no x-csrf-token header at all, rejected as csrf_token_mismatch.
    const api = useApi();
    const [email, setEmail] = useState("");
    const [loading, setLoading] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState("");

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault();
        setLoading(true);
        setError("");

        try {

            await api.post(
                `${API_BASE_URL}/users/forgot-password`,
                { email }
            );
            setSubmitted(true);
        } catch (err) {
             if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Something went wrong");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    }

    if (submitted) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="glass-card p-8 max-w-md w-full text-center animate-fade-up">
                    <div className="flex justify-center mb-6">
                        <AuthCoreLogo size="md" />
                    </div>
                    <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center mx-auto mb-4">
                        <CheckCircle size={24} className="text-green-500" />
                    </div>
                    <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>Check your email</h1>
                    <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
                        If an account exists for <strong>{email}</strong>, you&apos;ll receive
                        password reset instructions shortly.
                    </p>
                    <Link
                        href="/auth/login"
                        className="text-sm"
                        style={{ color: "var(--accent)" }}
                    >
                        ← Back to sign in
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
                    <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>Reset your password</h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Enter your email address and we&apos;ll send you a link to reset your password.
                    </p>
                </div>

                {error && (
                    <div className="error-msg mb-4">{error}</div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                            Email address
                        </label>
                        <div className="relative">
                            <input
                                type="email"
                                className="input-base pl-10"
                                placeholder="you@example.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                                autoFocus
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        className="btn-primary flex items-center justify-center gap-2 w-full"
                    >
                        {loading && <Loader2 size={16} className="animate-spin" />}
                        {loading ? "Sending..." : "Send reset link"}
                    </button>
                </form>

                <div className="mt-6 text-center">
                    <Link
                        href="/auth/login"
                        className="text-sm flex items-center justify-center gap-1"
                        style={{ color: "var(--text-secondary)" }}
                    >
                        <ArrowLeft size={14} />
                        Back to sign in
                    </Link>
                </div>
            </div>
        </div>
    );
}