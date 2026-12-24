"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { AdminLogo } from "@/components/admin-logo";
import { useAuth } from "@/hooks/use-auth";
import axios from "axios";

export default function AdminLoginPage() {
    const router = useRouter();
    const { login, verifyMfa } = useAuth();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const [mfaRequired, setMfaRequired] = useState(false);
    const [userId, setUserId] = useState("");
    const [challengeToken, setChallengeToken] = useState("");
    const [totpCode, setTotpCode] = useState("");

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        try {
            const result = await login(email, password);
            if (result.mfaRequired) {
                setMfaRequired(true);
                setUserId(result.userId ?? "");
                setChallengeToken(result.challengeToken ?? "");
            } else {
                router.push("/dashboard");
            }
        } catch (err: unknown) {
            setError(
                axios.isAxiosError(err) ? (err.response?.data?.message ?? "Login failed") : "Something went wrong"
            );
        } finally {
            setLoading(false);
        }
    };

    const handleMfaSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        try {
            await verifyMfa(userId, totpCode, challengeToken);
            router.push("/dashboard");
        } catch (err: unknown) {
            setError(
                axios.isAxiosError(err) ? (err.response?.data?.message ?? "Invalid code") : "Something went wrong"
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div
            className="min-h-screen flex items-center justify-center p-6"
            style={{ background: "var(--color-canvas)" }}
        >
            <div className="w-full max-w-sm fade-up">
                <div className="flex justify-center mb-6">
                    <AdminLogo />
                </div>

                <div className="card p-6">
                    <h1 className="text-base font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        {mfaRequired ? "Enter your authentication code" : "Internal administrator sign-in"}
                    </h1>
                    <p className="text-xs mb-5" style={{ color: "var(--text-secondary)" }}>
                        {mfaRequired
                            ? "Enter the 6-digit code from your authenticator app."
                            : "This portal is restricted to authorized AuthCore staff."}
                    </p>

                    {error && <div className="error-msg mb-4">{error}</div>}

                    {!mfaRequired ? (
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
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    autoFocus
                                    required
                                />
                            </div>
                            <div>
                                <label
                                    className="block text-xs font-medium mb-1.5"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    Password
                                </label>
                                <div className="relative">
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        className="input-base pr-9"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((s) => !s)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                                    </button>
                                </div>
                            </div>
                            <button type="submit" className="btn-primary w-full" disabled={loading}>
                                {loading && <Loader2 size={13} className="animate-spin" />}
                                {loading ? "Signing in…" : "Sign in"}
                            </button>
                        </form>
                    ) : (
                        <form onSubmit={handleMfaSubmit} className="space-y-3">
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                className="input-base text-center mono"
                                value={totpCode}
                                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                                autoFocus
                                required
                            />
                            <button
                                type="submit"
                                className="btn-primary w-full"
                                disabled={loading || totpCode.length !== 6}
                            >
                                {loading && <Loader2 size={13} className="animate-spin" />}
                                {loading ? "Verifying…" : "Verify"}
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
