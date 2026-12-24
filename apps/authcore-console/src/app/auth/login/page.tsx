"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, Loader2, Fingerprint } from "lucide-react";
import { GoogleIcon } from "@/components/google-icon";
import { GitHubIcon } from "@/components/github-icon";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

export default function ConsoleLoginPage() {
    const router = useRouter();
    const { login, loginWithPasskey, refreshUser } = useAuth();
    // Unlike axios's bare default export, this instance already carries withCredentials and the
    // CSRF double-submit header (see hooks/use-api.ts) — using the bare import here was silently
    // sending requests with no x-csrf-token header at all, rejected as csrf_token_mismatch.
    const api = useApi();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [passkeyLoading, setPasskeyLoading] = useState(false);
    const [error, setError] = useState("");

    // MFA state
    const [mfaRequired, setMfaRequired] = useState(false);
    const [mfaHasPasskey, setMfaHasPasskey] = useState(false);
    const [useTotpFallback, setUseTotpFallback] = useState(false);
    const [userId, setUserId] = useState("");
    const [challengeToken, setChallengeToken] = useState("");
    const [digits, setDigits] = useState(["", "", "", "", "", ""]);
    // Lets someone who's lost their authenticator device complete login with one of the
    // one-time backup codes shown when MFA was first enabled, instead of a TOTP code.
    const [useBackupCode, setUseBackupCode] = useState(false);
    const [backupCode, setBackupCode] = useState("");
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        try {
            const result = await login(email, password);

            if (result.mfaRequired) {
                setMfaRequired(true);
                setMfaHasPasskey(!!result.hasPasskey);
                setUserId(result.userId ?? "");
                setChallengeToken(result.challengeToken ?? "");
            } else {
                router.push(result.user?.onboardingCompletedAt ? "/overview" : "/onboarding");
            }
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Login failed");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    };

    // A registered passkey overrides the TOTP step entirely — this runs instead of digit entry
    // when one exists, after the user has already entered their password.
    const handlePasskeyMfaStep = async () => {
        setPasskeyLoading(true);
        setError("");

        try {
            const loggedInUser = await loginWithPasskey();
            router.push(loggedInUser?.onboardingCompletedAt ? "/overview" : "/onboarding");
        } catch (err: unknown) {
            if (axios.isAxiosError(err) && err.response?.status !== undefined) {
                setError(err.response?.data?.message ?? "Passkey sign-in failed");
            }
        } finally {
            setPasskeyLoading(false);
        }
    };

    // Standalone passwordless sign-in (not the MFA step above) — same usernameless flow,
    // triggered straight from the main login screen.
    const handlePasskeyLogin = async () => {
        setPasskeyLoading(true);
        setError("");

        try {
            const loggedInUser = await loginWithPasskey();
            router.push(loggedInUser?.onboardingCompletedAt ? "/overview" : "/onboarding");
        } catch (err: unknown) {
            // Silent on non-Axios errors (e.g. WebAuthn NotAllowedError) — same as the MFA
            // passkey step above, since that's almost always just the user cancelling the
            // native picker, not a real failure worth surfacing.
            if (axios.isAxiosError(err) && err.response?.status !== undefined) {
                setError(err.response?.data?.message ?? "Passkey sign-in failed");
            }
        } finally {
            setPasskeyLoading(false);
        }
    };

    const handleMfaDigit = (index: number, value: string) => {
        if (!/^\d*$/.test(value)) return;

        const newDigits = [...digits];
        newDigits[index] = value.slice(-1);

        setDigits(newDigits);

        if (value && index < 5) {
            inputRefs.current[index + 1]?.focus();
        }

        if (value && index === 5) {
            const code = [...newDigits.slice(0, 5), value.slice(-1)].join("");
            if (code.length === 6) submitMfa({ totpCode: code });
        }
    };

    const submitMfa = async (credential: { totpCode?: string; backupCode?: string }) => {
        setLoading(true);
        setError("");

        try {
            await api.post(`${API_BASE_URL}/users/verify-mfa`, { userId, ...credential, challengeToken });

            const refreshed = await refreshUser(true);
            router.push(refreshed?.onboardingCompletedAt ? "/overview" : "/onboarding");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Invalid code.");
            }
            setDigits(["", "", "", "", "", ""]);
            setBackupCode("");
        } finally {
            setLoading(false);
        }
    };

    if (mfaRequired && mfaHasPasskey && !useTotpFallback) {
        return (
            <div>
                <div className="w-full animate-fade-up">
                    <div className="glass-card p-8">
                        <div className="text-center mb-6">
                            <h1
                                className="text-[22px] font-medium tracking-tight mb-1"
                                style={{ color: "var(--color-ink)" }}
                            >
                                Use your passkey
                            </h1>
                            <p className="text-sm" style={{ color: "var(--color-body)" }}>
                                Your passkey replaces the 6-digit code for this account
                            </p>
                        </div>
                        {error && <div className="error-msg mb-4">{error}</div>}
                        <button
                            onClick={handlePasskeyMfaStep}
                            disabled={passkeyLoading}
                            className="btn-primary w-full flex items-center justify-center gap-2"
                        >
                            {passkeyLoading ? (
                                <Loader2 size={14} className="animate-spin" />
                            ) : (
                                <Fingerprint size={14} />
                            )}
                            Continue with passkey
                        </button>
                        <button
                            onClick={() => {
                                setUseTotpFallback(true);
                                setError("");
                            }}
                            className="w-full text-center text-xs mt-4"
                            style={{ color: "var(--color-muted)" }}
                        >
                            Use a 6-digit code instead
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (mfaRequired) {
        return (
            <div>
                <div className="w-full animate-fade-up">
                    <div className="glass-card p-8">
                        <div className="text-center mb-6">
                            <h1
                                className="text-[22px] font-medium tracking-tight mb-1"
                                style={{ color: "var(--color-ink)" }}
                            >
                                Two-factor authentication
                            </h1>
                            <p className="text-sm" style={{ color: "var(--color-body)" }}>
                                {useBackupCode
                                    ? "Enter one of the backup codes you saved when you enabled two-factor authentication"
                                    : "Enter the code from your authenticator app"}
                            </p>
                        </div>
                        {error && <div className="error-msg mb-4">{error}</div>}
                        {useBackupCode ? (
                            <div className="mb-6">
                                <input
                                    type="text"
                                    autoFocus
                                    autoCapitalize="off"
                                    autoCorrect="off"
                                    placeholder="Backup code"
                                    value={backupCode}
                                    onChange={(e) => setBackupCode(e.target.value.trim())}
                                    disabled={loading}
                                    className="input-base text-center text-lg font-semibold tracking-widest"
                                />
                            </div>
                        ) : (
                            <div className="flex gap-2 justify-center mb-6">
                                {digits.map((digit, i) => (
                                    <input
                                        key={i}
                                        ref={(el) => {
                                            inputRefs.current[i] = el;
                                        }}
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={1}
                                        value={digit}
                                        onChange={(e) => handleMfaDigit(i, e.target.value)}
                                        disabled={loading}
                                        className="w-11 h-12 text-center text-lg font-semibold rounded-xl transition-all"
                                        style={{
                                            background: "var(--color-canvas)",
                                            border: `1px solid ${digit ? "var(--color-ink)" : "var(--color-hairline)"}`,
                                            color: "var(--color-ink)",
                                            outline: "none",
                                        }}
                                    />
                                ))}
                            </div>
                        )}
                        <button
                            onClick={() =>
                                useBackupCode ? submitMfa({ backupCode }) : submitMfa({ totpCode: digits.join("") })
                            }
                            className="btn-primary flex items-center justify-center gap-2"
                            disabled={
                                loading || (useBackupCode ? backupCode.length === 0 : digits.join("").length !== 6)
                            }
                        >
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            Verify
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setUseBackupCode(!useBackupCode);
                                setError("");
                                setDigits(["", "", "", "", "", ""]);
                                setBackupCode("");
                            }}
                            className="w-full text-center text-xs mt-4"
                            style={{ color: "var(--color-muted)" }}
                        >
                            {useBackupCode ? "Use your authenticator app instead" : "Use a backup code instead"}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div>
            <div className="w-full fade-up">
                {/* The form, then every "Sign in with ..." provider stacked under an "or" rule; adding
            providers grows that list. The surrounding frame is app/auth/layout.tsx. */}
                <div className="glass-card p-7 md:p-9">
                    <div className="mb-7 text-center">
                        <h1
                            className="text-[22px] font-medium tracking-tight mb-1.5"
                            style={{ color: "var(--color-ink)", letterSpacing: "-0.01em" }}
                        >
                            Sign in to Console
                        </h1>
                        <p className="text-sm" style={{ color: "var(--color-body)" }}>
                            Manage your OAuth clients and API credentials
                        </p>
                    </div>

                    {error && <div className="error-msg mb-4">{error}</div>}

                    <div className="flex flex-col gap-6">
                        {/* Email/password */}
                        <div className="flex-1 min-w-0">
                            <form onSubmit={handleSubmit} className="space-y-3">
                                <div>
                                    <label
                                        className="block text-xs font-medium mb-1.5"
                                        style={{ color: "var(--color-body)" }}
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
                                    <label
                                        className="block text-xs font-medium mb-1.5"
                                        style={{ color: "var(--color-body)" }}
                                    >
                                        Password
                                    </label>
                                    <div className="relative">
                                        <input
                                            type={showPassword ? "text" : "password"}
                                            className="input-base pr-9"
                                            placeholder="••••••••"
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            required
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="absolute right-3 top-1/2 -translate-y-1/2"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                <div className="pt-1">
                                    <button type="submit" className="btn-primary w-full" disabled={loading}>
                                        {loading && <Loader2 size={13} className="animate-spin" />}
                                        {loading ? "Signing in..." : "Sign in"}
                                    </button>
                                </div>
                            </form>
                        </div>

                        {/* "or" rule */}
                        <div className="flex items-center gap-3">
                            <div style={{ flex: 1, height: 1, background: "var(--color-hairline)" }} />
                            <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                                or
                            </span>
                            <div style={{ flex: 1, height: 1, background: "var(--color-hairline)" }} />
                        </div>

                        {/* Every social/passwordless provider — add new ones here, this list just grows */}
                        <div className="flex-1 min-w-0 flex flex-col justify-center gap-2">
                            <a
                                href={`${API_BASE_URL}/users/auth/google?app=console`}
                                className="btn-secondary w-full flex items-center justify-center gap-2"
                            >
                                <GoogleIcon size={15} />
                                Sign in with Google
                            </a>
                            <a
                                href={`${API_BASE_URL}/users/auth/github?app=console`}
                                className="btn-secondary w-full flex items-center justify-center gap-2"
                            >
                                <GitHubIcon size={15} />
                                Sign in with GitHub
                            </a>
                            <button
                                type="button"
                                onClick={handlePasskeyLogin}
                                disabled={passkeyLoading}
                                className="btn-secondary w-full flex items-center justify-center gap-2"
                            >
                                {passkeyLoading ? (
                                    <Loader2 size={15} className="animate-spin" />
                                ) : (
                                    <Fingerprint size={15} />
                                )}
                                Sign in with Passkey
                            </button>
                        </div>
                    </div>

                    <p className="text-center text-xs mt-5" style={{ color: "var(--color-muted)" }}>
                        Don&apos;t have an account?{" "}
                        <Link href="/auth/signup" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                            Sign up
                        </Link>
                    </p>
                </div>
            </div>
        </div>
    );
}
