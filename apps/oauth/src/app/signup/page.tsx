"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, Loader2, CheckCircle } from "lucide-react";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

function OAuthSignupForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    const scope = searchParams.get("scope") ?? "";
    const appearance = searchParams.get("appearance") ?? "light";
    const logoUri = searchParams.get("logo_uri") ?? "";

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    const [form, setForm] = useState({
        email: "",
        username: "",
        password: "",
        givenName: "",
        familyName: "",
    });

    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);

    // Signup is two steps: submitting the form only emails a 6-digit code — the account
    // isn't created until that code is confirmed below.
    const [step, setStep] = useState<"form" | "code">("form");
    const [digits, setDigits] = useState(["", "", "", "", "", ""]);
    const [resending, setResending] = useState(false);
    const codeRefs = useRef<(HTMLInputElement | null)[]>([]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        try {
            await axios.post(
                `${API_BASE_URL}/users/signup/start`,
                form,
                { withCredentials: true } // required to send the csrf_token cookie back on this mutating request
            );

            setStep("code");
            setTimeout(() => codeRefs.current[0]?.focus(), 0);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Registration failed");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    };

    const handleVerify = async (code: string) => {
        setLoading(true);
        setError("");

        try {
            await axios.post(
                `${API_BASE_URL}/users/signup/verify`,
                { email: form.email, code },
                { withCredentials: true } // required to send the csrf_token cookie back on this mutating request
            );

            setSuccess(true);

            // Redirect to login page after 2 seconds
            setTimeout(() => {
                router.push(
                    `/login?session_id=${sessionId}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}&appearance=${appearance}&logo_uri=${encodeURIComponent(logoUri)}&registered=true`
                );
            }, 2000);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Invalid code. Try again");
            } else {
                setError("Something went wrong");
            }
            setDigits(["", "", "", "", "", ""]);
            codeRefs.current[0]?.focus();
        } finally {
            setLoading(false);
        }
    };

    const handleDigitChange = (index: number, value: string) => {
        if (!/^\d*$/.test(value)) return;

        const newDigits = [...digits];
        newDigits[index] = value.slice(-1);
        setDigits(newDigits);

        if (value && index < 5) {
            codeRefs.current[index + 1]?.focus();
        }

        if (value && index === 5) {
            const code = [...newDigits.slice(0, 5), value.slice(-1)].join("");
            if (code.length === 6) handleVerify(code);
        }
    };

    const handleDigitKeyDown = (index: number, e: React.KeyboardEvent) => {
        if (e.key === "Backspace" && !digits[index] && index > 0) {
            codeRefs.current[index - 1]?.focus();
        }
    };

    const handleDigitPaste = (e: React.ClipboardEvent) => {
        const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        if (pasted.length === 6) {
            setDigits(pasted.split(""));
            handleVerify(pasted);
        }
    };

    const handleResend = async () => {
        setResending(true);
        setError("");

        try {
            await axios.post(
                `${API_BASE_URL}/users/signup/resend`,
                { email: form.email },
                { withCredentials: true } // required to send the csrf_token cookie back on this mutating request
            );
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to resend code.");
            }
        } finally {
            setResending(false);
        }
    };

    if (step === "code" && !success) {
        return (
            <div className="w-full max-w-120 animate-fade-up">
                <div className="glass-card p-8">
                    {logoUri && (
                        <div className="flex items-center justify-center gap-2.5 mb-6">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={logoUri} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" />
                            <span className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                                {clientName}
                            </span>
                        </div>
                    )}

                    <div className="text-center mb-6">
                        <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                            Verify your email
                        </h1>
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                            Enter the 6-digit code we sent to <strong>{form.email}</strong>
                        </p>
                    </div>

                    {error && <div className="error-msg mb-4">{error}</div>}

                    <div className="flex gap-2 justify-center mb-6" onPaste={handleDigitPaste}>
                        {digits.map((digit, i) => (
                            <input
                                key={i}
                                ref={(el) => {
                                    codeRefs.current[i] = el;
                                }}
                                type="text"
                                inputMode="numeric"
                                maxLength={1}
                                value={digit}
                                onChange={(e) => handleDigitChange(i, e.target.value)}
                                onKeyDown={(e) => handleDigitKeyDown(i, e)}
                                disabled={loading}
                                className="w-11 h-12 text-center text-lg font-semibold rounded-xl transition-all"
                                style={{
                                    background: "var(--color-canvas)",
                                    border: `1px solid ${digit ? "var(--color-ink)" : "var(--color-hairline)"}`,
                                    color: "var(--text-primary)",
                                    outline: "none",
                                }}
                            />
                        ))}
                    </div>

                    <button
                        onClick={() => handleVerify(digits.join(""))}
                        className="btn-primary flex items-center justify-center gap-2 w-full mb-3"
                        disabled={loading || digits.join("").length !== 6}
                    >
                        {loading && <Loader2 size={14} className="animate-spin" />}
                        {loading ? "Verifying..." : "Verify & create account"}
                    </button>

                    <div className="flex items-center justify-between text-xs">
                        <button
                            type="button"
                            onClick={() => {
                                setStep("form");
                                setDigits(["", "", "", "", "", ""]);
                                setError("");
                            }}
                            style={{ color: "var(--text-secondary)" }}
                        >
                            Use a different email
                        </button>
                        <button
                            type="button"
                            onClick={handleResend}
                            disabled={resending}
                            style={{ color: "var(--accent)" }}
                        >
                            {resending ? "Resending..." : "Resend code"}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (success) {
        return (
            <div className="w-full max-w-md animate-fade-up">
                <div className="glass-card p-8 text-center">
                    <div className="flex justify-center mb-6">
                        <div className="w-16 h-16 rounded-full bg-green-500/10 flex items-center justify-center">
                            <CheckCircle size={32} className="text-green-500" />
                        </div>
                    </div>

                    <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>
                        Account created!
                    </h1>

                    <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
                        Your account has been successfully created. Redirecting you to the login page...
                    </p>

                    <div className="flex justify-center">
                        <Loader2 size={24} className="animate-spin" style={{ color: "var(--accent)" }} />
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full max-w-120 animate-fade-up">
            <div className="glass-card p-8">
                <div className="text-center mb-6">
                    {logoUri && (
                        <div className="flex items-center justify-center gap-2.5 mb-3">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={logoUri} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" />
                            <span className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                                {clientName}
                            </span>
                        </div>
                    )}
                    <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Create your account
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        To continue to{" "}
                        <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                            {clientName}
                        </span>
                    </p>
                </div>

                {error && <div className="error-msg mb-4">{error}</div>}

                <form onSubmit={handleSubmit} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                First name
                            </label>
                            <input
                                type="text"
                                name="givenName"
                                className="input-base"
                                placeholder="Alex"
                                value={form.givenName}
                                onChange={handleChange}
                                autoFocus
                            />
                        </div>
                        <div>
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Last name
                            </label>
                            <input
                                type="text"
                                name="familyName"
                                className="input-base"
                                placeholder="Chen"
                                value={form.familyName}
                                onChange={handleChange}
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                            Username
                        </label>
                        <input
                            type="text"
                            name="username"
                            className="input-base"
                            placeholder="alexchen"
                            value={form.username}
                            onChange={handleChange}
                            required
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                            Email
                        </label>
                        <input
                            type="email"
                            name="email"
                            className="input-base"
                            placeholder="you@example.com"
                            value={form.email}
                            onChange={handleChange}
                            required
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                            Password
                        </label>
                        <div className="relative">
                            <input
                                type={showPassword ? "text" : "password"}
                                name="password"
                                className="input-base pr-10"
                                placeholder="Min. 8 characters"
                                value={form.password}
                                onChange={handleChange}
                                required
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

                    <div className="pt-1">
                        <button
                            type="submit"
                            className="btn-primary flex items-center justify-center gap-2"
                            disabled={loading}
                        >
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Creating account..." : "Create account"}
                        </button>
                    </div>
                </form>

                <div className="divider my-5">already have an account?</div>

                <Link
                    href={`/login?session_id=${sessionId}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}&appearance=${appearance}&logo_uri=${encodeURIComponent(logoUri)}`}
                    className="btn-ghost w-full block text-center"
                >
                    Sign in instead
                </Link>
            </div>

            <div className="flex items-center justify-center gap-1.5 mt-4">
                <AuthCoreLogo size="sm" iconOnly />
                <p className="text-center text-xs" style={{ color: "var(--text-tertiary)" }}>
                    Secured by AuthCore · Your credentials are never shared
                </p>
            </div>
        </div>
    );
}

export default function OAuthSignupPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen flex items-center justify-center p-4">
                    <div className="w-full max-w-120">
                        <div className="glass-card p-8">
                            <div className="flex justify-center mb-6">
                                <Skeleton className="h-10 w-10 rounded-full" />
                            </div>
                            <div className="flex flex-col items-center mb-6">
                                <Skeleton className="h-4 w-48 mb-3" />
                                <Skeleton className="h-3 w-40" />
                            </div>
                            <div className="space-y-3">
                                <Skeleton className="h-10 w-full rounded-md" />
                                <Skeleton className="h-10 w-full rounded-md" />
                                <Skeleton className="h-10 w-full rounded-md" />
                                <Skeleton className="h-10 w-full rounded-md" />
                            </div>
                        </div>
                    </div>
                </div>
            }
        >
            <OAuthSignupForm />
        </Suspense>
    );
}
